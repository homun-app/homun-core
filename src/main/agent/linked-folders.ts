// fase cartelle-mac (CM1): la colla tra il confine PURO (folder-boundary), lo
// store (agent_folders) e le RPC del daemon. Collegate: il percorso passa dal
// confine (casa intera, radice e zone segrete rifiutate IN PAROLE, nel
// catalogo UI), dev'essere una cartella che esiste, e si salva REALE. Togli e
// cambia permesso lavorano sulla riga: la cartella si cerca senza distinguere
// le maiuscole (APFS). Il contesto vero (casa e cartella dati reali) lo
// costruisce realBoundaryContext; i test ne iniettano uno con una casa finta.
import { statSync } from 'node:fs'
import { basename } from 'node:path'
import { uiError, UI, type UiMessageDescriptor } from '../ui-language'
import type { AgentFolderInfo, AgentFolderMode } from '../../shared/types'
import { expandTilde, resolveMacPath } from './file-exchange'
import { folderBoundary, realBoundaryContext, shortenHomePath, type BoundaryContext, type BoundaryReason } from './folder-boundary'
import { addAgentFolder, findAgentFolder, listAgentFolders, removeAgentFolder, setAgentFolderMode, isAgentFolderMode, type AgentFolderRow } from '../store/agent-folders'
import { getAgent } from '../store/db'

/** Il motivo del confine → la frase del catalogo UI. */
const REASON_UI: Record<BoundaryReason, UiMessageDescriptor> = {
  empty: UI.foldersPathMissing,
  dotdot: UI.foldersHasDotDot,
  'protected-root': UI.foldersIsProtectedRoot,
  home: UI.foldersIsHome,
  sensitive: UI.foldersIsSensitive,
  'secret-file': UI.foldersIsSecretFile
}

// ---- iniezione per i test (una casa finta, mai quella vera) ----

let fake: BoundaryContext | null = null
export function setFolderBoundaryContextForTests(ctx: BoundaryContext | null): void {
  fake = ctx
}
export function boundaryContext(): BoundaryContext {
  return fake ?? realBoundaryContext()
}

const infoOf = (row: AgentFolderRow, home: string): AgentFolderInfo => ({
  path: row.path,
  name: basename(row.path),
  shortPath: shortenHomePath(row.path, home),
  mode: row.mode,
  addedAt: row.added_at
})

/** Le cartelle del bot come le vede l'interfaccia. */
export function linkedFolders(agentId: string): AgentFolderInfo[] {
  const home = boundaryContext().home
  return listAgentFolders(agentId).map((r) => infoOf(r, home))
}

/** Le cartelle del bot col PERMESSO (le legge scrivi_file, CM4: si scrive solo in quelle in write). */
export function linkedFolderModes(agentId: string): Array<{ path: string; mode: AgentFolderMode }> {
  return listAgentFolders(agentId).map((r) => ({ path: r.path, mode: r.mode }))
}

/** I percorsi REALI delle cartelle del bot (li leggono gli strumenti: CM2–CM6). */
export function linkedFolderPaths(agentId: string): string[] {
  return listAgentFolders(agentId).map((r) => r.path)
}

const short = (path: string): string => shortenHomePath(path, boundaryContext().home)

/** Collega una cartella al bot: la riga nuova (o quella di prima, se c'era già). */
export function linkFolder(agentId: string, rawPath: unknown): AgentFolderInfo {
  if (!getAgent(agentId)) throw uiError(UI.foldersAgentMissing)
  const home = boundaryContext().home
  const b = folderBoundary(typeof rawPath === 'string' ? rawPath : '', boundaryContext())
  if (!b.ok) throw uiError(REASON_UI[b.reason], { path: b.path ? shortenHomePath(b.path, home) : '' })
  let isDir = false
  try {
    isDir = statSync(b.path).isDirectory()
  } catch {
    isDir = false
  }
  if (!isDir) throw uiError(UI.foldersNotDir, { path: shortenHomePath(b.path, home) })
  return infoOf(addAgentFolder(agentId, b.path), home)
}

/**
 * Il percorso come lo scrive l'interfaccia (con ~ e maiuscole qualunque)
 * ridotto a quello che si salva: il realpath del tratto esistente, SENZA il
 * confine — una cartella collegata si deve poter TOGLIERE anche se nel
 * frattempo è diventata una zona (per esempio un link che ora punta in .ssh).
 */
const asStored = (rawPath: unknown): string => {
  const ctx = boundaryContext()
  const written = typeof rawPath === 'string' ? rawPath.trim() : ''
  return written ? resolveMacPath(expandTilde(written, ctx.home), ctx.home, ctx.realpath) : ''
}

/** Toglie una cartella: dev'essere tra quelle del bot. */
export function unlinkFolder(agentId: string, rawPath: unknown): void {
  const written = asStored(rawPath)
  const row = written ? findAgentFolder(agentId, written) : null
  if (!row) throw uiError(UI.foldersNotLinked, { path: short(written) })
  removeAgentFolder(agentId, row.path)
}

/** Cambia il permesso di una cartella del bot. */
export function setLinkedFolderMode(agentId: string, rawPath: unknown, rawMode: unknown): AgentFolderInfo {
  const written = asStored(rawPath)
  const row = written ? findAgentFolder(agentId, written) : null
  if (!row) throw uiError(UI.foldersNotLinked, { path: short(written) })
  if (!isAgentFolderMode(rawMode)) throw uiError(UI.foldersModeInvalid)
  const home = boundaryContext().home
  return infoOf(setAgentFolderMode(agentId, row.path, rawMode as AgentFolderMode) ?? row, home)
}
