// fase cartelle-mac (CM4): scrivi_file — la scrittura di TESTO nelle cartelle
// collegate in SCRITTURA. ROSSI prima: cartella in sola lettura → rifiuto in
// parole che dice come cambiare il permesso; sostituzione → il vecchio va nel
// Cestino con un runner trash FINTO (mai /usr/bin/trash vero), e se il
// Cestino non riesce niente si scrive; un symlink in uscita → rifiuto; il
// confine si ricontrolla SUBITO PRIMA di scrivere, dopo l'approvazione (tra
// la card e il clic un percorso può diventare un link verso una zona
// segreta). Nessuna casa vera: la casa è finta, sotto la temporanea della
// base dei vincoli.
import { describe, expect, it, beforeAll, afterAll, beforeEach, vi } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, realpathSync, writeFileSync, readFileSync, existsSync, renameSync } from 'node:fs'
import { basename, join } from 'node:path'
import { TEST_TMP_BASE } from '../../../test-tmp'
import type { WritePlan } from '../file-write'

const TMP = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-file-write-'))
const BASE = realpathSync.native(TMP)
const HOME = join(BASE, 'macHome')
const DATA = join(BASE, 'data')
const DOCUMENTI = join(HOME, 'Documenti') // sola lettura
const FATTURE = join(HOME, 'Fatture') // lettura e scrittura
const PROGETTO = join(HOME, 'Projects', 'progetto') // lettura e scrittura
const CESTINO = join(BASE, 'cestino') // dove finiscono i file che il trash finto «cestina»

vi.mock('../../store/db', () => ({ dataDir: () => DATA }))

const pure = await import('../file-write')
const ctx = { home: HOME, dataDir: DATA, realpath: (p: string): string => realpathSync.native(p) }
const LINKED = [
  { path: DOCUMENTI, mode: 'read' as const },
  { path: FATTURE, mode: 'write' as const },
  { path: PROGETTO, mode: 'write' as const }
]
/** Gli argv ricevuti dal trash finto. */
const CALLS: string[][] = []
let trashExit = 0
let trashHang = false
const trash = async (argv: string[], opts: { timeoutMs: number }): Promise<{ stdout: string; exitCode: number; timedOut?: boolean }> => {
  CALLS.push(argv)
  if (trashHang) return new Promise((_ok, ko) => setTimeout(() => ko(new Error('tempo scaduto')), opts.timeoutMs))
  // come /usr/bin/trash: il file SPARISCE dal suo posto e finisce nel Cestino (finto)
  if (trashExit === 0) renameSync(argv[0]!, join(CESTINO, `${CALLS.length}-${basename(argv[0]!)}`))
  return { stdout: '', exitCode: trashExit }
}
const deps = (extra: Record<string, unknown> = {}) => ({ ctx, folders: LINKED, trash, ...extra })
const prep = (input: Record<string, unknown>, extra: Record<string, unknown> = {}) => pure.prepareFileWrite('bot', input, deps(extra))
const run = (plan: WritePlan, input: Record<string, unknown>, extra: Record<string, unknown> = {}) => pure.runFileWrite('bot', plan, input, deps(extra))
const short = (p: string): string => '~' + p.slice(HOME.length)

beforeAll(() => {
  for (const d of [CESTINO, DOCUMENTI, FATTURE, PROGETTO, join(HOME, '.ssh'), join(HOME, 'Downloads'), join(HOME, 'Library', 'Mail')]) mkdirSync(d, { recursive: true })
  symlinkSync(join(HOME, '.ssh'), join(FATTURE, 'link-ssh'))
  writeFileSync(join(HOME, '.ssh', 'id_rsa'), 'CHIAVE')
  writeFileSync(join(HOME, 'Downloads', 'fuori.txt'), 'fuori')
})
afterAll(() => rmSync(TMP, { recursive: true, force: true }))
beforeEach(() => {
  CALLS.length = 0
  trashExit = 0
  trashHang = false
})

