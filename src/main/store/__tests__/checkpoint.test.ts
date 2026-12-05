// Fase prove-rilascio (A — decisione di Fabio del 4/12): il checkpoint del WAL
// con l'ESITO letto. SQLite NON lancia un errore se un altro lettore tiene
// aperto uno snapshot: PRAGMA wal_checkpoint(TRUNCATE) restituisce una riga
// (busy, log, checkpointed) e con busy = 1 il WAL NON è stato troncato — con
// exec() quella riga si perde e un «occupato» passerebbe per riuscito.
// Database WAL VERO su file in una mkdtemp di TEST_TMP_BASE (mai :memory:).
import { describe, expect, it, beforeAll, afterAll } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { checkpointTruncate } from '../checkpoint'
import { TEST_TMP_BASE } from '../../../test-tmp'

let dir: string
const file = () => join(dir, 'x.db')
/** i byte del file -wal (0 se non c'è: SQLite lo cancella o lo tronca a piacere) */
const walSize = () => {
  try { return statSync(file() + '-wal').size } catch { return 0 }
}

beforeAll(() => { dir = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-checkpoint-')) })
afterAll(() => rmSync(dir, { recursive: true, force: true }))

/** una connessione come open() in db.ts (WAL, busy_timeout, secure_delete) */
function open(): DatabaseSync {
  const w = new DatabaseSync(file())
  w.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 200; PRAGMA secure_delete = ON; CREATE TABLE IF NOT EXISTS t(a TEXT)')
  return w
}
function fill(w: DatabaseSync, rows = 200): void {
  const ins = w.prepare('INSERT INTO t VALUES (?)')
  for (let i = 0; i < rows; i++) ins.run(`riga-${i}-` + 'x'.repeat(300))
}
/** un SECONDO lettore con una transazione di lettura aperta (lo snapshot tenuto) */
function readerWithSnapshot(): DatabaseSync {
  const r = new DatabaseSync(file())
  r.exec('BEGIN')
  r.prepare('SELECT count(*) FROM t').get()
  return r
}

describe('checkpointTruncate — PRAGMA wal_checkpoint(TRUNCATE) con l\'esito letto', () => {
  it('senza lettori: ok true, busy 0, e il file -wal a 0 byte', () => {
    const w = open()
    try {
      fill(w)
      expect(walSize()).toBeGreaterThan(0)
      const r = checkpointTruncate(w)
      expect(r.busy).toBe(0)
      expect(r.ok).toBe(true)
      expect(walSize()).toBe(0)
    } finally { w.close() }
  })

  it('con un secondo lettore che tiene aperta una transazione: ok false, busy 1, e il WAL NON è troncato', () => {
    const w = open()
    const reader = readerWithSnapshot()
    try {
      fill(w)
      const before = walSize()
      expect(before).toBeGreaterThan(0)
      const r = checkpointTruncate(w)
      expect(r.ok).toBe(false)
      expect(r.busy).toBe(1)
      // lo stesso difetto del 4/12: le pagine sono passate nel file principale
      // (checkpointed == log) ma il WAL resta intero con le immagini vecchie
      expect(r.checkpointed).toBeLessThanOrEqual(r.log)
      expect(walSize()).toBe(before)
    } finally {
      reader.exec('COMMIT')
      reader.close()
      w.close()
    }
  })

  it('lettore chiuso: il tentativo dopo riesce e il WAL torna a 0 byte', () => {
    const w = open()
    let reader = readerWithSnapshot()
    fill(w)
    try {
      expect(checkpointTruncate(w).ok).toBe(false)
      reader.exec('COMMIT')
      reader.close()
      reader = null as unknown as DatabaseSync
      expect(checkpointTruncate(w).ok).toBe(true)
      expect(walSize()).toBe(0)
    } finally {
      try { reader.close() } catch { /* già chiuso */ }
      w.close()
    }
  })

  it('l\'esito è quello della riga: checkpointed < log NON è ok nemmeno con busy 0', () => {
    const row = (v: unknown) => ({ prepare: () => ({ get: () => v }) })
    expect(checkpointTruncate(row({ busy: 0, log: 7, checkpointed: 3 }))).toEqual({ ok: false, busy: 0, log: 7, checkpointed: 3 })
    expect(checkpointTruncate(row({ busy: 1, log: 7, checkpointed: 7 })).ok).toBe(false)
    expect(checkpointTruncate(row({ busy: 0, log: 7, checkpointed: 7 })).ok).toBe(true)
    // WAL vuoto (0 | 0 | 0): fatto, non c'era niente da troncare
    expect(checkpointTruncate(row({ busy: 0, log: 0, checkpointed: 0 }))).toEqual({ ok: true, busy: 0, log: 0, checkpointed: 0 })
  })

  it('senza riga d\'esito lancia: mai «fatto» senza aver letto il verdetto di SQLite', () => {
    expect(() => checkpointTruncate({ prepare: () => ({ get: () => undefined }) })).toThrow(/no readable result/)
    expect(() => checkpointTruncate({ prepare: () => ({ get: () => ({ busy: 'x', log: 1, checkpointed: 1 }) }) })).toThrow(/no readable result/)
  })
})
