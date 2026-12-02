// fase cartelle-mac (CM2): cerca_file — la ricerca nei file delle CARTELLE
// COLLEGATE (CM1). I motori (rg, mdfind, mdls) entrano INIETTATI: qui sono
// finti e registrano l'argv; mai quelli veri sulla casa. ROSSI prima:
// un risultato di Spotlight in una zona segreta viene scartato; senza
// cartelle collegate il risultato lo dice in parole (e meta.noFolders è il
// punto dove si aggancia la card di CM5).
import { describe, expect, it, beforeAll, afterAll, beforeEach, vi } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../../test-tmp'

const TMP = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-file-search-'))
// la base dei vincoli è un symlink (/var → /private/var): la casa finta è QUELLA REALE
const BASE = realpathSync.native(TMP)
const HOME = join(BASE, 'macHome')
const DATA = join(BASE, 'data')
const PROGETTO = join(HOME, 'Projects', 'progetto')
const DOCUMENTI = join(HOME, 'Documenti')

vi.mock('../../store/db', () => ({ dataDir: () => DATA }))

const pure = await import('../file-search')
const { executeTool } = await import('../tools')

/** Gli argv ricevuti dai motori finti, nell'ordine. */
const CALLS: string[][] = []
interface Fake { stdout: string; exitCode: number; error?: Error; hang?: boolean }
/** Le risposte per motore e cartella: chi cerca in una cartella riceve la sua risposta. */
const RISPOSTE = new Map<string, Fake>()
const fake = (nome: string) => async (argv: string[], opts: { timeoutMs: number }): Promise<{ stdout: string; exitCode: number; timedOut?: boolean }> => {
  CALLS.push([nome, ...argv])
  const cartella = nome === 'mdfind' ? argv[argv.indexOf('-onlyin') + 1]! : argv[argv.length - 1]!
  const r = RISPOSTE.get(`${nome}|${cartella}`) ?? { stdout: '', exitCode: nome === 'rg' ? 1 : 0 }
  if (r.error) throw r.error
  if (r.hang) return new Promise((_ok, ko) => { setTimeout(() => ko(new Error('tempo scaduto')), opts.timeoutMs) })
  return { stdout: r.stdout, exitCode: r.exitCode }
}
const deps = (extra: Record<string, unknown> = {}) => ({
  ctx: { home: HOME, dataDir: DATA, realpath: (p: string): string => realpathSync.native(p) },
  rg: fake('rg'),
  mdfind: fake('mdfind'),
  mdls: fake('mdls'),
  ...extra
})

beforeAll(() => {
  for (const d of [PROGETTO, DOCUMENTI, join(HOME, '.ssh'), join(HOME, 'Library', 'Mail')]) mkdirSync(d, { recursive: true })
  mkdirSync(DATA, { recursive: true })
  symlinkSync(join(HOME, '.ssh'), join(PROGETTO, 'link-ssh'))
})
afterAll(() => rmSync(TMP, { recursive: true, force: true }))
beforeEach(() => {
  CALLS.length = 0
  RISPOSTE.clear()
  RISPOSTE.set(`mdls|${PROGETTO}`, { stdout: '1\n', exitCode: 0 })
  RISPOSTE.set(`mdls|${DOCUMENTI}`, { stdout: '1\n', exitCode: 0 })
})

describe('CM2: cerca_file — senza cartelle collegate', () => {
  it('il risultato dice IN PAROLE che il bot non ha cartelle (nessun motore parte) e meta.noFolders è il gancio della card di CM5', async () => {
    const r = await pure.searchFiles('bot-senza', { query: 'fattura' }, deps({ folders: [] }))
    expect(r.ok).toBe(false)
    expect(r.output).toMatch(/No folder is linked to this bot/)
    expect(r.output).toMatch(/ask the user/i)
    expect(r.meta).toMatchObject({ noFolders: true })
    expect(CALLS).toEqual([])
  })

  it('CM5: una cartella concessa per il turno (deps.turnFolders) vale come collegata, senza stare nel DB', async () => {
    const r = await pure.searchFiles('bot', { query: 'fattura' }, deps({ folders: [], turnFolders: [DOCUMENTI] }))
    expect(r.ok).toBe(true)
    expect(r.meta).not.toMatchObject({ noFolders: true })
    expect(CALLS.some((c) => c[0] === 'rg' && c[c.length - 1] === DOCUMENTI)).toBe(true)
  })

  it('dal loop: executeTool("cerca_file") rende output e meta della ricerca (qui il modulo è finto: nessun motore vero)', async () => {
    vi.doMock('../file-search', () => ({ searchFiles: async () => pure.noFoldersOutcome() }))
    try {
      const r = await executeTool('bot-senza', 'cerca_file', { query: 'fattura' })
      expect(r.output).toMatch(/No folder is linked to this bot/)
      expect(r.meta).toMatchObject({ noFolders: true })
    } finally {
      vi.doUnmock('../file-search')
    }
  })
})

