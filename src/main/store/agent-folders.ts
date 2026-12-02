// fase cartelle-mac (CM1): le CARTELLE COLLEGATE al bot — la tabella
// agent_folders (migrazione ADDITIVA: CREATE TABLE IF NOT EXISTS nel solito
// punto di open(), db.ts). Una cartella può essere collegata a più bot; per
// ogni coppia (bot, cartella) un permesso: 'read' (predefinito) o 'write'.
// Il percorso è quello REALE e canonico che restituisce folderBoundary: qui
// non si valida nulla (lo fa agent/linked-folders.ts, col confine e i rifiuti
// in parole), si leggono e scrivono righe.
import { db } from './db'
import type { AgentFolderMode } from '../../shared/types'

export const AGENT_FOLDERS_DDL = `
    CREATE TABLE IF NOT EXISTS agent_folders (
      agent_id TEXT NOT NULL,
      path TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'read',
      added_at INTEGER NOT NULL,
      PRIMARY KEY (agent_id, path)
    );
    CREATE INDEX IF NOT EXISTS idx_agent_folders_agent ON agent_folders(agent_id);
`

export interface AgentFolderRow {
  agent_id: string
  path: string
  mode: AgentFolderMode
  added_at: number
}

export const isAgentFolderMode = (v: unknown): v is AgentFolderMode => v === 'read' || v === 'write'

/** Le cartelle di un bot, nell'ordine in cui le ha collegate. */
export function listAgentFolders(agentId: string): AgentFolderRow[] {
  return db().prepare('SELECT agent_id, path, mode, added_at FROM agent_folders WHERE agent_id = ? ORDER BY added_at, path').all(agentId) as unknown as AgentFolderRow[]
}

/**
 * La riga di una cartella del bot, cercata SENZA distinguere le maiuscole
 * (APFS): l'interfaccia passa indietro il percorso com'è, e un percorso scritto
 * con altre maiuscole è la stessa cartella.
 */
export function findAgentFolder(agentId: string, path: string): AgentFolderRow | null {
  const needle = path.toLowerCase()
  return listAgentFolders(agentId).find((r) => r.path.toLowerCase() === needle) ?? null
}

/** Collega la cartella (idempotente: se c'è già, resta la riga di prima col suo permesso). */
export function addAgentFolder(agentId: string, path: string, mode: AgentFolderMode = 'read', now: number = Date.now()): AgentFolderRow {
  const existing = findAgentFolder(agentId, path)
  if (existing) return existing
  db().prepare('INSERT INTO agent_folders (agent_id, path, mode, added_at) VALUES (?, ?, ?, ?)').run(agentId, path, mode, now)
  return { agent_id: agentId, path, mode, added_at: now }
}

/** Toglie la cartella: true se c'era. `path` si confronta senza maiuscole. */
export function removeAgentFolder(agentId: string, path: string): boolean {
  const row = findAgentFolder(agentId, path)
  if (!row) return false
  db().prepare('DELETE FROM agent_folders WHERE agent_id = ? AND path = ?').run(agentId, row.path)
  return true
}

/** Cambia il permesso: true se la cartella c'era. */
export function setAgentFolderMode(agentId: string, path: string, mode: AgentFolderMode): AgentFolderRow | null {
  const row = findAgentFolder(agentId, path)
  if (!row) return null
  db().prepare('UPDATE agent_folders SET mode = ? WHERE agent_id = ? AND path = ?').run(mode, agentId, row.path)
  return { ...row, mode }
}

/** Il bot eliminato per sempre porta via le sue cartelle (deleteAgent di db.ts). */
export function clearAgentFolders(agentId: string): void {
  db().prepare('DELETE FROM agent_folders WHERE agent_id = ?').run(agentId)
}
