// fase cartelle-mac (CM2): cerca_file — la ricerca nei file delle CARTELLE
// COLLEGATE al bot (CM1). I motori (rg, mdfind, mdls) entrano INIETTATI da
// `deps`: nei test sono finti e registrano l'argv, mai quelli veri sulla casa.
//   · per nome: rg --files con glob, senza distinguere le maiuscole — i file
//     che si chiamano così e tutto quello che sta in una cartella che si
//     chiama così (il caso eBay: «cerca nei miei progetti la cartella idra»);
//   · per contenuto: rg -l nei testi (letterale, senza maiuscole) e, per PDF
//     e Office, Spotlight (mdfind -onlyin, una volta per cartella); se
//     Spotlight non risponde o la cartella non è indicizzata si resta su rg e
//     lo si dice nel risultato;
//   · OGNI risultato passa dal confine di CM1 (folderBoundary: symlink
//     risolti, zone segrete, .env) e deve stare nella cartella cercata — anche
//     quelli di Spotlight: l'indice non conosce le zone segrete;
//   · tetto: 200 risultati e 20 s per chiamata, e il risultato lo dice.
// Il binario di rg è quello di @vscode/ripgrep (fuori dall'asar nell'app).
import { spawn } from 'node:child_process'
import { extname } from 'node:path'
import { folderBoundary, shortenHomePath, withinFolders, type BoundaryContext } from './folder-boundary'
// CM7: i motori (rg, Spotlight) stanno dietro l'interfaccia per OS
import { defaultRunnersOf, hostSearchEngine, type HostRunners } from './host-engines'

export const FILE_SEARCH_MAX_RESULTS = 200
export const FILE_SEARCH_TIMEOUT_MS = 20_000
/** L'uscita di un motore oltre questa si taglia (e il processo si ferma). */
const MAX_STDOUT = 8 * 1024 * 1024

/** I formati che rg non legge e Spotlight sì: PDF e Office (e qualche cugino). */
export const DOCUMENT_EXTS: ReadonlySet<string> = new Set(['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.odt', '.ods', '.odp', '.rtf', '.pages', '.numbers', '.key'])

export interface RunnerResult {
  stdout: string
  /** rg: 0 = trovato, 1 = niente, 2 = errore */
  exitCode: number
  timedOut?: boolean
}
export interface Runner {
  (argv: string[], opts: { timeoutMs: number }): Promise<RunnerResult>
}

export interface FileSearchDeps {
  /** le cartelle collegate (default: quelle del bot, dallo store) */
  folders?: string[]
  /** fase CM5: cartelle concesse per il turno («Solo questa volta»), mai nel DB */
  turnFolders?: string[]
  /** il contesto del confine (default: quello vero) */
  ctx?: BoundaryContext
  /** null: senza Spotlight (l'OS non lo ha) — si resta su rg e lo si dice */
  rg?: Runner
  mdfind?: Runner | null
  mdls?: Runner | null
  /** il tempo massimo della chiamata (default 20 s) */
  timeoutMs?: number
}

export interface FileSearchResult {
  /** false: niente da cercare (nessuna cartella, argomenti che non valgono) — il perché sta in output */
  ok: boolean
  /** il testo per il modello, in inglese */
  output: string
  /** i percorsi accettati, brevi (con ~), in ordine */
  results: string[]
  /** quanti risultati il confine (o l'essere fuori dalle cartelle) ha scartato */
  discarded: number
  /** quanti risultati oltre il tetto di 200 */
  truncated: number
  meta: Record<string, unknown>
}

/**
 * Senza cartelle collegate il risultato NON è un errore: lo dice in parole.
 * Qui si aggancia la card di permesso di CM5 (tappa 2): `meta.noFolders` è il
 * segnaposto.
 */
export const NO_FOLDERS_OUTPUT = 'No folder is linked to this bot yet, so I can\'t search the files on the Mac. Ask the user which folder to use (the «Cartelle» section of the bot settings links one); don\'t guess paths.'

export function noFoldersOutcome(): FileSearchResult {
  return { ok: false, output: NO_FOLDERS_OUTPUT, results: [], discarded: 0, truncated: 0, meta: { noFolders: true } }
}

const refuse = (output: string): FileSearchResult => ({ ok: false, output, results: [], discarded: 0, truncated: 0, meta: {} })

