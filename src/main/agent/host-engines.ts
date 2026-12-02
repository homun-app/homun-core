// fase cartelle-mac (CM6, CM7): i motori dell'HOST dietro un'interfaccia per
// OS, come il box (src/main/sandbox/engine.ts: fatti iniettabili, funzioni
// pure, runner iniettabili). Solo macOS è implementato in questa fase:
//   · searchEngine — rg (il binario di @vscode/ripgrep) e Spotlight (mdfind,
//     mdls); sugli altri OS Spotlight non c'è e cerca_file resta su rg;
//   · sandboxEngine — la sandbox dei comandi sul Mac (sandbox-runtime, usato
//     come LIBRERIA: SandboxManager iniettabile, mai la CLI); sugli altri OS
//     è null e comando_mac dice che non è disponibile (mai fuori dalla sandbox).
import { existsSync } from 'node:fs'
import { dirname } from 'node:path'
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

const ripgrepDir = (): string | null => {
  try {
    return dirname(rgPath)
  } catch {
    return null
  }
}

const macSearchEngine: HostSearchEngine = {
  os: 'macos',
  spotlight: true,
  runners: () => ({ rg: spawnRunner(rgPath), mdfind: spawnRunner('/usr/bin/mdfind'), mdls: spawnRunner('/usr/bin/mdls') }),
  ripgrepDir
}

/**
 * I motori di ricerca per un OS: quelli del motore, o rg da solo dove il
 * motore non c'è (Spotlight null: cerca_file resta su rg e lo dice).
 */
export const defaultRunnersOf = (engine: HostSearchEngine | null): HostRunners =>
  engine ? engine.runners() : { rg: spawnRunner(rgPath), mdfind: null, mdls: null }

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
   * il chiamante non lancia niente.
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
        return await manager.wrapWithSandboxArgv(command, '/bin/bash', profile, opts.signal, opts.cwd, { commandId: opts.commandId })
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
