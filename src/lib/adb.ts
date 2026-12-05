import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { classifyPackage, type PackageSafety } from "./package-rules";

const execFileAsync = promisify(execFile);

const SAFE_SERIAL_RE = /^[a-zA-Z0-9._:-]+$/;
const SAFE_PACKAGE_RE = /^[a-zA-Z0-9._-]+$/;

export interface AdbDevice {
  serial: string;
  state: string;
  model: string | null;
  device: string | null;
  product: string | null;
}

export interface AndroidPackage {
  packageName: string;
  isSystem: boolean;
  isInstalled: boolean;
  isDisabled: boolean;
  safety: PackageSafety;
  canUninstall: boolean;
  label: string;
  reason: string;
}

async function runAdb(args: string[], timeoutMs = 20000): Promise<string> {
  try {
    const { stdout } = await execFileAsync("adb", args, {
      timeout: timeoutMs,
      maxBuffer: 10 * 1024 * 1024,
    });
    return stdout;
  } catch (err) {
    const error = err as { code?: string; stderr?: string; stdout?: string; message?: string };
    if (error.code === "ENOENT") {
      throw new Error("ADB não encontrado no PATH do sistema. Instale o android-tools / platform-tools.");
    }
    const detail = (error.stderr || error.stdout || error.message || "Erro ao executar ADB").trim();
    throw new Error(detail);
  }
}

export function validateSerial(serial: string): string {
  const trimmed = serial.trim();
  if (!trimmed || !SAFE_SERIAL_RE.test(trimmed)) {
    throw new Error("Serial de dispositivo inválido.");
  }
  return trimmed;
}

export function validatePackageName(packageName: string): string {
  const trimmed = packageName.trim();
  if (!trimmed || !SAFE_PACKAGE_RE.test(trimmed)) {
    throw new Error("Nome de pacote inválido.");
  }
  return trimmed;
}

export async function listDevices(): Promise<AdbDevice[]> {
  const output = await runAdb(["devices", "-l"]);
  const lines = output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("List of devices") && !line.startsWith("*"));

  const devices: AdbDevice[] = [];
  for (const line of lines) {
    const parts = line.split(/\s+/);
    if (parts.length < 2) continue;
    const [serial, state, ...rest] = parts;
    const kv: Record<string, string> = {};
    for (const token of rest) {
      const idx = token.indexOf(":");
      if (idx > 0) {
        kv[token.slice(0, idx)] = token.slice(idx + 1);
      }
    }
    devices.push({
      serial,
      state,
      model: kv.model ?? null,
      device: kv.device ?? null,
      product: kv.product ?? null,
    });
  }
  return devices;
}

function parsePackageList(output: string): Set<string> {
  const set = new Set<string>();
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.startsWith("package:")) {
      const pkg = line.slice("package:".length).trim();
      if (pkg) set.add(pkg);
    }
  }
  return set;
}

export async function listPackages(serial: string): Promise<AndroidPackage[]> {
  const safeSerial = validateSerial(serial);

  const [allInstalledOut, systemOut, allWithUninstalledOut, disabledOut] = await Promise.all([
    runAdb(["-s", safeSerial, "shell", "pm", "list", "packages"]),
    runAdb(["-s", safeSerial, "shell", "pm", "list", "packages", "-s"]),
    runAdb(["-s", safeSerial, "shell", "pm", "list", "packages", "-u"]),
    runAdb(["-s", safeSerial, "shell", "pm", "list", "packages", "-d"]),
  ]);

  const installedSet = parsePackageList(allInstalledOut);
  const systemSet = parsePackageList(systemOut);
  const allKnownSet = parsePackageList(allWithUninstalledOut);
  const disabledSet = parsePackageList(disabledOut);

  for (const pkg of installedSet) allKnownSet.add(pkg);

  const packages: AndroidPackage[] = [];
  for (const packageName of allKnownSet) {
    const isInstalled = installedSet.has(packageName);
    const isSystem = systemSet.has(packageName) || !isInstalled;
    const isDisabled = disabledSet.has(packageName);
    const rule = classifyPackage(packageName, isSystem);

    packages.push({
      packageName,
      isSystem,
      isInstalled,
      isDisabled,
      safety: rule.safety,
      canUninstall: rule.canUninstall,
      label: rule.label,
      reason: rule.reason,
    });
  }

  const order: Record<PackageSafety, number> = {
    safe: 0,
    user: 1,
    caution: 2,
    blocked: 3,
  };

  packages.sort((a, b) => {
    if (a.isInstalled !== b.isInstalled) return a.isInstalled ? -1 : 1;
    if (order[a.safety] !== order[b.safety]) return order[a.safety] - order[b.safety];
    return a.packageName.localeCompare(b.packageName);
  });

  return packages;
}

export async function uninstallPackage(
  serial: string,
  packageName: string,
  forceSystem = false,
): Promise<string> {
  const safeSerial = validateSerial(serial);
  const safePackage = validatePackageName(packageName);

  const rule = classifyPackage(safePackage, true);
  if (!rule.canUninstall && !forceSystem) {
    throw new Error(`Ação bloqueada: "${safePackage}" é um pacote crítico do sistema (${rule.reason}).`);
  }

  const output = await runAdb([
    "-s",
    safeSerial,
    "shell",
    "pm",
    "uninstall",
    "--user",
    "0",
    safePackage,
  ]);

  if (!output.toLowerCase().includes("success")) {
    throw new Error(output.trim() || `Falha ao remover ${safePackage}`);
  }
  return output.trim();
}

export async function restorePackage(serial: string, packageName: string): Promise<string> {
  const safeSerial = validateSerial(serial);
  const safePackage = validatePackageName(packageName);

  const output = await runAdb([
    "-s",
    safeSerial,
    "shell",
    "cmd",
    "package",
    "install-existing",
    safePackage,
  ]);

  const lower = output.toLowerCase();
  if (!lower.includes("installed") && !lower.includes("success")) {
    throw new Error(output.trim() || `Falha ao restaurar ${safePackage}`);
  }
  return output.trim();
}

export async function installApk(serial: string, apkPath: string): Promise<string> {
  const safeSerial = validateSerial(serial);
  const output = await runAdb(["-s", safeSerial, "install", "-r", apkPath], 120000);
  if (!output.toLowerCase().includes("success")) {
    throw new Error(output.trim() || "Falha ao instalar APK.");
  }
  return output.trim();
}