/** Il testo cercato dentro un glob di rg: i metacaratteri restano letterali. */
export const escapeGlob = (s: string): string => s.replace(/[\\*?[\]]/g, (c) => `\\${c}`)
/** Il testo cercato dentro una stringa di una query mdfind. */
export const escapeMdfind = (s: string): string => s.replace(/[\\"]/g, (c) => `\\${c}`)

/** I motori veri: un processo, argv puro (mai una shell), ucciso al tempo scaduto. */
export const spawnRunner = (bin: string): Runner => (argv, { timeoutMs }) => new Promise<RunnerResult>((resolve, reject) => {
  const p = spawn(bin, argv, { stdio: ['ignore', 'pipe', 'pipe'] })
  let stdout = ''
  let timedOut = false
  const stop = (): void => { p.kill('SIGKILL') }
  const timer = setTimeout(() => { timedOut = true; stop() }, timeoutMs)
  p.stdout?.setEncoding('utf8')
  p.stdout?.on('data', (d: string) => {
    stdout += d
    if (stdout.length > MAX_STDOUT) stop()
  })
  p.stderr?.resume()
  p.on('error', (e) => { clearTimeout(timer); reject(e) })
  p.on('close', (code) => { clearTimeout(timer); resolve({ stdout, exitCode: code ?? -1, ...(timedOut ? { timedOut: true } : {}) }) })
})

/** I motori dell'host (CM7: dall'interfaccia per OS — su macOS rg e Spotlight, altrove rg solo). */
export const defaultRunners = (): HostRunners => defaultRunnersOf(hostSearchEngine())

/**
 * cerca_file. `agentId` serve per le cartelle del bot quando `deps.folders` non
 * le dà; il contesto del confine e i motori veri si caricano solo se mancano.
 */
export async function searchFiles(agentId: string, input: Record<string, unknown>, deps: FileSearchDeps = {}): Promise<FileSearchResult> {
  const query = String(input.query ?? '').trim()
  if (!query) return refuse('cerca_file: query is required (the text to search for).')
  const tipo = input.tipo === undefined || input.tipo === null ? 'nome' : String(input.tipo)
  if (tipo !== 'nome' && tipo !== 'contenuto') return refuse(`cerca_file: tipo must be nome (file names, the default) or contenuto (text inside files), not "${tipo}".`)
  const linked = await import('./linked-folders')
  const ctx = deps.ctx ?? linked.boundaryContext()
  const folders = [...new Set([...(deps.folders ?? linked.linkedFolderPaths(agentId)), ...(deps.turnFolders ?? [])])]
  if (folders.length === 0) return noFoldersOutcome()
  const short = (p: string): string => shortenHomePath(p, ctx.home)

  // cartella: una delle collegate (o una cartella DENTRO una di loro)
  let chosen = folders
  if (input.cartella !== undefined && input.cartella !== null && String(input.cartella).trim()) {
    const b = folderBoundary(String(input.cartella), ctx)
    const inside = b.ok ? folders.some((f) => withinFolders(b.path, [f]) !== null) : false
    if (!inside) {
      return refuse(`cerca_file: cartella "${String(input.cartella).trim()}" is not one of the folders linked to this bot. Linked: ${folders.map(short).join(', ')}. Use one of those (or a folder inside one), or omit cartella to search them all.`)
    }
    chosen = [b.path]
  }

  const runners = defaultRunners()
  const rg = deps.rg ?? runners.rg
  const mdfind = deps.mdfind === undefined ? runners.mdfind : deps.mdfind
  const mdls = deps.mdls === undefined ? runners.mdls : deps.mdls
  const timeoutMs = deps.timeoutMs ?? FILE_SEARCH_TIMEOUT_MS
  const deadline = Date.now() + timeoutMs
  const remaining = (): number => deadline - Date.now()
  /** Una corsa di un motore col tempo che resta; a tempo scaduto non parte e dice timedOut. */
  const run = async (runner: Runner, argv: string[]): Promise<RunnerResult> => {
    const left = remaining()
    if (left <= 0) return { stdout: '', exitCode: -1, timedOut: true }
    try {
      return await runner(argv, { timeoutMs: left })
    } catch (e) {
      if (remaining() <= 0) return { stdout: '', exitCode: -1, timedOut: true }
      throw e
    }
  }

  const accepted = new Set<string>()
  let discarded = 0
  /** Il percorso REALE di un risultato, se sta nella cartella cercata e passa dal confine; altrimenti null (e conta tra gli scartati). */
  const realInside = (raw: string, folder: string): string | null => {
    const line = raw.trim()
    if (!line) return null
    const b = folderBoundary(line, ctx)
    if (!b.ok || withinFolders(b.path, [folder]) === null) {
      discarded++
      return null
    }
    return b.path
  }

  const notes: string[] = []
  let stopped = false
  const rgLines = async (argv: string[], folder: string): Promise<void> => {
    let r: RunnerResult
    try {
      r = await run(rg, argv)
    } catch (e) {
      notes.push(`rg failed for ${short(folder)}: ${e instanceof Error ? e.message : String(e)}`)
      return
    }
    if (r.timedOut) {
      stopped = true
      return
    }
    if (r.exitCode !== 0 && r.exitCode !== 1) {
      notes.push(`rg failed for ${short(folder)} (exit ${r.exitCode}).`)
      return
    }
    for (const line of r.stdout.split('\n')) {
      const real = realInside(line, folder)
      if (real) accepted.add(real)
    }
  }
  /** Spotlight sul contenuto di PDF e Office: una volta per cartella, solo se l'indice la copre. */
  const spotlight = async (folder: string): Promise<void> => {
    const tail = `PDF and Office content was not searched there.`
    // CM7: l'OS senza Spotlight (interfaccia per OS): resta rg, e lo si dice
    if (!mdfind || !mdls) {
      notes.push(`Spotlight is not available on this system: ${tail}`)
      return
    }
    try {
      const m = await run(mdls, ['-name', 'kMDItemFSIsContentIndexed', '-raw', folder])
      if (m.timedOut) {
        stopped = true
        return
      }
      if (m.exitCode !== 0 || m.stdout.trim() !== '1') {
        notes.push(`Spotlight does not index ${short(folder)}: ${tail}`)
        return
      }
    } catch (e) {
      notes.push(`Spotlight did not answer for ${short(folder)} (mdls: ${e instanceof Error ? e.message : String(e)}): ${tail}`)
      return
    }
    try {
      const r = await run(mdfind, ['-onlyin', folder, `kMDItemTextContent == "*${escapeMdfind(query)}*"cd`])
      if (r.timedOut) {
        stopped = true
        return
      }
      if (r.exitCode !== 0) {
        notes.push(`Spotlight did not answer for ${short(folder)} (exit ${r.exitCode}): ${tail}`)
        return
      }
      let added = 0
      for (const line of r.stdout.split('\n')) {
        if (!line.trim() || !DOCUMENT_EXTS.has(extname(line.trim()).toLowerCase())) continue
        const real = realInside(line, folder)
        if (real && !accepted.has(real)) {
          accepted.add(real)
          added++
        }
      }
      if (added > 0) notes.push(`Spotlight: ${added} PDF/Office file${added === 1 ? '' : 's'} with the content.`)
    } catch (e) {
      notes.push(`Spotlight did not answer for ${short(folder)}: ${e instanceof Error ? e.message : String(e)} ${tail}`)
    }
  }

  const g = escapeGlob(query)
  for (const folder of chosen) {
    if (stopped) break
    if (tipo === 'nome') {
      await rgLines(['--files', '--iglob', `**/*${g}*/**`, '--iglob', `*${g}*`, '--', folder], folder)
    } else {
      await rgLines(['-l', '-i', '-F', '--', query, folder], folder)
      if (!stopped) await spotlight(folder)
    }
  }
  if (stopped) notes.push(`The search was stopped after ${Math.round(timeoutMs / 1000)} s: the results may be incomplete.`)

  const sorted = [...accepted].sort((a, b) => (a.toLowerCase() < b.toLowerCase() ? -1 : a.toLowerCase() > b.toLowerCase() ? 1 : 0))
  const shown = sorted.slice(0, FILE_SEARCH_MAX_RESULTS)
  const truncated = sorted.length - shown.length
  const results = shown.map(short)
  if (discarded > 0) notes.push(`${discarded} result${discarded === 1 ? '' : 's'} in private areas or outside the folders ${discarded === 1 ? 'was' : 'were'} discarded.`)

  const head = `Found ${sorted.length} file${sorted.length === 1 ? '' : 's'} (${tipo === 'nome' ? 'name search' : 'content search'} "${query}" in ${chosen.length} linked folder${chosen.length === 1 ? '' : 's'}: ${chosen.map(short).join(', ')})`
  const lines = [head + (results.length ? ':' : '.'), ...results.map((p) => `- ${p}`)]
  if (notes.length) lines.push('Notes:', ...notes.map((n) => `- ${n}`))
  if (truncated > 0) lines.push(`(+${truncated} more not shown: the cap is ${FILE_SEARCH_MAX_RESULTS} results. Narrow the search with cartella or a longer query.)`)
  return {
    ok: true,
    output: lines.join('\n'),
    results,
    discarded,
    truncated,
    meta: { fileSearch: true, tipo, folders: chosen.map(short), count: results.length, truncated, discarded, ...(stopped ? { stopped: true } : {}) }
  }
}
