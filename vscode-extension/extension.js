const vscode = require('vscode')
const { spawn } = require('node:child_process')
const { cleanEnv, findExecutable, isWebUrl, knownLocations, resolveDevUrl, translate } = require('./lib')

const config = () => vscode.workspace.getConfiguration('qoinvo')
let log
const tr = (text, ...args) => translate(config().get('language'), vscode.env.language, text, args)

// Only http(s) URLs go to the browser; the executable is spawned without a shell.
async function open(url, detect = false) {
  if (!isWebUrl(url)) return vscode.window.showErrorMessage(tr('Qoinvo: not an http(s) URL: {0}', url))
  const exe = findExecutable(config().get('path'), undefined, knownLocations())
  const target = detect && config().get('detectPort') ? await resolveDevUrl(url) : new URL(url).href
  log.appendLine(`open ${target} with ${exe}`)
  const child = spawn(exe, [target], { detached: true, stdio: 'ignore', env: cleanEnv() })
  child.on('error', (err) => {
    log.appendLine(`failed: ${err.message}`)
    vscode.window.showErrorMessage(tr('Qoinvo could not start ({0}). Set "qoinvo.path" to the Qoinvo executable.', err.message))
  })
  child.on('spawn', () => vscode.window.setStatusBarMessage(`Qoinvo → ${target}`, 3000))
  child.unref()
}

exports.activate = (context) => {
  log = vscode.window.createOutputChannel('Qoinvo')
  const bar = vscode.window.createStatusBarItem('qoinvo.open', vscode.StatusBarAlignment.Left, 1000)
  bar.name = 'Qoinvo'
  bar.text = '$(globe) Qoinvo'
  bar.tooltip = tr('Open dev server in Qoinvo (Ctrl+Alt+Q)')
  bar.command = 'qoinvo.openDefault'
  bar.show()
  log.appendLine('Qoinvo extension active')
  context.subscriptions.push(
    log,
    bar,
    vscode.commands.registerCommand('qoinvo.openDefault', () => open(config().get('url'), true)),
    vscode.commands.registerCommand('qoinvo.open', async () => {
      const url = await vscode.window.showInputBox({ prompt: 'URL', value: config().get('url') })
      if (url) open(url)
    }),
    vscode.debug.onDidStartDebugSession(() => config().get('openOnDebug') && open(config().get('url'), true))
  )
}
