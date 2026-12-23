# Qoinvo

Desktop browser for web developers (Electron, React, TypeScript). Developed and tested on Linux.

## Install and run

Needs Node 22+.

```bash
npm install
npm run dev
```

Package an AppImage into `release/` (electron-builder downloads its AppImage tools the first time):

```bash
npm run package
```

## Checks

```bash
npm run typecheck
npm test
npm run test:e2e
```

## What is in it

| Where | What |
|---|---|
| Toolbar | Element inspector, device workspace, debug panel, project, AI assistant, DevTools, settings |
| Inspector → Edit | Live CSS changes, undo/redo, copy, export, save to a source rule after reviewing the diff |
| Project | Open a folder, run its dev command, git status/diff/history/commit |
| Debug panel | Console, network, responsive checks, accessibility (axe), performance, unused CSS, screenshots, Markdown report, debugger with source viewer and breakpoints |
| Settings | Bookmark sync through an encrypted file in a folder you choose (Syncthing, Dropbox…); the passphrase is never stored |
| AI assistant | Anthropic or any OpenAI-compatible server; you review the exact text before it is sent |

Shortcuts: Ctrl+K command palette, Ctrl+Shift+C inspector, Ctrl+Shift+J debug panel,
Ctrl+T/W/L/R, Ctrl+Tab, Ctrl+Shift+N private tab, Ctrl+U view source, Ctrl+S save page,
Alt+Left/Right, F12, Ctrl+1…9 (pick tab), Ctrl+O (open file), F5, Ctrl+Shift+R (reload without cache). Zoom: Ctrl + wheel, Ctrl +/-/0 (remembered per site). Settings: theme, search
engine, and interface colours (presets or free pickers).

Device workspace shows one device at a time (frame, island, safe areas); "Compare all" shows every
device and enables sync. "Add device" lists iPhone, Android and tablet models: sizes were typed in
by hand, and safe areas are approximations per cutout type (island, notch, hole), not per model.
The inspector keeps picking until you turn it off, so turn it off to click the page normally.

Extensions (puzzle button): import ones installed in Chrome, Chromium or Brave, or add an unpacked
folder. Electron implements only part of the extension API (content scripts and DevTools panels are
the reliable cases; toolbar popups open in a tab and may not work). No Chrome Web Store installs,
no copy of the extension's data, no automatic updates. Star button saves bookmarks.

## Safety

- Web pages get no preload and no Node access; the UI talks to the main process over a fixed list of methods.
- Files are read and written only inside the open project, never `.git`, `.env*` or key files.
- Source files change only after you approve a diff, and not if the file changed in the meantime.
- Nothing is sent to an AI provider until you press Send. The API key is encrypted with the system
  keychain, or kept in memory only if none is available.
- The project command runs with your permissions, exactly as typed.

Limitations are listed in [DEVELOPMENT_STATUS.md](DEVELOPMENT_STATUS.md).

## Search engine

Settings → Buscador: DuckDuckGo (default), Google, Bing, Brave, Ecosia, Startpage, Qwant, Yahoo, Mojeek or a custom
URL template with `%s` (for example your own SearXNG). No account or key: the engine's results page is opened.

## VS Code

`vscode-extension/` adds *Qoinvo: Open dev server* (`Ctrl+Alt+Q`, status bar button). `qoinvo http://localhost:3000`
also works from any terminal: a running Qoinvo opens a new tab instead of a second window. Only `http(s)` URLs are accepted.

## License

MIT. Free to use, also commercially.

## Installers and website

- `npm run package` builds for the OS it runs on. Linux, Windows and macOS installers are built by CI:
  push a tag such as `v0.2.0` and `.github/workflows/release.yml` attaches them to a **draft** GitHub release.
  Installers are not code-signed yet.
- The qoinvo.com website lives in its own private repo, `qoinvo-web` (plain HTML, Cloudflare Pages).