describe('CM2: cerca_file — per nome (rg --files con glob, senza maiuscole)', () => {
  it('argv: --files, il glob del nome e quello delle cartelle che lo contengono, una volta per cartella; i risultati passano dal confine', async () => {
    RISPOSTE.set(`rg|${PROGETTO}`, { stdout: [join(PROGETTO, 'idra', 'README.md'), join(PROGETTO, 'idra-notes.txt'), join(PROGETTO, '.env'), join(PROGETTO, 'link-ssh', 'id_rsa'), join(PROGETTO, 'Idra', 'Main.PDF')].join('\n') + '\n', exitCode: 0 })
    RISPOSTE.set(`rg|${DOCUMENTI}`, { stdout: join(DOCUMENTI, 'IDRA-2026.xlsx') + '\n', exitCode: 0 })
    const r = await pure.searchFiles('bot', { query: 'idra' }, deps({ folders: [PROGETTO, DOCUMENTI] }))
    expect(r.ok).toBe(true)
    // il nome: i file che si chiamano così e tutto quello che sta in una cartella che si chiama così
    expect(CALLS).toEqual([
      ['rg', '--files', '--iglob', '**/*idra*/**', '--iglob', '*idra*', '--', PROGETTO],
      ['rg', '--files', '--iglob', '**/*idra*/**', '--iglob', '*idra*', '--', DOCUMENTI]
    ])
    // .env e il link che punta in .ssh sono fuori; il resto dentro, in ordine
    // l'ordine è quello dei percorsi reali (Documents prima di Projects)
    expect(r.results).toEqual(['~/Documenti/IDRA-2026.xlsx', '~/Projects/progetto/idra-notes.txt', '~/Projects/progetto/Idra/Main.PDF', '~/Projects/progetto/idra/README.md'])
    expect(r.discarded).toBe(2)
    expect(r.output).toContain('~/Projects/progetto/idra/README.md')
    expect(r.output).toContain('~/Documenti/IDRA-2026.xlsx')
    expect(r.output).not.toContain('.env')
    expect(r.output).not.toContain('id_rsa')
  })

  it('i caratteri del glob nel testo cercato si annacquano (restano letterali) e «..» non si scrive', async () => {
    const r = await pure.searchFiles('bot', { query: 'a*b?c[d]' }, deps({ folders: [PROGETTO] }))
    expect(r.ok).toBe(true)
    expect(CALLS[0]!.slice(1, 6)).toEqual(['--files', '--iglob', '**/*a\\*b\\?c\\[d\\]*/**', '--iglob', '*a\\*b\\?c\\[d\\]*'])
    CALLS.length = 0
    const p = await pure.searchFiles('bot', { query: 'x', cartella: '~/Projects/../.ssh' }, deps({ folders: [PROGETTO] }))
    expect(p.ok).toBe(false)
    expect(p.output).toMatch(/not one of the folders linked/)
    expect(CALLS).toEqual([])
  })
})

