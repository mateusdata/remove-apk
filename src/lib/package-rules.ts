export type PackageSafety = "blocked" | "caution" | "safe" | "user";

export interface PackageRuleResult {
  safety: PackageSafety;
  canUninstall: boolean;
  label: string;
  reason: string;
}

const BLOCKED_EXACT: Record<string, string> = {
  android: "Núcleo do sistema Android",
  "com.android.systemui": "Interface do sistema (barra de status, bloqueio, navegação)",
  "com.android.settings": "Aplicativo Configurações do Android",
  "com.android.phone": "Serviço de telefonia e rede móvel",
  "com.android.server.telecom": "Gerenciador de chamadas telefônicas",
  "com.android.incallui": "Tela de chamada em andamento",
  "com.android.dialer": "Discador do sistema",
  "com.android.packageinstaller": "Instalador de pacotes do Android",
  "com.android.permissioncontroller": "Controlador de permissões do sistema",
  "com.android.keychain": "Armazenamento de certificados e credenciais",
  "com.android.inputdevices": "Driver de dispositivos de entrada",
  "com.android.shell": "Serviço Shell / ADB do sistema",
  "com.android.externalstorage": "Gerenciador de armazenamento externo",
  "com.android.documentsui": "Seletor de arquivos do sistema",
  "com.android.bluetooth": "Serviço de Bluetooth",
  "com.android.nfc": "Serviço de NFC",
  "com.android.se": "Secure Element (segurança/pagamentos)",
  "com.android.networkstack": "Pilha de rede e Wi-Fi do Android",
  "com.android.webview": "Android System WebView",
  "com.android.vending": "Google Play Store",
  "com.android.localtransport": "Transporte de backup do sistema",
  "com.android.certinstaller": "Instalador de certificados",
  "com.android.vpndialogs": "Diálogos de VPN do sistema",
  "com.android.mms.service": "Serviço de SMS/MMS",
  "com.android.intentresolver": "Seletor de compartilhamento/abertura de apps do Android",
  "com.android.credentialmanager": "Gerenciador de senhas e passkeys do sistema",
  "com.android.location.fused": "Serviço de localização (GPS/Wi-Fi)",
  "com.android.carrierconfig": "Configurações da operadora (rede/dados móveis)",
  "com.android.wifi.resources": "Recursos do serviço de Wi-Fi",
  "com.android.wifi.dialog": "Diálogos de conexão Wi-Fi",
  "com.android.mtp": "Conexão USB MTP (transferência de arquivos)",

  // Google Core
  "com.google.android.gms": "Google Play Services (essencial para apps e conta Google)",
  "com.google.android.gsf": "Google Services Framework",
  "com.google.android.ext.services": "Serviços de extensão do Android",
  "com.google.android.ext.shared": "Bibliotecas compartilhadas do Android",
  "com.google.android.webview": "Android System WebView (Google)",
  "com.google.android.permissioncontroller": "Controlador de permissões (Google)",
  "com.google.android.packageinstaller": "Instalador de pacotes (Google)",
  "com.google.android.networkstack": "Pilha de rede (Google)",
  "com.google.android.networkstack.tethering": "Roteador Wi-Fi / Tethering",
  "com.google.android.documentsui": "Seletor de arquivos (Google)",
  "com.google.android.providers.media.module": "Provedor de mídia (fotos, vídeos, áudio)",
  "com.google.android.connectivity.resources": "Recursos de conectividade de rede",
  "com.google.android.captiveportallogin": "Login de redes Wi-Fi públicas",
  "com.google.android.configupdater": "Atualizador de configurações de segurança",
  "com.google.android.onetimeinitializer": "Inicializador do sistema Google",
  "com.google.android.setupwizard": "Assistente de configuração inicial",
  "com.google.android.inputmethod.latin": "Teclado Gboard (evita ficar sem teclado)",
  "com.google.android.dialer": "Telefone do Google",
  "com.google.android.cellbroadcastreceiver": "Alertas de emergência",

  // Samsung Core
  "com.sec.android.app.launcher": "One UI Home (launcher padrão Samsung)",
  "com.samsung.android.honeyboard": "Teclado Samsung (evita ficar sem teclado)",
  "com.samsung.android.incallui": "Interface de chamadas Samsung",
  "com.samsung.android.dialer": "Telefone Samsung",
  "com.samsung.android.app.telephonyui": "Interface de telefonia Samsung",
  "com.samsung.android.networkstack": "Pilha de rede Samsung",
  "com.samsung.android.mtp": "Conexão USB MTP Samsung",
  "com.sec.usbsettings": "Configurações USB Samsung",
  "com.sec.android.app.SecSetupWizard": "Assistente de configuração Samsung",
  "com.sec.imsservice": "Serviço IMS (VoLTE / chamadas Wi-Fi)",
  "com.sec.phone": "Serviço de telefone Samsung",
  "com.sec.android.emergencylauncher": "Modo de emergência Samsung",
  "com.sec.android.sdhms": "Gerenciador térmico e de energia Samsung",
  "com.samsung.android.authfw": "Framework de autenticação biométrica Samsung",
  "com.samsung.android.biometrics.app.setting": "Configurações de biometria Samsung",
  "com.samsung.android.server.wifi.mobilewips": "Proteção de rede Wi-Fi Samsung",
  "com.samsung.android.MtpApplication": "Conexão USB MTP Samsung",
  "com.sec.android.app.myfiles": "Meus Arquivos Samsung",

  // Xiaomi / Motorola Core
  "com.miui.home": "Launcher MIUI / HyperOS",
  "com.miui.securitycenter": "Central de Segurança MIUI (remover causa bootloop)",
  "com.xiaomi.finddevice": "Encontrar Dispositivo Xiaomi (remover causa bootloop)",
  "com.motorola.launcher3": "Launcher padrão Motorola",
};

