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
import { azzeraFuoco, azzeraFuocoInPagina, attendiFuocoFermo, esitoFuoco, esitoScatto, fuocoFerma, leggiFuoco, riproduttoreFocus } from '../lib/galleria-ferma.mjs'

const GALLERIA = readFileSync(fileURLToPath(new URL('../galleria.mjs', import.meta.url)), 'utf8')

// ---- il documento FINTO: quel poco che il riproduttore tocca ----
const salvati = ['window', 'document', 'MutationObserver', 'requestAnimationFrame'].map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)] as const)
afterEach(() => { for (const [k, d] of salvati) { if (d) Object.defineProperty(globalThis, k, d); else delete (globalThis as Record<string, unknown>)[k] } })

/** Un elemento che può stare a fuoco: nome, attributi, blur (che si può rendere inefficace). */
const posto = (tagName: string, attrs: Record<string, string> = {}, { rilascia = true } = {}) => {
  const el = { tagName, attributi: attrs, blurs: 0, rilascia, getAttribute: (n: string) => attrs[n] ?? null, blur() { el.blurs++; if (el.rilascia) doc.activeElement = doc.body } }
  return el
}
/** Il documento finto del focus: corpo, elementi, a fuoco, anelli rimasti. */
let doc: { body: unknown; activeElement: unknown; anelli: unknown[]; fuoco: (el: unknown) => void }
const documento = ({ anelli = [] as unknown[] } = {}) => {
  doc = {
    body: { tagName: 'BODY' },
    activeElement: null as unknown,
    anelli,
    fuoco: (el: unknown) => { doc.activeElement = el }
  }
  doc.activeElement = doc.body
  Object.defineProperty(globalThis, 'document', {
    configurable: true, writable: true,
    value: {
      get body() { return doc.body },
      get activeElement() { return doc.activeElement },
      querySelectorAll: (q: string) => (q === ':focus-visible' ? doc.anelli : [...posti]),
    }
  })
  return doc
}
const posti: unknown[] = []
/** La pagina finta valuta l'espressione come fa il motore (Runtime.evaluate: il corpo di una funzione async). */
const pagina = (): { eval: (expr: string) => Promise<unknown> } => ({ eval: (expr) => new Function(`return (async () => { ${expr} })()`)() as Promise<unknown> })
/** I frame a mano: la pagina chiede un frame, il test decide quando arriva. */
const frameAMano = () => {
  const coda: Array<() => void> = []
  Object.defineProperty(globalThis, 'requestAnimationFrame', { configurable: true, writable: true, value: (ok: () => void) => { coda.push(ok) } })
  return { unFrame: () => coda.shift()?.(), inCoda: () => coda.length }
}
const micro = () => new Promise((ok) => queueMicrotask(ok))

describe('l\'elemento a fuoco (fuocoFerma, dentro la pagina)', () => {
  it('«nessuno» senza elemento a fuoco, o col corpo', () => {
    documento()
    expect(fuocoFerma()).toBe('nessuno')
    doc.activeElement = null
    expect(fuocoFerma()).toBe('nessuno')
  })

  it('il nome dell\'elemento: tag e data-testid, o tag e aria-label', () => {
    documento()
    doc.fuoco(posto('BUTTON', { 'data-testid': 'salva' }))
    expect(fuocoFerma()).toBe('button[salva]')
    doc.fuoco(posto('BUTTON', { 'aria-label': 'Mostra il pannello del bot' }))
    expect(fuocoFerma()).toBe('button[Mostra il pannello del bot]')
    // il testid viene prima dell\'etichetta: è il nome che l\'app dà all\'elemento
    doc.fuoco(posto('A', { 'data-testid': 'leggi', 'aria-label': 'Leggi' }))
    expect(fuocoFerma()).toBe('a[leggi]')
  })

  it('due campi senza nome sono due elementi diversi: il POSTO tra quelli che possono prendere il fuoco', () => {
    const a = posto('INPUT')
    const b = posto('INPUT')
    posti.length = 0
    posti.push(posto('BUTTON'), a, b)
    documento()
    doc.fuoco(a)
    expect(fuocoFerma()).toBe('input#1')
    doc.fuoco(b)
    expect(fuocoFerma()).toBe('input#2')
    doc.fuoco(a)
    expect(fuocoFerma()).toBe('input#1')
  })

  it('leggiFuoco: la lettura nella pagina, com\'è', async () => {
    documento()
    expect(await leggiFuoco(pagina())).toBe('nessuno')
    doc.fuoco(posto('INPUT', { 'data-testid': 'campo' }))
    expect(await leggiFuoco(pagina())).toBe('input[campo]')
  })
})

