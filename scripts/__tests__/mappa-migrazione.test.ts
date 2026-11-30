// Fase migrazione-catalogo (M0): la prova della mappa (scripts/migrazione/
// mappa.mjs) e della lettura del catalogo (catalogo.mjs), su file d'esempio
// piccoli — uno statico, uno dinamico — più la CLI sul repo vero.
// La mappa conta con le regole della guardia (tetto-regole.ts): la somma delle
// voci deve essere violazioniDi(testo), voce per voce.
import { describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { AREE, areaDi, formaDi, mappaDiFile, pesoTetto, sintesi } from '../migrazione/mappa.mjs'
import { classiDelCatalogo, prodottiDelSorgente } from '../migrazione/catalogo.mjs'
import { occorrenzeDi, violazioniDi } from '../../src/__tests__/guardie/tetto-regole'

const ROOT = join(import.meta.dirname, '..', '..')
const SCRIPT = join(ROOT, 'scripts', 'migrazione', 'mappa.mjs')

// Un file STATICO: le classi scritte in un attributo, un tag a mano con e senza classi, un tag in un commento.
const STATICO = [
  'export function Riga({ nome }: { nome: string }) {',
  '  return (',
  '    <div className="flex items-center gap-1 rounded-surface bg-card p-2 text-small text-muted-foreground">',
  '      <span className="shrink-0 text-caption text-destructive">{nome}</span>',
  '      <button className="rounded-full bg-primary px-2 py-1 text-white">Apri</button>',
  '      <input className="h-control w-full" placeholder="Cerca" />',
  '      {/* <button className="bg-card">un commento, non un elemento</button> */}',
  '    </div>',
  '  )',
  '}',
  ''
].join('\n')

// Un file DINAMICO: cn() con condizioni e variabili (anche attraverso una costante), un template, espressioni senza cn (M1+M2: la guardia le conta).
const DINAMICO = [
  "const TONO = { ok: 'text-chart-2', no: 'text-destructive' }",
  '',
  'export function Riga({ aperto, tono, className }: { aperto: boolean; tono: string; className?: string }) {',
  "  const cls = cn('rounded-control p-1', aperto && 'bg-muted', TONO[tono])",
  '  return (',
  '    <li className={cls}>',
  "      <span className={aperto ? 'text-destructive' : 'text-muted-foreground'}>{tono}</span>",
  "      <p className={cn('text-small', className)}>{tono}</p>",
  '      <a className={`mt-1 ${aperto ? "bg-card" : ""}`}>vai</a>',
  '      <button className={aperto ? "bg-card" : "outline-none"}>vai</button>',
  '    </li>',
  '  )',
  '}',
  ''
].join('\n')

// Un catalogo in miniatura, con le forme del vero: tabelle di varianti, una condizione, il className del chiamante.
const CATALOGO = [
  "const TAGLIE = { piccola: 'text-caption', grande: 'text-title' }",
  "const TONI = { neutro: '', rosso: 'text-destructive' }",
  "export function Etichetta({ taglia = 'piccola', tono = 'neutro', grasso, className }: { taglia?: 'piccola' | 'grande'; tono?: 'neutro' | 'rosso'; grasso?: boolean; className?: string }) {",
  "  return <span className={cn('min-w-0 rounded-control', TAGLIE[taglia], TONI[tono], grasso && 'font-semibold', className)} />",
  '}',
  'export function Fissa() {',
  '  return <div className="bg-card p-2" />',
  '}',
  'export function NonLetta({ x }: { x: string }) {',
  "  return <div className={cn('bg-card', STILE[x])} />",
  '}',
  ''
].join('\n')

// Quattro elementi contro quel catalogo: identico, «manca» per le classi, «manca» per il tag, «quasi».
const CON_CATALOGO = [
  'export const A = () => <span className="flex min-w-0 rounded-control text-caption text-destructive">a</span>',
  'export const B = () => <span className="text-caption text-destructive">b</span>',
  'export const C = () => <p className="min-w-0 rounded-control text-caption">c</p>',
  'export const D = () => <span className="rounded-control text-destructive text-title">d</span>',
  ''
].join('\n')

const somma = (m: { voci: { peso: number; tagAMano: boolean }[]; nonLocalizzate: { conta: boolean }[] }) =>
  m.voci.reduce((s, v) => s + pesoTetto(v), 0) + m.nonLocalizzate.filter((o) => o.conta).length

describe('migrazione-catalogo M0: la mappa di un file', () => {
  it('il file statico: ogni elemento col suo tag, la sua riga, le classi visive e quelle di disposizione', () => {
    const m = mappaDiFile(STATICO, 'esempio.tsx')
    expect(m.voci.map((v) => [v.riga, v.tag, v.tagAMano, v.statico, v.forma, v.visive, v.disposizione, v.peso])).toEqual([
      [3, 'div', false, true, 'stringa', ['bg-card', 'p-2', 'rounded-surface', 'text-muted-foreground', 'text-small'], ['flex', 'gap-1', 'items-center'], 5],
      [4, 'span', false, true, 'stringa', ['text-caption', 'text-destructive'], ['shrink-0'], 2],
      [5, 'button', true, true, 'stringa', ['bg-primary', 'px-2', 'py-1', 'rounded-full', 'text-white'], [], 5],
      [6, 'input', true, true, 'stringa', [], ['h-control', 'w-full'], 0]
    ])
    // il <button> nel commento (riga 7) non è un elemento: la guardia conta gli elementi veri (M1+M2), non cuenta più né quello né il suo className
    expect(m.nonLocalizzate).toEqual([])
    expect(m.tetto).toBe(violazioniDi(STATICO))
    expect(somma(m)).toBe(m.tetto)
    expect(m.nonContate).toEqual([])
    expect(m.nonViste).toEqual([])
  })

  it('il file dinamico: cn con condizioni e variabili, il template, e ciò che la guardia non vede', () => {
    const m = mappaDiFile(DINAMICO, 'esempio.tsx')
    const perRiga = (riga: number) => m.voci.find((v) => v.riga === riga)!
    // le classi stanno in una costante (riga 4): la voce è l'elemento (riga 6), le occorrenze restano dove sono scritte
    expect(perRiga(6)).toMatchObject({ tag: 'li', statico: false, forma: 'variabile: cn+condizione+variabile', visive: ['bg-muted', 'p-1', 'rounded-control'], peso: 3, righe: [4] })
    // espressioni senza cn(): la guardia conta le classi scritte come espressioni (la correzione di M1+M2)
    expect(perRiga(7)).toMatchObject({ tag: 'span', statico: false, forma: 'espressione', visive: ['text-destructive', 'text-muted-foreground'], peso: 2, righe: [7] })
    expect(perRiga(8)).toMatchObject({ tag: 'p', statico: false, forma: 'cn+className', visive: ['text-small'], peso: 1 })
    expect(perRiga(9)).toMatchObject({ tag: 'a', statico: false, forma: 'template con espressioni', visive: ['bg-card'], peso: 1, righe: [9] })
    // il tag a mano conta uno anche senza classi contate; qui le classi del bottone sono contate pure loro
    expect(perRiga(10)).toMatchObject({ tag: 'button', tagAMano: true, visive: ['bg-card', 'outline-none'], peso: 2, righe: [10] })
    expect(m.voci).toHaveLength(5)
    expect(m.tetto).toBe(violazioniDi(DINAMICO))
    expect(somma(m)).toBe(m.tetto)
    expect(m.nonLocalizzate).toEqual([])
    // dentro className e cn la guardia non lascia più niente fuori; fuori da className e cn restano le due della tabella TONO
    expect(m.nonContate).toEqual([])
    expect(m.nonViste.map((o) => o.classe)).toEqual(['text-chart-2', 'text-destructive'])
  })

  it('la guardia conta gli elementi veri: un tag in un commento o in una stringa non è un elemento', () => {
    const testo = [
      '// <button className="bg-card">in un commento</button>',
      "const html = '<input className=\"p-2\">'",
      'export const A = () => <>',
      '  <p className={`mt-1 ${aperto ? "bg-card" : ""}`}>x</p>',
      '  <select className={aperto ? "text-small" : "text-body"} />',
      '</>',
    ].join('\n')
    const occorrenze = occorrenzeDi(testo).filter((o) => o.conta)
    // nell'ordine del sorgente: il `<` del tag viene prima delle sue classi
    expect(occorrenze.map((o) => `${o.tipo} ${o.classe}`)).toEqual(['className bg-card', 'tag select', 'className text-small', 'className text-body'])
    expect(violazioniDi(testo)).toBe(4)
  })

  it('la forma dice statico o dinamico', () => {
    expect(formaDi({ type: 'StringLiteral' })).toEqual({ statico: true, forma: 'stringa' })
    expect(AREE.map((a) => a.nome)).toEqual(['shell', 'squadra', 'impostazioni', 'elenchi', 'chat e card'])
    expect(areaDi('src/renderer/src/App.tsx')).toBe('shell')
    expect(areaDi('src/renderer/src/components/settings/ModelsPage.tsx')).toBe('impostazioni')
    expect(areaDi('components/Chat.tsx')).toBe('chat e card')
  })
})

describe('migrazione-catalogo M0: il catalogo letto dal sorgente', () => {
  it('le varianti valutate con cn vero, ogni prodotto col suo nome; chi non si legge lo dice', () => {
    const letti = prodottiDelSorgente(CATALOGO)
    expect(letti.map((o) => [o.nome, o.stato, o.tag, o.prodotti.length])).toEqual([
      ['Etichetta', 'letto', 'span', 8],   // 2 taglie × 2 toni × (grasso sì o no): i prodotti sono 8
      ['Fissa', 'letto', 'div', 1],
      ['NonLetta', 'non letto', 'div', 0]
    ])
    const rossa = letti[0]!.prodotti.find((p) => p.etichetta === 'tono="rosso"')!
    expect(rossa.classi).toEqual(['min-w-0', 'rounded-control', 'text-caption', 'text-destructive'])
    expect(rossa.visive).toEqual(['rounded-control', 'text-caption', 'text-destructive'])
    // la variante non data non compare nel nome; quella data sì, nell'ordine delle prop
    expect(letti[0]!.prodotti.map((p) => p.etichetta).sort()).toEqual(['', 'grasso', 'taglia="grande"', 'taglia="grande" grasso', 'taglia="grande" tono="rosso"', 'taglia="grande" tono="rosso" grasso', 'tono="rosso"', 'tono="rosso" grasso'].sort())
    expect(letti[0]!.prodotti.find((p) => p.etichetta === 'taglia="grande" tono="rosso"')!.props).toEqual({ taglia: 'grande', tono: 'rosso' })
    expect(letti[1]!.prodotti[0]).toMatchObject({ classi: ['bg-card', 'p-2'], etichetta: '', tag: 'div' })
    expect(letti[2]!.motivo).toContain('STILE')
  })

  it('la sintesi raggruppa gli insiemi identici e dice quale oggetto li rende: identico, quasi, manca', () => {
    const { voci } = mappaDiFile(CON_CATALOGO, 'esempio.tsx')
    const combinazioni = sintesi(voci, prodottiDelSorgente(CATALOGO))
    expect(combinazioni.map((g) => [g.chiave, g.numero, g.peso, g.catalogo.coperte, g.catalogo.quasi, g.catalogo.mancano])).toEqual([
      ['rounded-control text-caption text-destructive', 1, 3, 1, 0, 0],   // A: identico (flex resta sul className)
      ['rounded-control text-destructive text-title', 1, 3, 0, 1, 0],    // D: quasi, gli manca solo min-w-0
      ['rounded-control text-caption', 1, 2, 0, 0, 1],                   // C: stesse classi, ma rende un p
      ['text-caption text-destructive', 1, 2, 0, 0, 1]                   // B: manca rounded-control
    ])
    expect(combinazioni[0]!.catalogo.identiche).toEqual([['Etichetta tono="rosso"', 1]])
    expect(combinazioni[1]!.catalogo.vicine).toEqual([['Etichetta taglia="grande" tono="rosso" (+min-w-0)', 1]])
    expect(combinazioni[1]!.esempio?.riga).toBe(4)
  })

  it('il catalogo vero: le classi che Text e Button producono, lette e valutate (mai indovinate)', () => {
    const catalogo = classiDelCatalogo(ROOT)
    const per = (nome: string) => catalogo.find((o) => o.nome === nome)!
    expect(per('Text').tag).toBe('p')
    expect(per('Text').prodotti.find((p) => p.etichetta === 'size="small" tone="muted"')!.classi).toEqual(['min-w-0', 'text-muted-foreground', 'text-small'])
    // M1 (migrazione-catalogo): 7 taglie (c'è inherit) × 6 toni × 3 pesi × shrink sì/no × truncate sì/no; `as` non cambia le classi,
    // così ogni prodotto ha UN insieme di classi e i dieci tag con cui Text lo rende (il default è p)
    expect(per('Text').prodotti).toHaveLength(7 * 6 * 3 * 2 * 2)
    expect(per('Text').prodotti.every((p) => p.tags.length === 10)).toBe(true)
    expect(per('Text').prodotti.find((p) => p.etichetta === 'size="inherit" shrink={false}')!.classi).toEqual([])
    expect(per('Text').prodotti.find((p) => p.etichetta === 'size="inherit" tone="muted" shrink={false}')!.props).toEqual({ size: 'inherit', tone: 'muted', shrink: false })
    expect(per('Tag').prodotti.find((p) => p.etichetta === '')!.classi).toEqual(['bg-muted', 'inline-flex', 'items-center', 'px-1.5', 'py-0.5', 'rounded-control', 'shrink-0', 'text-caption', 'text-muted-foreground'])
    expect(per('Card').prodotti.map((p) => p.etichetta).sort()).toEqual(['', 'padding="none"'])
    // Button compone con cva: la forma di tipo (primary è una pillola), il respiro che cresce con l'altezza, l'icona senza respiro
    const button = per('Button')
    expect(button.stato).toBe('letto')
    expect(button.tag).toBe('button')
    expect(button.prodotti.find((p) => p.etichetta === '')!.classi).toEqual(expect.arrayContaining(['h-control', 'px-4', 'rounded-full', 'bg-primary', 'text-primary-foreground', 'font-medium', 'text-body']))
    expect(button.prodotti.find((p) => p.etichetta === 'icon')!.classi).toEqual(expect.arrayContaining(['w-control', 'rounded-full']))
    expect(button.prodotti.find((p) => p.etichetta === 'icon')!.classi).not.toContain('px-4')
    expect(button.prodotti.find((p) => p.etichetta === 'variant="secondary" surface="card"')!.classi).toEqual(expect.arrayContaining(['bg-card', 'hover:bg-card/80']))
    // chi non si legge lo dice, col motivo
    for (const o of catalogo.filter((x) => x.stato === 'non letto' || x.stato === 'parziale')) expect(o.motivo, o.nome).toBeTruthy()
    expect(catalogo.filter((o) => o.prodotti.length).length).toBeGreaterThanOrEqual(53)
  })
})

describe('migrazione-catalogo M0: la CLI', () => {
  it('senza --scrivi non scrive niente e la somma per file coincide con tetto-ui.json', () => {
    const docs = [join(ROOT, 'docs/migrazione/mappa.md'), join(ROOT, 'docs/migrazione/mappa.json')].filter(existsSync)
    const impronta = () => docs.map((f) => createHash('sha256').update(readFileSync(f)).digest('hex'))
    const prima = impronta()
    const tetto = JSON.parse(readFileSync(join(ROOT, 'src/__tests__/guardie/tetto-ui.json'), 'utf8')) as { __totale: number }
    const esito = spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8', cwd: ROOT })
    expect(esito.status, esito.stderr).toBe(0)
    expect(esito.stderr).toBe('')
    expect(esito.stdout).toContain(`tetto ${tetto.__totale} = tetto-ui.json`)
    expect(esito.stdout).toContain('— coincidono')
    expect(esito.stdout).toContain('niente scritto')
    expect(impronta()).toEqual(prima)
  })
})
