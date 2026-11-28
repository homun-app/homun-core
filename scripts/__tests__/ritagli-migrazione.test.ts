// Fase migrazione-catalogo (M4a): la prova dei RITAGLI — il plugin babel
// (babel-plugin-voci.mjs), il config che lo mette nella pipeline del renderer
// (ritagli.config.mjs) e i fogli per ruolo (fogli.mjs) — su file d'esempio.
// La corsa vera (ritagli.mjs) avvia l'app: sta fuori dalla suite.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { transformAsync } from '@babel/core'
import voci, { etichettaDi, mappaDelleVoci, righeDelFile } from '../migrazione/babel-plugin-voci.mjs'
import { INCLUDE_RENDERER, NOME_BABEL, conRitagli } from '../migrazione/ritagli.config.mjs'
import { misureDiverse, pagineDeiFogli, rigaMisure } from '../migrazione/fogli.mjs'
import { LETTURA, clipDi } from '../migrazione/ritagli.mjs'

const ROOT = join(import.meta.dirname, '..', '..')

// Un file d'esempio: tre elementi, su righe note.
const FILE = `import { Search } from 'lucide-react'
export function Barra({ onOff }: { onOff: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <button className="flex size-7 items-center justify-center rounded-full text-muted-foreground" aria-label="Cerca" onClick={() => {}}>
        <Search />
      </button>
      <button aria-pressed={onOff} className={cn('rounded-full border px-3', onOff && 'bg-primary')}>Skill</button>
    </div>
  )
}
`
const FILE2 = FILE.replace("'lucide-react'", "'lucide-react' /* un altro file */")
const MUTOSenza = { name: 'muto', visitor: {} }
const opzioni = (filename: string, mappa?: unknown, conPlugin = true) => ({
  filename, babelrc: false, configFile: false, compact: false, retainLines: true,
  parserOpts: { plugins: ['typescript', 'jsx'] },
  // il termine di paragone è un plugin che non fa niente: stesso generatore di babel
  plugins: conPlugin ? [[voci, { mappa }]] : [MUTOSenza]
})
const trasforma = async (codice: string, o: unknown) => (await transformAsync(codice, o as never))?.code ?? ''

const MAPPA = mappaDelleVoci({ voci: [{ file: 'components/Barra.tsx', riga: 5, tag: 'button' }, { file: 'components/Barra.tsx', riga: 8, tag: 'button' }] })

