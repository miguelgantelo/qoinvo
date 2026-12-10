# Qoinvo for VS Code

- **Qoinvo: Open dev server** (`Ctrl+Alt+Q`, or the status bar button) opens `qoinvo.url` in Qoinvo.
- **Qoinvo: Open URL** asks for a URL first.
- `qoinvo.detectPort` (on by default): if nothing listens on the configured localhost port, opens the first common dev-server port that does (5173, 3000, 4321, 4200, 8080…). Only localhost is probed.
- `qoinvo.openOnDebug` opens it when a debug session starts.
- A running Qoinvo reuses its window and adds a tab; otherwise it starts.

Needs the `qoinvo` command on PATH, or set `qoinvo.path` to the executable.
Only `http(s)` URLs are accepted. Package with `npx @vscode/vsce package`, install with `code --install-extension qoinvo-vscode-0.2.0.vsix`.