const BLOCKED_PREFIXES: Array<{ prefix: string; reason: string }> = [
  { prefix: "com.android.providers.", reason: "Provedor de dados essencial do Android" },
  { prefix: "com.android.internal.", reason: "Componente interno do sistema Android" },
  { prefix: "com.android.overlay.", reason: "Overlay de recursos do sistema" },
  { prefix: "com.google.android.overlay.", reason: "Overlay de recursos do sistema Google" },
  { prefix: "com.samsung.android.overlay.", reason: "Overlay de recursos One UI" },
  { prefix: "android.auto_generated_rro_", reason: "Overlay gerado pelo sistema" },
  { prefix: "com.google.android.modulemetadata", reason: "Metadados de módulos Mainline" },
  { prefix: "com.google.android.cellbroadcast", reason: "Serviço de alertas de emergência" },
  { prefix: "com.samsung.android.knox.", reason: "Componente de segurança Samsung Knox" },
  { prefix: "com.samsung.android.biometrics.", reason: "Serviço de biometria Samsung" },
  { prefix: "com.samsung.android.providers.", reason: "Provedor de dados do sistema Samsung" },
  { prefix: "com.samsung.android.wifi.", reason: "Recursos de Wi-Fi do sistema Samsung" },
  { prefix: "com.samsung.internal.systemui.", reason: "Componente da barra de navegação One UI" },
  { prefix: "com.qualcomm.", reason: "Serviço de hardware Qualcomm" },
  { prefix: "com.qti.", reason: "Serviço de hardware Qualcomm (QTI)" },
  { prefix: "com.mediatek.", reason: "Serviço de hardware MediaTek" },
  { prefix: "vendor.", reason: "Componente de hardware do fabricante" },
];

const BLOCKED_SUFFIXES: Array<{ suffix: string; reason: string }> = [
  { suffix: "_rro", reason: "Overlay de recursos (RRO) do sistema" },
  { suffix: ".overlay", reason: "Overlay de configuração do sistema" },
];

