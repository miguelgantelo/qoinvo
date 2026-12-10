const vscode = require('vscode')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawn } = require('node:child_process')

const config = () => vscode.workspace.getConfiguration('qoinvo')
let log

// VS Code started from a launcher often lacks ~/.local/bin in PATH, so look in the usual install places first.
function executable() {
  const chosen = config().get('path')
  if (chosen) return chosen
  const home = os.homedir()
  const known =
    process.platform === 'win32'
      ? [path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Qoinvo', 'Qoinvo.exe')]
      : process.platform === 'darwin'
        ? ['/Applications/Qoinvo.app/Contents/MacOS/Qoinvo']
        : [path.join(home, '.local/bin/qoinvo'), path.join(home, '.local/share/qoinvo/qoinvo'), '/opt/Qoinvo/qoinvo', '/usr/bin/qoinvo']
  return known.find((file) => fs.existsSync(file)) ?? 'qoinvo'
}

// Only http(s) URLs go to the browser; the executable is spawned without a shell.
function open(url) {
  if (!/^https?:\/\//i.test(url) || !URL.canParse(url)) return vscode.window.showErrorMessage(`Qoinvo: not an http(s) URL: ${url}`)
  const exe = executable()
  const target = new URL(url).href
  log.appendLine(`open ${target} with ${exe}`)
  // VS Code is itself Electron and exports ELECTRON_RUN_AS_NODE=1; inherited, it makes Qoinvo start as plain Node and exit.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => key !== 'ELECTRON_RUN_AS_NODE' && !key.startsWith('VSCODE_')))
  const child = spawn(exe, [target], { detached: true, stdio: 'ignore', env })
  child.on('error', (err) => {
    log.appendLine(`failed: ${err.message}`)
    vscode.window.showErrorMessage(`Qoinvo could not start (${err.message}). Set "qoinvo.path" to the Qoinvo executable.`)
  })
  child.on('spawn', () => vscode.window.setStatusBarMessage(`Qoinvo → ${target}`, 3000))
  child.unref()
}

exports.activate = (context) => {
  log = vscode.window.createOutputChannel('Qoinvo')
  const bar = vscode.window.createStatusBarItem('qoinvo.open', vscode.StatusBarAlignment.Left, 1000)
  bar.name = 'Qoinvo'
  bar.text = '$(globe) Qoinvo'
  bar.tooltip = 'Open dev server in Qoinvo (Ctrl+Alt+Q)'
  bar.command = 'qoinvo.openDefault'
  bar.show()
  log.appendLine('Qoinvo extension active')
  context.subscriptions.push(
    log,
    bar,
    vscode.commands.registerCommand('qoinvo.openDefault', () => open(config().get('url'))),
    vscode.commands.registerCommand('qoinvo.open', async () => {
      const url = await vscode.window.showInputBox({ prompt: 'URL', value: config().get('url') })
      if (url) open(url)
    }),
    vscode.debug.onDidStartDebugSession(() => config().get('openOnDebug') && open(config().get('url')))
  )
}
