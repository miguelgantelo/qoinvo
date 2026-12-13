import { useState } from 'react'
import logo from '../../build/icon.svg'
import { ENGINES } from '../shared/url'
import { tr } from '../shared/i18n'

/** First run: the user picks the search engine once and it is saved. */
export function EngineSetup() {
  const [choice, setChoice] = useState<string>(ENGINES[0]!.id)
  return (
    <div role="dialog" aria-labelledby="setup-title" className="mx-auto grid h-full max-w-xl content-center gap-6 p-8">
      <img src={logo} alt="" className="size-14" draggable={false} />
      <div>
        <h1 id="setup-title" className="text-2xl font-semibold">
          {tr("Elige tu buscador")}
        </h1>
        <p className="mt-1 text-muted">
          {tr("Se usa cuando escribes texto en la barra de direcciones. Puedes cambiarlo después en Ajustes, también por uno propio como SearXNG.")}
        </p>
      </div>
      <fieldset className="grid gap-2 sm:grid-cols-2">
        <legend className="sr-only">{tr("Buscador")}</legend>
        {ENGINES.map((engine) => (
          <label
            key={engine.id}
            className="flex h-11 cursor-pointer items-center gap-3 rounded-md border border-line bg-chrome px-3 hover:border-accent has-checked:border-accent2 has-checked:ring-2 has-checked:ring-accent2/40 has-focus-visible:outline-2 has-focus-visible:outline-accent"
          >
            <input type="radio" name="engine" className="sr-only" checked={choice === engine.id} onChange={() => setChoice(engine.id)} />
            {engine.name}
          </label>
        ))}
      </fieldset>
      <button
        type="button"
        className="justify-self-start rounded-md bg-accent2 px-5 py-2 font-semibold text-[#1f2a25] hover:brightness-95"
        onClick={() => window.browser.run({ type: 'setEngine', id: choice, custom: '' })}
      >
        {tr("Continuar")}
      </button>
    </div>
  )
}
