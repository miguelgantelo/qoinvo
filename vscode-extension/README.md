# Qoinvo for VS Code

- **Qoinvo: Open dev server** (`Ctrl+Alt+Q`, or the status bar button) opens `qoinvo.url` in Qoinvo.
- **Qoinvo: Open URL** asks for a URL first.
- `qoinvo.openOnDebug` opens it when a debug session starts.
- A running Qoinvo reuses its window and adds a tab; otherwise it starts.

Needs the `qoinvo` command on PATH, or set `qoinvo.path` to the executable.
Only `http(s)` URLs are accepted. Package with `npx @vscode/vsce package`, install with `code --install-extension qoinvo-vscode-0.2.0.vsix`.