describe('CM2: cerca_file — per contenuto (rg -l nei testi, Spotlight per PDF e Office)', () => {
  it('argv: rg -l -i -F col testo; mdls legge l’indice della cartella; mdfind -onlyin UNA volta per cartella, col testo nel contenuto', async () => {
    RISPOSTE.set(`rg|${PROGETTO}`, { stdout: join(PROGETTO, 'appunti.txt') + '\n', exitCode: 0 })
    RISPOSTE.set(`rg|${DOCUMENTI}`, { stdout: '', exitCode: 1 })
    RISPOSTE.set(`mdfind|${PROGETTO}`, { stdout: join(PROGETTO, 'Fattura eBay.pdf') + '\n' + join(PROGETTO, 'appunti.txt') + '\n', exitCode: 0 })
    RISPOSTE.set(`mdfind|${DOCUMENTI}`, { stdout: '', exitCode: 0 })
    const r = await pure.searchFiles('bot', { query: 'cose di ebay', tipo: 'contenuto' }, deps({ folders: [PROGETTO, DOCUMENTI] }))
    expect(r.ok).toBe(true)
    expect(CALLS).toEqual([
      ['rg', '-l', '-i', '-F', '--', 'cose di ebay', PROGETTO],
      ['mdls', '-name', 'kMDItemFSIsContentIndexed', '-raw', PROGETTO],
      ['mdfind', '-onlyin', PROGETTO, 'kMDItemTextContent == "*cose di ebay*"cd'],
      ['rg', '-l', '-i', '-F', '--', 'cose di ebay', DOCUMENTI],
      ['mdls', '-name', 'kMDItemFSIsContentIndexed', '-raw', DOCUMENTI],
      ['mdfind', '-onlyin', DOCUMENTI, 'kMDItemTextContent == "*cose di ebay*"cd']
    ])
    // il testo l'ha trovato rg; il PDF da Spotlight; appunti.txt non si raddoppia (l'ordine è dei percorsi reali)
    expect(r.results).toEqual(['~/Projects/progetto/appunti.txt', '~/Projects/progetto/Fattura eBay.pdf'])
    expect(r.output).toMatch(/Spotlight: 1/)
  })

  it('ROSSO: un risultato di Spotlight in una zona segreta viene SCARTATO (l’indice non conosce le zone), e il risultato lo dice', async () => {
    RISPOSTE.set(`mdfind|${PROGETTO}`, { stdout: [join(HOME, '.ssh', 'chiavi.pdf'), join(DATA, 'token.docx'), join(HOME, 'Library', 'Mail', 'Posta.pdf'), join(HOME, 'Library', 'Keychains', 'x.pdf'), join(PROGETTO, 'preventivo.pdf')].join('\n') + '\n', exitCode: 0 })
    const r = await pure.searchFiles('bot', { query: 'segreto', tipo: 'contenuto' }, deps({ folders: [PROGETTO] }))
    expect(r.ok).toBe(true)
    expect(r.results).toEqual(['~/Projects/progetto/preventivo.pdf'])
    expect(r.discarded).toBe(4)
    expect(r.output).toContain('preventivo.pdf')
    for (const vietato of ['.ssh', 'chiavi.pdf', 'token.docx', 'Mail', 'Keychains']) expect(r.output).not.toContain(vietato)
    expect(r.output).toMatch(/4 results in private areas .*were discarded/)
  })

  it('Spotlight dà anche percorsi FUORI dalle cartelle collegate (-onlyin non basta: un link, un indice stantio): quelli fuori si scartano', async () => {
    RISPOSTE.set(`mdfind|${PROGETTO}`, { stdout: join(HOME, 'Documenti', 'fuori.pdf') + '\n' + join(PROGETTO, 'dentro.pdf') + '\n', exitCode: 0 })
    const r = await pure.searchFiles('bot', { query: 'x', tipo: 'contenuto' }, deps({ folders: [PROGETTO] }))
    expect(r.results).toEqual(['~/Projects/progetto/dentro.pdf'])
    expect(r.discarded).toBe(1)
  })

  it('Spotlight entra solo per PDF e Office: un .txt o un .png dell’indice non si aggiungono (il testo lo cerca rg)', async () => {
    RISPOSTE.set(`mdfind|${PROGETTO}`, { stdout: [join(PROGETTO, 'a.txt'), join(PROGETTO, 'b.png'), join(PROGETTO, 'c.docx'), join(PROGETTO, 'd.XLSX'), join(PROGETTO, 'e.pptx'), join(PROGETTO, 'f.odt')].join('\n') + '\n', exitCode: 0 })
    const r = await pure.searchFiles('bot', { query: 'x', tipo: 'contenuto' }, deps({ folders: [PROGETTO] }))
    expect(r.results).toEqual(['~/Projects/progetto/c.docx', '~/Projects/progetto/d.XLSX', '~/Projects/progetto/e.pptx', '~/Projects/progetto/f.odt'])
  })

  it('la cartella non è indicizzata (mdls dice 0): si ripiega su rg e LO DICE nel risultato; mdfind non parte', async () => {
    RISPOSTE.set(`mdls|${PROGETTO}`, { stdout: '0\n', exitCode: 0 })
    const r = await pure.searchFiles('bot', { query: 'x', tipo: 'contenuto' }, deps({ folders: [PROGETTO] }))
    expect(r.ok).toBe(true)
    expect(CALLS.map((c) => c[0])).toEqual(['rg', 'mdls'])
    expect(r.output).toMatch(/Spotlight does not index ~\/Projects\/progetto/)
    expect(r.output).toMatch(/PDF and Office/)
  })

  it('Spotlight non risponde (mdfind esce male, o non parte): lo dice nel risultato, quel che ha trovato rg resta', async () => {
    RISPOSTE.set(`mdfind|${PROGETTO}`, { stdout: '', exitCode: 1 })
    const r = await pure.searchFiles('bot', { query: 'x', tipo: 'contenuto' }, deps({ folders: [PROGETTO] }))
    expect(r.output).toMatch(/Spotlight did not answer for ~\/Projects\/progetto/)
    CALLS.length = 0
    RISPOSTE.set(`mdfind|${PROGETTO}`, { stdout: '', exitCode: 1, error: new Error('spawn mdfind ENOENT') })
    RISPOSTE.set(`rg|${PROGETTO}`, { stdout: join(PROGETTO, 'a.txt') + '\n', exitCode: 0 })
    const r2 = await pure.searchFiles('bot', { query: 'x', tipo: 'contenuto' }, deps({ folders: [PROGETTO] }))
    expect(r2.results).toEqual(['~/Projects/progetto/a.txt'])
    expect(r2.output).toMatch(/Spotlight did not answer/)
  })

  it('rg che esce male (exit 2) lo dice; exit 1 è «niente» e non è un errore', async () => {
    RISPOSTE.set(`rg|${PROGETTO}`, { stdout: '', exitCode: 2 })
    const r = await pure.searchFiles('bot', { query: 'x' }, deps({ folders: [PROGETTO] }))
    expect(r.ok).toBe(true)
    expect(r.results).toEqual([])
    expect(r.output).toMatch(/rg failed for ~\/Projects\/progetto/)
    RISPOSTE.set(`rg|${PROGETTO}`, { stdout: '', exitCode: 1 })
    const r2 = await pure.searchFiles('bot', { query: 'x' }, deps({ folders: [PROGETTO] }))
    expect(r2.output).toMatch(/Found 0/)
    expect(r2.output).not.toMatch(/rg failed/)
  })
})

