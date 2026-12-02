// fase cartelle-mac (CM3): leggi_file — la LETTURA dei file delle CARTELLE
// COLLEGATE al bot (CM1). Il percorso passa dal confine (folderBoundary:
// symlink risolti, «..», zone segrete, .env) e deve stare in una cartella
// collegata — anche quella concessa per il turno (CM5). Poi:
//   · oltre 50 MB: rifiuto in parole, senza leggere;
//   · il file si legge dal descrittore aperto SUL percorso reale (O_NOFOLLOW:
//     l'ultimo pezzo non può diventare un link) e si manda al WORKER come
//     buffer: l'estrazione (file-extract.ts) non gira mai nel thread del
//     daemon, con 30 s e un limite di memoria (worker-runner.ts); al tempo
//     scaduto il worker muore e l'errore è in parole;
//   · .rtf: textutil -convert txt -stdout, un runner INIETTATO come rg in CM2;
//   · il risultato è SEMPRE dentro <dato_esterno origine="file" percorso="…">
//     (shared/agent-message, come il web), al massimo ~40.000 caratteri per
//     pezzo, e dice come chiedere il pezzo successivo.
// Nei test entrano da `deps`: il contesto del confine (una casa finta), le
// cartelle, l'estrazione (in-process) e textutil (finto): niente di vero.
import { openSync, fstatSync, readSync, closeSync, constants as FS } from 'node:fs'
import { basename, dirname, extname } from 'node:path'
import { folderBoundary, shortenHomePath, withinFolders, type BoundaryContext } from './folder-boundary'
import { formatFileEvidence } from '../../shared/agent-message'
import { spawnRunner, type Runner } from './file-search'
import { runExtraction, workerScriptPath, ExtractionError } from './worker-runner'
import { BINARY_EXTS } from './file-formats'
import type { ExtractOptions, ExtractResult } from './file-extract'

export const FILE_READ_MAX_BYTES = 50 * 1024 * 1024
/** Il tetto di caratteri per pezzo (il contenuto dentro <dato_esterno>). */
export const FILE_READ_MAX_CHARS = 40_000
/** Il tempo massimo dell'estrazione (nel worker). */
export const FILE_READ_TIMEOUT_MS = 30_000

/** L'estrazione nel worker: riceve il buffer, l'estensione e l'intervallo. */
export type ExtractFn = (buf: Buffer, ext: string, opts: ExtractOptions) => Promise<ExtractResult>

export interface FileReadDeps {
  /** le cartelle collegate (default: quelle del bot, dallo store) */
  folders?: string[]
  /** fase CM5: cartelle concesse per il turno (mai nel DB) */
  turnFolders?: string[]
  /** il contesto del confine (default: quello vero) */
  ctx?: BoundaryContext
  /** l'estrazione (default: il worker vero) */
  extract?: ExtractFn
  /** textutil (default: il processo vero) */
  textutil?: Runner
  /** il tempo massimo del worker (default 30 s) */
  timeoutMs?: number
}

export interface FileReadResult {
  ok: boolean
  /** il testo per il modello, in inglese */
  output: string
  meta: Record<string, unknown>
}

const outcome = (ok: boolean, output: string, meta: Record<string, unknown> = {}): FileReadResult => ({ ok, output, meta: { fileRead: true, ...meta } })
const refuse = (output: string, meta: Record<string, unknown> = {}): FileReadResult => outcome(false, `leggi_file: ${output}`, meta)

/** Senza cartelle collegate il risultato NON è un errore: lo dice in parole; `meta.noFolders` aggancia la card di CM5. */
export const NO_FOLDERS_READ_OUTPUT = 'No folder is linked to this bot yet, so I can\'t read files on the Mac. Ask the user which folder to use (the «Cartelle» section of the bot settings links one); don\'t guess paths.'

/** Il motivo del confine → la frase per il modello. */
const REFUSALS: Record<string, string> = {
  empty: 'percorso is required (the file to read).',
  dotdot: 'refused: a path with ".." is not allowed.',
  'protected-root': 'refused: a system folder is not allowed.',
  home: 'refused: the whole home folder is not allowed.',
  sensitive: 'refused: the path is in a private area that stays closed even inside a linked folder.',
  'secret-file': 'refused: .env files stay closed even inside a linked folder.'
}

