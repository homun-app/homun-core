// fase cartelle-mac (tappa 7): la cattura di una scena che LEGGE non dipende
// dal tempo. Il difetto (tappa 6, nella galleria intera): card-scrivi-file-scuro
// è uscita una volta ~9 px più in basso — la card colta mentre si assestava; da
// sola la scena era sempre uguale. L'attesa di prima guardava il rettangolo del
// CORPO (fermo per costruzione: è la finestra) per due frame, e non vedeva una
// scena che si muoveva dopo. Qui la regola è PURA (scripts/lib/galleria-ferma.mjs)
// e si prova con elementi, frame e orologio FINTI: niente app, niente cattura.
// Tappa 1d (fase prove-rilascio): nella firma entra anche l'ELEMENTO A FUOCO.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { attendiFermaInPagina, esitoScatto, firmaFerma, leggiFirma } from '../lib/galleria-ferma.mjs'

// ---- gli elementi FINTI: quel poco che il lettore della firma tocca ----
type Finto = {
  rect: [number, number, number, number] | null
  children?: Finto[]
  dentro?: Finto[]
  scrollHeight?: number
  clientHeight?: number
  scrollTop?: number
  querySelectorAll: () => Finto[]
}
// ogni elemento parla come il DOM: rettangoli, figli, discendenti (anche annidati)
const elemento = (rect: Finto['rect'] = [0, 0, 10, 10], extra: Partial<Finto> = {}): Finto => {
  const el: Finto = { rect, children: [], dentro: [], scrollHeight: 10, clientHeight: 10, scrollTop: 0, querySelectorAll: () => [], ...extra }
  return Object.assign(el, {
    getClientRects: () => (el.rect ? [el.rect] : []),
    getBoundingClientRect: () => { const [left, top, width, height] = el.rect ?? [0, 0, 0, 0]; return { left, top, width, height } },
    querySelectorAll: () => (el.dentro ?? []).flatMap((d) => [d, ...d.querySelectorAll()])
  })
}
// ogni contenitore che scorre ha overflow-y auto, gli altri visible
const stili = new Map<Finto, string>()
const stile = (el: Finto, overflowY: string) => { stili.set(el, overflowY); return el }
const getComputedStyleVero = globalThis.getComputedStyle
beforeEach(() => { stili.clear(); globalThis.getComputedStyle = ((el: Finto) => ({ overflowY: stili.get(el) ?? 'visible' })) as unknown as typeof getComputedStyle })
afterEach(() => { globalThis.getComputedStyle = getComputedStyleVero; stili.clear() })

// la scena che si assesta: dentro la radice il contenitore della chat che
// scorre, con la card in fondo; accanto il CORPO, che non si muove mai
const scena = () => {
  const card = stile(elemento([100, 600, 400, 80]), 'visible')
  const chat = stile(elemento([0, 52, 720, 648], { scrollHeight: 1200, clientHeight: 648, scrollTop: 552, children: [stile(elemento([0, 60, 700, 40]), 'visible'), card], dentro: [card] }), 'auto')
  const radice = elemento([0, 52, 720, 748], { dentro: [chat] })
  const corpo = elemento([0, 0, 1280, 800])
  return { card, chat, radice, corpo }
}
const leggiCon = (radice: Finto, ancora: Finto | null = null) => firmaFerma(() => radice, ancora ? () => ancora : null)
const rettangolo = (el: Finto) => el.rect!.join(',')

// ---- l'orologio e i frame FINTI: ad ogni frame la scena fa un passo ----
const orologioFinto = () => {
  let t = 0
  return { ora: () => t, avanza: (ms: number) => { t += ms } }
}
const frameFinto = (passi: Array<() => void>, orologio: ReturnType<typeof orologioFinto>, ogni = 16) => {
  let n = 0
  return (ok: () => void) => { orologio.avanza(ogni); passi[n++]?.(); ok() }
}

