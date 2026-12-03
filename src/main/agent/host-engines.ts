// fase cartelle-mac (CM6, CM7): i motori dell'HOST dietro un'interfaccia per
// OS, come il box (src/main/sandbox/engine.ts: fatti iniettabili, funzioni
// pure, runner iniettabili). Solo macOS è implementato in questa fase:
//   · searchEngine — rg (il binario di @vscode/ripgrep) e Spotlight (mdfind,
//     mdls); sugli altri OS Spotlight non c'è e cerca_file resta su rg;
//   · sandboxEngine — la sandbox dei comandi sul Mac (sandbox-runtime, usato
//     come LIBRERIA: SandboxManager iniettabile, mai la CLI); sugli altri OS
//     è null e comando_mac dice che non è disponibile (mai fuori dalla sandbox).
import { existsSync } from 'node:fs'
import { dirname, sep } from 'node:path'
import { rgPath } from '@vscode/ripgrep'
import type { SandboxRuntimeConfig } from '@anthropic-ai/sandbox-runtime'
import { spawnRunner, type Runner } from './file-search'
import { macSandboxProfile } from './mac-command'

/** La forma di SandboxManager che il motore usa (la libreria come libreria: si inietta nei test). */
export interface SandboxManagerLike {
  initialize(runtimeConfig: SandboxRuntimeConfig): Promise<void>
  isSupportedPlatform?(): boolean
  wrapWithSandboxArgv(
    command: string,
    binShell: string | undefined,
    customConfig: Partial<SandboxRuntimeConfig> | undefined,
    abortSignal: AbortSignal | undefined,
    cwd: string | undefined,
    options: { commandId: string }
  ): Promise<{ argv: string[]; env: NodeJS.ProcessEnv }>
  annotateStderrWithSandboxFailures?(command: string, stderr: string): string
}

/** Gli OS dell'host con un motore: oggi uno solo. */
export type HostOsEngine = 'macos'

/** L'OS dell'host per il motore: macOS sì, gli altri no (fase: solo macOS). */
export function hostOsOf(platform: string = process.platform): HostOsEngine | null {
  return platform === 'darwin' ? 'macos' : null
}

// ---- searchEngine: i motori di cerca_file ----

export interface HostRunners {
  rg: Runner
  /** Spotlight: null dove non c'è (cerca_file resta su rg e lo dice nel risultato) */
  mdfind: Runner | null
  mdls: Runner | null
}

export interface HostSearchEngine {
  readonly os: HostOsEngine
  /** true: Spotlight risponde (solo macOS) */
  readonly spotlight: boolean
  /** I motori veri: un processo, argv puro (mai una shell), ucciso al tempo scaduto. */
  runners(): HostRunners
  /** La cartella del binario rg (per il PATH dei comandi sul Mac); null se non c'è. */
  ripgrepDir(): string | null
}

/**
 * PURA. Un percorso DENTRO l'asar dell'app (…/app.asar/…) nel suo doppio in
 * app.asar.unpacked, dove electron-builder mette i file di asarUnpack.
 * Nell'app impacchettata `spawn` NON esegue un file dentro app.asar (ENOTDIR;
 * fs lo legge invece trasparentemente: per questo in sviluppo non si vede).
 * Conta solo il segmento intero «app.asar»: un percorso già in
 * «app.asar.unpacked», uno con un nome che lo contiene (app.asarfoo),
 * l'asar stesso (…/app.asar) e un percorso fuori dall'asar restano com'erano.
 */
export function asarUnpackedPath(p: string): string {
  const segs = p.split(sep)
  const i = segs.indexOf('app.asar')
  if (i < 0 || i === segs.length - 1) return p
  return [...segs.slice(0, i), 'app.asar.unpacked', ...segs.slice(i + 1)].join(sep)
}

/**
 * Il binario di rg da LANCIARE: L'UNICO punto dove rgPath si legge. Nell'app
 * impacchettata rgPath punta dentro app.asar e spawn non lo esegue: si lancia
 * il doppio in app.asar.unpacked (asarUnpackedPath). Passano da qui i runner
 * di searchEngine E ripgrepDir (la cartella che comando_mac mette nel PATH).
 */
const rgBin = (): string => asarUnpackedPath(rgPath)

const ripgrepDir = (): string | null => {
  try {
    return dirname(rgBin())
  } catch {
    return null
  }
}

const macSearchEngine: HostSearchEngine = {
  os: 'macos',
  spotlight: true,
  runners: () => ({ rg: spawnRunner(rgBin()), mdfind: spawnRunner('/usr/bin/mdfind'), mdls: spawnRunner('/usr/bin/mdls') }),
  ripgrepDir
}

/**
 * I motori di ricerca per un OS: quelli del motore, o rg da solo dove il
 * motore non c'è (Spotlight null: cerca_file resta su rg e lo dice).
 */
export const defaultRunnersOf = (engine: HostSearchEngine | null): HostRunners =>
  engine ? engine.runners() : { rg: spawnRunner(rgBin()), mdfind: null, mdls: null }