describe('M4a — il plugin babel dei ritagli', () => {
  it('mette data-voce SOLO sulle voci date, con l’etichetta «file:riga»', async () => {
    const con = await trasforma(FILE, opzioni('/repo/src/renderer/src/components/Barra.tsx', MAPPA))
    expect(con.match(/ data-voce="[^"]*"/g)).toEqual([' data-voce="components/Barra.tsx:5"', ' data-voce="components/Barra.tsx:8"'])
    // il <div> della riga 4 non è una voce, la riga 6 (l'icona) nemmeno
    expect(con).not.toContain('Barra.tsx:4')
    expect(con).not.toContain('Barra.tsx:7')/* la chiusura del primo bottone */
  })

  it('senza la mappa (o con una che non è di questo file) il codice è identico byte per byte a quello senza il plugin', async () => {
    const senza = await trasforma(FILE, opzioni('/repo/src/renderer/src/components/Barra.tsx', undefined, false))
    const vuota = await trasforma(FILE, opzioni('/repo/src/renderer/src/components/Barra.tsx', {}))
    const altra = await trasforma(FILE, opzioni('/repo/src/renderer/src/components/Barra.tsx', mappaDelleVoci({ voci: [{ file: 'components/Altra.tsx', riga: 5 }] })))
    const rigaFuori = await trasforma(FILE, opzioni('/repo/src/renderer/src/components/Barra.tsx', mappaDelleVoci({ voci: [{ file: 'components/Barra.tsx', riga: 99 }] })))
    expect(vuota).toBe(senza)
    expect(altra).toBe(senza)
    expect(rigaFuori).toBe(senza)
    // e con la mappa, togliendo i marcatori, torna identico: non cambia nient'altro
    const con = await trasforma(FILE, opzioni('/repo/src/renderer/src/components/Barra.tsx', MAPPA))
    expect(con.replace(/ data-voce="[^"]*"/g, '')).toBe(senza)
  })

  it('la mappa è per file dalla radice del repo, e il file si riconosce anche col prefisso del build', () => {
    expect([...Object.keys(MAPPA)]).toEqual(['src/renderer/src/components/Barra.tsx'])
    expect(Object.keys(MAPPA['src/renderer/src/components/Barra.tsx'])).toEqual(['5', '8'])
    expect(MAPPA['src/renderer/src/components/Barra.tsx'][8]).toEqual({ tag: 'button', etichetta: 'components/Barra.tsx:8' })
    expect(righeDelFile(MAPPA, '/x/y/src/renderer/src/components/Barra.tsx')).toBe(MAPPA['src/renderer/src/components/Barra.tsx'])
    expect(righeDelFile(MAPPA, '/x/Barra.tsx')).toBeUndefined()
    expect(righeDelFile(MAPPA, undefined)).toBeUndefined()
    // un nodo senza posizione non è una voce: lo creano le altre trasformazioni (la macro di Lingui gira nella stessa traversata)
    const nodo = (linea?: number, tag = 'button') => ({ name: { name: tag }, loc: linea === undefined ? null : { start: { line: linea } } })
    expect(etichettaDi(MAPPA, '/repo/src/renderer/src/components/Barra.tsx', nodo(5))).toBe('components/Barra.tsx:5')
    expect(etichettaDi(MAPPA, '/repo/src/renderer/src/components/Barra.tsx', nodo())).toBeNull()
    expect(etichettaDi(MAPPA, '/repo/src/renderer/src/components/Barra.tsx', nodo(6))).toBeNull()
    expect(etichettaDi(MAPPA, '/repo/src/renderer/src/components/Barra.tsx', undefined)).toBeNull()
    // sulla stessa riga può aprire un elemento con un altro tag: non è la voce
    expect(etichettaDi(MAPPA, '/repo/src/renderer/src/components/Barra.tsx', nodo(5, 'div'))).toBeNull()
    expect(etichettaDi(MAPPA, '/repo/src/renderer/src/components/Barra.tsx', nodo(5, 'Search'))).toBeNull()
  })
})

describe('M4a — il config dei ritagli e i fogli', () => {
  it('il plugin entra nella pipeline babel del renderer, al posto di quella e una volta sola; senza pipeline non c’è config', async () => {
    const finto = (nome: string) => ({ name: nome })
    const babelVero = { ...finto(NOME_BABEL), transform: { handler: 'quello vero' } }
    // nel config vero il plugin babel di rolldown è una PROMESSA (la sua funzione è asincrona)
    const base = { main: { plugins: [finto('a')] }, preload: { plugins: [] }, renderer: { root: 'r', plugins: [finto('react'), Promise.resolve([babelVero]), finto('lingui')] } }
    const config = await conRitagli(base, MAPPA)
    expect(config).not.toBeNull()
    expect(config!.main).toBe(base.main)
    expect(config!.renderer.plugins.map((p: { name: string }) => p.name)).toEqual(['react', NOME_BABEL, 'lingui'])
    expect((config!.renderer.plugins[1] as { transform: { handler?: string } }).transform.handler).not.toBe('quello vero')
    expect(await conRitagli({ renderer: { plugins: [finto('react')] } }, MAPPA)).toBeNull()
    // il config vero del repo: il plugin c'è, ed è uno
    expect((await conRitagli(base, MAPPA))!.renderer.plugins.filter((p: { name: string }) => p.name === NOME_BABEL)).toHaveLength(1)
  })

  it('l’include è quello della pipeline babel del renderer in electron.vite.config.ts', () => {
    const sorgente = readFileSync(join(ROOT, 'electron.vite.config.ts'), 'utf8')
    const renderer = sorgente.slice(sorgente.indexOf('renderer: {'))
    const include = renderer.match(/babel\(\{ plugins: \[[^\]]*\], include: \[([^\]]*)\]/)?.[1]
    expect(include).toBeDefined()
    expect(include!.match(/'([^']+)'/g)?.map((x) => x.slice(1, -1))).toEqual(INCLUDE_RENDERER)
  })

  it('il clip: 8 px di margine, in pixel del dispositivo, dentro la finestra', () => {
    expect(clipDi([100, 50, 40, 20], [1280, 800])).toEqual({ x: 184, y: 84, width: 112, height: 72 })
    expect(clipDi([2, 3, 10, 10], [1280, 800])).toEqual({ x: 0, y: 0, width: 40, height: 42 })
    expect(clipDi([1270, 790, 10, 10], [1280, 800])).toEqual({ x: 2524, y: 1564, width: 36, height: 36 })
    expect(clipDi([0, 0, 1280, 800], [1280, 800])).toEqual({ x: 0, y: 0, width: 2560, height: 1600 })
  })

  it('la lettura nel renderer: solo le voci visibili, con area e dentro la finestra; e le misure compatte', async () => {
    const STILE = { visibility: 'visible', display: 'flex', opacity: '1', paddingTop: '6px', paddingRight: '16px', paddingBottom: '6px', paddingLeft: '16px', borderTopLeftRadius: '8px', borderTopRightRadius: '8px', borderBottomRightRadius: '8px', borderBottomLeftRadius: '8px', fontSize: '13px', backgroundColor: 'rgb(255, 255, 255)' }
    const el = (voce: string, r: number[], cs: Record<string, string> = {}) => ({ dataset: { voce }, cs: { ...STILE, ...cs }, getBoundingClientRect: () => ({ left: r[0], top: r[1], width: r[2], height: r[3], right: r[0] + r[2], bottom: r[1] + r[3] }) })
    const dentro = el('A.tsx:1', [10, 10, 40, 28])
    const tonda = el('A.tsx:5', [0, 0, 32, 32], { borderTopLeftRadius: '33554400px', borderTopRightRadius: '33554400px', borderBottomRightRadius: '33554400px', borderBottomLeftRadius: '33554400px', backgroundColor: 'rgba(18, 18, 20, 0)', paddingTop: '0px', paddingRight: '0px', paddingBottom: '0px', paddingLeft: '0px' })
    const nascosta = el('A.tsx:2', [10, 10, 40, 28], { visibility: 'hidden' })
    const trasparente = el('A.tsx:6', [10, 10, 40, 28], { opacity: '0' })
    const zero = el('A.tsx:3', [10, 10, 0, 28])
    const fuori = el('A.tsx:4', [1270, 10, 40, 28])
    const g = globalThis as unknown as Record<string, unknown>
    const prima = { window: g.window, document: g.document, getComputedStyle: g.getComputedStyle }
    Object.assign(g, { window: { innerWidth: 1280, innerHeight: 800 }, document: { querySelectorAll: () => [dentro, nascosta, trasparente, zero, fuori, tonda] }, getComputedStyle: (e: { cs: Record<string, string> }) => e.cs })
    try {
      // come la sonda: il corpo di una funzione async valutato nel renderer
      const letta = await (0, eval)(`((async () => { ${LETTURA} })())`)
      expect(letta).toEqual([
        { voce: 'A.tsx:1', rettangolo: [10, 10, 40, 28], misure: { altezza: '28px', larghezza: '40px', padding: '6px 16px', raggio: '8px', font: '13px', fondo: '#ffffff' } },
        { voce: 'A.tsx:5', rettangolo: [0, 0, 32, 32], misure: { altezza: '32px', larghezza: '32px', padding: '0px', raggio: 'pieno', font: '13px', fondo: 'trasparente' } }
      ])
    } finally { Object.assign(g, prima) }
  })

  it('i fogli: l’indice coi ruoli, punti e viste; la pagina del ruolo coi ritagli e le misure diverse; le non viste', () => {
    const voce = (file: string, riga: number, ruolo: string, punti: number, misure: unknown, scene: string[] = ['chat']) => ({ file, riga, tag: 'button', ruolo, ruoloPieno: ruolo, certezza: 'letta', motivo: 'un motivo', punti, scene, misure, png: misure ? `${file}-${riga}.png` : null })
    const voci = [
      voce('A.tsx', 1, 'azione-discreta', 3, { altezza: '28px', padding: '6px 16px', raggio: '8px', font: '13px', fondo: '#ffffff' }),
      voce('B.tsx', 2, 'azione-discreta', 4, { altezza: '32px', padding: '6px 16px', raggio: '8px', font: '13px', fondo: '#ffffff' }, ['chat', 'barra']),
      voce('C.tsx', 3, 'azione-discreta', 2, { altezza: '28px', padding: '4px 8px', raggio: '9999px', font: '12px', fondo: 'trasparente' }),
      voce('D.tsx', 4, 'azione-discreta', 1, null, []),
      voce('E.tsx', 5, 'a-mano', 9, { altezza: '20px', padding: '0px', raggio: '9999px', font: '14px', fondo: '#102030' }),
      voce('F.tsx', 6, 'a-mano', 5, null, [])
    ]
    voci[4]['a-mano'] = 'colore-bot'; voci[4].ruoloPieno = 'a-mano/colore-bot'
    voci[5]['a-mano'] = 'bolla'; voci[5].ruoloPieno = 'a-mano/bolla'
    const pagine = pagineDeiFogli({ voci, quando: '2026-11-28T12:00:00.000Z' })
    expect(Object.keys(pagine).sort()).toEqual(['index.html', 'non-viste.html', 'ruolo-a-mano-bolla.html', 'ruolo-a-mano-colore-bot.html', 'ruolo-azione-discreta.html'])
    const indice = pagine['index.html']
    expect(indice).toContain('6 voci, 24 punti di tetto')
    expect(indice).toContain('Viste in almeno una scena: <b>4</b> voci (18 punti)')
    expect(indice).toMatch(/<tr><td><a href="ruolo-azione-discreta\.html">azione-discreta<\/a>.*?<td>4<\/td><td>10<\/td><td>3<\/td>/)
    // le misure diverse: i valori col conteggio, dal più usato
    expect(indice).toContain('<b>Altezze</b> 28px <small>(2)</small> · 32px <small>(1)</small>')
    expect(indice).toContain('<b>Padding</b> 6px 16px <small>(2)</small> · 4px 8px <small>(1)</small>')
    const ruolo = pagine['ruolo-azione-discreta.html']
    expect(ruolo).toContain('4 voci · 10 punti di tetto · viste in una scena 3')
    expect(ruolo).toContain('<b>A.tsx:1</b> · &lt;button&gt; · azione-discreta · <span class="pillola">letta</span>')
    expect(ruolo).toContain('h 28px · pad 6px 16px · r 8px · font 13px · fondo #ffffff')
    expect(ruolo).toContain('2 scene: chat, barra')
    expect(ruolo).toContain('mai vista in una scena: niente ritaglio')
    expect(pagine['non-viste.html']).toContain('D.tsx:4 &lt;button&gt;')
    expect(pagine['non-viste.html']).toContain('F.tsx:6 &lt;button&gt;')
    expect(rigaMisure(null)).toContain('mai vista')
    expect(misureDiverse(voci.slice(0, 3)).map((m) => [m.misura, m.valori.length])).toEqual([['Altezze', 2], ['Padding', 2], ['Raggi', 2], ['Font', 2], ['Fondi', 2]])
  })
})
