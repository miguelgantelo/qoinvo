// Logic that does not need the VS Code API, so it can be tested on its own.
const fs = require('node:fs')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')

/** Places the installers put Qoinvo, per platform. VS Code started from a launcher often lacks them in PATH. */
function knownLocations(platform = process.platform, env = process.env, home = os.homedir()) {
  if (platform === 'win32') return [path.win32.join(env.LOCALAPPDATA || '', 'Programs', 'Qoinvo', 'Qoinvo.exe')]
  if (platform === 'darwin') return ['/Applications/Qoinvo.app/Contents/MacOS/Qoinvo', path.posix.join(home, 'Applications/Qoinvo.app/Contents/MacOS/Qoinvo')]
  return [path.posix.join(home, '.local/bin/qoinvo'), path.posix.join(home, '.local/share/qoinvo/qoinvo'), '/opt/Qoinvo/qoinvo', '/usr/bin/qoinvo']
}

function findExecutable(chosen, exists = fs.existsSync, locations = knownLocations()) {
  return chosen || locations.find((file) => exists(file)) || 'qoinvo'
}

const isWebUrl = (url) => /^https?:\/\//i.test(url) && URL.canParse(url)

/** Ports where dev servers usually listen: Vite, Next/CRA, Astro, Angular, Django/http.server, others. */
const COMMON_PORTS = [3000, 5173, 4321, 4200, 8080, 8000, 5000, 3001, 5174]

function isListening(port, host = '127.0.0.1', timeout = 300) {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host })
    const done = (result) => {
      socket.destroy()
      resolve(result)
    }
    socket.setTimeout(timeout, () => done(false))
    socket.once('connect', () => done(true))
    socket.once('error', () => done(false))
  })
}

/**
 * The configured URL when something answers there; otherwise the same URL on the first common port that is listening.
 * Only localhost is probed. Anything else is returned unchanged.
 */
async function resolveDevUrl(configured, probe = isListening, ports = COMMON_PORTS) {
  if (!isWebUrl(configured)) return configured
  const url = new URL(configured)
  if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return url.href
  const wanted = Number(url.port || (url.protocol === 'https:' ? 443 : 80))
  for (const port of [wanted, ...ports.filter((p) => p !== wanted)]) {
    if (await probe(port, url.hostname === 'localhost' ? '127.0.0.1' : url.hostname.replace(/^\[|\]$/g, ''))) {
      url.port = String(port)
      return url.href
    }
  }
  return url.href
}

/** The environment Qoinvo is started with. VS Code is Electron and exports ELECTRON_RUN_AS_NODE=1, which would make Qoinvo run as plain Node. */
const cleanEnv = (env = process.env) =>
  Object.fromEntries(Object.entries(env).filter(([key]) => key !== 'ELECTRON_RUN_AS_NODE' && !key.startsWith('VSCODE_')))

/** Message languages: a file l10n/bundle.l10n.<id>.json each; English is the source text itself. */
const aliases = { pt: 'pt-br', zh: 'zh-cn' }
function bundleFor(language, dir = path.join(__dirname, 'l10n')) {
  const id = String(language || '').toLowerCase()
  for (const candidate of [id, aliases[id.split('-')[0]] ?? '', id.split('-')[0]]) {
    const file = path.join(dir, `bundle.l10n.${candidate}.json`)
    if (candidate && fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'))
  }
  return {}
}

/** The text in the chosen language ('auto' = the editor's); {0}, {1}… take the arguments. Unknown text stays in English. */
function translate(setting, editorLanguage, text, args = [], dir) {
  const bundle = bundleFor(setting && setting !== 'auto' ? setting : editorLanguage, dir)
  return (bundle[text] ?? text).replace(/\{(\d+)\}/g, (_, i) => String(args[Number(i)] ?? ''))
}

module.exports = { translate, bundleFor, knownLocations, findExecutable, isWebUrl, isListening, resolveDevUrl, cleanEnv, COMMON_PORTS }