/** Il motore di ricerca dell'host, o null (OS senza: cerca_file usa rg e lo dice). */
export function hostSearchEngine(platform: string = process.platform): HostSearchEngine | null {
  return hostOsOf(platform) === 'macos' ? macSearchEngine : null
}

// ---- sandboxEngine: la sandbox dei comandi sul Mac ----

/** La sandbox non parte (piattaforma senza, sandbox-exec mancante, errore della libreria): il comando NON gira. */
export class MacSandboxUnavailableError extends Error {
  readonly code = 'mac_sandbox_unavailable'
  constructor(message: string, readonly cause?: unknown) {
    super(message)
    this.name = 'MacSandboxUnavailableError'
  }
}

const SANDBOX_EXEC = '/usr/bin/sandbox-exec'
/** Fuori dagli apici, la shell espandrebbe questi: la riga non si legge come parole fisse e si rifiuta */
const SHELL_SPECIAL = /[$`|;&<>()*?[\]{}~#!]/

/**
 * PURA. Le parole di una riga di shell nella forma di shell-quote della
 * libreria (macos-sandbox-utils.js): parole nude, tra apici singoli (dentro,
 * un apice è '"'"' ) o tra apici doppi. Null se c'è qualcosa che la shell
 * espanderebbe ($ ` | ; & < > ( ) * ? [ ] { } ~ # !) o un apice non chiuso.
 */
export function shellWords(line: string): string[] | null {
  const words: string[] = []
  const n = line.length
  let i = 0
  while (i < n) {
    if (/\s/.test(line[i]!)) { i++; continue }
    let w = ''
    let had = false
    while (i < n && !/\s/.test(line[i]!)) {
      const c = line[i]!
      if (c === "'") {
        const j = line.indexOf("'", i + 1)
        if (j < 0) return null
        w += line.slice(i + 1, j)
        i = j + 1
      } else if (c === '"') {
        i++
        for (;;) {
          if (i >= n) return null
          const d = line[i]!
          if (d === '\\') {
            if (i + 1 >= n) return null
            w += line[i + 1]!
            i += 2
          } else if (d === '"') {
            i++
            break
          } else {
            w += d
            i++
          }
        }
      } else if (c === '\\') {
        if (i + 1 >= n) return null
        w += line[i + 1]!
        i += 2
      } else if (SHELL_SPECIAL.test(c)) {
        return null
      } else {
        let j = i
        while (j < n && !/\s/.test(line[j]!) && line[j] !== "'" && line[j] !== '"' && line[j] !== '\\' && !SHELL_SPECIAL.test(line[j]!)) j++
        w += line.slice(i, j)
        i = j
      }
      had = true
    }
    if (!had) return null
    words.push(w)
  }
  return words
}

/**
 * PURA. L'argv che la libreria ha avvolto passa da /usr/bin/sandbox-exec?
 * wrapCommandWithSandboxMacOS restituisce il comando NUDO quando il profilo
 * non ha restrizioni («No sandboxing needed»: nessun sandbox-exec), e
 * wrapWithSandboxArgv lo mette così com'è: [shell, -c, <comando>]. Accettate
 * solo le forme con sandbox-exec e un profilo: in testa
 * (sandbox-exec -p <profilo> <shell> -c <comando>) o dentro la shell
 * (env … sandbox-exec -p <profilo> <shell> -c <comando>, l'ultima parola È
 * il comando). Tutto il resto è «senza sandbox»: il chiamante non lancia.
 */
export function argvRunsSandboxExec(argv: readonly string[], command: string): boolean {
  const last = argv.length - 1
  const tailOk = argv.length >= 5 && argv[last - 1] === '-c' && argv[last] === command
  if (argv[0] === SANDBOX_EXEC) return argv[1] === '-p' && (argv[2] ?? '') !== '' && tailOk
  if (argv.length !== 3 || argv[1] !== '-c') return false
  const words = shellWords(argv[2] ?? '')
  // sandbox-exec -p <profilo> <shell> -c <comando>: almeno 6 parole
  if (!words || words.length < 6 || words[words.length - 1] !== command) return false
  const head = words.slice(0, -1)
  if (head[head.length - 1] !== '-c') return false
  const k = head.indexOf(SANDBOX_EXEC)
  if (k < 0 || head[k + 1] !== '-p' || head[k + 2] === '') return false
  // davanti c'è solo env (le variabili del proxy della libreria), o niente
  return k === 0 || head[0] === 'env'
}

export interface HostWrapOptions {
  /** l'id UNICO di ogni invocazione (il tool-use id): le violazioni osservate si attribuiscono a lui */
  commandId: string
  cwd?: string
  signal?: AbortSignal
}

export interface HostSandboxEngine {
  readonly os: HostOsEngine
  /** Il profilo per QUESTO bot: le zone segrete di CM1, le sue cartelle in scrittura, la temporanea del comando. PURO. */
  profile(input: MacSandboxProfileInput): SandboxRuntimeConfig
  /**
   * Avvolge un comando: l'argv e l'ambiente da lanciare (il processo lo avvia
   * il chiamante). Se la sandbox non parte lancia MacSandboxUnavailableError:
   * il chiamante non lancia niente. L'argv restituito passa SEMPRE da
   * /usr/bin/sandbox-exec (la libreria, senza restrizioni, lo dà nudo: rifiutato).
   */
  wrap(command: string, profile: SandboxRuntimeConfig, opts: HostWrapOptions): Promise<{ argv: string[]; env: NodeJS.ProcessEnv }>
  /** Le righe di stderr dove la sandbox ha negato qualcosa, annotate (facoltativo). */
  annotate?(command: string, stderr: string): string
}

export interface MacSandboxProfileInput {
  /** il contesto del confine (casa e cartella dati, reali) */
  ctx: { home: string; dataDir: string }
  /** le cartelle collegate in SCRITTURA (reali) */
  writeFolders: readonly string[]
  /** la temporanea del comando (reale) */
  tmpDir: string
}

export interface MacSandboxEngineDeps {
  /** il SandboxManager (la libreria come libreria): default quello di sandbox-runtime, caricato al primo uso */
  manager?: SandboxManagerLike
  loadManager?: () => Promise<SandboxManagerLike>
  /** sandbox-exec c'è? (default: /usr/bin/sandbox-exec esiste) */
  sandboxExecExists?: () => boolean
  /** la piattaforma (default process.platform) */
  platform?: string
}

/**
 * Il motore della sandbox sul Mac. SandboxManager è un singleton della
 * libreria: si inizializza UNA volta per processo col profilo di base (rete
 * nessuna, zone segrete), e OGNI comando porta il profilo del suo bot come
 * config per-invocazione (le cartelle in scrittura cambiano per bot).
 */
export function macSandboxEngine(deps: MacSandboxEngineDeps = {}): HostSandboxEngine {
  const platform = deps.platform ?? process.platform
  const sandboxExecExists = deps.sandboxExecExists ?? ((): boolean => existsSync('/usr/bin/sandbox-exec'))
  const managerOf = async (): Promise<SandboxManagerLike> => {
    if (deps.manager) return deps.manager
    if (deps.loadManager) return deps.loadManager()
    const mod = await import('@anthropic-ai/sandbox-runtime')
    return mod.SandboxManager as unknown as SandboxManagerLike
  }
  let ready: Promise<void> | null = null
  let current: SandboxManagerLike | null = null
  const ensureReady = async (base: SandboxRuntimeConfig): Promise<SandboxManagerLike> => {
    if (hostOsOf(platform) !== 'macos') throw new MacSandboxUnavailableError('the Mac sandbox does not run on this platform')
    const manager = await managerOf()
    if (typeof manager.isSupportedPlatform === 'function' && !manager.isSupportedPlatform()) {
      throw new MacSandboxUnavailableError('sandbox-runtime does not support this platform')
    }
    if (!sandboxExecExists()) throw new MacSandboxUnavailableError('/usr/bin/sandbox-exec is missing')
    if (!ready) {
      // un'inizializzazione fallita si ritenta al comando dopo; una riuscita vale per sempre
      ready = manager.initialize(base).catch((e: unknown) => {
        ready = null
        throw e
      })
    }
    await ready
    current = manager
    return manager
  }
  return {
    os: 'macos',
    profile: (input) => macSandboxProfile(input),
    wrap: async (command, profile, opts) => {
      try {
        const manager = await ensureReady(profile)
        const wrapped = await manager.wrapWithSandboxArgv(command, '/bin/bash', profile, opts.signal, opts.cwd, { commandId: opts.commandId })
        // la guardia: la libreria restituisce il comando NUDO quando il profilo
        // non ha restrizioni (nessun sandbox-exec) — il comando NON gira fuori
        // dalla sandbox, mai (argvRunsSandboxExec)
        if (!argvRunsSandboxExec(wrapped.argv, command)) {
          throw new MacSandboxUnavailableError('sandbox-runtime returned the command without sandbox-exec: the profile has no restrictions')
        }
        return wrapped
      } catch (e) {
        if (e instanceof MacSandboxUnavailableError) throw e
        // errore della libreria (profilo rifiutato, proxy non partito, shell mancante): niente gira
        throw new MacSandboxUnavailableError(e instanceof Error ? e.message : String(e), e)
      }
    },
    annotate: (command, stderr) => {
      const manager = deps.manager ?? current
      return manager && typeof manager.annotateStderrWithSandboxFailures === 'function'
        ? manager.annotateStderrWithSandboxFailures(command, stderr)
        : stderr
    }
  }
}

/** La sandbox dell'host, o null (OS senza: comando_mac non è disponibile). */
export function hostSandboxEngine(platform: string = process.platform, deps: Omit<MacSandboxEngineDeps, 'platform'> = {}): HostSandboxEngine | null {
  return hostOsOf(platform) === 'macos' ? macSandboxEngine({ ...deps, platform }) : null
}
