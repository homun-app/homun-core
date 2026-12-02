// fase cartelle-mac (CM5): senza cartelle il bot CHIEDE, non fallisce. La
// card di permesso «Posso cercare in <Documenti>?» nasce dal loop quando
// cerca_file o leggi_file non hanno cartelle (o il percorso sta fuori da
// tutte): qui si decide QUALE cartella proporre. La proposta passa dal
// confine (folderBoundary) come tutto il resto: mai una zona segreta, la casa
// intera o la radice; la cartella che il bot propone, se vale; altrimenti la
// prima tra Documenti, Scrivania e Download che esiste. Le frasi per il
// modello quando l'utente dice di no. Puro rispetto al DB: il contesto del
// confine entra da `ctx` (nei test una casa finta).
import { statSync } from 'node:fs'
import { basename, join } from 'node:path'
import { folderBoundary, shortenHomePath, type BoundaryContext } from './folder-boundary'

export type FolderAskPurpose = 'cerca' | 'leggi'
export type WellKnownFolder = 'documents' | 'desktop' | 'downloads'

export interface FolderProposal {
  /** il percorso REALE e canonico */
  path: string
  /** il nome della cartella (per la card, in parole: quelle note con il loro nome tradotto) */
  name: string
  shortPath: string
  /** la cartella note (Documenti, Scrivania, Download) o null */
  wellKnown: WellKnownFolder | null
  purpose: FolderAskPurpose
}

/** Le tre cartelle che la card propone quando il bot non ne propone una: nell'ordine, la prima che esiste. */
const WELL_KNOWN: ReadonlyArray<readonly [WellKnownFolder, string]> = [['documents', 'Documents'], ['desktop', 'Desktop'], ['downloads', 'Downloads']]

const isDir = (p: string): boolean => {
  try {
    return statSync(p).isDirectory()
  } catch {
    return false
  }
}

const proposalOf = (real: string, ctx: BoundaryContext, wellKnown: WellKnownFolder | null, purpose: FolderAskPurpose): FolderProposal => ({
  path: real,
  name: basename(real),
  shortPath: shortenHomePath(real, ctx.home),
  wellKnown,
  purpose
})

/**
 * La cartella da proporre, o null (niente card: il modello riceve le parole
 * di NO_FOLDER_PROPOSAL_OUTPUT). `raw` è la cartella proposta dal bot
 * (l'argomento cartella di cerca_file, o la cartella del file di leggi_file).
 */
export function proposeFolder(raw: unknown, purpose: FolderAskPurpose, ctx: BoundaryContext): FolderProposal | null {
  const written = typeof raw === 'string' ? raw.trim() : ''
  const wellKnownOf = (real: string): WellKnownFolder | null =>
    WELL_KNOWN.find(([, dir]) => real.toLowerCase() === join(ctx.home, dir).toLowerCase())?.[0] ?? null
  if (written) {
    const b = folderBoundary(written, ctx)
    if (!b.ok || !isDir(b.path)) return null
    return proposalOf(b.path, ctx, wellKnownOf(b.path), purpose)
  }
  for (const [wellKnown, dir] of WELL_KNOWN) {
    const b = folderBoundary(join(ctx.home, dir), ctx)
    if (b.ok && isDir(b.path)) return proposalOf(b.path, ctx, wellKnown, purpose)
  }
  return null
}

/** Quando non c'è niente da proporre (la cartella volata è privata, la casa o la radice). */
export const NO_FOLDER_PROPOSAL_OUTPUT =
  'No folder is linked to this bot and the proposed folder cannot be linked (a private area, the whole home or a system folder). Ask the user which folder to use (the «Cartelle» section of the bot settings links one); do not guess paths.'

/** L'utente ha detto di no (o non ha risposto): il modello lo riceve in parole. */
export function folderRefusedOutput(short: string, purpose: FolderAskPurpose, answered = true): string {
  const verb = purpose === 'cerca' ? 'searching files' : 'reading files'
  const head = answered
    ? `The user did not allow ${verb} in "${short}".`
    : `The user did not answer the request to use "${short}": nothing was read.`
  return `${head} Do not call ${purpose === 'cerca' ? 'cerca_file' : 'leggi_file'} on that folder again in this turn; continue without it or ask the user which folder to use.`
}

/**
 * fase cartelle-mac (CM6): la cartella da proporre dopo comando_mac — il caso
 * eBay. Lo strumento mette in meta.foldersOutside le cartelle dell'uscita che
 * sono fuori da quelle collegate e PASSANO dal confine (folderBoundary, in
 * mac-command.ts); il loop apre la card solo se è UNA (con più di una la nota
 * dice di chiedere all'utente) e il comando non è fallito.
 */
export function folderToProposeOf(meta: Record<string, unknown>): FolderProposal | null {
  const found = meta.foldersOutside
  if (!Array.isArray(found) || found.length !== 1 || meta.error === true) return null
  const first = found[0] as { path?: unknown; shortPath?: unknown }
  if (typeof first?.path !== 'string' || !first.path) return null
  const path = first.path
  const shortPath = typeof first.shortPath === 'string' ? first.shortPath : path
  return { path, name: basename(path), shortPath, wellKnown: null, purpose: 'cerca' }
}

/** Le cartelle concesse per il turno (CM5, «Solo questa volta») agli strumenti: mai nel DB. */
export function toolTurnFolders(ctx: { turnFolders?: string[] }): { turnFolders: string[] } {
  return { turnFolders: [...(ctx.turnFolders ?? [])] }
}
