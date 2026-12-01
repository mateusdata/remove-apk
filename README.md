# remove-apk

Interface web em Next.js para listar, remover (`pm uninstall --user 0`) e restaurar (`cmd package install-existing`) aplicativos Android com proteção automática para pacotes críticos do sistema.

## Modos suportados

- **WebUSB (Navegador — padrão, funciona na Vercel):** conecta direto pelo Chrome/Edge via USB sem precisar instalar ADB no PC. *(Se o ADB local estiver rodando, execute `adb kill-server` antes.)*
- **ADB Local (Servidor):** para uso local via `npm run dev` com USB ou ADB por Wi-Fi/Tailscale.

## Como rodar localmente

```bash
npm install
npm run dev
```
