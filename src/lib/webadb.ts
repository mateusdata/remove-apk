"use client";

import { Adb, AdbDaemonTransport } from "@yume-chan/adb";
import AdbWebCredentialStore from "@yume-chan/adb-credential-web";
import { AdbDaemonWebUsbDeviceManager } from "@yume-chan/adb-daemon-webusb";
import { ReadableStream } from "@yume-chan/stream-extra";
import type { AndroidPackage } from "./adb";
import { classifyPackage, type PackageSafety } from "./package-rules";

const SAFE_PACKAGE_RE = /^[a-zA-Z0-9._-]+$/;

export interface WebUsbSession {
  adb: Adb;
  serial: string;
  model: string | null;
}

export function isWebUsbSupported(): boolean {
  return typeof window !== "undefined" && Boolean(AdbDaemonWebUsbDeviceManager.BROWSER);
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

function validatePackageName(packageName: string): string {
  const trimmed = packageName.trim();
  if (!trimmed || !SAFE_PACKAGE_RE.test(trimmed)) {
    throw new Error("Nome de pacote inválido.");
  }
  return trimmed;
}

async function runShell(adb: Adb, command: string): Promise<string> {
  return adb.subprocess.noneProtocol.spawnWaitText(command);
}

export async function connectWebUsbDevice(): Promise<WebUsbSession | null> {
  const manager = AdbDaemonWebUsbDeviceManager.BROWSER;
  if (!manager) {
    throw new Error(
      "Seu navegador não suporta WebUSB. Abra este site no Google Chrome, Edge ou Brave no computador.",
    );
  }

  const device = await manager.requestDevice();
  if (!device) {
    return null;
  }

  try {
    const connection = await device.connect();
    const credentialStore = new AdbWebCredentialStore("ADB App Manager");
    const transport = await AdbDaemonTransport.authenticate({
      serial: device.serial,
      connection,
      credentialStore,
    });
    const adb = new Adb(transport);

    let model: string | null = device.name || null;
    try {
      const propModel = (await adb.getProp("ro.product.model")).trim();
      if (propModel) model = propModel;
    } catch {
      // Fallback para o nome USB se ro.product.model não responder
    }

    return {
      adb,
      serial: device.serial,
      model,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (
      msg.toLowerCase().includes("claim") ||
      msg.toLowerCase().includes("busy") ||
      msg.toLowerCase().includes("in use")
    ) {
      throw new Error(
        "A porta USB está ocupada pelo ADB local do seu PC. Execute 'adb kill-server' no terminal e clique em Conectar novamente.",
      );
    }
    throw new Error(`Falha na conexão WebUSB: ${msg}`);
  }
}

export async function listWebUsbPackages(adb: Adb): Promise<AndroidPackage[]> {
  const [allInstalledOut, systemOut, allWithUninstalledOut, disabledOut] = await Promise.all([
    runShell(adb, "pm list packages"),
    runShell(adb, "pm list packages -s"),
    runShell(adb, "pm list packages -u"),
    runShell(adb, "pm list packages -d"),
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

export async function uninstallWebUsbPackage(
  adb: Adb,
  packageName: string,
  forceSystem = false,
): Promise<string> {
  const safePackage = validatePackageName(packageName);
  const rule = classifyPackage(safePackage, true);
  if (!rule.canUninstall && !forceSystem) {
    throw new Error(
      `Ação bloqueada: "${safePackage}" é um pacote crítico do sistema (${rule.reason}).`,
    );
  }

  const output = await runShell(adb, `pm uninstall --user 0 ${safePackage}`);
  if (!output.toLowerCase().includes("success")) {
    throw new Error(output.trim() || `Falha ao remover ${safePackage}`);
  }
  return output.trim();
}

export async function restoreWebUsbPackage(adb: Adb, packageName: string): Promise<string> {
  const safePackage = validatePackageName(packageName);
  const output = await runShell(adb, `cmd package install-existing ${safePackage}`);
  const lower = output.toLowerCase();
  if (!lower.includes("installed") && !lower.includes("success")) {
    throw new Error(output.trim() || `Falha ao restaurar ${safePackage}`);
  }
  return output.trim();
}

export async function installWebUsbApk(
  adb: Adb,
  file: File,
  onProgress?: (percent: number, stage: string) => void,
): Promise<string> {
  if (!file.name.toLowerCase().endsWith(".apk")) {
    throw new Error("Selecione um arquivo com extensão .apk.");
  }

  const remotePath = `/data/local/tmp/webadb_install_${Date.now()}.apk`;
  const totalBytes = file.size || 1;
  const chunkSize = 64 * 1024;
  let offset = 0;

  onProgress?.(0, "Enviando APK para o celular...");

  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (offset >= file.size) {
        controller.close();
        return;
      }
      const slice = file.slice(offset, offset + chunkSize);
      const buffer = new Uint8Array(await slice.arrayBuffer());
      offset += buffer.byteLength;
      onProgress?.(
        Math.min(95, Math.round((offset / totalBytes) * 95)),
        "Enviando APK para o celular...",
      );
      controller.enqueue(buffer);
    },
  });

  const sync = await adb.sync();
  try {
    await sync.write({
      filename: remotePath,
      file: stream,
      permission: 0o644,
    });
  } finally {
    await sync.dispose();
  }

  onProgress?.(98, "Instalando aplicativo no Android...");
  try {
    const output = await runShell(adb, `pm install -r ${remotePath}`);
    if (!output.toLowerCase().includes("success")) {
      throw new Error(output.trim() || "Falha ao instalar APK.");
    }
    onProgress?.(100, "Instalado com sucesso!");
    return output.trim();
  } finally {
    try {
      await runShell(adb, `rm -f ${remotePath}`);
    } catch {
      // ignora erro de limpeza do arquivo temporário
    }
  }
}
