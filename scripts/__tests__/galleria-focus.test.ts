// fase prove-rilascio (PR1, tappa 1d): IL FOCUS nella galleria — il
// riproduttore della corsa, l'elemento a fuoco nella firma, l'attesa che sia
// fermo e l'esito di uno scatto. Il difetto (intermittente nella galleria
// intera: chat-chiaro con l'anello di :focus-visible sul bottone «Mostra il
// pannello del bot») lo dava una corsa tra il setup e l'init del renderer:
// l'init rilegge ui.rightPanel DOPO il clic del setup e riapre il pannello; la
// scena lo chiude dopo l'azzero del focus, e il ripristino mette il fuoco sul
// bottone. Le regole sono PURE (scripts/lib/galleria-ferma.mjs) e si provano
// con documento, elementi, frame e orologio FINTI: niente app, niente cattura.
import { afterEach, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { riproduttoreFocus } from '../lib/galleria-ferma.mjs'

const GALLERIA = readFileSync(fileURLToPath(new URL('../galleria.mjs', import.meta.url)), 'utf8')

// ---- il documento FINTO: quel poco che il riproduttore tocca ----
const salvati = ['window', 'document', 'MutationObserver'].map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)] as const)
afterEach(() => { for (const [k, d] of salvati) { if (d) Object.defineProperty(globalThis, k, d); else delete (globalThis as Record<string, unknown>)[k] } })

const documentoFinto = ({ compositore, conPreload = true }: { compositore: () => boolean; conPreload?: boolean }) => {
  let chiamate = 0
  let osservato = 0
  let callback: (() => void) | null = null
  let disconnesso = false
  Object.defineProperty(globalThis, 'MutationObserver', {
    configurable: true, writable: true,
    value: class { constructor(cb: () => void) { callback = cb } observe() { osservato++ } disconnect() { disconnesso = true } }
  })
  Object.defineProperty(globalThis, 'document', {
    configurable: true, writable: true,
    value: { querySelector: (q: string) => (q === 'form textarea' && compositore() ? {} : null) }
  })
  Object.defineProperty(globalThis, 'window', {
    configurable: true, writable: true,
    value: conPreload ? { sandbot: { listAgents: () => { chiamate++; return { catch: () => {} } } } } : {}
  })
  return {
    // una mutazione del documento: al riproduttore arrivano solo finché osserva
    muta: () => { if (!disconnesso) callback?.() },
    stato: () => ({ chiamate, osservato, disconnesso })
  }
}

describe('il riproduttore della corsa del focus (--riproduci-focus)', () => {
  it('osserva il documento dal primo istante e non fa niente finché la chat non è montata', () => {
    const d = documentoFinto({ compositore: () => false })
    riproduttoreFocus()
    d.muta(); d.muta(); d.muta()
    expect(d.stato()).toMatchObject({ chiamate: 0, osservato: 1, disconnesso: false })
  })

  it('quando il compositore compare: quattromila letture degli agenti in volo, UNA volta sola (poi non osserva più)', () => {
    let montato = false
    const d = documentoFinto({ compositore: () => montato })
    riproduttoreFocus()
    d.muta()
    montato = true
    d.muta()
    expect(d.stato().chiamate).toBe(4000)
    d.muta(); d.muta()
    expect(d.stato()).toMatchObject({ chiamate: 4000, disconnesso: true })
  })

  it('senza il preload (window.sandbot assente) non muore: osserva e si toglie lo stesso', () => {
    const d = documentoFinto({ compositore: () => true, conPreload: false })
    expect(() => { riproduttoreFocus(); d.muta() }).not.toThrow()
    expect(d.stato()).toMatchObject({ chiamate: 0, disconnesso: true })
  })

  it('la galleria lo passa ad avviaSonda solo con --riproduci-focus, col suo sorgente (girano nella pagina, non nel modulo)', () => {
    expect(GALLERIA).toMatch(/argv\.includes\('--riproduci-focus'\)/)
    // la riga com'è: il sorgente della funzione, dietro l'interruttore
    expect(GALLERIA).toContain('RIPRODUCI_FOCUS ? [`(${riproduttoreFocus.toString()})()`]')
    // il riproduttore è una funzione del modulo, che si prova da sola: niente copia in linea nella galleria
    expect(GALLERIA.match(/riproduttoreFocus/g)).toHaveLength(2)
    // il sorgente è quello di UNA funzione che non chiama niente del modulo (entra nella pagina con toString)
    expect(riproduttoreFocus.toString()).not.toMatch(/\bimport\b|exports?\./)
  })
})
