// fase cartelle-mac (CM4): scrivi_file — la scrittura di TESTO nelle cartelle
// collegate al bot in SCRITTURA. Due tempi, come lo scambio file col box:
//   · prepareFileWrite: PRIMA della card — il percorso passa dal confine
//     (folderBoundary: symlink risolti, «..», zone segrete, .env), deve stare
//     in una cartella collegata con «Lettura e scrittura» (in sola lettura il
//     rifiuto dice come cambiare il permesso), il formato è testo (txt, md,
//     csv, json, codice: Office e binari si rifiutano proponendo .md o .csv),
//     e il piano ha percorso, dimensione, prime righe e «file nuovo» o
//     «sostituisce»;
//   · runFileWrite: DOPO il clic — il confine si RICONTROLLA subito prima di
//     scrivere (tra la card e il clic un percorso può diventare un link verso
//     una zona segreta, o un file nuovo può diventare una sostituzione: se
//     qualcosa è cambiato niente si scrive); quando sostituisce, il vecchio va
//     nel Cestino con /usr/bin/trash (runner INIETTATO: nei test mai quello
//     vero) e se il Cestino non riesce la scrittura non avviene; il file si
//     crea con O_EXCL (mai sopra un link dell'ultimo minuto).
// La card la apre il loop, SEMPRE: niente auto-review, niente regola.
import { existsSync, lstatSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname } from 'node:path'
import { folderBoundary, shortenHomePath, withinFolders, type BoundaryContext } from './folder-boundary'
import { spawnRunner, type Runner } from './file-search'
import { TEXT_EXTS } from './file-formats'

/** Il tetto del contenuto (arriva come argomento del modello: oltre, in parole). */
export const FILE_WRITE_MAX_BYTES = 1024 * 1024
/** Il tempo massimo del Cestino. */
export const TRASH_TIMEOUT_MS = 20_000

export interface WritePlan {
  /** il percorso REALE e canonico */
  path: string
  /** il percorso breve (con ~) per la card e per il modello */
  shortPath: string
  /** la cartella collegata (reale) che lo contiene */
  folder: string
  /** la cartella breve (con ~) */
  folderShort: string
  ext: string
  size: number
  /** le prime righe, già tagliate */
  preview: string[]
  /** false: file nuovo; true: sostituisce il file esistente (che va nel Cestino) */
  replacing: boolean
}

export type WritePrecheck = { ok: true; plan: WritePlan } | { ok: false; error: string }

export interface FileWriteDeps {
  /** le cartelle collegate (default: quelle del bot, dallo store) */
  folders?: Array<{ path: string; mode: string }>
  /** il contesto del confine (default: quello vero) */
  ctx?: BoundaryContext
  /** il Cestino (default: /usr/bin/trash, argv puro) */
  trash?: Runner
  trashTimeoutMs?: number
}

/** Le prime righe per la card: 5 righe, da 200 caratteri. */
export function previewOf(content: string): string[] {
  return content.split('\n').slice(0, 5).map((l) => (l.length > 200 ? l.slice(0, 200) + '…' : l))
}

const REFUSALS: Record<string, string> = {
  empty: 'percorso and contenuto are required (the file to write and its text).',
  dotdot: 'refused: a path with ".." is not allowed.',
  'protected-root': 'refused: a system folder is not allowed.',
  home: 'refused: the whole home folder is not allowed.',
  sensitive: 'refused: the path is in a private area that stays closed even inside a linked folder.',
  'secret-file': 'refused: .env files stay closed even inside a linked folder.'
}

/**
 * Valida la richiesta e calcola il piano per la card. Puro rispetto al
 * filesystem a parte l'esistenza del file: niente si scrive qui.
 */