describe('CM2: cerca_file — cartella, argomenti e tetto', () => {
  it('cartella: fuori da quelle collegate è un rifiuto in parole (con l’elenco); una collegata, o una DENTRO una collegata, restringe la ricerca a quella', async () => {
    const d = deps({ folders: [PROGETTO, DOCUMENTI] })
    const no = await pure.searchFiles('bot', { query: 'x', cartella: '~/Projects/altro' }, d)
    expect(no.ok).toBe(false)
    expect(no.output).toMatch(/not one of the folders linked to this bot/)
    expect(no.output).toContain('~/Projects/progetto')
    expect(no.output).toContain('~/Documenti')
    expect(CALLS).toEqual([])
    CALLS.length = 0
    const si = await pure.searchFiles('bot', { query: 'x', cartella: DOCUMENTI.toUpperCase() }, d)
    expect(si.ok).toBe(true)
    expect(CALLS).toEqual([['rg', '--files', '--iglob', '**/*x*/**', '--iglob', '*x*', '--', DOCUMENTI]])
    expect(si.output).toMatch(/in 1 linked folder/)
    CALLS.length = 0
    // una cartella DENTRO una collegata (il caso eBay: ~/Projects è collegata, si cerca in ~/Projects/progetto)
    const sotto = await pure.searchFiles('bot', { query: 'x', cartella: '~/Projects/progetto', tipo: 'contenuto' }, d)
    expect(sotto.ok).toBe(true)
    expect(CALLS[0]).toEqual(['rg', '-l', '-i', '-F', '--', 'x', PROGETTO])
    expect(CALLS.map((c) => c[0])).toEqual(['rg', 'mdls', 'mdfind'])
  })

  it('argomenti: senza query è un errore in parole; tipo che non vale è un errore; il tipo predefinito è nome', async () => {
    const d = deps({ folders: [PROGETTO] })
    expect((await pure.searchFiles('bot', {}, d)).output).toMatch(/query is required/)
    expect((await pure.searchFiles('bot', { query: '   ' }, d)).output).toMatch(/query is required/)
    expect((await pure.searchFiles('bot', { query: 'x', tipo: 'pdf' }, d)).output).toMatch(/tipo must be nome .* or contenuto/)
    expect(CALLS).toEqual([])
    await pure.searchFiles('bot', { query: 'x' }, d)
    expect(CALLS[0]!.slice(1, 2)).toEqual(['--files'])
  })

  it('tetto: 200 risultati, e il risultato dice quanti ce ne sono in più', async () => {
    RISPOSTE.set(`rg|${PROGETTO}`, { stdout: Array.from({ length: 250 }, (_, i) => join(PROGETTO, `f${String(i).padStart(3, '0')}.txt`)).join('\n') + '\n', exitCode: 0 })
    const r = await pure.searchFiles('bot', { query: 'f' }, deps({ folders: [PROGETTO] }))
    expect(r.results).toHaveLength(200)
    expect(r.truncated).toBe(50)
    expect(r.output).toMatch(/\(\+50 more not shown/)
    expect(r.output).toContain('f199.txt')
    expect(r.output).not.toContain('f200.txt')
    expect(r.meta).toMatchObject({ fileSearch: true, count: 200, truncated: 50 })
  })

  it('20 secondi per chiamata: un motore che non risponde viene interrotto e il risultato lo dice', async () => {
    RISPOSTE.set(`rg|${PROGETTO}`, { stdout: '', exitCode: 0, hang: true })
    const r = await pure.searchFiles('bot', { query: 'x' }, deps({ folders: [PROGETTO], timeoutMs: 40 }))
    expect(r.ok).toBe(true)
    expect(r.results).toEqual([])
    expect(r.output).toMatch(/stopped after \d+ s/)
    expect(pure.FILE_SEARCH_TIMEOUT_MS).toBe(20_000)
    expect(pure.FILE_SEARCH_MAX_RESULTS).toBe(200)
  })

  it('dal loop: executeTool("cerca_file") chiama searchFiles(agentId, input) e rende output e meta (nessun motore vero: il modulo è finto)', async () => {
    const searchFiles = vi.fn(async () => ({ ok: true, output: 'Found 1 file (name search "x" in 1 linked folder: ~/Projects):', results: ['~/Projects/x.txt'], discarded: 0, truncated: 0, meta: { fileSearch: true, tipo: 'nome', folders: ['~/Projects'], count: 1, truncated: 0, discarded: 0 } }))
    vi.doMock('../file-search', () => ({ searchFiles }))
    try {
      const r = await executeTool('bot', 'cerca_file', { query: 'x' })
      expect(searchFiles).toHaveBeenCalledWith('bot', { query: 'x' }, { turnFolders: [] })
      expect(r.output).toContain('Found 1 file')
      expect(r.meta).toMatchObject({ fileSearch: true, count: 1 })
    } finally {
      vi.doUnmock('../file-search')
    }
  })
})

describe('CM7: searchEngine dietro l\'interfaccia per OS (host-engines.ts)', () => {
  it('solo macOS ha il motore: altrove null, e defaultRunners(null) dà rg SENZA Spotlight', async () => {
    const { hostSearchEngine, defaultRunnersOf } = await import('../host-engines')
    expect(hostSearchEngine('darwin')?.spotlight).toBe(true)
    expect(hostSearchEngine('linux')).toBeNull()
    expect(hostSearchEngine('win32')).toBeNull()
    const r = defaultRunnersOf(null)
    expect(typeof r.rg).toBe('function')
    expect(r.mdfind).toBeNull()
    expect(r.mdls).toBeNull()
    const mac = hostSearchEngine('darwin')!.runners()
    expect(typeof mac.mdfind).toBe('function')
    expect(typeof mac.mdls).toBe('function')
  })

  it('senza Spotlight (OS senza): cerca_file per contenuto resta su rg e lo DICE nel risultato (non «non indicizzata»)', async () => {
    RISPOSTE.set(`rg|${PROGETTO}`, { stdout: `${join(PROGETTO, 'a.txt')}\n`, exitCode: 0 })
    const r = await pure.searchFiles('bot', { query: 'fattura', tipo: 'contenuto' }, deps({ folders: [PROGETTO], mdfind: null, mdls: null }))
    expect(r.ok).toBe(true)
    expect(r.output).toMatch(/Spotlight is not available on this system/)
    expect(r.output).not.toMatch(/does not index/)
    expect(CALLS.some((c) => c[0] === 'rg' && c[1] === '-l')).toBe(true)
    expect(CALLS.some((c) => c[0] === 'mdfind' || c[0] === 'mdls')).toBe(false)
  })
})
