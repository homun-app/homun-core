// Fase migrazione-catalogo (M2): la prova del codemod (scripts/migrazione/
// codemod.mjs) su file d'esempio — prima/dopo, idempotenza, import non
// duplicati, i casi saltati — più la CLI su una cartella temporanea e, sul
// repo, la stabilità del tetto ricalcolato. La prova su OGNI voce del repo sta
// in codemod-prova.test.ts; qui ogni sostituzione d'esempio passa dalla stessa
// prova (equivale.ts: l'elemento di prima e il Text di dopo, resi).
import { afterAll, describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../src/test-tmp'
import { jsonDelTetto, tettoRicalcolato, violazioniDi } from '../../src/__tests__/guardie/tetto-regole'
import { fileDellaCorsa, propsDiTesto, sostituisci, vocabolarioDiTesto } from '../migrazione/codemod.mjs'
import { differenzaPer } from './equivale'

const ROOT = join(import.meta.dirname, '..', '..')
const SCRIPT = join(ROOT, 'scripts', 'migrazione', 'codemod.mjs')
const TETTO = join(ROOT, 'src', '__tests__', 'guardie', 'tetto-ui.json')
const IN_COMPONENTI = 'src/renderer/src/components/Esempio.tsx'

// UN FILE CON TUTTE LE FORME DELLA REGOLA: stringa, cn(…) di pezzi fissi, le classi che restano, gli attributi che passano
const PRIMA = [
  "import { cn } from '../lib/utils'",
  "import { Button } from './ui/button'",
  '',
  'export function Esempio({ nome, aperto }: { nome: string; aperto: boolean }) {',
  '  return (',
  '    <div className="flex flex-col">',
  '      <p className="text-small text-muted-foreground">{nome}</p>',
  '      <span className="flex min-w-0 items-center text-caption text-destructive truncate">{aperto ? "sì" : "no"}</span>',
  '      <label className="text-small font-medium" htmlFor="q">Cerca</label>',
  "      <p data-testid=\"a\" className={cn('flex', 'text-small', 'font-semibold')} title='Un \"titolo\"'>con cn</p>",
  '      <h2 className="text-title font-semibold">Titolo</h2>',
  '      <span className="block truncate text-muted-foreground" title={nome}>senza taglia</span>',
  '    </div>',
  '  )',
  '}',
  ''
].join('\n')

const DOPO = [
  "import { cn } from '../lib/utils'",
  "import { Button } from './ui/button'",
  "import { Text } from './ui/text'",
  '',
  'export function Esempio({ nome, aperto }: { nome: string; aperto: boolean }) {',
  '  return (',
  '    <div className="flex flex-col">',
  '      <Text size="small" tone="muted" shrink={false}>{nome}</Text>',
  '      <Text as="span" size="caption" tone="destructive" truncate className="flex items-center">{aperto ? "sì" : "no"}</Text>',
  '      <Text as="label" size="small" weight="medium" shrink={false} htmlFor="q">Cerca</Text>',
  "      <Text size=\"small\" weight=\"semibold\" shrink={false} data-testid=\"a\" className={cn('flex')} title='Un \"titolo\"'>con cn</Text>",
  '      <Text as="h2" size="title" weight="semibold" shrink={false}>Titolo</Text>',
  '      <Text as="span" size="inherit" tone="muted" truncate shrink={false} className="block" title={nome}>senza taglia</Text>',
  '    </div>',
  '  )',
  '}',
  ''
].join('\n')

// UN FILE CON TUTTO CIÒ CHE SI SALTA, nell'ordine dei motivi — e ciò che non è una voce di testo e non sta nemmeno nell'elenco
const SALTATE = [
  "import { Text, type TextTone } from './ui/text'",
  '',
  'export function Saltate({ x, p }: { x: unknown; p: Record<string, unknown> }) {',
  '  const t: TextTone = "muted"',
  '  return (',
  '    <>',
  '      <p ref={x as never} className="text-small">con ref</p>',
  '      <span {...p} className="text-muted-foreground">con spread</span>',
  '      <p className={x ? "text-small" : "text-body"}>dinamico</p>',
  "      <p className={cn('text-small', String(x))}>dinamico con cn</p>",
  '      <span className="text-muted-foreground" />',
  '      <p className="text-small underline decoration-dotted">fuori vocabolario</p>',
  '      <p className="text-small text-body">due taglie</p>',
  '      <Trans>Ciao <strong className="font-semibold">mondo</strong></Trans>',
  '      <a className="text-primary">tag non ammesso</a>',
  '      <button className="text-small">un bottone di solo testo: anche lui col tag sbagliato</button>',
  '      <button className="rounded-full bg-card text-small">un bottone vero: non è una voce di testo, non sta nell\'elenco</button>',
  '      <p className="flex">niente classi visive</p>',
  '      <div className="rounded-surface bg-card p-2">una card: non è testo</div>',
  '      <span className="text-small" data-x={t}>ok</span>',
  '    </>',
  '  )',
  '}',
  ''
].join('\n')

/** Un file minimale con UNA sostituzione, e l'inizio di file che si vuole. */
const conInizio = (righe: string[], file = IN_COMPONENTI): string => [...righe, '', 'export const A = () => <p className="text-small">x</p>', ''].join('\n')

describe('M2 (migrazione-catalogo): il codemod «testo» su un file d\'esempio', () => {
  const esito = sostituisci(PRIMA, { file: IN_COMPONENTI })

  it('prima → dopo: le classi visive diventano le prop di Text; disposizione e altre restano in className nello stesso ordine; gli altri attributi restano identici; l\'import si aggiunge', () => {
    expect(esito.testo).toBe(DOPO)
    expect(esito.saltate).toEqual([])
    expect(esito.sostituzioni.map((s) => s.riga)).toEqual([7, 8, 9, 10, 11, 12])
  })

  it('le prop: as solo se non è p, size solo se non è body (inherit senza taglia), truncate e shrink dalle classi', () => {
    expect(esito.sostituzioni.map((s) => s.dopo.props)).toEqual([
      { size: 'small', tone: 'muted', shrink: false },
      { as: 'span', size: 'caption', tone: 'destructive', truncate: true },
      { as: 'label', size: 'small', weight: 'medium', shrink: false },
      { size: 'small', weight: 'semibold', shrink: false },
      { as: 'h2', size: 'title', weight: 'semibold', shrink: false },
      { as: 'span', size: 'inherit', tone: 'muted', truncate: true, shrink: false }
    ])
    // in className restano le altre, nello stesso ordine (cn resta cn); min-w-0 e truncate spariscono: li mette Text
    expect(esito.sostituzioni.map((s) => s.dopo.className)).toEqual([null, '"flex items-center"', null, "cn('flex')", null, '"block"'])
    // gli attributi restano com'erano scritti
    expect(esito.sostituzioni[2]!.prima.attributi).toEqual([['htmlFor', '"q"']])
    expect(esito.sostituzioni[3]!.prima.attributi).toEqual([['data-testid', '"a"'], ['title', '\'Un "titolo"\'']])
    expect(esito.sostituzioni[5]!.prima.attributi).toEqual([['title', 'nome']])
  })

  it('il tetto scende di quante classi visive escono — lo dice la guardia sul testo di dopo', () => {
    expect(esito.tettoPrima).toBe(violazioniDi(PRIMA))
    expect(esito.tettoDopo).toBe(violazioniDi(DOPO))
    expect(esito.sostituzioni.reduce((s, x) => s + x.punti, 0)).toBe(esito.tettoPrima - esito.tettoDopo)
    expect(esito.tettoPrima - esito.tettoDopo).toBe(11)
  })

  it('idempotente: sul testo di dopo la seconda corsa non cambia niente', () => {
    const seconda = sostituisci(esito.testo, { file: IN_COMPONENTI })
    expect(seconda.testo).toBe(esito.testo)
    expect(seconda.sostituzioni).toEqual([])
    expect(seconda.saltate).toEqual([])
  })

  it('ogni sostituzione rende lo stesso elemento: il Text, letto dal testo di dopo, ha tag, classi e attributi dell’elemento di prima', () => {
    expect(esito.sostituzioni.map((s) => differenzaPer(s, esito.testo)).filter(Boolean)).toEqual([])
  })
})

describe('M2 (migrazione-catalogo): la prova sa vedere una differenza (se no non sarebbe una prova)', () => {
  const esito = sostituisci(PRIMA, { file: IN_COMPONENTI })
  // la seconda voce: la span con flex, min-w-0, text-caption, text-destructive, truncate; la terza: la label con htmlFor
  const con = (quale: number, testo: string) => differenzaPer(esito.sostituzioni[quale]!, testo)
  const span = (testo: string) => con(1, testo)

  it('nulla di cambiato: nessuna differenza', () => {
    expect(con(1, esito.testo)).toBeNull()
    expect(con(2, esito.testo)).toBeNull()
  })

  it('una taglia o un tono sbagliati, min-w-0 che manca, le classi che restavano tolte, il tag: ognuno si vede', () => {
    expect(span(esito.testo.replace('size="caption"', 'size="body"'))).toMatch(/^le classi: .*text-caption.* → .*text-body/)
    expect(span(esito.testo.replace('tone="destructive"', 'tone="primary"'))).toMatch(/^le classi: /)
    expect(span(esito.testo.replace('tone="destructive" truncate', 'tone="destructive" truncate shrink={false}'))).toMatch(/^le classi: \[.*min-w-0.*\] → \[(?!.*min-w-0)/)
    expect(span(esito.testo.replace(' className="flex items-center"', ''))).toMatch(/^le classi: /)
    expect(span(esito.testo.replace('<Text as="span" size="caption" tone="destructive"', '<Text size="caption" tone="destructive"'))).toMatch(/^il tag: <span> → <p>/)
    // e nel senso opposto: min-w-0 che compare, una taglia che il testo non aveva
    expect(con(0, esito.testo.replace('<Text size="small" tone="muted" shrink={false}>', '<Text size="small" tone="muted">'))).toMatch(/^le classi: \[text-muted-foreground text-small\] → \[min-w-0 /)
    expect(con(5, esito.testo.replace('size="inherit" tone="muted"', 'tone="muted"'))).toMatch(/^le classi: \[block text-muted-foreground truncate\] → \[.*text-body/)
  })

  it('un attributo perso si vede, e se in quella posizione non c’è il <Text> che deve esserci, lo dice', () => {
    expect(con(2, esito.testo.replace(' htmlFor="q"', ''))).toMatch(/^gli attributi: .*"for":"q".* → \{\}$/)
    expect(span(esito.testo.replace(/<Text as="span" size="caption"([^>]*)>([^<]*)<\/Text>/, '<span size="caption"$1>$2</span>'))).toMatch(/^in posizione \d+ c'è <span>, non <Text>$/)
    expect(span(esito.testo.replace(' truncate className="flex items-center"', ' {...p} className="flex items-center"'))).toBe('lo <Text> di dopo ha uno spread')
  })
})

describe('M2 (migrazione-catalogo): i casi saltati, con file:riga e motivo — e ciò che non è una voce di testo', () => {
  const file = 'src/renderer/src/components/Saltate.tsx'
  const esito = sostituisci(SALTATE, { file })
  /** Ciascuna voce saltata com'è nell'elenco: la riga in cui STA NEL FILE e il motivo (così non si contano le righe a mano). */
  const elenco = esito.saltate.map((s) => `${s.riga} ${s.saltata}`)
  const righe = (testo: string) => testo.split('\n')

  it('saltate, nell\'ordine del file, ciascuna col PRIMO motivo della regola (ref, spread, figli, la macro di Lingui, className dinamico, classi fuori vocabolario — e per ultimo il tag)', () => {
    const attese: Array<[pezzo: string, motivo: string]> = [
      ['con ref', 'ref'],
      ['con spread', 'spread'],
      ['>dinamico</p>', 'className dinamico'],
      ['dinamico con cn', 'className dinamico'],
      ['text-muted-foreground" />', 'senza figli'],
      ['fuori vocabolario', 'classi fuori vocabolario: decoration-dotted'],
      ['due taglie', 'classi fuori vocabolario: Text non rende insieme text-small text-body'],
      ['mondo', 'dentro <Trans> (la macro di Lingui legge i figli)'],
      ['tag non ammesso', 'tag non ammesso'],
      ['solo testo', 'tag non ammesso']
    ]
    expect(elenco).toEqual(attese.map(([pezzo, motivo]) => `${righe(SALTATE).findIndex((r) => r.includes(pezzo)) + 1} ${motivo}`))
    // l'unica sostituzione è l'ultima span; l'import di Text c'era già e non si duplica
    expect(esito.sostituzioni.map((s) => s.riga)).toEqual([righe(SALTATE).findIndex((r) => r.includes('data-x')) + 1])
    expect(esito.testo).toContain('<Text as="span" size="small" shrink={false} data-x={t}>ok</Text>')
    expect(esito.testo.match(/import \{ Text/g)).toHaveLength(1)
    // chi resta com'era
    for (const pezzo of ['<p ref={x as never} className="text-small">con ref</p>', '<span {...p} className="text-muted-foreground">con spread</span>', '<button className="rounded-full bg-card text-small">', '<p className="flex">niente classi visive</p>', '<div className="rounded-surface bg-card p-2">']) expect(esito.testo).toContain(pezzo)
  })
})

describe('M2 (migrazione-catalogo): l\'import di Text — aggiunto se manca, mai duplicato, col percorso giusto', () => {
  const sostituite = (righe: string[], file = IN_COMPONENTI) => sostituisci(conInizio(righe, file), { file })
  const importa = (testo: string) => testo.split('\n').filter((r) => r.startsWith('import') && /ui\/text|components\/ui\/text/.test(r))

  it('nessun import nel file: va in cima', () => {
    const { testo } = sostituisci('export const A = () => <p className="text-small">x</p>\n', { file: IN_COMPONENTI })
    expect(importa(testo)).toEqual(["import { Text } from './ui/text'"])
    expect(testo.startsWith("import { Text } from './ui/text'\nexport const A")).toBe(true)
  })

  it('import solo di tipi dal modulo (import { type TextTone }): Text entra nella stessa riga', () => {
    const { testo } = sostituite(["import { type TextTone } from './ui/text'"])
    expect(importa(testo)).toEqual(["import { Text, type TextTone } from './ui/text'"])
  })

  it('una riga `import type {…}` non porta valori: l\'import di Text va in una riga sua, subito dopo', () => {
    const { testo } = sostituite(["import type { TextTone } from './ui/text'"])
    expect(importa(testo)).toEqual(["import type { TextTone } from './ui/text'", "import { Text } from './ui/text'"])
  })

  it('Text già importato (da solo o con i tipi): niente', () => {
    for (const riga of ["import { Text } from './ui/text'", "import { Text, type TextTone } from './ui/text'", "import { type TextTone, Text } from './ui/text'"]) {
      expect(importa(sostituite([riga]).testo), riga).toEqual([riga])
    }
  })

  it('il percorso è relativo al file: da components/settings, dalla galleria, dalla radice del renderer', () => {
    expect(importa(sostituite(["import { cn } from '../../lib/utils'"], 'src/renderer/src/components/settings/X.tsx').testo)).toEqual(["import { Text } from '../ui/text'"])
    expect(importa(sostituite([], 'src/renderer/src/galleria/x.tsx').testo)).toEqual(["import { Text } from '../components/ui/text'"])
    expect(importa(sostituite([], 'src/renderer/src/App.tsx').testo)).toEqual(["import { Text } from './components/ui/text'"])
    // dopo l'ultimo import del file, non prima
    const conButton = sostituite(["import { cn } from '../lib/utils'", "import { Button } from './ui/button'"]).testo
    expect(conButton.split('\n').slice(0, 3)).toEqual(["import { cn } from '../lib/utils'", "import { Button } from './ui/button'", "import { Text } from './ui/text'"])
  })

  it('nel file c\'è già un ALTRO Text (un import da altrove, una funzione, una costante): non si tocca niente', () => {
    for (const righe of [["import { Text } from 'un-altro-pacchetto'"], ['function Text() {', '  return null', '}'], ["const Text = () => null"]]) {
      const esito = sostituite(righe)
      expect(esito.sostituzioni, righe.join(' ')).toEqual([])
      expect(esito.saltate.map((s) => s.saltata), righe.join(' ')).toEqual(['nel file c’è già un altro Text (import, funzione o costante): l’import andrebbe a collidere'])
      expect(esito.testo).toBe(conInizio(righe))
    }
  })
})

describe('M2 (migrazione-catalogo): il vocabolario e i file di una corsa', () => {
  it('il vocabolario di Text viene dal suo sorgente: le classi, i dieci tag, il tag di default', () => {
    const vocab = vocabolarioDiTesto(ROOT)
    expect(vocab.tagDefault).toBe('p')
    expect([...vocab.tags].sort()).toEqual(['div', 'figcaption', 'h2', 'h3', 'label', 'legend', 'li', 'p', 'span', 'strong'])
    expect([...vocab.classi].sort()).toEqual(['font-medium', 'font-semibold', 'text-body', 'text-caption', 'text-destructive', 'text-muted-foreground', 'text-page', 'text-reading', 'text-small', 'text-title', 'text-chart-2', 'text-primary', 'text-waiting'].sort())
    // il prodotto scritto con meno prop: truncate e min-w-0 non sono varianti, li decide il codemod
    expect(vocab.prodotti.get('text-caption text-destructive')?.props).toEqual({ size: 'caption', tone: 'destructive' })
    expect(vocab.prodotti.has('')).toBe(false)
    expect(propsDiTesto({ as: 'span', size: 'inherit', truncate: true, shrink: false })).toBe('as="span" size="inherit" truncate shrink={false}')
  })

  it('nel repo si prendono SOLO i file del tetto: il catalogo, i test e la galleria non si toccano', () => {
    expect(fileDellaCorsa().file.length).toBeGreaterThan(50)
    expect(fileDellaCorsa('src/renderer/src/components/BriefCard.tsx').file.map((f) => f.rel)).toEqual(['src/renderer/src/components/BriefCard.tsx'])
    expect(fileDellaCorsa('src/renderer/src/components/ui/text.tsx')).toEqual({ file: [], scartati: 1 })
    const galleria = fileDellaCorsa('src/renderer/src/galleria')
    expect(galleria.file).toEqual([])
    expect(galleria.scartati).toBeGreaterThan(0)
    const settings = fileDellaCorsa('src/renderer/src/components/settings')
    expect(settings.file.every((f) => f.rel.startsWith('src/renderer/src/components/settings/'))).toBe(true)
    expect(settings.scartati).toBe(0)
  })
})

describe('M2 (migrazione-catalogo): la CLI', () => {
  const dir = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-codemod-'))
  afterAll(() => rmSync(dir, { recursive: true, force: true }))
  const sha = (p: string) => createHash('sha256').update(readFileSync(p)).digest('hex')
  const cli = (...args: string[]) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', cwd: ROOT })

  it('--prova <cartella>: non scrive niente; dice quante sostituzioni, in quanti file, quanto scende il tetto, l\'elenco', () => {
    writeFileSync(join(dir, 'Esempio.tsx'), PRIMA)
    // fuori dal repo «./ui/text» non è il modulo di Text: l'import che il campione ha già non si scrive (sarebbe un Text di un altro)
    writeFileSync(join(dir, 'Saltate.tsx'), SALTATE.replace("import { Text, type TextTone } from './ui/text'\n", ''))
    mkdirSync(join(dir, 'vuota'))
    writeFileSync(join(dir, 'vuota', 'Vuota.tsx'), 'export const V = () => <div className="flex">x</div>\n')
    const prima = [sha(join(dir, 'Esempio.tsx')), sha(join(dir, 'Saltate.tsx'))]
    const esito = cli('--prova', dir)
    expect(esito.stderr, esito.stdout).toBe('')
    expect(esito.status).toBe(0)
    expect(esito.stdout).toContain(`codemod «testo» — PROVA su ${dir} (non scrive niente)`)
    expect(esito.stdout).toMatch(/^7 sostituzioni in 2 file su 3 · tetto \d+ → \d+ \(−\d+\)$/m)
    expect(esito.stdout).toContain('per area:')
    expect(esito.stdout).toContain('per file:')
    expect(esito.stdout).toMatch(/^saltate 10: classi fuori vocabolario 2 · className dinamico 2 · tag non ammesso 2 · dentro <Trans> 1 · ref 1 · senza figli 1 · spread 1$/m)
    expect(esito.stdout).toMatch(/^\s+\S+Esempio\.tsx  6  −11$/m)
    expect([sha(join(dir, 'Esempio.tsx')), sha(join(dir, 'Saltate.tsx'))]).toEqual(prima)
  })

  it('--applica <cartella>: scrive i file toccati (e solo quelli), con l\'import; tetto-ui.json non cambia; la seconda corsa non cambia niente', () => {
    const tettoPrima = sha(TETTO)
    const esito = cli('--applica', dir)
    expect(esito.stderr, esito.stdout).toBe('')
    expect(esito.status).toBe(0)
    expect(esito.stdout).toContain('APPLICA')
    expect(esito.stdout).toContain('scritti 2 file')
    expect(esito.stdout).toMatch(/tetto-ui.json già giusto: \d+/)
    expect(readFileSync(join(dir, 'vuota', 'Vuota.tsx'), 'utf8')).toBe('export const V = () => <div className="flex">x</div>\n')
    // com'esempio, ma con l'import assoluto (il file è fuori dal repo)
    expect(readFileSync(join(dir, 'Esempio.tsx'), 'utf8')).toBe(DOPO.replace("import { Text } from './ui/text'", `import { Text } from '${join(ROOT, 'src/renderer/src/components/ui/text')}'`))
    expect(sha(TETTO)).toBe(tettoPrima)
    // idempotente anche dalla CLI
    const seconda = cli('--applica', dir)
    expect(seconda.stdout).toContain('0 sostituzioni in 0 file su 3')
    expect(seconda.stdout).toContain('scritti 0 file')
    expect(readFileSync(join(dir, 'Esempio.tsx'), 'utf8')).toBe(DOPO.replace("import { Text } from './ui/text'", `import { Text } from '${join(ROOT, 'src/renderer/src/components/ui/text')}'`))
  })

  it('un bersaglio che non c\'è si dice; --applica senza bersaglio non si fa; un flag ignoto pure', () => {
    const manca = cli('--prova', join(dir, 'non-ce'))
    expect(manca.status).toBe(1)
    expect(manca.stderr).toContain('non trovo')
    expect(cli('--applica').status).toBe(2)
    expect(cli('--prova', '--scrivi').status).toBe(2)
    expect(cli().status).toBe(2)
  })

  it('--prova sul repo intero: la forma del riepilogo (le cifre cambiano a ogni lotto di M3)', () => {
    const esito = cli('--prova')
    expect(esito.stderr, esito.stdout).toBe('')
    expect(esito.status).toBe(0)
    expect(esito.stdout).toContain(`codemod «testo» — PROVA su tutto il tetto (non scrive niente)`)
    expect(esito.stdout).toMatch(/^\d+ sostituzioni in \d+ file su \d+ · tetto \d+ → \d+ \(−\d+\)$/m)
    expect(esito.stdout).toMatch(/^per area: shell \d+ \(−\d+\) · squadra \d+ \(−\d+\) · impostazioni \d+ \(−\d+\) · elenchi \d+ \(−\d+\) · chat e card \d+ \(−\d+\)$/m)
    expect(esito.stdout).toContain("elenco delle saltate (file:riga · motivo · l'elemento):")
  })

  it('tetto-ui.json è quello che ricalcolano le regole della guardia: rigenerarlo dà gli stessi byte', () => {
    const attuale = readFileSync(TETTO, 'utf8')
    expect(jsonDelTetto(tettoRicalcolato(JSON.parse(attuale)))).toBe(attuale)
  })
})
