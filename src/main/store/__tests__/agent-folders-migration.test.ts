// fase cartelle-mac (CM1): la migrazione della tabella agent_folders è
// ADDITIVA — un DB di prima della fase (senza la tabella) si apre, la trova
// vuota col permesso predefinito, e non perde niente di quel che aveva.
import { describe, expect, it, beforeAll, afterAll } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../../test-tmp'

const TMP = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-folders-migrazione-'))

beforeAll(() => {
  // il DB com'era PRIMA della fase: una tabella qualsiasi con dentro una riga
  const old = new DatabaseSync(join(TMP, 'sandbot.db'))
  old.exec('CREATE TABLE vecchia (id INTEGER PRIMARY KEY, nota TEXT)')
  old.prepare('INSERT INTO vecchia (nota) VALUES (?)').run('resta')
  old.close()
})
afterAll(() => rmSync(TMP, { recursive: true, force: true }))

describe('CM1: migrazione additiva di agent_folders', () => {
  it('un DB di prima si apre, ha agent_folders (vuota, mode = read) e non perde niente', async () => {
    const { setDataDir, db } = await import('../db')
    setDataDir(TMP)
    const tabelle = (db().prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('agent_folders', 'vecchia')").all() as Array<{ name: string }>).map((t) => t.name).sort()
    expect(tabelle).toEqual(['agent_folders', 'vecchia'])
    expect(db().prepare('SELECT nota FROM vecchia').all()).toEqual([{ nota: 'resta' }])
    // la tabella nuova è vuota e pronta: il permesso predefinito è read
    expect(db().prepare('SELECT count(*) AS n FROM agent_folders').get()).toEqual({ n: 0 })
    db().prepare('INSERT INTO agent_folders (agent_id, path, added_at) VALUES (?, ?, ?)').run('bot', '/x', 1)
    expect(db().prepare('SELECT mode FROM agent_folders').get()).toEqual({ mode: 'read' })
  })

  it('riaprirlo non cambia nulla (CREATE TABLE IF NOT EXISTS, idempotente)', async () => {
    const { listAgentFolders, addAgentFolder } = await import('../agent-folders')
    expect(listAgentFolders('bot').map((r) => r.path)).toEqual(['/x'])
    // la riga scritta a mano resta com'era: aggiungere la stessa cartella non la duplica
    expect(addAgentFolder('bot', '/x').mode).toBe('read')
    expect(listAgentFolders('bot').length).toBe(1)
  })
})