export async function prepareFileWrite(agentId: string, input: Record<string, unknown>, deps: FileWriteDeps = {}): Promise<WritePrecheck> {
  const no = (error: string): WritePrecheck => ({ ok: false, error: `scrivi_file: ${error}` })
  const raw = String(input.percorso ?? '').trim()
  const content = input.contenuto
  if (!raw || typeof content !== 'string') return no(REFUSALS.empty!)
  const linked = await import('./linked-folders')
  const ctx = deps.ctx ?? linked.boundaryContext()
  const folders = deps.folders ?? linked.linkedFolderModes(agentId)
  const short = (p: string): string => shortenHomePath(p, ctx.home)
  // PRIMA il confine (un percorso privato si rifiuta anche se il formato non vale), poi la cartella
  const b = folderBoundary(raw, ctx)
  if (!b.ok) return no(REFUSALS[b.reason] ?? 'refused: the path is not allowed.')
  const writes = folders.filter((f) => f.mode === 'write').map((f) => f.path)
  const reads = folders.filter((f) => f.mode !== 'write').map((f) => f.path)
  if (withinFolders(b.path, writes) === null) {
    const readOnly = withinFolders(b.path, reads)
    if (readOnly !== null) {
      return no(`"${short(b.path)}" is inside "${short(readOnly)}", linked to this bot as read-only. To write there the user changes the permission to «Lettura e scrittura» (Read and write) in the bot settings › Cartelle; then call scrivi_file again.`)
    }
    return no(
      `"${short(b.path)}" is outside the folders linked to this bot: writing is allowed only inside a folder linked with «Lettura e scrittura»${writes.length ? ` (${writes.map(short).join(', ')})` : ' — none is linked yet'}. Ask the user to link the folder with write permission.`
    )
  }
  // poi il formato: solo testo (Office e binari si scrivono con le loro app, non in questa fase)
  const ext = extname(raw).toLowerCase()
  if (!TEXT_EXTS.has(ext)) {
    return no(`writes text only (txt, md, csv, json, code): "${ext || 'no extension'}" is not a text format. Write a .md or .csv instead; Office and binary files are not written in this phase.`)
  }
  const size = Buffer.byteLength(content, 'utf8')
  if (size > FILE_WRITE_MAX_BYTES) return no(`the content is too large (${size} bytes, limit ${FILE_WRITE_MAX_BYTES}).`)
  // il bersaglio: una cartella non va bene; la cartella che deve contenerlo deve esserci
  let replacing = false
  let isDir = false
  try {
    const st = lstatSync(b.path)
    isDir = st.isDirectory()
    replacing = true
  } catch {
    replacing = false
  }
  if (isDir) return no(`"${short(b.path)}" is a folder: give the path of the file to write inside it.`)
  if (!replacing && !existsSync(dirname(b.path))) return no(`the folder "${short(dirname(b.path))}" does not exist: write inside an existing folder.`)
  const folder = withinFolders(b.path, writes)!
  return {
    ok: true,
    plan: { path: b.path, shortPath: short(b.path), folder, folderShort: short(folder), ext, size, preview: previewOf(content), replacing }
  }
}

/**
 * Esegue la scrittura DOPO il click. Ricontrolla tutto (prepare di nuovo):
 * se il percorso reale o il «nuovo/sostituisce» sono cambiati da quando è
 * nata la card, niente si scrive. Sostituendo, il vecchio va nel Cestino
 * PRIMA: se il Cestino non riesce, la scrittura non avviene.
 */
export async function runFileWrite(agentId: string, plan: WritePlan, input: Record<string, unknown>, deps: FileWriteDeps = {}): Promise<{ output: string; written: boolean }> {
  const content = String(input.contenuto ?? '')
  const pre = await prepareFileWrite(agentId, input, deps)
  if (!pre.ok) return { output: `scrivi_file: nothing was written: the path changed after the approval, or it is no longer allowed — ${pre.error.replace(/^scrivi_file: /, '')}`, written: false }
  const now = pre.plan
  if (now.path !== plan.path || now.replacing !== plan.replacing) {
    return { output: `scrivi_file: nothing was written. The path changed after the approval (it now resolves to "${now.shortPath}"${now.replacing !== plan.replacing ? `, and it is now ${now.replacing ? 'a replacement of an existing file' : 'a new file'}` : ''}): the user approved a different write. Call scrivi_file again to ask with the new card.`, written: false }
  }
  const linked = await import('./linked-folders')
  const ctx = deps.ctx ?? linked.boundaryContext()
  const short = (p: string): string => shortenHomePath(p, ctx.home)
  if (now.replacing) {
    const trash = deps.trash ?? spawnRunner('/usr/bin/trash')
    let r: Awaited<ReturnType<Runner>>
    try {
      r = await trash([now.path], { timeoutMs: deps.trashTimeoutMs ?? TRASH_TIMEOUT_MS })
    } catch (e) {
      return { output: `scrivi_file: nothing was written. The previous file could not be moved to the Trash (${e instanceof Error ? e.message : String(e)}).`, written: false }
    }
    if (r.timedOut || r.exitCode !== 0) {
      return { output: `scrivi_file: nothing was written. The previous file could not be moved to the Trash (trash ${r.timedOut ? 'did not answer in time' : `exit ${r.exitCode}`}).`, written: false }
    }
  }
  try {
    // 'wx': O_EXCL — non scrive sopra un link (o un file) comparso dopo il ricontrollo
    writeFileSync(now.path, content, { flag: 'wx', mode: 0o644 })
  } catch (e) {
    const lost = now.replacing ? ' The previous version is in the Trash.' : ''
    return { output: `scrivi_file: the file could not be written (${e instanceof Error ? e.message : String(e)}).${lost}`, written: false }
  }
  const what = now.replacing ? 'replaced the existing file (the previous version is in the Trash)' : 'new file'
  return { output: `Written ${short(now.path)} (${now.size} bytes, ${what}).`, written: true }
}

// ---- iniezione per i test del loop (come file-exchange) ----

let fake: { prepare?: typeof prepareFileWrite; run?: typeof runFileWrite } | null = null
export function setFileWriteForTests(f: { prepare?: typeof prepareFileWrite; run?: typeof runFileWrite } | null): void {
  fake = f
}
export function getPrepareFileWrite(): typeof prepareFileWrite {
  return fake?.prepare ?? prepareFileWrite
}
export function getRunFileWrite(): typeof runFileWrite {
  return fake?.run ?? runFileWrite
}