describe('la firma di una scena che legge', () => {
  it('il corpo è fermo e la card si muove: per il corpo tutto fermo, per la firma della scena no', () => {
    const s = scena()
    const leggi = leggiCon(s.radice, s.card)
    const prima = leggi()
    const corpoPrima = rettangolo(s.corpo)
    // lo scroll si ri-ancora: la card scende di 9 px
    s.chat.scrollTop = 543
    s.card.rect = [100, 609, 400, 80]
    expect(rettangolo(s.corpo)).toBe(corpoPrima)
    expect(leggi()).not.toBe(prima)
  })

  it('cambia se il contenuto cresce sotto (scrollHeight) o se la card si sposta a parità di scroll', () => {
    const s = scena()
    const leggi = leggiCon(s.radice, s.card)
    const prima = leggi()
    s.chat.scrollHeight = 1209
    const dopoCrescita = leggi()
    expect(dopoCrescita).not.toBe(prima)
    s.chat.scrollHeight = 1200
    s.card.rect = [100, 609, 400, 71]
    expect(leggi()).not.toBe(prima)
    expect(leggi()).not.toBe(dopoCrescita)
  })

  it('cambia se l\'ultimo elemento del contenuto si sposta a parità di scroll e di altezza (senza ancora)', () => {
    const s = scena()
    const leggi = leggiCon(s.radice)
    const prima = leggi()
    s.card.rect = [100, 609, 400, 80]
    expect(leggi()).not.toBe(prima)
  })

  it('non cambia per ciò che non si vede: un contenitore che non scorre non entra nella firma', () => {
    const s = scena()
    const fermo = stile(elemento([0, 0, 300, 300], { scrollHeight: 300, clientHeight: 300, scrollTop: 0 }), 'auto')
    const visibile = stile(elemento([0, 0, 300, 300], { scrollHeight: 900, clientHeight: 300 }), 'visible')
    s.radice.dentro = [s.chat, fermo, visibile]
    const leggi = leggiCon(s.radice, s.card)
    const prima = leggi()
    fermo.scrollTop = 50
    visibile.scrollTop = 50
    expect(leggi()).toBe(prima)
    expect(prima.split(' | ').filter((p) => p.startsWith('scorre'))).toHaveLength(1)
  })

  it('senza radice (o con la radice senza rettangolo) la firma è null: mai «ferma»', () => {
    expect(leggiCon(elemento(null))()).toBeNull()
    expect(firmaFerma(() => null, null)()).toBeNull()
  })

  it('letture uguali a stato uguale: la firma è una stringa sola, stabile', () => {
    const s = scena()
    const leggi = leggiCon(s.radice, s.card)
    expect(leggi()).toBe(leggi())
    expect(leggi()).toMatch(/^radice 0,52,720,748 \| scorre 0,52,720,648 /)
    expect(leggi()).toContain('1200/648')
    expect(leggi()).toContain('ancora 100,600,400,80')
  })
})

// ---- tappa 1d: l'ELEMENTO A FUOCO entra nella firma che la galleria legge ----
// Il documento finto ha un CORPO (che non è mai «a fuoco») e un elemento a fuoco
const CorpoAFC = (function A() {}) as unknown as Element
type FintoConFuoco = Finto & { tagName: string; getAttribute: (n: string) => string | null; blur: () => void }
const nome = (el: Finto, tagName: string, attrs: Record<string, string> = {}) => {
  const f = el as FintoConFuoco
  f.tagName = tagName
  f.getAttribute = (n) => attrs[n] ?? null
  f.blur = () => {}
  return f
}
const documentoVero = Object.getOwnPropertyDescriptor(globalThis, 'document')
// il documento finto: il corpo, l'elemento a fuoco, e la radice della scena per `querySelector('main')`
const conDocumento = (aFuoco: Finto | null, radice: Finto | null = null) => {
  Object.defineProperty(globalThis, 'document', { configurable: true, writable: true, value: { body: CorpoAFC, activeElement: aFuoco ?? CorpoAFC, querySelector: (q: string) => (q === 'main' ? radice : null) } })
}
// la pagina finta valuta l'espressione come fa il motore (Runtime.evaluate: il corpo di una funzione async)
const pagina = (): { eval: (expr: string) => Promise<unknown> } => ({ eval: (expr) => new Function(`return (async () => { ${expr} })()`)() as Promise<unknown> })
const chat = { root: 'document.querySelector("main")', focus: 'document.querySelector("aside button[title]")' }
afterEach(() => { if (documentoVero) Object.defineProperty(globalThis, 'document', documentoVero); else delete (globalThis as Record<string, unknown>).document })

describe('la firma con l\'elemento a fuoco', () => {
  it('finisce con «fuoco nessuno» quando nessun elemento è a fuoco (o lo è il corpo)', async () => {
    conDocumento(null, scena().radice)
    expect(await leggiFirma(pagina(), chat)).toMatch(/^radice 0,52,720,748 \| scorre .* \| fuoco nessuno$/)
    conDocumento(CorpoAFC as unknown as Finto, scena().radice)
    expect(await leggiFirma(pagina(), chat)).toMatch(/ \| fuoco nessuno$/)
  })

  it('dice QUALE elemento è a fuoco: un focus arrivato cambia la firma a geometria ferma', async () => {
    const bottone = nome(elemento(), 'BUTTON', { 'aria-label': 'Mostra il pannello del bot' })
    conDocumento(null, scena().radice)
    const senza = String(await leggiFirma(pagina(), chat))
    conDocumento(bottone, scena().radice)
    const con = String(await leggiFirma(pagina(), chat))
    expect(con).toMatch(/ \| fuoco button\[Mostra il pannello del bot\]$/)
    expect(con.split(' | fuoco ')[0]).toBe(senza.split(' | fuoco ')[0])
    expect(con).not.toBe(senza)
  })

  it('senza radice la firma resta null (mai «ferma»), focus o no', async () => {
    conDocumento(nome(elemento(), 'BUTTON', { 'aria-label': 'x' }), null)
    expect(await leggiFirma(pagina(), { root: 'null' })).toBeNull()
  })
})