describe('CM4: scrivi_file — dove si può scrivere', () => {
  it('cartella in sola lettura → rifiuto in parole che dice come cambiare il permesso (e niente viene scritto)', async () => {
    const r = await prep({ percorso: '~/Documenti/nota.txt', contenuto: 'ciao' })
    expect(r.ok).toBe(false)
    if (r.ok) throw new Error('rospo')
    expect(r.error).toContain(short(DOCUMENTI))
    expect(r.error).toMatch(/read-only|sola lettura/i)
    expect(r.error).toMatch(/Lettura e scrittura|write/)
    expect(existsSync(join(DOCUMENTI, 'nota.txt'))).toBe(false)
  })

  it('fuori da tutte le cartelle, «..», un .env, un symlink verso una zona segreta: rifiuti in parole', async () => {
    for (const percorso of ['~/Downloads/fuori2.txt', '~/Fatture/../.ssh/id_rsa', '~/Fatture/.env', '~/Fatture/link-ssh/id_rsa', '~/Fatture/link-ssh/nuova.txt', '~/.ssh/nuova.txt']) {
      const r = await prep({ percorso, contenuto: 'x' })
      expect(r.ok, percorso).toBe(false)
      if (!r.ok) expect(r.error).toMatch(/refused|not allowed|outside/i)
    }
    expect(readFileSync(join(HOME, '.ssh', 'id_rsa'), 'utf8')).toBe('CHIAVE')
    expect(existsSync(join(HOME, '.ssh', 'nuova.txt'))).toBe(false)
  })

  it('argomenti: percorso e contenuto servono; un formato Office o binario si rifiuta proponendo .md o .csv; il testo passa', async () => {
    expect((await prep({ contenuto: 'x' })).ok).toBe(false)
    expect((await prep({ percorso: '~/Fatture/a.txt' })).ok).toBe(false)
    for (const nome of ['relazione.docx', 'dati.xlsx', 'foto.png', 'archivio.zip', 'documento.pdf']) {
      const r = await prep({ percorso: `~/Fatture/${nome}`, contenuto: 'x' })
      expect(r.ok, nome).toBe(false)
      if (!r.ok) {
        expect(r.error).toMatch(/text only|solo testo/i)
        expect(r.error).toMatch(/\.md/)
        expect(r.error).toMatch(/\.csv/)
      }
    }
    for (const nome of ['a.txt', 'b.md', 'c.csv', 'd.json', 'e.py', 'f.html', 'g.yaml']) {
      expect((await prep({ percorso: `~/Fatture/${nome}`, contenuto: 'x' })).ok, nome).toBe(true)
    }
  })

  it('la cartella che non c\'è, o un percorso che è una cartella: rifiuto in parole', async () => {
    expect((await prep({ percorso: '~/Fatture/manca/a.txt', contenuto: 'x' })).ok).toBe(false)
    expect((await prep({ percorso: '~/Fatture', contenuto: 'x' })).ok).toBe(false)
  })
})

