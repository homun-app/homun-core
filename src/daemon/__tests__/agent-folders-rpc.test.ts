// fase cartelle-mac (CM1): le RPC del daemon delle cartelle collegate —
// elenco, aggiungi (con il rifiuto IN PAROLE di casa, radice e zone segrete),
// togli, cambia il permesso. Store reale su una temporanea e una casa FINTA
// iniettata nel confine: mai la casa vera, nessuno spawn, nessuna rete.
import { describe, expect, it, beforeAll, afterAll } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, realpathSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../test-tmp'
import { setDataDir, dataDir, db, createAgent, deleteAgent, setSetting } from '../../main/store/db'
import { setFolderBoundaryContextForTests } from '../../main/agent/linked-folders'
import { buildApiMethods } from '../api'
import type { SandbotEvent } from '../../shared/types'

const TMP = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-folders-rpc-'))
// la base dei vincoli è un symlink (/var → /private/var): la casa finta è QUELLA REALE
const BASE = realpathSync.native(TMP)
const HOME = join(BASE, 'macHome') // la casa del Mac (finta)
const DATA = join(BASE, 'data') // la cartella dati di Homun (finta)
const PROJECTS = join(HOME, 'Projects')
const PROGETTO = join(PROJECTS, 'progetto')

const events: SandbotEvent[] = []
const api: Record<string, (p: unknown[]) => unknown> = buildApiMethods(
  (e) => events.push(e),
  { poke: () => undefined } as unknown as Parameters<typeof buildApiMethods>[1]
)

// i gestori lanciano in SINCRONO: le funzioni async li trasformano in rifiuti, come fa il canale RPC
const add = async (id: string, path: string): Promise<unknown> => api['agent-folders:add']!([id, path])
const setMode = async (id: string, path: string, mode: unknown): Promise<unknown> => api['agent-folders:set-mode']!([id, path, mode])
const remove = async (id: string, path: string): Promise<unknown> => api['agent-folders:remove']!([id, path])
const list = async (id: string): Promise<Array<{ path: string; mode: string }>> =>
  ((await api['agent-folders:list']!([id])) as Array<{ path: string; mode: string }>).map(({ path, mode }) => ({ path, mode }))

beforeAll(() => {
  setDataDir(DATA)
  dataDir()
  db()
  setSetting('ui.activeLanguage', 'it') // i rifiuti in parole si leggono in italiano
  for (const d of[PROGETTO, join(HOME, 'Documenti'), join(HOME, '.ssh'), join(HOME, 'Library', 'Keychains')]) mkdirSync(d, { recursive: true })
  symlinkSync(join(HOME, '.ssh'), join(PROJECTS, 'link-ssh'))
  writeFileSync(join(PROGETTO, 'appunti.txt'), 'byte')
  setFolderBoundaryContextForTests({ home: HOME, dataDir: DATA, realpath: (p) => realpathSync.native(p) })
})
afterAll(() => {
  setFolderBoundaryContextForTests(null)
  rmSync(TMP, { recursive: true, force: true })
})

describe('CM1: la tabella agent_folders (migrazione additiva)', () => {
  it('c\'è, con la chiave (bot, cartella), il permesso predefinito read e la data', () => {
    const cols = db().prepare("SELECT name, type, dflt_value, pk FROM pragma_table_info('agent_folders')").all() as Array<{ name: string; type: string; dflt_value: string | null; pk: number }>
    expect(cols.map((c) => c.name)).toEqual(['agent_id', 'path', 'mode', 'added_at'])
    expect(cols.find((c) => c.name === 'mode')).toMatchObject({ type: 'TEXT', dflt_value: "'read'" })
    // chiave PRIMARIA su bot + cartella: una cartella si collega una volta per bot
    expect(cols.filter((c) => c.pk > 0).map((c) => c.name)).toEqual(['agent_id', 'path'])
  })

  it('il doppione non entra: PRIMARY KEY (agent_id, path)', () => {
    const a = createAgent('Bot chiave', '')
    db().prepare('INSERT INTO agent_folders (agent_id, path, added_at) VALUES (?, ?, ?)').run(a.id, '/x', 1)
    expect(() => db().prepare('INSERT INTO agent_folders (agent_id, path, added_at) VALUES (?, ?, ?)').run(a.id, '/x', 2)).toThrow(/UNIQUE/)
  })
})