describe('l\'attesa su condizione: ferma per due frame consecutivi, con un tempo massimo', () => {
  it('ferma da subito: due letture uguali su due frame consecutivi, al primo frame', async () => {
    const orologio = orologioFinto()
    const r = await attendiFermaInPagina({ leggi: () => 'A', entro: 4000, ora: orologio.ora, frame: frameFinto([], orologio) })
    expect(r).toEqual({ ferma: true, firma: 'A', frame: 1, mosse: 0, ms: 16 })
  })

  it('la scena si muove a ogni frame: non si ferma finché due letture consecutive non sono uguali', async () => {
    const orologio = orologioFinto()
    let firma = 'A'
    const passi = [() => { firma = 'B' }, () => { firma = 'C' }, () => { firma = 'C' }, () => { throw new Error('dopo due letture uguali non si aspetta più') }]
    const r = await attendiFermaInPagina({ leggi: () => firma, entro: 4000, ora: orologio.ora, frame: frameFinto(passi, orologio) })
    expect(r).toEqual({ ferma: true, firma: 'C', frame: 3, mosse: 2, ms: 48 })
  })

  it('che si muove sempre: al tempo massimo torna NON ferma (senza lanciare), con l\'ultima firma vista', async () => {
    const orologio = orologioFinto()
    let n = 0
    const r = await attendiFermaInPagina({ leggi: () => `mossa ${++n}`, entro: 100, ora: orologio.ora, frame: frameFinto([], orologio) })
    expect(r.ferma).toBe(false)
    // l'ultima lettura vista è quella dell'ultimo frame; le mosse sono i frame meno la lettura di partenza
    expect(r.firma).toBe(`mossa ${n}`)
    expect(r.mosse).toBe(n - 1)
    expect(r.ms).toBeGreaterThanOrEqual(100)
    expect(r.ms).toBeLessThan(100 + 16)
  })

  it('senza radice la firma è null: non è mai ferma, e al tempo massimo torna NON ferma', async () => {
    const orologio = orologioFinto()
    const r = await attendiFermaInPagina({ leggi: () => null, entro: 50, ora: orologio.ora, frame: frameFinto([], orologio) })
    expect(r).toEqual({ ferma: false, firma: null, frame: 4, mosse: 0, ms: 64 })
  })

  it('se il frame non arriva mai (requestAnimationFrame in pausa) l\'attesa finisce comunque al tempo massimo', async () => {
    const orologio = orologioFinto()
    let n = 0
    // il motore fa vincere chi arriva primo: il frame o i 250 ms di guardia
    const soloGuardia = (ok: () => void) => { orologio.avanza(250); ok() }
    const r = await attendiFermaInPagina({ leggi: () => `mossa ${++n}`, entro: 1000, ora: orologio.ora, frame: soloGuardia })
    // quattro guardie (la lettura di partenza più quattro: «mossa 5» è l'ultima vista)
    expect(r).toEqual({ ferma: false, firma: 'mossa 5', frame: 4, mosse: 4, ms: 1000 })
  })
})

describe('l\'esito di uno scatto', () => {
  const ferma = { ferma: true, firma: 'A', frame: 1, mosse: 0, ms: 16 }

  it('la firma dopo lo scatto è quella dell\'attesa: lo scatto vale', () => {
    expect(esitoScatto({ ferma, dopo: 'A', scatto: 1 })).toEqual({ esito: 'ok' })
  })

  it('la scena si è mossa tra l\'attesa e lo scatto: si riprova, fino a tre volte', () => {
    expect(esitoScatto({ ferma, dopo: 'B', scatto: 1 }).esito).toBe('riprova')
    expect(esitoScatto({ ferma, dopo: 'B', scatto: 2 }).esito).toBe('riprova')
    const terza = esitoScatto({ ferma, dopo: 'B', scatto: 3 })
    expect(terza.esito).toBe('rossa')
    expect(terza.motivo).toContain('A → B')
  })

  it('l\'attesa è scaduta: lo scatto non vale, col motivo (la scena non si ferma)', () => {
    const scaduta = { ferma: false, firma: 'Z', frame: 250, mosse: 249, ms: 4000 }
    const r = esitoScatto({ ferma: scaduta, dopo: 'Z', scatto: 1 })
    expect(r.esito).toBe('rossa')
    expect(r.motivo).toContain('249 letture diverse')
  })
})
