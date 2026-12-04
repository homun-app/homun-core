// Il checkpoint del WAL con l'ESITO letto (fase prove-rilascio, A — decisione di
// Fabio del 4/12: «dimenticato» vale anche per i file di SQLite, come R2.1 per
// le chiavi).
//
// secure_delete pulisce le pagine nel file principale e nello spazio libero, ma
// le immagini VECCHIE restano nel WAL fino al checkpoint: dopo la pulizia di un
// bot eliminato da più di 30 giorni i suoi messaggi erano leggibili con una
// lettura grezza di sandbot.db-wal (diagnosi della tappa 2b: 48 pagine).
//
// Lo stato dell'arte di SQLite: `PRAGMA wal_checkpoint(TRUNCATE)` NON lancia
// un errore se un altro lettore (l'altro processo: main o demone) tiene aperto
// uno snapshot. Restituisce una riga `busy | log | checkpointed`, e con
// busy = 1 il WAL NON è stato troncato. Con exec() quella riga si perde e un
// «occupato» passerebbe per riuscito: qui si legge e l'esito è un valore.
//
// Modulo PURO: nessuna dipendenza dallo store, nessun log (i chiamanti
// decidono cosa fare di un «non ancora»: qui non entrano testi né id).
import type { DatabaseSync } from 'node:sqlite'

export type CheckpointResult = {
  /** il WAL è stato riportato nel file principale E troncato a 0 byte */
  ok: boolean
  /** 1: un lettore o un writer teneva uno snapshot → il WAL non è stato troncato */
  busy: number
  /** pagine scritte nel WAL */
  log: number
  /** pagine riportate nel file principale */
  checkpointed: number
}

/** Il minimo che serve di una connessione: così nei test passa anche un oggetto finto. */
export type CheckpointDb = { prepare(sql: string): { get(): unknown } }

export function checkpointTruncate(db: CheckpointDb): CheckpointResult {
  const row = db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get() as Record<string, unknown> | undefined
  const esito = [row?.busy, row?.log, row?.checkpointed]
  if (!row || !esito.every((n) => typeof n === 'number' && Number.isInteger(n))) {
    // senza il verdetto di SQLite non si può dire «fatto»: si lancia, e il
    // chiamante rimanda come per un database occupato
    throw new Error('wal_checkpoint: nessun esito leggibile')
  }
  const [busy, log, checkpointed] = esito as [number, number, number]
  // busy = 1 basta da solo: con un lettore aperto SQLite riporta comunque
  // tutte le pagine (checkpointed == log) ma NON tronca il WAL. Quando riesce,
  // TRUNCATE risponde sempre 0 | 0 | 0: a successo avvenuto riavvia l'intestazione
  // del WAL (mxFrame torna a 0) PRIMA di comporre la riga.
  const ok = busy === 0 && checkpointed >= log
  return { ok, busy, log, checkpointed }
}