describe('CM1: le RPC agent-folders:* — aggiungi, elenco, permesso, togli', () => {
  it('aggiungi: una cartella buona entra in sola lettura, col percorso REALE e abbreviato, e l\'elenco la dà', async () => {
    const a = createAgent('Bot cartelle', '')
    const r = (await add(a.id, '~/Projects')) as { path: string; name: string; shortPath: string; mode: string; addedAt: number }
    expect(r).toEqual({ path: PROJECTS, name: 'Projects', shortPath: '~/Projects', mode: 'read', addedAt: expect.any(Number) })
    expect(await list(a.id)).toEqual([{ path: PROJECTS, mode: 'read' }])
  })

  it('il rifiuto IN PAROLE: la casa intera', async () => {
    const a = createAgent('Bot casa', '')
    await expect(add(a.id, '~')).rejects.toThrow(/La casa intera non si collega/)
    await expect(add(a.id, HOME)).rejects.toThrow(/casa intera/i)
    expect(await list(a.id)).toEqual([])
  })

  it('il rifiuto IN PAROLE: la radice e le cartelle di sistema', async () => {
    const a = createAgent('Bot radice', '')
    for (const p of ['/', '/Users', '/System', '/Library', '/Applications']) {
      await expect(add(a.id, p), p).rejects.toThrow(/cartella di sistema/)
    }
    expect(await list(a.id)).toEqual([])
  })

  it('il rifiuto IN PAROLE: le zone segrete — .ssh, il symlink che punta a .ssh, il Keychain, la cartella dati', async () => {
    const a = createAgent('Bot zone', '')
    await expect(add(a.id, '~/.ssh')).rejects.toThrow(/zona privata/)
    // ~/Projects/link-ssh è un link dentro una cartella buona: si risolve in ~/.ssh
    await expect(add(a.id, '~/Projects/link-ssh')).rejects.toThrow(/zona privata/)
    await expect(add(a.id, '~/Library/Keychains')).rejects.toThrow(/zona privata/)
    await expect(add(a.id, DATA)).rejects.toThrow(/zona privata/)
    await expect(add(a.id, '~/Projects/../.ssh')).rejects.toThrow(/\.\./)
    expect(await list(a.id)).toEqual([])
  })

  it('un file non è una cartella; un percorso che manca nemmeno', async () => {
    const a = createAgent('Bot file', '')
    await expect(add(a.id, '~/Projects/progetto/appunti.txt')).rejects.toThrow(/non è una cartella/)
    await expect(add(a.id, '~/Non/esiste')).rejects.toThrow(/non è una cartella/)
    await expect(add(a.id, '')).rejects.toThrow(/Manca il percorso/)
    await expect(add('bot-che-non-ce', '~/Projects')).rejects.toThrow(/non esiste più/)
  })

  it('la stessa cartella due volte è UNA riga (e il permesso scelto resta)', async () => {
    const a = createAgent('Bot due volte', '')
    await add(a.id, PROJECTS)
    await setMode(a.id, PROJECTS, 'write')
    // la seconda volta col ~ e senza canonicalizzare: è la stessa riga
    await add(a.id, '~/Projects')
    expect(await list(a.id)).toEqual([{ path: PROJECTS, mode: 'write' }])
  })

  it('cambia il permesso: read → write → read; un valore che non vale è rifiutato e non scrive', async () => {
    const a = createAgent('Bot permesso', '')
    await add(a.id, '~/Projects')
    const w = (await setMode(a.id, PROJECTS, 'write')) as { path: string; mode: string }
    expect(w).toMatchObject({ path: PROJECTS, mode: 'write' })
    expect(await list(a.id)).toEqual([{ path: PROJECTS, mode: 'write' }])
    // le maiuscole diverse sono la stessa cartella (APFS)
    const r = (await setMode(a.id, PROJECTS.toUpperCase(), 'read')) as { mode: string }
    expect(r.mode).toBe('read')
    await expect(setMode(a.id, PROJECTS, 'admin')).rejects.toThrow(/«read» \(sola lettura\) oppure «write»/)
    await expect(setMode(a.id, PROJECTS, undefined)).rejects.toThrow(/«read»/)
    expect(await list(a.id)).toEqual([{ path: PROJECTS, mode: 'read' }])
    // una cartella che il bot non ha: rifiuto in parole
    await expect(setMode(a.id, join(HOME, 'Documenti'), 'write')).rejects.toThrow(/non è collegata a questo bot/)
  })

  it('togli: la riga sparisce; togliere chi non c\'è è rifiutato in parole', async () => {
    const a = createAgent('Bot togli', '')
    await add(a.id, '~/Documenti')
    expect((await list(a.id)).length).toBe(1)
    expect(await remove(a.id, '~/Documenti')).toEqual({ ok: true })
    expect(await list(a.id)).toEqual([])
    await expect(remove(a.id, '~/Documenti')).rejects.toThrow(/non è collegata a questo bot/)
  })

  it('le cartelle sono del bot: un altro bot non le vede; la stessa cartella si collega a due bot con permessi diversi', async () => {
    const a = createAgent('Bot A', '')
    const b = createAgent('Bot B', '')
    await add(a.id, '~/Projects')
    await add(b.id, '~/Projects')
    await setMode(b.id, PROJECTS, 'write')
    const c = createAgent('Bot C', '')
    expect(await list(a.id)).toEqual([{ path: PROJECTS, mode: 'read' }])
    expect(await list(b.id)).toEqual([{ path: PROJECTS, mode: 'write' }])
    expect(await list(c.id)).toEqual([])
    // togliere ad A non tocca B
    await remove(a.id, PROJECTS)
    expect(await list(a.id)).toEqual([])
    expect(await list(b.id)).toEqual([{ path: PROJECTS, mode: 'write' }])
  })

  it('eliminare il bot porta via le sue cartelle', async () => {
    const a = createAgent('Bot elimina', '')
    await add(a.id, '~/Documenti')
    deleteAgent(a.id)
    expect(await list(a.id)).toEqual([])
    expect((db().prepare('SELECT count(*) AS n FROM agent_folders WHERE agent_id = ?').get(a.id) as { n: number }).n).toBe(0)
  })
})
