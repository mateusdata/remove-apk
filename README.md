# remove-apk

Interface web em Next.js para listar, remover (`pm uninstall --user 0`) e restaurar (`cmd package install-existing`) aplicativos Android via ADB, com bloqueio automático de pacotes críticos do sistema.

## Como rodar

```bash
npm install
npm run dev
```

Abra `http://localhost:3000` com o celular conectado via USB (Depuração USB) ou via Wi-Fi / Tailscale (`adb connect`).