const humanSize = (bytes: number): string => (bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`)

/** Gli argomenti dell'intervallo: i numeri devono essere interi positivi. */
function rangeOf(input: Record<string, unknown>): ExtractOptions {
  const num = (v: unknown, name: string): number | undefined => {
    if (v === undefined || v === null || v === '') return undefined
    const n = Number(v)
    if (!Number.isInteger(n) || n < 1) throw new Error(`${name} must be a positive line number, not "${String(v)}".`)
    return n
  }
  const pagine = input.pagine
  return {
    ...(pagine !== undefined && pagine !== null && pagine !== '' ? { pagine: String(pagine) } : {}),
    ...(input.foglio !== undefined && input.foglio !== null && input.foglio !== '' ? { foglio: String(input.foglio) } : {}),
    ...(input.righe !== undefined && input.righe !== null && input.righe !== '' ? { righe: String(input.righe) } : {}),
    ...(num(input.da, 'da') !== undefined ? { da: num(input.da, 'da') } : {}),
    ...(num(input.a, 'a') !== undefined ? { a: num(input.a, 'a') } : {})
  }
}

/** I pezzi dell'estrazione entro il tetto di caratteri; dice fino a quale unità è arrivato. */
function fitParts(r: ExtractResult): { content: string; last: number; shown: number; cut: boolean } {
  const pieces: string[] = []
  let used = 0
  let last = r.first
  let units = 0
  let cut = false
  for (const p of r.parts) {
    const s = p.label ? `--- ${p.label} ---${p.text ? '\n' + p.text : ''}` : p.text
    const add = pieces.length ? '\n' + s : s
    if (used + add.length > FILE_READ_MAX_CHARS) {
      if (!pieces.length) {
        pieces.push(s.slice(0, FILE_READ_MAX_CHARS))
        cut = true
      }
      break
    }
    pieces.push(s)
    used += add.length
    // l'intestazione di un foglio non è un'unità: le righe sotto sì
    if (r.unit === 'fogli' && p.label !== null) continue
    last = r.first + units
    units++
  }
  return { content: pieces.join('\n'), last, shown: units, cut }
}

/** La riga che dice cosa si è letto e come chiedere il pezzo successivo (lo stesso numero di unità di questo pezzo). */
function summaryOf(r: ExtractResult, fit: { last: number; shown: number }, ext: string, size: number): string {
  const range = `${r.first}–${fit.last}`
  const more = fit.last < r.total
  const nextTo = Math.min(fit.last + Math.max(fit.shown, 1), r.total)
  let head: string
  switch (r.unit) {
    case 'pagine': head = `pages ${range} of ${r.total}${more ? `: ask pages ${fit.last + 1}-${nextTo} to continue` : ''}`; break
    case 'slide': head = `slides ${range} of ${r.total}${more ? `: ask pagine ${fit.last + 1}-${nextTo} to continue` : ''}`; break
    case 'fogli':
      head = `sheet "${r.sheet ?? ''}": rows ${range} of ${r.total}${more ? `: ask righe ${fit.last + 1}-${nextTo} to continue` : ''}${r.sheets && r.sheets.length > 1 ? ` (other sheets: ${r.sheets.filter((s) => s !== r.sheet).join(', ')})` : ''}`
      break
    default: head = `lines ${range} of ${r.total}${more ? `: ask da ${fit.last + 1} to continue (about ${fit.shown} lines per piece)` : ''}`
  }
  const notes = ext === '.pdf' ? ['text layer only: a scanned page without text comes out empty'] : []
  return `leggi_file: ${head} (${ext.slice(1)}, ${humanSize(size)}).${notes.length ? ` ${notes.join('; ')}.` : ''}`
}

/**
 * leggi_file. `agentId` serve per le cartelle del bot quando `deps.folders`
 * non le dà; il contesto del confine si carica solo se manca.
 */
export async function readMacFile(agentId: string, input: Record<string, unknown>, deps: FileReadDeps = {}): Promise<FileReadResult> {
  const raw = String(input.percorso ?? '').trim()
  if (!raw) return refuse(REFUSALS.empty!)
  let opts: ExtractOptions
  try {
    opts = rangeOf(input)
  } catch (e) {
    return refuse(e instanceof Error ? e.message : String(e))
  }
  const linked = await import('./linked-folders')
  const ctx = deps.ctx ?? linked.boundaryContext()
  const folders = deps.folders ?? [...linked.linkedFolderPaths(agentId), ...(deps.turnFolders ?? [])]
  if (folders.length === 0) return refuse(NO_FOLDERS_READ_OUTPUT, { noFolders: true })
  const short = (p: string): string => shortenHomePath(p, ctx.home)

  // il confine, poi la cartella: dentro una delle collegate (o concessa per il turno)
  const b = folderBoundary(raw, ctx)
  if (!b.ok) return refuse(REFUSALS[b.reason] ?? 'refused: the path is not allowed.')
  if (withinFolders(b.path, folders) === null) {
    const parent = dirname(b.path)
    const parentOk = folderBoundary(parent, ctx)
    return refuse(
      `"${short(b.path)}" is outside the folders linked to this bot (linked: ${folders.map(short).join(', ')}). Ask the user to link the folder, or use leggi_file on a file inside one of those.`,
      { outsideFolders: true, ...(parentOk.ok ? { parentFolder: { path: parentOk.path, name: basename(parentOk.path), shortPath: short(parentOk.path) } } : {}) }
    )
  }

  // il file: dal descrittore aperto sul percorso REALE (O_NOFOLLOW sull'ultimo pezzo)
  let fd: number
  try {
    fd = openSync(b.path, FS.O_RDONLY | FS.O_NOFOLLOW)
  } catch {
    return refuse(`"${short(b.path)}" was not found or can't be opened.`)
  }
  let buf: Buffer
  let size: number
  try {
    const st = fstatSync(fd)
    if (!st.isFile()) return refuse(`"${short(b.path)}" is a folder, not a file: use cerca_file to list what's inside.`)
    size = st.size
    if (size > FILE_READ_MAX_BYTES) return refuse(`"${short(b.path)}" is too large (${humanSize(size)}): files over 50 MB are not read.`, { tooLarge: true })
    buf = Buffer.alloc(size)
    let read = 0
    while (read < size) {
      const n = readSync(fd, buf, read, size - read, read)
      if (n <= 0) break
      read += n
    }
    if (read < size) buf = buf.subarray(0, read)
  } catch (e) {
    return refuse(`"${short(b.path)}" could not be read (${e instanceof Error ? e.message : String(e)}).`)
  } finally {
    closeSync(fd)
  }

  const ext = extname(b.path).toLowerCase()
  // .rtf: textutil è un processo (runner iniettato, argv puro: mai una shell)
  if (ext === '.rtf') {
    const runner = deps.textutil ?? spawnRunner('/usr/bin/textutil')
    let r: Awaited<ReturnType<Runner>>
    try {
      r = await runner(['-convert', 'txt', '-stdout', b.path], { timeoutMs: deps.timeoutMs ?? FILE_READ_TIMEOUT_MS })
    } catch (e) {
      return refuse(`"${short(b.path)}" could not be converted from rtf (${e instanceof Error ? e.message : String(e)}).`)
    }
    if (r.timedOut) return refuse(`"${short(b.path)}" took too long to convert from rtf: nothing was read.`, { timeout: true })
    if (r.exitCode !== 0) return refuse(`"${short(b.path)}" could not be converted from rtf (textutil exit ${r.exitCode}).`)
    const text = r.stdout
    const lines = text.split('\n')
    const da = opts.da ?? 1
    const a = Math.min(opts.a ?? lines.length, lines.length)
    const fit = { content: lines.slice(da - 1, a).join('\n'), last: a, shown: a - da + 1, cut: false }
    const res: ExtractResult = { unit: 'testo', parts: [], total: lines.length, first: da }
    return outcome(true, `${formatFileEvidence(short(b.path), fit.content)}\n${summaryOf(res, fit, ext, size)}`, { formato: 'rtf' })
  }
  if (BINARY_EXTS.has(ext)) {
    return refuse(`"${short(b.path)}" could not be read: it is a ${ext.slice(1)} file, and binary files are not read. Convert Office files to pdf, docx or xlsx; otherwise ask the user for a text export.`, { binary: true })
  }

  // l'estrazione nel worker (o in quella iniettata)
  const extract: ExtractFn = deps.extract ?? ((buffer, extension, o) => runExtraction(workerScriptPath(), { buf: new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength), ext: extension, opts: o }, { timeoutMs: deps.timeoutMs ?? FILE_READ_TIMEOUT_MS }))
  let result: ExtractResult
  try {
    result = await extract(buf, ext, opts)
  } catch (e) {
    const msg = (e instanceof Error ? e.message : String(e)).replace(/^ExtractError: /, '')
    if (e instanceof ExtractionError && e.code === 'timeout') {
      return refuse(`"${short(b.path)}" did not finish in time: the reading was stopped after ${Math.max(1, Math.round((deps.timeoutMs ?? FILE_READ_TIMEOUT_MS) / 1000))} s and nothing was read. The file may be malformed or too complex: try a smaller range (pagine, righe, da/a) or another file.`, { timeout: true })
    }
    if (e instanceof ExtractionError) return refuse(`"${short(b.path)}" could not be read: ${msg}`, { workerError: true })
    return refuse(`"${short(b.path)}" could not be read: ${msg}`)
  }

  const fit = fitParts(result)
  return outcome(true, `${formatFileEvidence(short(b.path), fit.content)}\n${summaryOf(result, fit, ext, size)}`, { formato: ext.slice(1), ...(fit.cut ? { cut: true } : {}) })
}