describe('CM4: scrivi_file — la card e la scrittura (dopo il clic)', () => {
  it('file nuovo: il piano ha percorso, dimensione e prime righe; la scrittura scrive e NON chiama il Cestino', async () => {
    const contenuto = '# Titolo\n\nPrima riga del file.\nSeconda riga.\n'
    const p = await prep({ percorso: '~/Fatture/nuovo.md', contenuto })
    expect(p.ok).toBe(true)
    if (!p.ok) throw new Error('rospo')
    expect(p.plan).toMatchObject({ path: join(FATTURE, 'nuovo.md'), folder: FATTURE, size: Buffer.byteLength(contenuto), replacing: false })
    expect(p.plan.preview.slice(0, 3)).toEqual(['# Titolo', '', 'Prima riga del file.'])
    const r = await run(p.plan, { percorso: '~/Fatture/nuovo.md', contenuto })
    expect(r.written).toBe(true)
    expect(r.output).toContain(short(join(FATTURE, 'nuovo.md')))
    expect(readFileSync(join(FATTURE, 'nuovo.md'), 'utf8')).toBe(contenuto)
    expect(CALLS).toEqual([])
  })

  it('sostituzione: il VECCHIO va nel Cestino (runner finto: argv puro col percorso reale) e poi si scrive il nuovo', async () => {
    writeFileSync(join(FATTURE, 'vecchio.txt'), 'versione vecchia')
    const p = await prep({ percorso: join(FATTURE, 'vecchio.txt').toUpperCase(), contenuto: 'versione nuova' })
    expect(p.ok && p.plan.replacing).toBe(true)
    const r = await run(p.ok ? p.plan : ({} as WritePlan), { percorso: join(FATTURE, 'vecchio.txt').toUpperCase(), contenuto: 'versione nuova' })
    expect(CALLS).toEqual([[join(FATTURE, 'vecchio.txt')]])
    expect(r.written).toBe(true)
    expect(readFileSync(join(FATTURE, 'vecchio.txt'), 'utf8')).toBe('versione nuova')
    expect(r.output).toMatch(/Trash|Cestino/)
  })

  it('se il Cestino non riesce la scrittura NON avviene: il vecchio resta com\'era (exit ≠ 0, o che scade)', async () => {
    writeFileSync(join(FATTURE, 'resta.txt'), 'versione vecchia')
    const input = { percorso: '~/Fatture/resta.txt', contenuto: 'versione nuova' }
    const p = await prep(input)
    expect(p.ok && p.plan.replacing).toBe(true)
    trashExit = 1
    const ko = await run(p.ok ? p.plan : ({} as WritePlan), input)
    expect(ko.written).toBe(false)
    expect(ko.output).toMatch(/Trash|Cestino/)
    expect(readFileSync(join(FATTURE, 'resta.txt'), 'utf8')).toBe('versione vecchia')
    trashExit = 0
    trashHang = true
    const lento = await run(p.ok ? p.plan : ({} as WritePlan), input, { trashTimeoutMs: 80 })
    expect(lento.written).toBe(false)
    expect(readFileSync(join(FATTURE, 'resta.txt'), 'utf8')).toBe('versione vecchia')
  })

  it('IL RICONTROLLO PRIMA DI SCRIVERE: la cartella diventa un link verso una zona segreta → niente scritto, niente Cestino, rifiuto in parole', async () => {
    const input = { percorso: '~/Projects/progetto/fatto.md', contenuto: 'contenuto' }
    const p = await prep(input)
    expect(p.ok).toBe(true)
    // tra la card e il clic: la cartella diventa un symlink verso la posta
    const spostata = join(BASE, 'progetto-spostata')
    renameSync(PROGETTO, spostata)
    symlinkSync(join(HOME, 'Library', 'Mail'), PROGETTO)
    try {
      const r = await run(p.ok ? p.plan : ({} as WritePlan), input)
      expect(r.written).toBe(false)
      expect(r.output).toMatch(/changed|cambiato|after the approval|approvazione/i)
      expect(existsSync(join(HOME, 'Library', 'Mail', 'fatto.md'))).toBe(false)
      expect(CALLS).toEqual([])
    } finally {
      rmSync(PROGETTO, { recursive: true, force: true })
      renameSync(spostata, PROGETTO)
    }
  })

  it('IL RICONTROLLO PRIMA DI SCRIVERE: il file da sostituire diventa un link verso fuori → niente scritto', async () => {
    writeFileSync(join(FATTURE, 'bersaglio.txt'), 'vecchio')
    const input = { percorso: '~/Fatture/bersaglio.txt', contenuto: 'nuovo' }
    const p = await prep(input)
    expect(p.ok && p.plan.replacing).toBe(true)
    // tra la card e il clic: il file diventa un link verso un file fuori dalle cartelle
    rmSync(join(FATTURE, 'bersaglio.txt'))
    symlinkSync(join(HOME, 'Downloads', 'fuori.txt'), join(FATTURE, 'bersaglio.txt'))
    const r = await run(p.ok ? p.plan : ({} as WritePlan), input)
    expect(r.written).toBe(false)
    expect(readFileSync(join(HOME, 'Downloads', 'fuori.txt'), 'utf8')).toBe('fuori')
    expect(CALLS).toEqual([])
  })

  it('IL RICONTROLLO PRIMA DI SCRIVERE: da «file nuovo» a «sostituisce» senza un nuovo consenso → niente scritto', async () => {
    const input = { percorso: '~/Fatture/apparso.txt', contenuto: 'nuovo' }
    const p = await prep(input)
    expect(p.ok && p.plan.replacing).toBe(false)
    writeFileSync(join(FATTURE, 'apparso.txt'), 'appreso nel frattempo')
    const r = await run(p.ok ? p.plan : ({} as WritePlan), input)
    expect(r.written).toBe(false)
    expect(readFileSync(join(FATTURE, 'apparso.txt'), 'utf8')).toBe('appreso nel frattempo')
    expect(CALLS).toEqual([])
  })
})
