import { useCallback, useEffect, useState } from 'react'
import { useResize } from './useResize'
import { errorText, services, type GitStatus, type Project } from '../shared/services'
import { tr } from '../shared/i18n'

const field = 'h-7 min-w-0 rounded border border-line bg-chrome px-2 select-text'
const action = 'rounded-md border border-line px-2 py-0.5 hover:bg-line disabled:opacity-40'

export function ProjectPanel({ project, onProject }: { project: Project | null; onProject: (project: Project | null) => void }) {
  const [recent, setRecent] = useState<Project[]>([])
  const [error, setError] = useState('')

  const run = (work: () => Promise<unknown>) => {
    setError('')
    void work().catch((reason) => setError(errorText(reason)))
  }

  const [width, handle] = useResize('proyecto', 384, 280, 800, 'left')
  useEffect(() => {
    if (!project) void services.projects().then(setRecent)
  }, [project])

  return (
    <div className="relative flex shrink-0" style={{ width }}>
      {handle}
    <aside aria-label={tr("Proyecto")} className="flex w-full flex-col gap-3 overflow-auto border-l border-line bg-surface p-3 text-xs">
      {error && <p role="alert">{error}</p>}
      {project ? (
        <>
          <div className="flex items-center gap-2">
            <strong className="min-w-0 flex-1 truncate" title={project.path}>{project.path.split('/').pop()}</strong>
            <button type="button" className={action} onClick={() => run(async () => { await services.closeProject(); onProject(null) })}>{tr("Cerrar proyecto")}</button>
          </div>
          <Runner project={project} onProject={onProject} run={run} />
          <Git run={run} />
        </>
      ) : (
        <>
          <button type="button" className={action} onClick={() => run(async () => onProject(await services.pickProject()))}>{tr("Abrir carpeta…")}</button>
          {recent.length > 0 && <strong>{tr("Recientes")}</strong>}
          {recent.map((p) => (
            <button key={p.path} type="button" className="truncate text-left hover:text-accent" onClick={() => run(async () => onProject(await services.openProject(p.path)))}>
              {p.path}
            </button>
          ))}
        </>
      )}
    </aside>
    </div>
  )
}

type Run = (work: () => Promise<unknown>) => void

function Runner({ project, onProject, run }: { project: Project; onProject: (p: Project) => void; run: Run }) {
  const [terminal, setTerminal] = useState({ running: false, output: '' })
  const [input, setInput] = useState('')

  useEffect(() => {
    const poll = () => void services.commandOutput().then(setTerminal)
    poll()
    const timer = setInterval(poll, 700)
    return () => clearInterval(timer)
  }, [])

  const update = (patch: Partial<Project>) => onProject({ ...project, ...patch })
  const save = () => run(() => services.saveProject(project))

  return (
    <section className="grid gap-2">
      <label className="grid gap-1">
        {tr("URL del servidor de desarrollo")}
        <div className="flex gap-1">
          <input value={project.url} placeholder={tr("localhost:5173")} onChange={(e) => update({ url: e.target.value })} onBlur={save} className={`${field} flex-1`} />
          <button type="button" className={action} disabled={!project.url} onClick={() => window.browser.run({ type: 'navigate', input: project.url })}>{tr("Abrir")}</button>
        </div>
      </label>
      <label className="grid gap-1">
        {tr("Comando")}
        <input value={project.command} placeholder={tr("npm run dev")} onChange={(e) => update({ command: e.target.value })} onBlur={save} className={`${field} font-mono`} />
      </label>
      <div className="flex gap-1">
        <button type="button" className={action} disabled={!project.command.trim()} onClick={() => run(() => services.startCommand(project.command))}>{tr("Ejecutar")}</button>
        <button type="button" className={action} disabled={!terminal.running} onClick={() => run(() => services.stopCommand())}>{tr("Detener")}</button>
        <span className="text-muted">{terminal.running ? 'en marcha' : 'parado'}</span>
      </div>
      <pre aria-label={tr("Salida del comando")} className="h-40 overflow-auto rounded border border-line bg-chrome p-2 font-mono whitespace-pre-wrap select-text">
        {terminal.output}
      </pre>
      {terminal.running && (
        <form onSubmit={(e) => { e.preventDefault(); run(() => services.sendInput(input)); setInput('') }}>
          <input aria-label={tr("Entrada del comando")} placeholder={tr("Escribe y pulsa Intro")} value={input} onChange={(e) => setInput(e.target.value)} className={`${field} w-full font-mono`} />
        </form>
      )}
    </section>
  )
}

function Git({ run }: { run: Run }) {
  const [git, setGit] = useState<GitStatus | null>(null)
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const [diff, setDiff] = useState('')
  const [message, setMessage] = useState('')

  const refresh = useCallback(() => void services.gitStatus().then(setGit), [])
  useEffect(refresh, [refresh])

  const toggle = (path: string) => setPicked((old) => new Set(old.has(path) ? [...old].filter((p) => p !== path) : [...old, path]))
  const commit = () =>
    run(async () => {
      await services.gitCommit([...picked], message)
      setPicked(new Set())
      setMessage('')
      setDiff('')
      refresh()
    })

  if (!git) return <p className="text-muted">{tr("No es un repositorio git.")}</p>
  return (
    <section aria-label={tr("Git")} className="grid gap-2">
      <div className="flex items-center gap-2">
        <strong className="flex-1">Git: {git.branch}</strong>
        <button type="button" className={action} onClick={refresh}>{tr("Actualizar")}</button>
      </div>
      {git.files.length === 0 && <p className="text-muted">{tr("Sin cambios.")}</p>}
      {git.files.map((file) => (
        <div key={file.path} className="flex items-center gap-2">
          <input type="checkbox" aria-label={tr('Incluir {file}', { file: file.path })} checked={picked.has(file.path)} onChange={() => toggle(file.path)} />
          <span className="w-5 text-accent">{file.status}</span>
          <button type="button" className="min-w-0 flex-1 truncate text-left" onClick={() => run(async () => setDiff(await services.gitDiff(file.path)))}>{file.path}</button>
        </div>
      ))}
      {diff && <pre className="max-h-48 overflow-auto rounded border border-line bg-chrome p-2 font-mono select-text">{diff}</pre>}
      <div className="flex gap-1">
        <input aria-label={tr("Mensaje del commit")} placeholder={tr("Mensaje del commit")} value={message} onChange={(e) => setMessage(e.target.value)} className={`${field} flex-1`} />
        <button type="button" className={action} disabled={!picked.size || !message.trim()} onClick={commit}>{tr("Confirmar seleccionados")}</button>
      </div>
      <details>
        <summary>{tr("Historial")}</summary>
        <pre className="overflow-auto font-mono select-text">{git.log.join('\n') || 'Sin commits'}</pre>
      </details>
    </section>
  )
}
