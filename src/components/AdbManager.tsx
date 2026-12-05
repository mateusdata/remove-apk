"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from "react";
import type { AdbDevice, AndroidPackage } from "@/lib/adb";
import type { PackageSafety } from "@/lib/package-rules";
import {
  connectWebUsbDevice,
  installWebUsbApk,
  isWebUsbSupported,
  listWebUsbPackages,
  restoreWebUsbPackage,
  uninstallWebUsbPackage,
  type WebUsbSession,
} from "@/lib/webadb";

type ConnectionMode = "webusb" | "local";
type RemovableTab = "all" | "user" | "safe" | "caution" | "removed";

const IS_DEV = process.env.NODE_ENV === "development";

const BADGE_STYLE: Record<PackageSafety, string> = {
  safe: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  user: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  caution: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  blocked: "bg-rose-500/15 text-rose-300 border-rose-500/30",
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function AdbManager() {
  const [mode, setMode] = useState<ConnectionMode>("webusb");
  const [webUsbAvailable, setWebUsbAvailable] = useState<boolean>(true);

  // WebUSB state
  const webSessionRef = useRef<WebUsbSession | null>(null);
  const [webDeviceInfo, setWebDeviceInfo] = useState<{ serial: string; model: string | null } | null>(
    null,
  );
  const [connectingWebUsb, setConnectingWebUsb] = useState<boolean>(false);

  // Local ADB state (apenas em desenvolvimento)
  const [localDevices, setLocalDevices] = useState<AdbDevice[]>([]);
  const [selectedLocalSerial, setSelectedLocalSerial] = useState<string>("");
  const [loadingLocalDevices, setLoadingLocalDevices] = useState<boolean>(false);

  // APK installer state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDraggingApk, setIsDraggingApk] = useState<boolean>(false);
  const [installingApk, setInstallingApk] = useState<{
    fileName: string;
    size: number;
    percent: number;
    stage: string;
  } | null>(null);

  // Shared state
  const [packages, setPackages] = useState<AndroidPackage[]>([]);
  const [loadingPackages, setLoadingPackages] = useState<boolean>(false);
  const [busyPackage, setBusyPackage] = useState<string | null>(null);
  const [selectedPackages, setSelectedPackages] = useState<Set<string>>(() => new Set());
  const [batchProgress, setBatchProgress] = useState<{
    current: number;
    total: number;
    currentPackage: string;
    succeeded: number;
    failed: number;
  } | null>(null);
  const [searchRemovable, setSearchRemovable] = useState<string>("");
  const [searchBlocked, setSearchBlocked] = useState<string>("");
  const [tab, setTab] = useState<RemovableTab>("all");
  const [statusMessage, setStatusMessage] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);

  useEffect(() => {
    setWebUsbAvailable(isWebUsbSupported());
  }, []);

  const loadWebUsbPackages = useCallback(async () => {
    const session = webSessionRef.current;
    if (!session) {
      setPackages([]);
      return;
    }
    setLoadingPackages(true);
    try {
      const list = await listWebUsbPackages(session.adb);
      setPackages(list);
    } catch (err) {
      setStatusMessage({
        type: "error",
        text: err instanceof Error ? err.message : "Erro ao listar pacotes via WebUSB.",
      });
    } finally {
      setLoadingPackages(false);
    }
  }, []);

  const handleConnectWebUsb = useCallback(async () => {
    setConnectingWebUsb(true);
    setStatusMessage(null);
    try {
      if (webSessionRef.current) {
        try {
          await webSessionRef.current.adb.close();
        } catch {
          // ignore close error
        }
        webSessionRef.current = null;
        setWebDeviceInfo(null);
      }

      const session = await connectWebUsbDevice();
      if (!session) return;

      webSessionRef.current = session;
      setWebDeviceInfo({ serial: session.serial, model: session.model });
      setStatusMessage({
        type: "ok",
        text: `Conectado via WebUSB: ${session.model ? `${session.model} (${session.serial})` : session.serial}`,
      });
      await loadWebUsbPackages();
    } catch (err) {
      setWebDeviceInfo(null);
      setPackages([]);
      setStatusMessage({
        type: "error",
        text: err instanceof Error ? err.message : "Erro ao conectar via WebUSB.",
      });
    } finally {
      setConnectingWebUsb(false);
    }
  }, [loadWebUsbPackages]);

  const handleDisconnectWebUsb = useCallback(async () => {
    if (webSessionRef.current) {
      try {
        await webSessionRef.current.adb.close();
      } catch {
        // ignore
      }
      webSessionRef.current = null;
    }
    setWebDeviceInfo(null);
    setPackages([]);
    setStatusMessage({ type: "ok", text: "Dispositivo WebUSB desconectado." });
  }, []);

  const fetchLocalDevices = useCallback(async () => {
    setLoadingLocalDevices(true);
    setStatusMessage(null);
    try {
      const res = await fetch("/api/devices", { cache: "no-store" });
      const data = (await res.json()) as { devices?: AdbDevice[]; error?: string };
      if (!res.ok) throw new Error(data.error || "Falha ao consultar dispositivos ADB locais.");
      const list = data.devices ?? [];
      setLocalDevices(list);
      setSelectedLocalSerial((prev) => {
        if (prev && list.some((d) => d.serial === prev && d.state === "device")) {
          return prev;
        }
        const ready = list.find((d) => d.state === "device");
        return ready ? ready.serial : "";
      });
    } catch (err) {
      setLocalDevices([]);
      setSelectedLocalSerial("");
      setStatusMessage({
        type: "error",
        text: err instanceof Error ? err.message : "Erro ao listar dispositivos locais.",
      });
    } finally {
      setLoadingLocalDevices(false);
    }
  }, []);

  const fetchLocalPackages = useCallback(async (serial: string) => {
    if (!serial) {
      setPackages([]);
      return;
    }
    setLoadingPackages(true);
    try {
      const res = await fetch(`/api/packages?serial=${encodeURIComponent(serial)}`, {
        cache: "no-store",
      });
      const data = (await res.json()) as { packages?: AndroidPackage[]; error?: string };
      if (!res.ok) throw new Error(data.error || "Falha ao listar pacotes.");
      setPackages(data.packages ?? []);
    } catch (err) {
      setPackages([]);
      setStatusMessage({
        type: "error",
        text: err instanceof Error ? err.message : "Erro ao carregar pacotes.",
      });
    } finally {
      setLoadingPackages(false);
    }
  }, []);

  useEffect(() => {
    setStatusMessage(null);
    if (mode === "local") {
      void fetchLocalDevices();
    } else if (webSessionRef.current) {
      void loadWebUsbPackages();
    } else {
      setPackages([]);
    }
  }, [mode, fetchLocalDevices, loadWebUsbPackages]);

  useEffect(() => {
    if (mode === "local") {
      void fetchLocalPackages(selectedLocalSerial);
    }
  }, [mode, selectedLocalSerial, fetchLocalPackages]);

  const isConnected = mode === "webusb" ? Boolean(webDeviceInfo) : Boolean(selectedLocalSerial);

  const handleInstallApkFile = useCallback(
    async (file: File) => {
      if (!isConnected) {
        setStatusMessage({
          type: "error",
          text: "Conecte um celular antes de instalar um APK.",
        });
        return;
      }
      if (!file.name.toLowerCase().endsWith(".apk")) {
        setStatusMessage({
          type: "error",
          text: `Arquivo inválido ("${file.name}"). Selecione um arquivo .apk.`,
        });
        return;
      }

      setStatusMessage(null);
      setInstallingApk({
        fileName: file.name,
        size: file.size,
        percent: 5,
        stage: "Preparando envio...",
      });

      try {
        if (mode === "webusb") {
          const session = webSessionRef.current;
          if (!session) throw new Error("Dispositivo WebUSB desconectado.");
          const result = await installWebUsbApk(session.adb, file, (percent, stage) => {
            setInstallingApk({
              fileName: file.name,
              size: file.size,
              percent,
              stage,
            });
          });
          setStatusMessage({
            type: "ok",
            text: `APK instalado: ${file.name} (${result})`,
          });
          await loadWebUsbPackages();
        } else {
          setInstallingApk({
            fileName: file.name,
            size: file.size,
            percent: 45,
            stage: "Enviando e instalando via ADB local...",
          });
          const formData = new FormData();
          formData.append("serial", selectedLocalSerial);
          formData.append("file", file);

          const res = await fetch("/api/packages/install", {
            method: "POST",
            body: formData,
          });
          const data = (await res.json()) as { ok?: boolean; result?: string; error?: string };
          if (!res.ok) throw new Error(data.error || "Falha ao instalar APK.");

          setStatusMessage({
            type: "ok",
            text: `APK instalado: ${file.name} (${data.result || "Success"})`,
          });
          await fetchLocalPackages(selectedLocalSerial);
        }
      } catch (err) {
        setStatusMessage({
          type: "error",
          text: err instanceof Error ? err.message : "Erro ao instalar APK.",
        });
      } finally {
        setInstallingApk(null);
        if (fileInputRef.current) {
          fileInputRef.current.value = "";
        }
      }
    },
    [isConnected, mode, selectedLocalSerial, loadWebUsbPackages, fetchLocalPackages],
  );

  function onFileInputChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) {
      void handleInstallApkFile(file);
    }
  }

  function onDropApk(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingApk(false);
    if (installingApk) return;
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void handleInstallApkFile(file);
    }
  }

  function onDragOverApk(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    if (!installingApk && !isDraggingApk) {
      setIsDraggingApk(true);
    }
  }

  function onDragLeaveApk(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingApk(false);
  }

  const counts = useMemo(() => {
    const installed = packages.filter((p) => p.isInstalled);
    const removableInstalled = installed.filter((p) => p.safety !== "blocked");
    return {
      removable: removableInstalled.length,
      safe: removableInstalled.filter((p) => p.safety === "safe").length,
      user: removableInstalled.filter((p) => p.safety === "user").length,
      caution: removableInstalled.filter((p) => p.safety === "caution").length,
      blocked: installed.filter((p) => p.safety === "blocked").length,
      removed: packages.filter((p) => !p.isInstalled).length,
    };
  }, [packages]);

  const removablePackages = useMemo(() => {
    const q = searchRemovable.trim().toLowerCase();
    return packages.filter((pkg) => {
      if (tab === "removed") {
        if (pkg.isInstalled) return false;
      } else {
        if (!pkg.isInstalled || pkg.safety === "blocked") return false;
        if (tab !== "all" && pkg.safety !== tab) return false;
      }
      if (!q) return true;
      return (
        pkg.packageName.toLowerCase().includes(q) ||
        pkg.reason.toLowerCase().includes(q) ||
        pkg.label.toLowerCase().includes(q)
      );
    });
  }, [packages, tab, searchRemovable]);

  const blockedPackages = useMemo(() => {
    const q = searchBlocked.trim().toLowerCase();
    return packages.filter((pkg) => {
      if (!pkg.isInstalled || pkg.safety !== "blocked") return false;
      if (!q) return true;
      return (
        pkg.packageName.toLowerCase().includes(q) ||
        pkg.reason.toLowerCase().includes(q)
      );
    });
  }, [packages, searchBlocked]);

  useEffect(() => {
    const installedNames = new Set(packages.filter((p) => p.isInstalled).map((p) => p.packageName));
    setSelectedPackages((prev) => {
      if (prev.size === 0) return prev;
      const next = new Set<string>();
      for (const name of prev) {
        if (installedNames.has(name)) next.add(name);
      }
      return next.size === prev.size ? prev : next;
    });
  }, [packages]);

  const isQueueRunning = Boolean(batchProgress);

  const selectedPackageList = useMemo(
    () => packages.filter((p) => p.isInstalled && selectedPackages.has(p.packageName)),
    [packages, selectedPackages],
  );

  const togglePackageSelection = useCallback((packageName: string) => {
    setSelectedPackages((prev) => {
      const next = new Set(prev);
      if (next.has(packageName)) {
        next.delete(packageName);
      } else {
        next.add(packageName);
      }
      return next;
    });
  }, []);

  const toggleSelectAllVisible = useCallback((list: AndroidPackage[]) => {
    const installedNames = list.filter((p) => p.isInstalled).map((p) => p.packageName);
    if (installedNames.length === 0) return;
    setSelectedPackages((prev) => {
      const allSelected = installedNames.every((name) => prev.has(name));
      const next = new Set(prev);
      if (allSelected) {
        for (const name of installedNames) next.delete(name);
      } else {
        for (const name of installedNames) next.add(name);
      }
      return next;
    });
  }, []);

  async function executeUninstall(pkg: AndroidPackage): Promise<string> {
    const isBlockedSystem = pkg.safety === "blocked";
    if (mode === "webusb") {
      const session = webSessionRef.current;
      if (!session) throw new Error("Dispositivo WebUSB desconectado.");
      return uninstallWebUsbPackage(session.adb, pkg.packageName, isBlockedSystem);
    }

    const res = await fetch("/api/packages/uninstall", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        serial: selectedLocalSerial,
        packageName: pkg.packageName,
        forceSystem: isBlockedSystem,
      }),
    });
    const data = (await res.json()) as { ok?: boolean; result?: string; error?: string };
    if (!res.ok) throw new Error(data.error || "Falha ao remover pacote.");
    return data.result || "Success";
  }

  async function handleUninstall(pkg: AndroidPackage) {
    if (!isConnected || isQueueRunning) return;

    const isBlockedSystem = pkg.safety === "blocked";
    const confirmText = isBlockedSystem
      ? `⚠️ AVISO: "${pkg.packageName}" é um app do sistema (${pkg.reason}).\n\nRemover apps do sistema pode causar instabilidade ou falhas no aparelho.\nTem certeza que deseja desinstalar para o usuário 0? (Você poderá restaurar depois na aba "Removidos".)`
      : pkg.safety === "caution" || pkg.isSystem
        ? `⚠️ AVISO: "${pkg.packageName}" é um app do sistema (${pkg.reason}).\n\nTem certeza que deseja desinstalar para o usuário 0? (Você poderá restaurar depois na aba "Removidos".)`
        : `Remover "${pkg.packageName}" (${pkg.reason}) para o usuário 0?`;

    if (!window.confirm(confirmText)) return;

    setBusyPackage(pkg.packageName);
    setStatusMessage(null);
    try {
      const result = await executeUninstall(pkg);
      setStatusMessage({ type: "ok", text: `Removido: ${pkg.packageName} (${result})` });
      if (mode === "webusb") {
        await loadWebUsbPackages();
      } else {
        await fetchLocalPackages(selectedLocalSerial);
      }
    } catch (err) {
      setStatusMessage({
        type: "error",
        text: err instanceof Error ? err.message : "Erro ao remover pacote.",
      });
    } finally {
      setBusyPackage(null);
    }
  }

  async function handleBatchUninstall() {
    if (!isConnected || isQueueRunning || selectedPackageList.length === 0) return;

    const total = selectedPackageList.length;
    const criticalCount = selectedPackageList.filter((p) => p.safety === "blocked").length;
    const systemCount = selectedPackageList.filter((p) => p.isSystem).length;

    const preview = selectedPackageList
      .slice(0, 6)
      .map((p) => `• ${p.packageName}`)
      .join("\n");
    const extraLine = total > 6 ? `\n... e mais ${total - 6} app(s).` : "";

    const warningLine =
      criticalCount > 0
        ? `\n\n⚠️ AVISO: ${criticalCount} dos apps selecionados são apps críticos do sistema! Remover apps do sistema pode causar instabilidade ou falhas no aparelho.`
        : systemCount > 0
          ? `\n\n⚠️ AVISO: ${systemCount} dos apps selecionados são apps do sistema.`
          : "";

    const confirmText = `Remover ${total} app(s) em fila para o usuário 0?\n\n${preview}${extraLine}${warningLine}\n\nTem certeza que deseja continuar? (Você poderá restaurar depois na aba "Removidos".)`;

    if (!window.confirm(confirmText)) return;

    setStatusMessage(null);
    let succeeded = 0;
    let failed = 0;
    const errors: string[] = [];

    try {
      for (let i = 0; i < total; i++) {
        const pkg = selectedPackageList[i];
        setBusyPackage(pkg.packageName);
        setBatchProgress({
          current: i + 1,
          total,
          currentPackage: pkg.packageName,
          succeeded,
          failed,
        });

        try {
          await executeUninstall(pkg);
          succeeded += 1;
          setSelectedPackages((prev) => {
            if (!prev.has(pkg.packageName)) return prev;
            const next = new Set(prev);
            next.delete(pkg.packageName);
            return next;
          });
        } catch (err) {
          failed += 1;
          const msg = err instanceof Error ? err.message : "Erro desconhecido";
          errors.push(`${pkg.packageName}: ${msg}`);
        }
      }

      if (mode === "webusb") {
        await loadWebUsbPackages();
      } else {
        await fetchLocalPackages(selectedLocalSerial);
      }

      if (failed === 0) {
        setStatusMessage({
          type: "ok",
          text: `Fila concluída: ${succeeded} app(s) removido(s) com sucesso.`,
        });
      } else {
        const firstErrors = errors.slice(0, 2).join(" | ");
        setStatusMessage({
          type: "error",
          text: `Fila concluída: ${succeeded} removido(s), ${failed} com falha (${firstErrors}${errors.length > 2 ? "..." : ""}).`,
        });
      }
    } finally {
      setBusyPackage(null);
      setBatchProgress(null);
    }
  }

  async function handleRestore(pkg: AndroidPackage) {
    if (!isConnected) return;
    setBusyPackage(pkg.packageName);
    setStatusMessage(null);
    try {
      if (mode === "webusb") {
        const session = webSessionRef.current;
        if (!session) throw new Error("Dispositivo WebUSB desconectado.");
        await restoreWebUsbPackage(session.adb, pkg.packageName);
        setStatusMessage({ type: "ok", text: `Restaurado: ${pkg.packageName}` });
        await loadWebUsbPackages();
      } else {
        const res = await fetch("/api/packages/restore", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ serial: selectedLocalSerial, packageName: pkg.packageName }),
        });
        const data = (await res.json()) as { ok?: boolean; result?: string; error?: string };
        if (!res.ok) throw new Error(data.error || "Falha ao restaurar pacote.");
        setStatusMessage({ type: "ok", text: `Restaurado: ${pkg.packageName}` });
        await fetchLocalPackages(selectedLocalSerial);
      }
    } catch (err) {
      setStatusMessage({
        type: "error",
        text: err instanceof Error ? err.message : "Erro ao restaurar pacote.",
      });
    } finally {
      setBusyPackage(null);
    }
  }

  const removableTabs: Array<{ id: RemovableTab; label: string; count: number }> = [
    { id: "all", label: "Todos", count: counts.removable },
    { id: "user", label: "Usuário", count: counts.user },
    { id: "safe", label: "Seguros (Bloatware)", count: counts.safe },
    { id: "caution", label: "Sistema (Cuidado)", count: counts.caution },
    { id: "removed", label: "Removidos", count: counts.removed },
  ];

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <header className="mb-6 flex flex-col gap-4 border-b border-zinc-800 pb-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-white">
              ADB App Manager &amp; Debloater
            </h1>
            <p className="mt-1 text-sm text-zinc-400">
              Instale APKs, remova apps à esquerda e gerencie apps críticos do sistema à direita com
              aviso de confirmação — direto pelo navegador via WebUSB.
            </p>
          </div>

          {IS_DEV && (
            <div className="inline-flex rounded-lg border border-zinc-800 bg-zinc-900 p-1">
              <button
                type="button"
                onClick={() => setMode("webusb")}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
                  mode === "webusb"
                    ? "bg-sky-600 text-white"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                WebUSB (Navegador)
              </button>
              <button
                type="button"
                onClick={() => setMode("local")}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
                  mode === "local"
                    ? "bg-sky-600 text-white"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                ADB Local (Dev)
              </button>
            </div>
          )}
        </header>

        {/* Painel de Conexão */}
        <section className="mb-6 rounded-xl border border-zinc-800 bg-zinc-900/60 p-4">
          {mode === "webusb" ? (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-1 flex-col gap-1">
                <span className="text-xs font-medium uppercase text-zinc-400">
                  Conexão direta via WebUSB (sem instalar ADB)
                </span>
                {!webUsbAvailable ? (
                  <p className="text-sm text-amber-300">
                    WebUSB indisponível neste navegador. Use Google Chrome, Edge ou Brave em
                    HTTPS/localhost.
                  </p>
                ) : webDeviceInfo ? (
                  <p className="text-sm text-emerald-300">
                    Conectado:{" "}
                    <strong className="text-white">
                      {webDeviceInfo.model
                        ? `${webDeviceInfo.model} (${webDeviceInfo.serial})`
                        : webDeviceInfo.serial}
                    </strong>
                  </p>
                ) : (
                  <p className="text-sm text-zinc-400">
                    Pluge o celular no USB com{" "}
                    <strong className="text-zinc-200">Depuração USB</strong> ativa e clique em{" "}
                    <strong className="text-zinc-200">Conectar via USB</strong>. Se o ADB local
                    estiver aberto no PC, rode <code className="text-zinc-200">adb kill-server</code>{" "}
                    antes.
                  </p>
                )}
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-2">
                {webDeviceInfo ? (
                  <>
                    <button
                      type="button"
                      onClick={() => void loadWebUsbPackages()}
                      disabled={loadingPackages}
                      className="rounded-lg bg-sky-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-sky-500 disabled:opacity-50"
                    >
                      {loadingPackages ? "Carregando..." : "Recarregar apps"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDisconnectWebUsb()}
                      className="rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-2 text-sm font-medium text-zinc-200 transition hover:bg-zinc-800"
                    >
                      Desconectar
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleConnectWebUsb()}
                    disabled={!webUsbAvailable || connectingWebUsb}
                    className="rounded-lg bg-sky-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-sky-500 disabled:opacity-50"
                  >
                    {connectingWebUsb ? "Aguardando autorização no celular..." : "Conectar via USB"}
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-1 flex-col gap-1">
                <label
                  htmlFor="device-select"
                  className="text-xs font-medium uppercase text-zinc-400"
                >
                  Dispositivo conectado via ADB local (USB ou Tailscale/Wi-Fi)
                </label>
                {localDevices.length === 0 ? (
                  <p className="text-sm text-zinc-400">
                    Nenhum celular detectado no servidor local. Este modo funciona rodando{" "}
                    <code className="text-zinc-200">npm run dev</code> na sua máquina com ADB
                    instalado.
                  </p>
                ) : (
                  <select
                    id="device-select"
                    value={selectedLocalSerial}
                    onChange={(e) => setSelectedLocalSerial(e.target.value)}
                    className="mt-1 max-w-md rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-sky-500 focus:outline-none"
                  >
                    {localDevices.map((d) => (
                      <option
                        key={d.serial}
                        value={d.state === "device" ? d.serial : ""}
                        disabled={d.state !== "device"}
                      >
                        {d.model ? `${d.model} (${d.serial})` : d.serial} — [{d.state}]
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => void fetchLocalDevices()}
                  disabled={loadingLocalDevices}
                  className="rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-2 text-sm font-medium text-zinc-100 transition hover:bg-zinc-800 disabled:opacity-50"
                >
                  {loadingLocalDevices ? "Verificando..." : "Atualizar dispositivos"}
                </button>
                {selectedLocalSerial && (
                  <button
                    type="button"
                    onClick={() => void fetchLocalPackages(selectedLocalSerial)}
                    disabled={loadingPackages}
                    className="rounded-lg bg-sky-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-sky-500 disabled:opacity-50"
                  >
                    {loadingPackages ? "Carregando..." : "Recarregar apps"}
                  </button>
                )}
              </div>
            </div>
          )}

          {mode === "local" && localDevices.some((d) => d.state === "unauthorized") && (
            <p className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
              Dispositivo não autorizado: confirme o pop-up &ldquo;Permitir depuração USB&rdquo; na
              tela do celular e clique em Atualizar dispositivos.
            </p>
          )}
        </section>

        {/* Área de Instalação de APK (Drag & Drop ou Clique) */}
        <section className="mb-6">
          <input
            ref={fileInputRef}
            type="file"
            accept=".apk,application/vnd.android.package-archive"
            onChange={onFileInputChange}
            className="hidden"
          />
          <div
            role="button"
            tabIndex={0}
            onClick={() => {
              if (!installingApk && isConnected) {
                fileInputRef.current?.click();
              }
            }}
            onKeyDown={(e) => {
              if ((e.key === "Enter" || e.key === " ") && !installingApk && isConnected) {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            onDrop={onDropApk}
            onDragOver={onDragOverApk}
            onDragLeave={onDragLeaveApk}
            className={`rounded-xl border-2 border-dashed p-5 text-center transition ${
              !isConnected
                ? "cursor-not-allowed border-zinc-800 bg-zinc-900/30 opacity-60"
                : installingApk
                  ? "cursor-wait border-sky-500/50 bg-sky-950/20"
                  : isDraggingApk
                    ? "cursor-copy border-sky-400 bg-sky-500/15"
                    : "cursor-pointer border-zinc-700 bg-zinc-900/40 hover:border-sky-500/60 hover:bg-zinc-900/80"
            }`}
          >
            {installingApk ? (
              <div className="mx-auto max-w-md">
                <p className="text-sm font-medium text-sky-200">
                  {installingApk.stage} ({installingApk.percent}%)
                </p>
                <p className="mt-0.5 text-xs text-zinc-400">
                  {installingApk.fileName} — {formatBytes(installingApk.size)}
                </p>
                <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-zinc-800">
                  <div
                    className="h-full rounded-full bg-sky-500 transition-all duration-200"
                    style={{ width: `${installingApk.percent}%` }}
                  />
                </div>
              </div>
            ) : (
              <div>
                <p className="text-sm font-medium text-zinc-100">
                  Instalar aplicativo (.apk)
                </p>
                <p className="mt-1 text-xs text-zinc-400">
                  {isConnected
                    ? "Arraste e solte um arquivo .apk aqui ou clique para escolher nas suas pastas — a instalação inicia automaticamente."
                    : "Conecte o celular acima para habilitar a instalação de arquivos .apk."}
                </p>
              </div>
            )}
          </div>
        </section>

        {/* Feedback */}
        {statusMessage && (
          <div
            className={`mb-6 rounded-xl border px-4 py-3 text-sm ${
              statusMessage.type === "ok"
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
                : "border-rose-500/30 bg-rose-500/10 text-rose-200"
            }`}
          >
            {statusMessage.text}
          </div>
        )}

        {/* Resumo */}
        <section className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <StatCard title="Removíveis" value={counts.removable} accent="text-white" />
          <StatCard title="Usuário" value={counts.user} accent="text-sky-400" />
          <StatCard title="Seguros" value={counts.safe} accent="text-emerald-400" />
          <StatCard title="Cuidado" value={counts.caution} accent="text-amber-400" />
          <StatCard title="Protegidos" value={counts.blocked} accent="text-rose-400" />
          <StatCard title="Removidos" value={counts.removed} accent="text-zinc-400" />
        </section>

        {/* Barra de Remoção em Fila (Seleção Múltipla) */}
        {(selectedPackageList.length > 0 || batchProgress) && (
          <section className="sticky top-3 z-20 mb-6 rounded-xl border border-rose-500/40 bg-zinc-900/95 p-4 shadow-lg backdrop-blur">
            {batchProgress ? (
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="font-medium text-rose-200">
                    Removendo em fila ({batchProgress.current}/{batchProgress.total}):{" "}
                    <code className="text-white">{batchProgress.currentPackage}</code>
                  </span>
                  <span className="text-xs text-zinc-400">
                    ✓ {batchProgress.succeeded} removido(s)
                    {batchProgress.failed > 0 ? ` • ✕ ${batchProgress.failed} falha(s)` : ""}
                  </span>
                </div>
                <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-zinc-800">
                  <div
                    className="h-full rounded-full bg-rose-500 transition-all duration-200"
                    style={{
                      width: `${Math.round((batchProgress.current / batchProgress.total) * 100)}%`,
                    }}
                  />
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-semibold text-white">
                    {selectedPackageList.length}{" "}
                    {selectedPackageList.length === 1 ? "app selecionado" : "apps selecionados"}
                  </span>
                  {selectedPackageList.some((p) => p.safety === "blocked") && (
                    <span className="rounded-full border border-rose-500/40 bg-rose-500/15 px-2.5 py-0.5 text-xs font-medium text-rose-200">
                      ⚠️ Inclui apps críticos do sistema
                    </span>
                  )}
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedPackages(new Set())}
                    className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:bg-zinc-800"
                  >
                    Limpar seleção
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleBatchUninstall()}
                    className="rounded-lg bg-rose-600 px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-rose-500"
                  >
                    Remover em fila ({selectedPackageList.length})
                  </button>
                </div>
              </div>
            )}
          </section>
        )}

        {/* Layout lado a lado: Esquerda = Removíveis | Direita = Apps do Sistema */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Coluna Esquerda: Apps Normais / Removíveis */}
          <section className="flex flex-col overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900/40 lg:col-span-7">
            <div className="border-b border-zinc-800 bg-zinc-900/80 p-4">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-white">
                  Apps Removíveis ({counts.removable})
                </h2>
                {tab !== "removed" && removablePackages.length > 0 ? (
                  <button
                    type="button"
                    disabled={isQueueRunning}
                    onClick={() => toggleSelectAllVisible(removablePackages)}
                    className="rounded-md border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-xs font-medium text-zinc-300 transition hover:bg-zinc-800 disabled:opacity-50"
                  >
                    {removablePackages.every((p) => selectedPackages.has(p.packageName))
                      ? "Desmarcar visíveis"
                      : "Selecionar visíveis"}
                  </button>
                ) : (
                  <span className="text-xs text-zinc-400">Pode desinstalar ou restaurar</span>
                )}
              </div>

              <div className="mb-3 flex flex-wrap gap-1.5">
                {removableTabs.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTab(t.id)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                      tab === t.id
                        ? "bg-zinc-100 text-zinc-950"
                        : "border border-zinc-800 bg-zinc-950/60 text-zinc-300 hover:bg-zinc-800"
                    }`}
                  >
                    {t.label} ({t.count})
                  </button>
                ))}
              </div>

              <input
                type="search"
                value={searchRemovable}
                onChange={(e) => setSearchRemovable(e.target.value)}
                placeholder="Buscar app removível (ex: tiktok, youtube, bixby)..."
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div className="max-h-[70vh] divide-y divide-zinc-800/80 overflow-y-auto">
              {loadingPackages ? (
                <div className="p-10 text-center text-sm text-zinc-400">
                  Lendo pacotes do dispositivo...
                </div>
              ) : !isConnected ? (
                <div className="p-10 text-center text-sm text-zinc-500">
                  Conecte um aparelho autorizado para visualizar os aplicativos.
                </div>
              ) : removablePackages.length === 0 ? (
                <div className="p-10 text-center text-sm text-zinc-500">
                  Nenhum aplicativo encontrado nessa categoria.
                </div>
              ) : (
                removablePackages.map((pkg) => {
                  const isBusy = busyPackage === pkg.packageName;
                  const isSelected = selectedPackages.has(pkg.packageName);
                  return (
                    <div
                      key={pkg.packageName}
                      className={`flex items-center justify-between gap-3 px-4 py-3 transition hover:bg-zinc-900/80 ${
                        isSelected ? "bg-sky-500/10" : ""
                      }`}
                    >
                      {pkg.isInstalled && (
                        <input
                          type="checkbox"
                          checked={isSelected}
                          disabled={isQueueRunning || isBusy}
                          onChange={() => togglePackageSelection(pkg.packageName)}
                          aria-label={`Selecionar ${pkg.packageName}`}
                          className="h-4 w-4 shrink-0 cursor-pointer rounded border-zinc-600 bg-zinc-950 accent-sky-500 disabled:cursor-not-allowed disabled:opacity-50"
                        />
                      )}

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <code className="truncate text-sm font-semibold text-zinc-100">
                            {pkg.packageName}
                          </code>
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${BADGE_STYLE[pkg.safety]}`}
                          >
                            {pkg.label}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-zinc-400">{pkg.reason}</p>
                      </div>

                      <div className="shrink-0">
                        {!pkg.isInstalled ? (
                          <button
                            type="button"
                            disabled={isBusy || isQueueRunning}
                            onClick={() => void handleRestore(pkg)}
                            className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-200 transition hover:bg-emerald-500/25 disabled:opacity-50"
                          >
                            {isBusy ? "Restaurando..." : "Restaurar"}
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy || isQueueRunning}
                            onClick={() => void handleUninstall(pkg)}
                            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition disabled:opacity-50 ${
                              pkg.safety === "caution"
                                ? "border border-amber-500/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25"
                                : "border border-rose-500/40 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25"
                            }`}
                          >
                            {isBusy ? "Removendo..." : "Remover"}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          {/* Coluna Direita: Apps Críticos do Sistema */}
          <section className="flex flex-col overflow-hidden rounded-xl border border-rose-900/40 bg-zinc-900/40 lg:col-span-5">
            <div className="border-b border-rose-900/40 bg-rose-950/20 p-4">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-rose-200">
                  ⚠️ Apps do Sistema ({counts.blocked})
                </h2>
                {blockedPackages.length > 0 ? (
                  <button
                    type="button"
                    disabled={isQueueRunning}
                    onClick={() => toggleSelectAllVisible(blockedPackages)}
                    className="rounded-md border border-rose-900/60 bg-zinc-950 px-2.5 py-1 text-xs font-medium text-rose-200 transition hover:bg-rose-950/60 disabled:opacity-50"
                  >
                    {blockedPackages.every((p) => selectedPackages.has(p.packageName))
                      ? "Desmarcar visíveis"
                      : "Selecionar visíveis"}
                  </button>
                ) : (
                  <span className="text-xs text-rose-300/70">Remoção com aviso de confirmação</span>
                )}
              </div>

              <input
                type="search"
                value={searchBlocked}
                onChange={(e) => setSearchBlocked(e.target.value)}
                placeholder="Buscar app do sistema (ex: gms, settings, knox)..."
                className="w-full rounded-lg border border-rose-900/40 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:border-rose-500 focus:outline-none"
              />
            </div>

            <div className="max-h-[70vh] divide-y divide-zinc-800/70 overflow-y-auto">
              {loadingPackages ? (
                <div className="p-10 text-center text-sm text-zinc-400">Carregando...</div>
              ) : !isConnected ? (
                <div className="p-10 text-center text-sm text-zinc-500">
                  Apps críticos do sistema aparecerão aqui.
                </div>
              ) : blockedPackages.length === 0 ? (
                <div className="p-10 text-center text-sm text-zinc-500">
                  Nenhum app do sistema encontrado na busca.
                </div>
              ) : (
                blockedPackages.map((pkg) => {
                  const isBusy = busyPackage === pkg.packageName;
                  const isSelected = selectedPackages.has(pkg.packageName);
                  return (
                    <div
                      key={pkg.packageName}
                      className={`flex items-center justify-between gap-3 px-4 py-3 transition hover:bg-zinc-900/80 ${
                        isSelected ? "bg-rose-500/10" : ""
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={isSelected}
                        disabled={isQueueRunning || isBusy}
                        onChange={() => togglePackageSelection(pkg.packageName)}
                        aria-label={`Selecionar ${pkg.packageName}`}
                        className="h-4 w-4 shrink-0 cursor-pointer rounded border-rose-700 bg-zinc-950 accent-rose-500 disabled:cursor-not-allowed disabled:opacity-50"
                      />
                      <div className="min-w-0 flex-1">
                        <code className="block truncate text-xs font-semibold text-zinc-200">
                          {pkg.packageName}
                        </code>
                        <p className="mt-0.5 text-xs text-zinc-400">{pkg.reason}</p>
                      </div>
                      <button
                        type="button"
                        disabled={isBusy || isQueueRunning}
                        title={`App do sistema: ${pkg.reason}`}
                        onClick={() => void handleUninstall(pkg)}
                        className="shrink-0 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 text-xs font-medium text-rose-200 transition hover:bg-rose-500/25 disabled:opacity-50"
                      >
                        {isBusy ? "Removendo..." : "Remover"}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

function StatCard({ title, value, accent }: { title: string; value: number; accent: string }) {
  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 px-4 py-3">
      <div className="text-xs text-zinc-400">{title}</div>
      <div className={`mt-1 text-xl font-bold ${accent}`}>{value}</div>
    </div>
  );
}
