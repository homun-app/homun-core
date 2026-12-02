// fase cartelle-mac (CM6): comando_mac — comandi veri sul Mac, dentro la
// sandbox. Il comando gira SEMPRE dentro sandbox-runtime (host-engines.ts:
// la libreria come libreria, SandboxManager iniettabile nei test). Il profilo:
//   · lettura: tutto, tranne le zone segrete di CM1 (sensitiveZones, NON una
//     copia) e i file .env;
//   · scrittura: solo le cartelle collegate in write di QUESTO bot, più una
//     cartella temporanea per comando, cancellata alla fine (le scritture di
//     cortesia che la libreria aggiunge da sé sono chiuse);
//   · rete: nessuna (allowedDomains: []); socket Unix: nessuno.
// Due livelli di approvazione (il gate è permissions.ts, la decisione PURA è
// macCommandVerdict qui):
//   1. comandi di SOLA LETTURA, in un elenco chiuso (ls, find, rg, grep, cat,
//      head, tail, wc, file, stat, du, sort, uniq, cut): niente redirezioni in
//      scrittura, niente sostituzioni di comando, pipeline solo tra comandi
//      dell'elenco. Dopo la prima concessione (tabella grants, come oggi) non
//      chiedono più: il confine lo regge il profilo;
//   2. tutto il resto (mdfind NON è nell'elenco): approvazione per comando,
//      ogni volta.
// Uscita: tetto di 30.000 caratteri e 120 s, SEMPRE in <dato_esterno
// origine="comando"> (l'output può riportare il contenuto dei file). Se la
// sandbox non parte il comando NON gira fuori: errore in parole, e il bot usa
// cerca_file / leggi_file. Mai un ripiego senza sandbox.
// Il caso eBay (CM5): quando l'uscita contiene il percorso di UNA cartella
// fuori da quelle collegate, il loop propone di collegarla con la card di
// askFolderAccess — la proposta passa da folderBoundary (foldersOutsideOf).
import { spawn } from 'node:child_process'
import { mkdtempSync, realpathSync as realpathSyncNative, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { SandboxRuntimeConfig } from '@anthropic-ai/sandbox-runtime'
import { analyzeCommand, type ShellAnalysis } from './shell-ast'
import { commandKey, HARMLESS_REDIRECT_TARGETS, isNeverAuto } from './permission-rules'
import { folderBoundary, isUnder, sensitiveZones, shortenHomePath, withinFolders, type BoundaryContext } from './folder-boundary'
import { formatCommandEvidence } from '../../shared/agent-message'
import { ui } from '../../shared/ui-text'
import { UI } from '../../shared/ui-messages'
import type { UiText } from '../../shared/types'
import { hostSandboxEngine, hostSearchEngine, type HostSandboxEngine, type MacSandboxProfileInput } from './host-engines'

export type { MacSandboxProfileInput }

/** L'elenco CHIUSO dei comandi di sola lettura (livello 1). mdfind NON c'è: l'indice di Spotlight risponde con percorsi che stanno anche nelle zone segrete. */
export const READ_ONLY_MAC_COMMANDS: ReadonlySet<string> = new Set([
  'ls', 'find', 'rg', 'grep', 'cat', 'head', 'tail', 'wc', 'file', 'stat', 'du', 'sort', 'uniq', 'cut'
])
/** I comandi dell'elenco che con un'opzione scrivono un file o eseguono altro: con una di queste NON è sola lettura. */
const NOT_READ_ONLY_FLAGS: ReadonlyArray<readonly [string, string[]]> = [
  ['sort', ['-o', '--output']], // sort -o FILE / --output=FILE scrive un file
  ['rg', ['--pre', '--hostname-bin']], // rg esegue un comando (preprocessore, hostname)
  ['file', ['-C', '--compile']] // file -C scrive magic.mgc
]

export const MAC_COMMAND_TIMEOUT_MS = 120_000
export const MAC_COMMAND_MAX_OUTPUT = 30_000
export const MAC_COMMAND_MAX_LENGTH = 4000
/** Quante cartelle fuori da quelle collegate si elencano nell'uscita (oltre: si dice quante sono). */
export const MAX_OUTSIDE_FOLDERS = 5

/** I file che restano chiusi in qualunque cartella (CM1: .env e .env.*), come pattern di denyRead della sandbox. */
export const SECRET_FILE_DENY_READ: readonly string[] = ['**/.env', '**/.env.*']
/**
 * Le scritture di cortesia che la libreria aggiunge da sé (sandbox-utils:
 * /tmp/claude, i log di npm e di claude): qui chiuse — sul Mac si scrive solo
 * nelle cartelle in write del bot e nella temporanea del comando.
 */
export const CONVENIENCE_WRITE_DENY: readonly string[] = ['/tmp/claude', '/private/tmp/claude', '~/.npm/_logs', '~/.claude/debug']

/**
 * Il profilo della sandbox per un bot. PURO: le zone segrete vengono da
 * sensitiveZones di CM1 (la lista unica), le cartelle in scrittura sono quelle
 * del bot, la rete è nessuna.
 */
export function macSandboxProfile(input: MacSandboxProfileInput): SandboxRuntimeConfig {
  return {
    network: { allowedDomains: [], deniedDomains: [], allowUnixSockets: [], allowLocalBinding: false },
    filesystem: {
      denyRead: [...sensitiveZones({ home: input.ctx.home, dataDir: input.ctx.dataDir }), ...SECRET_FILE_DENY_READ],
      allowWrite: [...input.writeFolders, input.tmpDir],
      denyWrite: [...CONVENIENCE_WRITE_DENY]
    }
  }
}

const basenameOf = (name: string): string => {
  const i = name.lastIndexOf('/')
  return i === -1 ? name : name.slice(i + 1)
}
/** L'opzione (tra quelle di NOT_READ_ONLY_FLAGS) con cui il comando scrive o esegue qualcosa, o null. */
export function notReadOnlyFlagOf(name: string, argv: readonly string[]): string | null {
  const flags = NOT_READ_ONLY_FLAGS.find(([n]) => n === name)?.[1] ?? []
  for (const arg of argv.slice(1)) {
    for (const flag of flags) {
      if (arg === flag || arg.startsWith(`${flag}=`) || (flag.length === 2 && arg.startsWith(flag))) return flag
    }
  }
  return null
}

export interface MacCommandClass {
  /** true: tutta la riga è di sola lettura (livello 1) */
  readOnly: boolean
  /** i motivi (in inglese, per reason) e le UiText (per la card) quando NON lo è */
  reasons: string[]
  uis: UiText[]
  /** le chiavi «name» dei comandi della riga */
  keys: string[]
}

/** La classe di una riga di shell per il Mac (PURO sull'analisi di shell-ast.ts). */
export function macCommandClass(a: ShellAnalysis): MacCommandClass {
  const keys = [...new Set(a.commands.map(commandKey))]
  const no = (reason: string, u: UiText): MacCommandClass => ({ readOnly: false, reasons: [reason], uis: [u], keys })
  if (a.parseError) return no('command cannot be parsed reliably', ui(UI.approvalRcUnparsable))
  if (a.hasSubstitution) return no('contains a command substitution ($(...) or backticks)', ui(UI.approvalRcSubstitution))
  if (keys.length === 0) return no('no recognized command', ui(UI.approvalRcNoCommand))
  if (a.secretRefs.length) return no(`uses credentials: ${a.secretRefs.join(', ')}`, ui(UI.approvalRcCredentials, { names: a.secretRefs.join(', ') }))
  if (a.redirectTargets.some((t) => !HARMLESS_REDIRECT_TARGETS.has(t))) return no('writes to a file (redirection)', ui(UI.approvalRcRedirect))
  const envCmd = a.commands.find((c) => c.hasEnvPrefix)
  if (envCmd) return no(`${commandKey(envCmd)} changes the command's environment`, ui(UI.approvalRcEnv, { key: commandKey(envCmd) }))
  for (const c of a.commands) {
    const name = basenameOf(c.name)
    const key = commandKey(c)
    if (!READ_ONLY_MAC_COMMANDS.has(name)) return no(`${name} is not in the read-only list for the Mac`, ui(UI.approvalMacNotReadOnly, { key }))
    if (isNeverAuto(c)) return no(`${key} runs other commands`, ui(UI.approvalRcRunsCommands, { key }))
    const flag = notReadOnlyFlagOf(name, c.argv)
    if (flag) return no(`${key} ${flag} writes a file or runs a command`, ui(UI.approvalMacNotReadOnly, { key }))
  }
  return { readOnly: true, reasons: [], uis: [], keys }
}

export interface MacCommandDecision {
  kind: 'allow' | 'ask'
  via?: 'grant'
  /** per il livello 1: le chiavi dei comandi (card e concessioni); per il livello 2: vuote (nessuna concessione) */
  keys: string[]
  readOnly: boolean
  reasons: string[]
  uis: UiText[]
}

/**
 * Il verdetto del gate di comando_mac (PURO): una riga di sola lettura con
 * OGNI chiave coperta da una concessione passa; il resto chiede. Le regole
 * «blocked» dell'utente per run-command valgono anche qui (le chiama il gate).
 */
export function macCommandVerdict(a: ShellAnalysis, grants: readonly string[]): MacCommandDecision {
  const cls = macCommandClass(a)
  if (!cls.readOnly) return { kind: 'ask', keys: [], readOnly: false, reasons: cls.reasons, uis: cls.uis }
  const missing = cls.keys.filter((k) => !grants.includes(k))
  if (missing.length === 0) return { kind: 'allow', via: 'grant', keys: cls.keys, readOnly: true, reasons: [], uis: [] }
  return {
    kind: 'ask', keys: cls.keys, readOnly: true,
    reasons: missing.map((k) => `${k} requires approval`),
    uis: missing.map((k) => ui(UI.approvalRcRequires, { key: k }))
  }
}

// ---- l'esecuzione ----

export interface MacSpawnerResult { stdout: string; stderr: string; exitCode: number; timedOut?: boolean }
export interface MacSpawner {
  (argv: string[], opts: { env: NodeJS.ProcessEnv; cwd?: string; timeoutMs: number }): Promise<MacSpawnerResult>
}

/** L'uscita oltre questa si taglia (e il processo si ferma). */
const MAX_STDOUT = 8 * 1024 * 1024

/** Il lancio vero: argv puro (la shell e sandbox-exec li ha messi la libreria), ucciso al tempo scaduto — con tutto il suo gruppo. */
export const spawnMac: MacSpawner = (argv, { env, cwd, timeoutMs }) => new Promise((resolve, reject) => {
  const p = spawn(argv[0]!, argv.slice(1), { env, cwd, stdio: ['ignore', 'pipe', 'pipe'], detached: true })
  let stdout = ''
  let stderr = ''
  let timedOut = false
  const stop = (): void => {
    try {
      process.kill(-p.pid!, 'SIGKILL')
    } catch {
      p.kill('SIGKILL')
    }
  }
  const timer = setTimeout(() => { timedOut = true; stop() }, timeoutMs)
  p.stdout?.setEncoding('utf8')
  p.stderr?.setEncoding('utf8')
  p.stdout?.on('data', (d: string) => {
    stdout += d
    if (stdout.length > MAX_STDOUT) stop()
  })
  p.stderr?.on('data', (d: string) => {
    stderr += d
    if (stderr.length > MAX_STDOUT) stop()
  })
  p.on('error', (e) => { clearTimeout(timer); reject(e) })
  p.on('close', (code) => { clearTimeout(timer); resolve({ stdout, stderr, exitCode: code ?? -1, ...(timedOut ? { timedOut: true } : {}) }) })
})

export interface MacCommandDeps {
  /** le cartelle collegate col permesso (default: quelle del bot, dallo store) */
  folders?: Array<{ path: string; mode: string }>
  /** le cartelle concesse per il turno (CM5): lette, mai in scrittura */
  turnFolders?: string[]
  /** il contesto del confine (default: quello vero) */
  ctx?: BoundaryContext
  /** il motore della sandbox (default: quello dell'host; null sugli OS senza) */
  sandbox?: HostSandboxEngine | null
  /** il lancio del processo avvolto (default: spawnMac) */
  spawn?: MacSpawner
  /** dove nasce la temporanea del comando (default: la temporanea di sistema) */
  tmpBase?: string
  timeoutMs?: number
  isDir?: (p: string) => boolean
}

export interface MacCommandResult {
  ok: boolean
  /** il testo per il modello, in inglese */
  output: string
  meta: Record<string, unknown>
}

export const MAC_SANDBOX_UNAVAILABLE_OUTPUT =
  'comando_mac: commands on the Mac are not available right now — the sandbox that confines them could not start, so nothing ran outside it. Use cerca_file and leggi_file for the files of the folders linked to this bot.'

const refuse = (output: string, meta: Record<string, unknown> = {}): MacCommandResult => ({ ok: false, output, meta: { macCommand: true, error: true, ...meta } })
const unavailable = (cause?: unknown): MacCommandResult =>
  refuse(MAC_SANDBOX_UNAVAILABLE_OUTPUT, { unavailable: true, ...(cause instanceof Error ? { cause: cause.message } : {}) })

/**
 * Le cartelle fuori da quelle collegate che compaiono nell'uscita (il caso
 * eBay): una riga che comincia con un percorso (o il suo primo pezzo), che è
 * una CARTELLA, sta nella casa, non sta nelle cartelle del bot e PASSA dal
 * confine di CM1 (folderBoundary: mai una zona segreta, la casa intera o la
 * radice). PURO rispetto al disco: isDir entra da opts.
 */
export function foldersOutsideOf(
  text: string,
  opts: { ctx: BoundaryContext; linked: readonly string[]; isDir: (p: string) => boolean; max?: number }
): Array<{ path: string; shortPath: string }> {
  const out: Array<{ path: string; shortPath: string }> = []
  const seen = new Set<string>()
  const max = opts.max ?? MAX_OUTSIDE_FOLDERS
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim()
    if (!line || (!line.startsWith('/') && !line.startsWith('~'))) continue
    for (const cand of [line, line.split(/\s+/)[0]!]) {
      const token = cand.replace(/[:/]+$/, '').replace(/\\ /g, ' ')
      const b = folderBoundary(token, opts.ctx)
      if (!b.ok || seen.has(b.path)) continue
      seen.add(b.path)
      if (!isUnder(b.path, opts.ctx.home) || withinFolders(b.path, opts.linked) !== null) continue
      if (!opts.isDir(b.path)) continue
      out.push({ path: b.path, shortPath: shortenHomePath(b.path, opts.ctx.home) })
      break
    }
    if (out.length >= max) break
  }
  return out
}