const SAFE_BLOATWARE_EXACT: Record<string, string> = {
  // Meta / Redes sociais pré-instaladas
  "com.facebook.katana": "Facebook (pré-instalado)",
  "com.facebook.system": "Facebook App Installer (stub pré-instalado)",
  "com.facebook.appmanager": "Facebook App Manager (stub pré-instalado)",
  "com.facebook.services": "Facebook Services (stub pré-instalado)",
  "com.instagram.android": "Instagram",
  "com.zhiliaoapp.musically": "TikTok",
  "com.ss.android.ugc.trill": "TikTok",

  // Streaming / Parceiros
  "com.netflix.mediaclient": "Netflix",
  "com.netflix.partner.activation": "Ativação de parceiro Netflix",
  "com.spotify.music": "Spotify",
  "com.linkedin.android": "LinkedIn",
  "com.booking": "Booking.com",
  "com.amazon.mShop.android.shopping": "Amazon Shopping",
  "com.amazon.appmanager": "Amazon App Manager",

  // Microsoft pré-instalados
  "com.microsoft.skydrive": "Microsoft OneDrive",
  "com.microsoft.office.officehubrow": "Microsoft 365 (Office)",
  "com.microsoft.office.outlook": "Microsoft Outlook",
  "com.microsoft.appmanager": "Link para Windows / Microsoft App Manager",

  // Samsung opcionais / Bloatware
  "com.samsung.android.bixby.agent": "Assistente Bixby",
  "com.samsung.android.bixby.wakeup": "Ativação por voz Bixby",
  "com.samsung.android.bixbyvision.framework": "Bixby Vision",
  "com.samsung.android.app.spage": "Samsung Free / Samsung News",
  "com.samsung.android.app.tips": "Dicas Samsung",
  "com.samsung.android.arzone": "AR Zone",
  "com.samsung.android.aremoji": "AR Emoji",
  "com.samsung.android.livestickers": "DECO PIC / Stickers",
  "com.samsung.android.game.gamehome": "Samsung Gaming Hub",
  "com.samsung.android.game.gametools": "Game Booster / Game Tools",
  "com.samsung.android.game.gos": "Game Optimizing Service",
  "com.samsung.android.kidsinstaller": "Samsung Kids",
  "com.samsung.android.tvplus": "Samsung TV Plus",
  "com.samsung.android.scloud": "Samsung Cloud",
  "com.samsung.android.voc": "Samsung Members",
  "com.sec.android.app.sbrowser": "Navegador Samsung Internet",
  "com.samsung.android.app.watchmanagerstub": "Galaxy Wearable (stub)",
  "com.samsung.android.globalpostinstall": "Instalador pós-configuração Samsung",

  // Google opcionais
  "com.google.android.youtube": "YouTube",
  "com.google.android.apps.youtube.music": "YouTube Music",
  "com.google.android.videos": "Google TV / Filmes",
  "com.google.android.apps.docs": "Google Drive",
  "com.google.android.apps.tachyon": "Google Meet",
  "com.google.android.apps.magazines": "Google Notícias",
  "com.google.android.apps.subscriptions.red": "Google One",
  "com.google.android.apps.googleassistant": "Google Assistente",
  "com.google.android.apps.books": "Google Play Livros",
  "com.google.android.play.games": "Google Play Games",
  "com.android.chrome": "Google Chrome",

  // Xiaomi / Motorola bloatware
  "com.miui.analytics": "Telemetria MIUI Analytics",
  "com.miui.msa.global": "Anúncios do sistema MIUI (MSA)",
  "com.miui.daemon": "MIUI Daemon (telemetria)",
  "com.xiaomi.mipicks": "GetApps (loja Xiaomi)",
  "com.motorola.genie": "Ajuda do dispositivo Motorola",
  "com.motorola.demo": "Modo demonstração Motorola",
  "com.motorola.brapps": "Apps promocionais Motorola",
};

const SAFE_BLOATWARE_PREFIXES: Array<{ prefix: string; reason: string }> = [
  { prefix: "com.aura.oobe.", reason: "Instalador promocional de apps (IronSource/Aura)" },
  { prefix: "com.ironsrc.aura.", reason: "Instalador promocional de apps (IronSource/Aura)" },
  { prefix: "com.dti.", reason: "Instalador promocional de operadora (Digital Turbine)" },
  { prefix: "com.samsung.android.bixby.", reason: "Componente do assistente Bixby" },
  { prefix: "com.samsung.android.aremoji", reason: "Recurso AR Emoji Samsung" },
];

export function classifyPackage(packageName: string, isSystem: boolean): PackageRuleResult {
  if (BLOCKED_EXACT[packageName]) {
    return {
      safety: "blocked",
      canUninstall: false,
      label: "Bloqueado (Sistema)",
      reason: BLOCKED_EXACT[packageName],
    };
  }

  for (const rule of BLOCKED_PREFIXES) {
    if (packageName.startsWith(rule.prefix)) {
      return {
        safety: "blocked",
        canUninstall: false,
        label: "Bloqueado (Sistema)",
        reason: rule.reason,
      };
    }
  }

  for (const rule of BLOCKED_SUFFIXES) {
    if (packageName.endsWith(rule.suffix)) {
      return {
        safety: "blocked",
        canUninstall: false,
        label: "Bloqueado (Sistema)",
        reason: rule.reason,
      };
    }
  }

  if (SAFE_BLOATWARE_EXACT[packageName]) {
    return {
      safety: "safe",
      canUninstall: true,
      label: isSystem ? "Seguro remover (Bloatware)" : "Seguro remover",
      reason: SAFE_BLOATWARE_EXACT[packageName],
    };
  }

  for (const rule of SAFE_BLOATWARE_PREFIXES) {
    if (packageName.startsWith(rule.prefix)) {
      return {
        safety: "safe",
        canUninstall: true,
        label: "Seguro remover (Bloatware)",
        reason: rule.reason,
      };
    }
  }

  if (!isSystem) {
    return {
      safety: "user",
      canUninstall: true,
      label: "App do usuário",
      reason: "Instalado pelo usuário — pode ser removido livremente",
    };
  }

  return {
    safety: "caution",
    canUninstall: true,
    label: "Sistema (Cuidado)",
    reason: "Pacote de sistema não classificado — verifique antes de remover",
  };
}