describe('l\'attesa che il focus sia fermo (attendiFuocoFermo)', () => {
  it('lo stesso elemento per due frame consecutivi: fermo al primo frame, con il suo nome', async () => {
    documento()
    doc.fuoco(posto('BUTTON', { 'aria-label': 'Mostra il pannello del bot' }))
    const frame = frameAMano()
    const p = attendiFuocoFermo(pagina())
    await micro(); expect(frame.inCoda()).toBe(1)
    frame.unFrame()
    const r = await p as { ferma: boolean; firma: string; frame: number; mosse: number; entro: number }
    expect(r).toMatchObject({ ferma: true, firma: 'button[Mostra il pannello del bot]', frame: 1, mosse: 0 })
    expect(r.entro).toBeGreaterThan(0)
  })

  it('un focus che arriva: due letture diverse, poi fermo sul nuovo (è quello che l\'azzero deve trovare)', async () => {
    documento()
    const frame = frameAMano()
    const p = attendiFuocoFermo(pagina())
    await micro()
    // al primo frame il focus è arrivato
    doc.fuoco(posto('BUTTON', { 'aria-label': 'Chiudi il pannello' }))
    frame.unFrame()
    await micro()
    expect(frame.inCoda()).toBe(1)
    frame.unFrame()
    const r = await p as { ferma: boolean; firma: string; frame: number; mosse: number }
    expect(r).toMatchObject({ ferma: true, firma: 'button[Chiudi il pannello]', frame: 2, mosse: 1 })
  })

  it('che cambia sempre: al tempo massimo torna NON fermo, senza lanciare, con l\'ultimo elemento visto', async () => {
    documento()
    const frame = frameAMano()
    const p = attendiFuocoFermo(pagina(), { entro: 0 })
    await micro()
    let n = 0
    doc.fuoco(posto('BUTTON', { 'data-testid': `b${++n}` }))
    frame.unFrame()
    const r = await p as { ferma: boolean; firma: string; mosse: number }
    expect(r.ferma).toBe(false)
    expect(r.firma).toBe('button[b1]')
    expect(r.mosse).toBe(1)
  })
})

describe('l\'azzero del focus, dentro la pagina (azzeraFuocoInPagina)', () => {
  const leggi = fuocoFerma
  it('nessuno a fuoco: non chiama blur su niente e non resta nulla', () => {
    documento()
    expect(azzeraFuocoInPagina(leggi)).toEqual({ prima: null, resta: null })
  })

  it('un elemento a fuoco: lo toglie (blur) e lo dice', () => {
    documento()
    const b = posto('BUTTON', { 'aria-label': 'Mostra il pannello del bot' })
    doc.fuoco(b)
    expect(azzeraFuocoInPagina(leggi)).toEqual({ prima: 'button[Mostra il pannello del bot]', resta: null })
    expect(b.blurs).toBe(1)
    expect(doc.activeElement).toBe(doc.body)
  })

  it('un elemento che non rilascia il fuoco: resta, col nome (la scena sarà ROSSA)', () => {
    documento()
    doc.fuoco(posto('INPUT', { 'data-testid': 'campo' }, { rilascia: false }))
    const r = azzeraFuocoInPagina(leggi) as { prima: string; resta: string }
    expect(r.prima).toBe('input[campo]')
    expect(r.resta).toBe('input[campo]')
  })

  it('nessun elemento a fuoco ma un anello di :focus-visible rimasto: resta (la scena sarà ROSSA)', () => {
    documento({ anelli: [{}] })
    const r = azzeraFuocoInPagina(leggi) as { prima: null; resta: string }
    expect(r.prima).toBeNull()
    expect(r.resta).toBe('nessun elemento a fuoco · :focus-visible × 1')
  })
})

