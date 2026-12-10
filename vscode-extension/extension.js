const vscode = require('vscode')
const { spawn } = require('node:child_process')

const config = () => vscode.workspace.getConfiguration('qoinvo')

// Only http(s) URLs go to the browser; the executable is spawned without a shell.
function open(url) {
  if (!/^https?:\/\//i.test(url) || !URL.canParse(url)) return vscode.window.showErrorMessage(`Qoinvo: not an http(s) URL: ${url}`)
  const child = spawn(config().get('path'), [new URL(url).href], { detached: true, stdio: 'ignore' })
  child.on('error', (err) => vscode.window.showErrorMessage(`Qoinvo could not start (${err.message}). Set "qoinvo.path".`))
  child.unref()
}

exports.activate = (context) => {
  const bar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 0)
  bar.text = '$(globe) Qoinvo'
  bar.tooltip = 'Open dev server in Qoinvo (Ctrl+Alt+Q)'
  bar.command = 'qoinvo.openDefault'
  bar.show()
  context.subscriptions.push(
    bar,
    vscode.commands.registerCommand('qoinvo.openDefault', () => open(config().get('url'))),
    vscode.commands.registerCommand('qoinvo.open', async () => {
      const url = await vscode.window.showInputBox({ prompt: 'URL', value: config().get('url') })
      if (url) open(url)
    }),
    vscode.debug.onDidStartDebugSession(() => config().get('openOnDebug') && open(config().get('url')))
  )
}