/** La nota per il modello sulle cartelle fuori da quelle collegate. */
export function outsideFoldersNote(found: Array<{ shortPath: string }>, total: number): string {
  const list = found.map((f) => f.shortPath).join(', ')
  const head = total === 1
    ? `1 folder in this output is outside the folders linked to this bot: ${list}.`
    : `${total} folders in this output are outside the folders linked to this bot${total > found.length ? ` (first ${found.length})` : ''}: ${list}.`
  if (total === 1) return `${head} Reading inside it needs the user's permission: the request goes to the user now; until they allow, do not read inside it.`
  return `${head} To read inside one of them, ask the user to link it to this bot (the «Cartelle» section of the bot settings), then use cerca_file or leggi_file.`
}

const isDirDefault = (p: string): boolean => {
  try {
    return statSync(p).isDirectory()
  } catch {
    return false
  }
}

/**
 * comando_mac. Il profilo è del bot (le sue cartelle in write), la temporanea
 * è del comando e si cancella alla fine; il processo lo avvia qui, con l'argv
 * della libreria. Senza sandbox niente gira.
 */
export async function runMacCommand(agentId: string, input: Record<string, unknown>, deps: MacCommandDeps = {}): Promise<MacCommandResult> {
  const command = typeof input.command === 'string' ? input.command.trim() : ''
  if (!command) return refuse('comando_mac: command is required (the shell line to run on the Mac).')
  if (command.length > MAC_COMMAND_MAX_LENGTH) return refuse(`comando_mac: the command is too long (max ${MAC_COMMAND_MAX_LENGTH} characters).`)
  const linked = await import('./linked-folders')
  const ctx = deps.ctx ?? linked.boundaryContext()
  const folders = deps.folders ?? linked.linkedFolderModes(agentId)
  const writeFolders = folders.filter((f) => f.mode === 'write').map((f) => f.path)
  const allFolders = [...folders.map((f) => f.path), ...(deps.turnFolders ?? [])]
  const analysis = await analyzeCommand(command)
  const cls = macCommandClass(analysis)
  const engine = deps.sandbox === undefined ? hostSandboxEngine() : deps.sandbox
  if (!engine) return unavailable()
  const timeoutMs = deps.timeoutMs ?? MAC_COMMAND_TIMEOUT_MS
  const spawner = deps.spawn ?? spawnMac
  // la temporanea del comando: REALE (la base dei vincoli è un symlink), in scrittura nel profilo, cancellata alla fine
  const tmp = realpathOf(mkdtempSync(join(deps.tmpBase ?? tmpdir(), 'sandbot-mac-')))
  let r: MacSpawnerResult
  try {
    let wrapped: { argv: string[]; env: NodeJS.ProcessEnv }
    try {
      wrapped = await engine.wrap(command, engine.profile({ ctx: { home: ctx.home, dataDir: ctx.dataDir }, writeFolders, tmpDir: tmp }), { commandId: randomUUID(), cwd: ctx.home })
    } catch (e) {
      // la sandbox non parte (sandbox-exec mancante, errore della libreria): il comando NON gira
      return unavailable(e)
    }
    // rg è disponibile anche se non è nel PATH dell'app (il binario di @vscode/ripgrep, fuori dall'asar); i file temporanei del comando restano nella sua cartella
    const rgDir = hostSearchEngine()?.ripgrepDir()
    const env: NodeJS.ProcessEnv = {
      ...wrapped.env,
      TMPDIR: tmp, TMP: tmp, TEMP: tmp,
      ...(rgDir ? { PATH: `${rgDir}${delimiter}${wrapped.env.PATH ?? ''}` } : {})
    }
    try {
      r = await spawner(wrapped.argv, { env, cwd: ctx.home, timeoutMs })
    } catch (e) {
      return refuse(`comando_mac: the command could not start (${e instanceof Error ? e.message : String(e)}).`)
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
  const stderr = r.stderr.trim()
  const body = [r.stdout, stderr ? `\n[stderr]\n${engine.annotate ? engine.annotate(command, stderr) : stderr}` : ''].join('')
  const truncated = body.length > MAC_COMMAND_MAX_OUTPUT
  const status: string[] = [
    r.timedOut ? `The command did not finish within ${Math.round(timeoutMs / 1000)} s and was stopped; the output is partial.` : `Exit code: ${r.exitCode}.`,
    ...(truncated ? [`The output was cut at ${MAC_COMMAND_MAX_OUTPUT} characters.`] : [])
  ]
  const found = foldersOutsideOf(r.stdout, { ctx, linked: allFolders, isDir: deps.isDir ?? isDirDefault })
  const output = [
    formatCommandEvidence(command, truncated ? body.slice(0, MAC_COMMAND_MAX_OUTPUT) : body),
    ...status,
    ...(found.length ? [outsideFoldersNote(found, found.length)] : [])
  ].join('\n')
  return {
    ok: true,
    output,
    meta: {
      macCommand: true,
      readOnly: cls.readOnly,
      exitCode: r.exitCode,
      ...(r.timedOut ? { timedOut: true } : {}),
      ...(truncated ? { truncated: true } : {}),
      ...(found.length ? { foldersOutside: found } : {})
    }
  }
}

const realpathOf = (p: string): string => {
  try {
    return realpathSyncNative(p)
  } catch {
    return p
  }
}