describe('l\'esito di uno scatto col focus', () => {
  it('le scene che non leggono: l\'elemento a fuoco è lo stesso prima e dopo lo scatto → vale', () => {
    expect(esitoFuoco({ prima: 'nessuno', dopo: 'nessuno', scatto: 1 })).toEqual({ esito: 'ok' })
    expect(esitoFuoco({ prima: 'button[salva]', dopo: 'button[salva]', scatto: 1 })).toEqual({ esito: 'ok' })
  })

  it('un focus arrivato durante lo scatto: si ripete, fino a TENTATIVI_SCATTO; poi ROSSA col nome dell\'elemento', () => {
    const r1 = esitoFuoco({ prima: 'nessuno', dopo: 'button[Mostra il pannello del bot]', scatto: 1 })
    expect(r1.esito).toBe('riprova')
    expect(r1.motivo).toBe('il focus è cambiato tra l\'attesa e lo scatto: nessuno → button[Mostra il pannello del bot]')
    expect(esitoFuoco({ prima: 'nessuno', dopo: 'button[x]', scatto: 2 }).esito).toBe('riprova')
    const terza = esitoFuoco({ prima: 'nessuno', dopo: 'button[x]', scatto: 3 })
    expect(terza.esito).toBe('rossa')
    expect(terza.motivo).toBe('il focus è cambiato tra l\'attesa e lo scatto: nessuno → button[x] (3 scatti di fila)')
  })

  it('le scene che leggono (esitoScatto): a geometria uguale cambia solo il focus → il motivo lo dice, ed è una ripresa per il focus', () => {
    const ferma = { ferma: true, firma: 'radice 0,0,10,10 | fuoco nessuno', frame: 1, mosse: 0, ms: 16 }
    expect(esitoScatto({ ferma, dopo: 'radice 0,0,10,10 | fuoco nessuno', scatto: 1 })).toEqual({ esito: 'ok' })
    const r = esitoScatto({ ferma, dopo: 'radice 0,0,10,10 | fuoco button[Mostra il pannello del bot]', scatto: 1 })
    expect(r).toEqual({ esito: 'riprova', motivo: 'il focus è cambiato tra l\'attesa e lo scatto: nessuno → button[Mostra il pannello del bot]', fuoco: true })
    const rossa = esitoScatto({ ferma, dopo: 'radice 0,0,10,10 | fuoco button[x]', scatto: 3 })
    expect(rossa.esito).toBe('rossa')
    expect(rossa.fuoco).toBe(true)
    expect(rossa.motivo).toContain('nessuno → button[x] (3 scatti di fila)')
  })

  it('le scene che leggono: la geometria cambiata resta «la scena si è mossa», e non è una ripresa per il focus', () => {
    const ferma = { ferma: true, firma: 'radice 0,0,10,10 | fuoco nessuno', frame: 1, mosse: 0, ms: 16 }
    const r = esitoScatto({ ferma, dopo: 'radice 0,0,11,10 | fuoco button[x]', scatto: 1 })
    expect(r.esito).toBe('riprova')
    expect(r.fuoco).toBe(false)
    expect(r.motivo).toMatch(/^la scena si è mossa tra l'attesa e lo scatto: radice 0,0,10,10 \| fuoco nessuno → radice 0,0,11,10 \| fuoco button\[x\]$/)
  })
})

describe('l\'azzero nella scena (azzeraFuoco): PRIMA il focus fermo, POI il blur e il controllo', () => {
  it('aspetta due frame con lo stesso elemento, poi lo toglie: torna com\'era e cosa resta', async () => {
    documento()
    const frame = frameAMano()
    const p = azzeraFuoco(pagina())
    await micro()
    // il focus arriva durante l\'attesa (il ripristino del pannello): l\'attesa lo vede
    const b = posto('BUTTON', { 'aria-label': 'Mostra il pannello del bot' })
    doc.fuoco(b)
    frame.unFrame()
    await micro()
    frame.unFrame()
    const r = await p as { ferma: boolean; mosse: number; prima: string; resta: null }
    expect(r).toMatchObject({ ferma: true, mosse: 1, prima: 'button[Mostra il pannello del bot]', resta: null })
    expect(r.perso).toBeUndefined()
    expect(b.blurs).toBe(1)
  })

  it('se la pagina non risponde all\'attesa, l\'azzero si fa lo stesso e lo dice (perso, con l\'errore): la corsa non si ferma', async () => {
    documento()
    doc.fuoco(posto('BUTTON', { 'data-testid': 'salva' }))
    const s = { eval: (expr: string) => (expr.includes('attendiFermaInPagina') ? Promise.reject(new Error('eccezione nel renderer: bo')) : pagina().eval(expr)) }
    const r = await azzeraFuoco(s) as { ferma: boolean; perso: boolean; errore: string; prima: string; resta: null }
    expect(r).toMatchObject({ ferma: false, perso: true, errore: 'eccezione nel renderer: bo', prima: 'button[salva]', resta: null })
    expect(doc.activeElement).toBe(doc.body)
  })
})

describe('la galleria: il focus si toglie DOPO la chiusura della scena passata e PRIMA di aprire quella nuova', () => {
  it('nella cattura: tema → closeOverlays → azzeraFuoco → … → openPage, in quest\'ordine', () => {
    const da = GALLERIA.indexOf('const cattura = async (s, page, ctx, w, tema, errori = []) => {')
    const tema = GALLERIA.indexOf('await s.tema(tema)\n  await closeOverlays(s)\n', da)
    const azzera = GALLERIA.indexOf('await azzeraFuoco(s)', tema)
    const apre = GALLERIA.indexOf('await openPage(s, page, ctx)', da)
    expect(da).toBeGreaterThanOrEqual(0)
    expect(tema).toBeGreaterThan(da)
    expect(azzera).toBeGreaterThan(tema)
    expect(apre).toBeGreaterThan(azzera)
    // e prima della chiusura non c'è nessun blur: l'ordine di prima (variante A) era quello che perdeva la corsa
    const prima = GALLERIA.slice(da, tema)
    expect(prima).not.toMatch(/\.blur\(/)
  })

  it('ogni scatta legge l\'elemento a fuoco prima e dopo lo scatto: le scene che non leggono con esitoFuoco, le altre nella firma', () => {
    expect(GALLERIA).toMatch(/esitoFuoco\(\{ prima: fuocoPrima, dopo: await leggiFuoco\(s\), scatto \}\)/)
    // la lettura del focus è l'ULTIMA cosa prima dello scatto e la PRIMA dopo
    const i = GALLERIA.indexOf('const fuocoPrima = lettura ? null : await leggiFuoco(s)\n    await s.cattura(percorso)\n')
    expect(i).toBeGreaterThan(0)
  })
})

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
