// Sandbox di esecuzione: backend 'host' (spawn diretto, gate permessi) o
// 'box' (UN container condiviso `sandbot-box` con volume `sandbot-box`
// montato su /box: /box/workspace è di tutti, /box/home/<agentId> è la home
// del bot — fase 11, punto 1; prima: un container per agente). Il valore
// storico 'docker' si legge come 'box' (fase box-container BX1): il MOTORE
// — Docker o Apple container — lo sceglie sandbox/engine.ts, e OGNI chiamata
// passa da lì (l'eseguibile e l'argv non si costruiscono più qui per conto
// loro).
//
// §5.2: TUTTE le chiamate docker avvengono con spawn('docker', argv) — mai
// stringhe assemblate passate a una shell dell'host. Le operazioni file in
// modalità docker passano path come argv e contenuti via stdin; in modalità
// host usano fs/promises, non cat/heredoc.
//
// Fase 11 (punto 1): i path dei tool passano da resolveBoxPath (box-paths,
// puro) — relativi alla home del bot, `/workspace/…` alias della cartella
// comune, fuori dalla radice rifiutati (realpath: ../ e symlink esterni).
// Le scritture sono ATOMICHE (file temporaneo nella stessa cartella + rename).
import { spawn } from 'node:child_process'
import { mkdirSync, existsSync, writeFileSync, readFileSync, realpathSync as realpathSyncHost } from 'node:fs'
import { readFile, writeFile, readdir, mkdir, rename, cp, copyFile, stat } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { join, resolve, dirname, basename } from 'node:path'
import { getSetting, dataDir, getAgent } from '../store/db'
import { resolveBoxPath } from './box-paths'
// fase box-container (BX3): lo spazio su disco — margine prima della build,
// pulizia della cache dopo, immagine vecchia eliminata dopo l'aggiornamento
import { enoughDiskSpace, freeDiskBytesOf, BOX_BUILD_ESTIMATED_BYTES } from './disk-space'
// fase box-container (BX1): il MOTORE del box (docker o apple-container)
import { activeBoxEngine, requireBoxEngine, resolveBoxEngine, ensureAppleServiceRunning, refreshAutoEngine, sandboxEngineSetting, BoxEngineError } from './engine'
import { boxShellEgress } from './box-egress'
// CC2 (fase computer-card): lo stato del box in memoria (evento `box` alla UI)
import { setBoxRuntime, refreshBoxRuntime } from './box-runtime'
// OBD3 (fase onboarding-b-dettagli): il parse PURO dell'avanzamento del build
import { parseBuildProgress } from './build-progress'
import {
  BOX_IMAGE_REPO,
  boxNeedsRecreateForInit,
  boxEnsurePlan,
  boxCreateCheck,
  boxImageTag,
  BOX_IMAGE_BUILD_TIMEOUT_MS,
  type BoxEnsureFacts,
  boxHasPluginsMountRo,
  boxHasBrowserMountRw,
  dockerClientEnv,
  INVALID_TEST_BOX_PREFIX,
  invalidTestBoxPrefixError,
  BOX_CONTAINER,
  BOX_VOLUME,
  BOX_MOUNT,
  PLUGINS_VOLUME,
  BROWSER_VOLUME,
  boxHomePath,
  DEFAULT_BOX_LIMITS,
  type BoxLimits
} from './docker-argv'

export interface ExecResult {
  stdout: string
  stderr: string
  exitCode: number | null
  signal: string | null
  trimmed: boolean
}

export interface ExecOptions {
  timeoutMs?: number
  signal?: AbortSignal
  /** Variabili d'ambiente aggiuntive (es. SANDBOT_SECRET_* risolte dal runtime). */
  env?: Record<string, string>
  /**
   * OBD3 (fase onboarding-b-dettagli): le RIGHE dello stderr mentre il
   * processo corre (separate da \n o \r; la parziale finale alla chiusura).
   * IN PIÙ: i buffer restano com'è.
   */
  onStderrLine?(line: string): void
  /** OBD3: come onStderrLine, per lo stdout. */
  onStdoutLine?(line: string): void
}

const MAX_OUTPUT_LINES = 10_000 // come l'originale (cap + stdout_trimmed)

export type SandboxMode = 'host' | 'box'
export type SandboxNetwork = 'bridge' | 'none'

/**
 * La modalità della sandbox. BX1: il valore storico 'docker' si legge come
 * 'box' — il computer dei bot è UNA cosa sola, il motore è un dettaglio
 * (sandbox.engine).
 */
export function sandboxMode(): SandboxMode {
  const v = getSetting<string>('sandbox.mode', 'host')
  return v === 'docker' || v === 'box' ? 'box' : 'host'
}

/** La rete della sandbox (BR2/BR3: chi la conosce decide ascolti e ricreazioni). */
export function sandboxNetwork(): SandboxNetwork {
  return getSetting<SandboxNetwork>('sandbox.network', 'bridge')
}

// ---- D7 (fase deleghe): /workspace è un percorso VERO anche nel box ----

/**
 * D7: il collegamento /workspace → /box/workspace nel container c'è? null =
 * non ancora deciso (default: c'è — host non ne ha bisogno, il box lo crea
 * all'ensure). UN SOLO punto decide quale nome del percorso comune il bot
 * vede nel prompt.
 */
let boxWorkspaceLinked: boolean | null = null

/** D7: il nome della cartella comune che il prompt dà al bot (UN punto solo). */
export function workspaceNameForPrompt(): string {
  return boxWorkspaceLinked === false ? '/box/workspace' : '/workspace'
}

/** D7 (solo test): riporta la decisione del collegamento allo stato voluto. */
export function setBoxWorkspaceLinkedForTests(v: boolean | null): void {
  boxWorkspaceLinked = v
}

/**
 * D7: assicura il collegamento /workspace → /box/workspace nel container in
 * corsa — idempotente (test -L prima, ln -sfn solo se manca: due avvii non
 * sbagliano), come root, per OGNI motore (gli argv del contratto della CLI:
 * Docker e Apple oggi, Podman e WSL2 domani). Se non si può creare (motore
 * vecchio, filesystem in sola lettura): UNA riga di log e il prompt ricade
 * su /box/workspace. Ritorna true se il collegamento c'è (o è appena nato).
 */
export async function ensureBoxWorkspaceLink(runner: DockerRunner, container: string): Promise<boolean> {
  const engine = activeBoxEngine()
  // B1 (fase box-motore-auto): senza motore non c'è box, e il collegamento
  // non serve: il prompt resta su /workspace
  if (!engine || !engine.argv.workspaceLink || !engine.argv.workspaceLinkCheck) return true
  try {
    const check = await runner(engine.argv.workspaceLinkCheck(container), { timeoutMs: 15_000 })
    if (check.exitCode === 0) {
      boxWorkspaceLinked = true
      return true
    }
    const ln = await runner(engine.argv.workspaceLink(container), { timeoutMs: 15_000 })
    if (ln.exitCode === 0) {
      boxWorkspaceLinked = true
      return true
    }
    boxWorkspaceLinked = false
    console.log(`[sandbox] collegamento /workspace non creato nel box (${String(ln.stderr).trim().slice(0, 120) || 'motore o filesystem in sola lettura'}): il prompt usa /box/workspace`)
    return false
  } catch (e) {
    boxWorkspaceLinked = false
    console.log(`[sandbox] collegamento /workspace non verificato nel box: ${e instanceof Error ? e.message : String(e)} — il prompt usa /box/workspace`)
    return false
  }
}

/**
 * Fase 11b (punto 2): il browser del bot esiste SOLO in modalità docker con
 * rete bridge (mai un browser sul Mac dell'utente); il flag di test del MCP
 * finto attiva il percorso anche in host per la verifica d'integrazione.
 */
export function browserSandboxOk(): boolean {
  return sandboxMode() === 'box' && sandboxNetwork() === 'bridge'
}

/**
 * AH5/AH6 (fase aiutanti): l'uscita di rete dei COMANDI del box, dai fatti
 * veri (motore attivo + modalità di rete). In caso di dubbio 'direct' —
 * chiudi chiedendo: le eccezioni del gate non scattano se non si sa.
 */
export function boxShellEgressOf(): import('./box-egress').ShellEgress {
  // B1: senza motore non si sa → 'direct' (si chiude chiedendo), come per un errore
  const engine = activeBoxEngine()
  if (!engine) return 'direct'
  try {
    return boxShellEgress(engine.id, sandboxNetwork())
  } catch {
    return 'direct'
  }
}

/** Limiti condivisi del box, configurabili (punto 1: memoria 4g, cpu 2, pids 1024). */
export function boxLimits(): BoxLimits {
  return {
    memory: String(getSetting<string>('sandbox.boxMemory', DEFAULT_BOX_LIMITS.memory)),
    cpus: Number(getSetting<number>('sandbox.boxCpus', DEFAULT_BOX_LIMITS.cpus)),
    pids: Number(getSetting<number>('sandbox.boxPids', DEFAULT_BOX_LIMITS.pids))
  }
}

/**
 * Fase 11b (0c): il Dockerfile dell'immagine NOSTRA del box. Override di test
 * con SANDBOT_BOX_DOCKERFILE; nel pacchetto vive nelle extraResources
 * (process.resourcesPath/box); in dev nel repo (la cwd del daemon è la radice).
 */
export function boxDockerfilePath(): string {
  if (process.env.SANDBOT_BOX_DOCKERFILE) return process.env.SANDBOT_BOX_DOCKERFILE
  if (process.resourcesPath) {
    const packaged = join(process.resourcesPath, 'box', 'Dockerfile')
    if (existsSync(packaged)) return packaged
  }
  return join(process.cwd(), 'resources', 'box', 'Dockerfile')
}

/** Il tag dell'immagine del box, derivato dal CONTENUTO del Dockerfile. */
export function boxImage(): string {
  return boxImageTag(readFileSync(boxDockerfilePath(), 'utf8'))
}

/**
 * Fase 11 (residuo 0d + §3bis L1): la radice del BOX CONDIVISO vive nella
 * directory DATI (<dir dati>/box), non più nella home dell'utente: il box è
 * un computer dei bot, non un file dell'utente, e la directory dati è già
 * quella dell'app (iniettabile nei test: radice mai nella home reale).
 * Struttura (punto 1): <radice>/workspace (comune a tutti i bot) e
 * <radice>/home/<agentId> (la home di ciascun bot).
 */
export function boxRoot(): string {
  const root = join(dataDir(), 'box')
  mkdirSync(join(root, 'workspace'), { recursive: true })
  return root
}

/**
 * Fase 12 (punto 1): il PROPRIETARIO delle risorse del box. Per un sottoagente
 * (riga agents con parent_id) è il PADRE, per gli altri l'id stesso: è la
 * funzione unica che sta in ogni punto che costruisce una home o un path del
 * box — così il figlio lavora nella home del padre (i file sono condivisi,
 * come in Grok e in Claude Code).
 */
export function boxOwnerOf(agentId: string): string {
  try {
    return getAgent(agentId)?.parentId ?? agentId
  } catch {
    // store non disponibile (boot freddo): l'id stesso, il chiamante deciderà
    return agentId
  }
}

/** Fase 12: la riga è un sottoagente (bot figlio)? Serve a pid file e orfani del browser. */
export function isSubagent(agentId: string): boolean {
  try {
    return getAgent(agentId)?.parentId != null
  } catch {
    return false
  }
}

/** La home del bot dentro il box condiviso (cwd predefinita dei suoi comandi); per un figlio è quella del padre. */
export function boxDir(agentId: string): string {
  const dir = join(boxRoot(), 'home', boxOwnerOf(agentId))
  mkdirSync(dir, { recursive: true })
  return dir
}

/** Il tetto di righe dell'output dei comandi (come l'originale). */
export function capOutput(text: string): { text: string; trimmed: boolean } {
  const lines = text.split('\n')
  if (lines.length <= MAX_OUTPUT_LINES) return { text, trimmed: false }
  return { text: lines.slice(0, MAX_OUTPUT_LINES).join('\n'), trimmed: true }
}

interface SpawnOptions extends ExecOptions {
  cwd?: string
  /**
   * Contenuto da scrivere sul stdin del processo (scrittura file via stdin).
   * Fase 19b (T0): anche un Buffer — i byte attraversano il canale stdin del
   * processo docker SENZA conversioni di codifica (la copia Mac → box dei file
   * binari passa da qui, byte per byte).
   */
  input?: string | Buffer
}

interface SpawnResult {
  stdout: string
  stderr: string
  exitCode: number | null
  signal: string | null
}

/**
 * Il divisore di righe dello spawn (OBD3): righe separate da \n O \r (\r\n è
 * UN fine riga), l'ultima PARZIALE consegnata alla chiusura (flush).
 */
function lineSplitterOf(onLine: (line: string) => void): { push(chunk: Buffer): void; flush(): void } {
  let pending = ''
  let lastWasCr = false
  return {
    push(chunk: Buffer) {
      pending += chunk.toString()
      for (;;) {
        const m = /[\r\n]/.exec(pending)
        if (!m) break
        const idx = m.index
        // il \n di un \r\n già chiuso dal \r: un solo fine riga
        if (m[0] === '\n' && lastWasCr && idx === 0) {
          pending = pending.slice(1)
          lastWasCr = false
          continue
        }
        const line = pending.slice(0, idx)
        pending = pending.slice(idx + 1)
        lastWasCr = m[0] === '\r'
        onLine(line)
      }
    },
    flush() {
      if (pending !== '') { onLine(pending); pending = '' }
    }
  }
}

/** Esegue un processo SENZA shell: file + argv array, output catturato, timeout/abort. */
function runProcess(file: string, argv: string[], opts: SpawnOptions): Promise<SpawnResult> {
  return new Promise((resolve) => {
    const timeoutMs = opts.timeoutMs ?? 120_000
    const signal = opts.signal ?? new AbortController().signal
    const child = spawn(file, argv, {
      cwd: opts.cwd,
      env: opts.env ? { ...process.env, ...opts.env } : process.env,
      stdio: ['pipe', 'pipe', 'pipe']
    })
    let out = ''
    let err = ''
    const outLines = opts.onStdoutLine ? lineSplitterOf(opts.onStdoutLine) : null
    const errLines = opts.onStderrLine ? lineSplitterOf(opts.onStderrLine) : null
    const onAbort = () => child.kill('SIGTERM')
    signal.addEventListener('abort', onAbort, { once: true })
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs)
    if (opts.input !== undefined) {
      child.stdin.on('error', () => undefined) // EPIPE se il processo esce prima
      child.stdin.end(opts.input)
    } else {
      child.stdin.end()
    }
    child.stdout.on('data', (d: Buffer) => {
      if (out.length < 2_000_000) out += d.toString()
      outLines?.push(d)
    })
    child.stderr.on('data', (d: Buffer) => {
      if (err.length < 2_000_000) err += d.toString()
      errLines?.push(d)
    })
    child.on('error', (e) => {
      clearTimeout(timer)
      errLines?.flush()
      outLines?.flush()
      resolve({ stdout: out, stderr: `${err}${e.message}`, exitCode: null, signal: null })
    })
    child.on('close', (code, sig) => {
      clearTimeout(timer)
      // l'ultima riga PARZIALE (senza fine riga) si consegna alla chiusura
      errLines?.flush()
      outLines?.flush()
      resolve({ stdout: out, stderr: err, exitCode: code, signal: sig })
    })
  })
}

/** Esecuzione in modalità host: shell dell'utente dentro la home del bot nel box condiviso (gate permessi a monte). */
async function execHost(command: string, cwd: string, opts: ExecOptions): Promise<ExecResult> {
  const sh = process.env.SHELL || '/bin/sh' // come l'originale: spawn(env.SHELL ?? /bin/sh)
  const r = await runProcess(sh, ['-c', command], { ...opts, cwd })
  const o = capOutput(r.stdout)
  const e = capOutput(r.stderr)
  return { stdout: o.text, stderr: e.text, exitCode: r.exitCode, signal: r.signal, trimmed: o.trimmed || e.trimmed }
}

async function docker(argv: string[], opts: SpawnOptions = {}): Promise<SpawnResult> {
  await ensureBoxContainer()
  return dockerRunner(argv, opts)
}

/**
 * Il runner dei comandi docker del modulo (argv puri): iniettabile nei test,
 * così la sequenza container→home→exec e la memoria delle home si provano
 * senza Docker (H2).
 * OBV3 (fase onboarding-b-dal-vivo): chi ne ha uno lo può passare ESPlicitO
 * — il PERCORSO e l'env dei figli diventano del MOTORE PASSATO, non della
 * cache dell'auto (che all'avvio, quando container non c'era ancora, diceva
 * docker). Senza motore resta il comportamento di oggi: il motore attivo.
 */
export type DockerRunner = (argv: string[], opts?: SpawnOptions, engine?: import('./engine').BoxEngine) => Promise<SpawnResult>

// fase rilascio (A7) → BX1: il PERCORSO risolto e l'env dei figli sono del
// MOTORE attivo (docker: percorso risolto + DOCKER_HOST quando serve il
// socket di Docker Desktop; apple-container: la CLI di Apple)
const runWithEngine = (engine: import('./engine').BoxEngine) =>
  (argv: string[], opts: SpawnOptions = {}) =>
    runProcess(engine.command(), argv, { ...opts, env: engine.childEnv(opts?.env ? { ...process.env, ...opts.env } : process.env) })

/**
 * R7 (b20-ritocchi): la GUARDIA dei test. Sotto vitest NESSUN comando docker
 * o container parte davvero: il runner di produzione rifiuta con un errore
 * chiaro («nei test docker va iniettato»), a meno che un test lo chieda in
 * modo ESPLICITO (allowRealDockerForTests). Così un test che dimentica
 * l'iniezione fallisce SUBITO col perché, invece di appendersi ai timeout
 * del Docker Desktop della macchina (32 s a comando quando il daemon non
 * risponde: la suite scadeva ROSSA con tutto il resto a posto). La CLI
 * `container` è già fuori dai test per altra via (test-setup.ts manda
 * HOMUN_CONTAINER_PATH su un percorso inesistente).
 */
let realDockerAllowed = false
/** Solo per i test: l'unico modo di chiedere il Docker VERO sotto vitest. */
export function allowRealDockerForTests(): void {
  realDockerAllowed = true
}
const dockerRunnerDefault: DockerRunner = async (argv, opts, engine) => {
  if (process.env.VITEST && !realDockerAllowed) {
    throw new Error(`nei test docker va iniettato: setDockerRunnerForTests(…) — o allowRealDockerForTests() se il Docker vero serve davvero (argv: ${argv.join(' ')})`)
  }
  // difetto della tappa 1: senza motore ESPPLICITO l'auto non ancora sondato
  // aspetta la sonda (resolveBoxEngine), non cade su «nessun motore»
  return runWithEngine(engine ?? (await resolveBoxEngine()))(argv, opts)
}

let dockerRunner: DockerRunner = dockerRunnerDefault

/** Solo per i test: sostituisce (o ripristina) il runner dei comandi del box. */
export function setDockerRunnerForTests(runner: DockerRunner | null): void {
  dockerRunner = runner ?? dockerRunnerDefault
}

/** Solo per i test: azzera la memoria delle home assicurate (container fresco). */
export function resetBotHomesForTests(): void {
  ensuredBotHomes.clear()
}

// H2: le home già create nel container, ricordate per agente — il mkdir avviene
// UNA volta per container, non prima di ogni exec
const ensuredBotHomes = new Set<string>()

/**
 * H2: la home del bot ESISTE prima di ogni exec in docker (il chiamante ha
 * già garantito il container con ensureBoxContainer). Il one-shot di init
 * crea /box/workspace e /box/home ma non le home dei SINGOLI bot, e ogni exec
 * (run-command, lancio in background) usa `-w /box/home/<agentId>`: senza
 * home l'OCI runtime rifiuta il chdir e il comando non parte. Un `mkdir -p`
 * argv puro per agente, ricordato in memoria; il ricordo si azzera quando
 * ensureBoxContainer crea o ricrea il container.
 */
export async function ensureBotHome(agentId: string): Promise<void> {
  if (sandboxMode() !== 'box') return
  // fase 12 (punto 1): la home di un FIGLIO è quella del padre
  const owner = boxOwnerOf(agentId)
  if (ensuredBotHomes.has(owner)) return
  const r = await dockerRunner((await resolveBoxEngine()).argv.ensureHome(BOX_CONTAINER, owner), { timeoutMs: 30_000 })
  if (r.exitCode !== 0) {
    throw new Error(`creation of home ${boxHomePath(owner)} in the container failed: ${r.stderr || `exit ${r.exitCode}`}`)
  }
  ensuredBotHomes.add(owner)
}

/** Il risultato di un exec per il chiamante: uscite capate, `trimmed` per l'anteprima. */
const execResultOf = (r: SpawnResult): ExecResult => {
  const o = capOutput(r.stdout)
  const e = capOutput(r.stderr)
  return { stdout: o.text, stderr: e.text, exitCode: r.exitCode, signal: r.signal, trimmed: o.trimmed || e.trimmed }
}

/** Esecuzione nel container condiviso: argv, senza shell dell'host; ogni exec gira nella home del bot con la sua HOME. */
async function execDocker(agentId: string, command: string, opts: ExecOptions): Promise<ExecResult> {
  const first = await execDockerOnce(agentId, command, opts)
  // B3 (fase box-motore-auto): il processo del MOTORE non è nemmeno partito
  // (spawn caduto: né codice né segnale) — non è il comando dell'utente.
  // In auto si rifà la scelta e si riprova UNA volta; il resto esce com'è
  if (first.exitCode !== null || first.signal !== null || sandboxEngineSetting() !== 'auto') return execResultOf(first)
  console.warn(`[sandbox] il motore non ha avviato il comando (${first.stderr.slice(0, 200)}): rifaccio la scelta del motore e riprovo una volta`)
  await refreshAutoEngine().catch(() => undefined)
  return execResultOf(await execDockerOnce(agentId, command, opts))
}

async function execDockerOnce(agentId: string, command: string, opts: ExecOptions): Promise<SpawnResult> {
  // H2: -w punta alla home del bot — la home esiste PRIMA dell'exec (un'unica
  // catena ensure: container, poi home, poi il comando).
  // Fase 12 (punto 1): la home è quella del PROPRIETARIO (il padre di un figlio)
  await ensureBoxContainer()
  await ensureBotHome(agentId)
  const home = boxHomePath(boxOwnerOf(agentId))
  const env = { HOME: home, ...(opts.env ?? {}) }
  return dockerRunner(requireBoxEngine().argv.exec(BOX_CONTAINER, command, { workdir: home, env }), {
    ...opts,
    // F2: nell'env del processo docker sull'HOST restano il daemon + i SOLI
    // segreti: il client docker usa HOME sua per trovare ~/.docker (contesti,
    // socket di Docker Desktop/Colima); HOME del bot e le altre variabili non
    // segrete viaggiano col VALORE nell'argv (-e KEY=VALORE)
    env: dockerClientEnv(env)
  })
}

/**
 * Esegue ARGV PURI nel container condiviso (F6): per i path che arrivano dal
 * modello (es. `stat -c %s -- <path>`) — nessuna shell, niente interpolazione.
 * `input` (P2, fase 14 correzioni): contenuto da scrivere sul stdin del
 * processo docker (la copia dello screenshot scrive i byte base64 così).
 * Fase 19b (T0): `input` può essere un BUFFER — byte binari identici, nessuna
 * conversione di codifica (dockerWriteFileArgv li scrive nel box).
 */
export async function runDockerArgv(argv: string[], opts: ExecOptions & { input?: string | Buffer } = {}): Promise<ExecResult> {
  const r = await docker(argv, opts)
  const o = capOutput(r.stdout)
  const e = capOutput(r.stderr)
  return { stdout: o.text, stderr: e.text, exitCode: r.exitCode, signal: r.signal, trimmed: o.trimmed || e.trimmed }
}

/**
 * ARGV puri docker SENZA la catena ensure del container (punto 2): per i
 * controlli best-effort al boot (uccidere gli orfani del browser) — se il
 * container non c'è, l'exec fallisce e il chiamante ignora.
 */
export async function runDockerRaw(argv: string[], opts: ExecOptions = {}): Promise<ExecResult> {
  const r = await dockerRunner(argv, opts)
  const o = capOutput(r.stdout)
  const e = capOutput(r.stderr)
  return { stdout: o.text, stderr: e.text, exitCode: r.exitCode, signal: r.signal, trimmed: o.trimmed || e.trimmed }
}

// H1: l'errore chiaro del controllo di scrivibilità si RICORDA — dopo l'unica
// ricreazione fallita ogni operazione fallisce subito, senza ripetere la
// catena ps/inspect/rm/create a ogni write-file (si azzera al riavvio).
let boxNotWritableError: string | null = null

/**
 * Punto 1: la build dell'immagine del box, SINGLE-FLIGHT — se più bot la
 * chiedono insieme (o il tick e un exec), una sola build gira e tutti ne
 * aspettano l'esito. Prima di partire manda un notice al bot principale:
 * "preparo il computer dei bot, una volta sola, qualche minuto".
 * OBD3 (fase onboarding-b-dettagli): chi si aggancia a una build in corso
 * ne riceve gli AGGIORNAMENTI — un ELENCO di ascoltatori (il parse dello
 * stderr lo fa una volta sola, qui), non solo il primo chiamante.
 */
let boxImageBuild: Promise<boolean> | null = null

/** OBD4c: il motore della build in corso — il single-flight è PER MOTORE. */
let boxImageBuildEngine: import('./engine').BoxEngineId | null = null

/** OBD3: gli ascoltatori del progresso della build in corso. */
const boxImageBuildListeners = new Set<(p: import('./build-progress').BuildProgress) => void>()

/** Il notice al bot principale prima della build (una volta per build). */
function notifyBoxImageBuild(): void {
  void (async () => {
    try {
      const { listAgents, getSetting, appendEntry } = await import('../store/db')
      const { mainAgentOf } = await import('../../daemon/presence')
      const main = mainAgentOf(listAgents(), getSetting<string | null>('mainAgentId', null))
      if (!main) return
      // fase 17c (C2): notice col testo del catalogo UI
      const { uiLanguage, formatUi, ui } = await import('../ui-language')
      const { UI } = await import('../../shared/ui-messages')
      const preparing = ui(UI.boxPreparing)
      appendEntry({
        agentId: main.id, kind: 'notice', role: 'system',
        content: formatUi(preparing, uiLanguage()),
        meta: { ui: preparing }
      })
    } catch {
      // notice best-effort: la build parte comunque
    }
  })()
}

/**
 * Punto 1: se l'immagine del box manca, la COSTRUISCE (timeout 20 minuti,
 * single-flight, notice al bot principale). false = build fallita (l'errore
 * lo dice il chiamante, che sa se il container vecchio esiste ancora).
 * OBV3 (fase onboarding-b-dal-vivo): la PREPARAZIONE passa il motore
 * ESPlicitO (Apple) — la build non guarda MAI la cache dell'auto, che
 * all'avvio diceva docker (dal vivo: «Cannot connect to the Docker
 * daemon»). Senza motore resta il motore attivo, come sempre.
 */
/** L'ultimo motivo (chiaro) per cui la build del box non è partita o finita. */
let lastBoxImageBuildError: string | null = null

/**
 * OB1 (fase onboarding-b): la build dell'immagine si USA anche dalla
 * preparazione del computer del bot (l'ultima fase della guida), in
 * background — la stessa promise single-flight del primo uso.
 * OBD3: `onProgress` riceve il progresso (PURO, da parseBuildProgress) a
 * ogni riga dello stderr del build — anche chi si aggancia DOPO, finché
 * la build gira. Nel log del daemon UNA riga SOLO quando cambia il passo
 * («[sandbox] build: passo 2 di 4»), mai per i byte.
 */
export function ensureBoxImage(
  engine?: import('./engine').BoxEngine,
  onProgress?: (p: import('./build-progress').BuildProgress) => void
): Promise<boolean> {
  if (boxImageBuild) {
    // OBD4c: il single-flight è PER MOTORE — una richiesta con un motore
    // DIVERSO da quello in corso NON si aggancia: aspetta che finisca, poi
    // parte col SUO motore
    if (engine && boxImageBuildEngine !== null && engine.id !== boxImageBuildEngine) {
      return boxImageBuild.then(() => ensureBoxImage(engine, onProgress))
    }
    if (onProgress) boxImageBuildListeners.add(onProgress)
    return boxImageBuild
  }
  {
    // OBV3: il motore di QUESTA build (esplicito o attivo) — e il log lo dice.
    // Il single-flight si fissa in modo SINCRONO (due richieste insieme, una
    // build sola): per questo qui niente attese — chi chiama senza motore ha
    // già RISOLTO quello attivo (ensureBoxContainerUnchecked lo passa)
    const e = engine ?? requireBoxEngine()
    boxImageBuildEngine = e.id
    if (onProgress) boxImageBuildListeners.add(onProgress)
    boxImageBuild = (async () => {
      const tag = boxImage()
      const has = await dockerRunner(e.argv.imageInspect(tag), { timeoutMs: 15_000 }, e)
      if (has.exitCode === 0) return true
      // BX3: prima della build si guarda lo spazio libero — servono la stima
      // PIÙ 5 GB di margine; senza, errore chiaro (quanto manca) e NESSUNA
      // build: «Spazio su disco» nelle Impostazioni dice cosa liberare
      const space = enoughDiskSpace(freeDiskBytesOf(dataDir()), BOX_BUILD_ESTIMATED_BYTES)
      if (!space.ok) {
        lastBoxImageBuildError = `not enough free disk space for the box image: ${(space.missingBytes / 1e9).toFixed(1)} GB missing (the build needs ~${(BOX_BUILD_ESTIMATED_BYTES / 1e9).toFixed(1)} GB plus 5 GB of margin) — free some space in Settings › Disk space`
        console.error(`[sandbox] spazio insufficiente per la build del box: mancano ${(space.missingBytes / 1e9).toFixed(1)} GB (stima ${(BOX_BUILD_ESTIMATED_BYTES / 1e9).toFixed(1)} GB + 5 GB di margine) — Impostazioni › Spazio su disco`)
        return false
      }
      notifyBoxImageBuild()
      const dockerfile = boxDockerfilePath()
      console.log(`[sandbox] build dell'immagine del box (${tag}) col motore ${e.id}`)
      // OBD3: lo stderr si legge RIGA PER RIGA mentre il build corre — il
      // parse è PURO e gli ascoltatori (UI compresa) ricevono il progresso
      let progress: import('./build-progress').BuildProgress | null = null
      let lastStep: number | null = null
      const build = await dockerRunner(e.argv.build(tag, dockerfile, dirname(dockerfile)), {
        timeoutMs: BOX_IMAGE_BUILD_TIMEOUT_MS,
        onStderrLine: (line: string) => {
          progress = parseBuildProgress(progress, line)
          // il log dice solo quando CAMBIA IL PASSO, mai per i byte
          if (progress.step !== null && progress.step !== lastStep) {
            lastStep = progress.step
            console.log(`[sandbox] build: passo ${progress.step} di ${progress.steps}`)
          }
          for (const l of boxImageBuildListeners) l(progress)
        }
      }, e)
      if (build.exitCode !== 0) {
        console.error(`[sandbox] build dell'immagine del box (${tag}, motore ${e.id}) fallita: ${(build.stderr || `exit ${build.exitCode}`).slice(0, 500)}`)
        return false
      }
      // BX3: build RIUSCITA → la pulizia SICURA toglie la cache di build del
      // nostro box (con Docker cresceva senza limiti: 1,15 GB sul Mac
      // dell'utente); pruneSafe non tocca MAI l'immagine in uso né i volumi
      for (const argv of e.argv.pruneSafe()) {
        const prune = await dockerRunner(argv, { timeoutMs: 60_000 }, e).catch(() => null)
        if (prune && prune.exitCode !== 0) {
          console.warn(`[sandbox] pulizia post-build (${argv.join(' ')}) non riuscita: ${(prune.stderr || '').slice(0, 200)}`)
        }
      }
      return true
    })().finally(() => {
      // la corsa è chiusa: la PROSSIMA richiesta ricontrolla l'immagine, e
      // gli ascoltatori di questa build non contano più
      boxImageBuild = null
      boxImageBuildEngine = null
      boxImageBuildListeners.clear()
    })
  }
  return boxImageBuild
}

/**
 * BR1 (fase box-rete): le parole dell'isolamento non riuscito. La modalità
 * none fallisce CHIUSA: il bot non parte se la rete del suo computer non si
 * può chiudere e VERIFICARE.
 */
export const BOX_ISOLATION_FAILED_MESSAGE = 'Non riesco a isolare il computer del bot dalla rete: per sicurezza non l\'ho avviato'

/**
 * BR1: l'isolamento della modalità none non è riuscito → si fallisce CHIUSO.
 * Il box si RIMUOVE (rm -f, best-effort: se non ci si riesce si ritenta al
 * prossimo comando), UNA riga nel log del daemon (console.error →
 * daemon.log), e l'azione del bot fallisce col messaggio in parole. Mai un
 * box none che gira senza la verifica passata.
 */
async function isolationFailClosed(cause: unknown): Promise<never> {
  console.error(`[sandbox] isolamento della rete del box (none) non riuscito: ${cause instanceof Error ? cause.message : String(cause)} — il box viene rimosso per sicurezza`)
  const rm = await dockerRunner(requireBoxEngine().argv.boxRm(BOX_CONTAINER), { timeoutMs: 30_000 }).catch(() => null)
  if (!rm || rm.exitCode !== 0) {
    console.warn('[sandbox] rimozione del box non riuscita: si ritenta al prossimo comando del bot')
  }
  throw new Error(BOX_ISOLATION_FAILED_MESSAGE)
}

/**
 * Il container UNICO del box condiviso (punto 1): come il vecchio
 * ensureContainer per agente, ma con volume `sandbot-box` montato su /box e
 * limiti condivisi configurabili. H1: dopo ogni start un controllo argv puro
 * `test -w /box/workspace` — un volume di root (container nato senza :nocopy)
 * si scopre qui, con UNA ricreazione che ripassa dal one-shot di init, e poi
 * con l'errore chiaro: mai permessi negati sparsi a ogni write-file.
 * Punto 1: l'immagine è NOSTRA — manca → build single-flight; il container
 * esiste con un'immagine DIVERSA → ricreazione (solo il container, volume mai
 * toccato). Build fallita col container che esiste ancora → si PROSEGUE col
 * vecchio (i tool senza browser continuano a funzionare); senza container →
 * errore chiaro.
 * OB4 (fase onboarding-b): il primo uso del box PRIMA che la preparazione
 * del computer del bot finisca dà l'errore in parole — MAI un ripiego
 * silenzioso sul Mac.
 */
export const BOX_PREPARING_MESSAGE = 'Il computer del bot si sta ancora preparando.'

/** OB4: la fase della preparazione (setting box.setup) CORRE adesso? (pura) */
export function boxSetupRunningOf(phase: string | null | undefined): boolean {
  return phase !== null && phase !== undefined &&
    phase !== 'idle' && phase !== 'ready' && phase !== 'error' && phase !== 'cancelled'
}

export async function ensureBoxContainer(): Promise<void> {
  try {
    await ensureBoxContainerUnchecked()
  } catch (e) {
    // CCK4 (fase computer-card-correzioni): l'ensure è FALLITO — lo stato del
    // box NON si indovina e NON si ricorda: restare sul vecchio (per esempio
    // running) farebbe dire «Acceso» alla card fino al tick dei 60 s. Si
    // LEGGE, best-effort: se anche la lettura cade si butta via solo la
    // rilettura. L'errore ORIGINALE si propaga COM'È, intatto
    await refreshBoxRuntime().catch(() => undefined)
    throw e
  }
}

async function ensureBoxContainerUnchecked(): Promise<void> {
  if (sandboxMode() !== 'box') return
  // OB4: la preparazione del computer del bot è in corsa → il box NON si
  // usa: errore in parole, mai il Mac al posto del box
  const setup = getSetting<{ phase?: string } | null>('box.setup', null)
  if (boxSetupRunningOf(setup?.phase)) throw new Error(BOX_PREPARING_MESSAGE)
  // M10 (fase 0.3.1001): prefisso di prova PRESENTE ma non valido → la
  // sandbox NON parte, MAI coi nomi dell'utente (prima veniva ignorato in
  // silenzio e il box girava come sandbot-box)
  if (INVALID_TEST_BOX_PREFIX) throw new Error(invalidTestBoxPrefixError(INVALID_TEST_BOX_PREFIX))
  if (boxNotWritableError) throw new Error(boxNotWritableError)
  // difetto della tappa 1 (fase box-motore-auto): il motore si RISOLVE — in
  // auto, se la sonda del boot non ha ancora risposto, la si aspetta (o la
  // si lancia) invece di cadere su «nessun motore»
  const engine = await resolveBoxEngine()
  await ensureBoxContainerWithEngineRetry(engine)
}

/**
 * B3 (fase box-motore-auto): un'operazione del box caduta PER IL MOTORE
 * (build dell'immagine, avvio, creazione, rete: `BoxEngineError`) rifà la
 * scelta dell'auto (`refreshAutoEngine`) e riprova UNA volta. È il caso 2
 * della beta.23: la scelta si rifaceva solo all'avvio del daemon. Non si
 * riprova per gli errori che il motore non centrano (preparazione in corso,
 * prefisso di prova, box non scrivibile, isolamento fallito CHIUSO) né per
 * gli errori GIÀ chiari del motore (nessun motore, servizio che non parte:
 * la sonda li ha appena guardati). Col setting ESPPLICITO non c'è una
 * scelta da rifare.
 */
async function ensureBoxContainerWithEngineRetry(engine: import('./engine').BoxEngine): Promise<void> {
  try {
    await ensureBoxContainerEngine(engine)
  } catch (e) {
    if (sandboxEngineSetting() !== 'auto' || !(e instanceof BoxEngineError)) throw e
    console.warn(`[sandbox] ${e.code}: ${e.reason} — rifaccio la scelta del motore e riprovo una volta`)
    await refreshAutoEngine().catch(() => undefined)
    await ensureBoxContainerEngine(engine)
  }
}

/**
 * B3: la notice all'utente mentre B2 accende il servizio («Il computer dei
 * bot è spento: lo sto riaccendendo»), al bot principale — come quella della
 * build. Best-effort: l'avvio parte comunque.
 */
function notifyAppleServiceStarting(): void {
  void (async () => {
    try {
      const { listAgents, getSetting, appendEntry } = await import('../store/db')
      const { mainAgentOf } = await import('../../daemon/presence')
      const main = mainAgentOf(listAgents(), getSetting<string | null>('mainAgentId', null))
      if (!main) return
      const { uiLanguage, formatUi, ui } = await import('../ui-language')
      const { UI } = await import('../../shared/ui-messages')
      const starting = ui(UI.boxEngineStarting)
      appendEntry({
        agentId: main.id, kind: 'notice', role: 'system',
        content: formatUi(starting, uiLanguage()),
        meta: { ui: starting }
      })
    } catch {
      // notice best-effort: l'avvio parte comunque
    }
  })()
}

/** Il corpo dell'ensure con il motore GIÀ risolto: tutto quello che il motore fa al box. */
async function ensureBoxContainerEngine(engine: import('./engine').BoxEngine): Promise<void> {
  // B2 (fase box-motore-auto): il motore Apple col servizio SPENTO si accende
  // da solo quando serve il box (ensure, build, exec) — UNA volta ogni 5
  // minuti; poi lo stato si rilegge e si prosegue, o l'errore è chiaro
  await ensureAppleServiceRunning(notifyAppleServiceStarting)
  // BR1 (fase box-rete): la RETE è quella della modalità corrente, e col
  // motore Apple la modalità none fallisce CHIUSA — mai un box none che
  // gira senza la sua rete isolata e la verifica passata
  const network = sandboxNetwork()
  const isolated = network === 'none' && engine.isolateBoxNetwork !== undefined
  // BAV2 (fase box-apple-cli-vera): l'esistenza la legge il MOTORE — Apple
  // `ls -a --format json` col parse puro, Docker il suo ps --filter di sempre
  // (nomi per riga: i template Go lì sono validi)
  const ps = await dockerRunner(engine.argv.ps(BOX_CONTAINER), { timeoutMs: 15_000 })
  // B3 (fase box-motore-auto): il motore non risponde nemmeno all'elenco →
  // è CADUTO per il motore: la build sarebbe inutile (e la notice «Preparo
  // il computer dei bot» una falsa notizia). Errore del motore SUBITO, che
  // rifà la scelta e riprova una volta
  if (ps.exitCode !== 0) {
    throw new BoxEngineError(`the box engine does not answer (${engine.id}): ${ps.stderr.split('\n').find((l) => l.trim())?.trim() || `exit ${ps.exitCode}`}`)
  }
  const exists = engine.reads ? engine.reads.psExists(ps.stdout, BOX_CONTAINER) : ps.stdout.trim().split('\n').includes(BOX_CONTAINER)
  // punto 1: l'immagine del box esiste (o viene costruita) PRIMA di tutto
  const image = boxImage()
  const imageOk = await ensureBoxImage(engine)
  if (!imageOk && !exists) {
    // BX3: lo spazio mancante ha il SUO errore chiaro (non è il motore: non si riprova)
    if (lastBoxImageBuildError) throw new Error(lastBoxImageBuildError)
    // B3 (fase box-motore-auto): l'errore della build dipende dal MOTORE —
    // col motore Apple mai la parola «docker» né il percorso del Dockerfile;
    // il testo per il modello sta nella classe, qui il motivo tecnico
    const buildLog = engine.id === 'apple-container' ? 'container build' : 'docker build'
    const dockerfileNote = engine.id === 'apple-container' ? '' : `; the Dockerfile is ${boxDockerfilePath()}`
    throw new BoxEngineError(`box image build (${image}) failed: check the daemon logs (${buildLog})${dockerfileNote}`)
  }
  const facts: BoxEnsureFacts = { exists, initOk: true }
  // BX3: l'immagine VECCHIA del container (Dockerfile cambiato) si toglie
  // SOLO a box ripartito con la nuova — mai due versioni dell'immagine
  let staleImage: string | null = null
  if (exists) {
    if (engine.reads) {
      // BAV2: TUTTI i fatti del box esistente da UN SOLO inspect JSON (Apple)
      // — G2 (init), immagine, M4/P2 (mount) e BR3 (rete) insieme: un solo
      // spawn invece di quattro. Inspect fallito o JSON illeggibile: le
      // regole di oggi (non si ricrea, salvo none che fallisce chiuso)
      const ins = await dockerRunner(engine.reads.boxInspectArgv(BOX_CONTAINER), { timeoutMs: 15_000 })
      const f = ins.exitCode === 0
        ? engine.reads.boxFacts(ins.stdout, { expectedImage: image, imageKnown: imageOk, networkName: engine.networkNameOf(network) })
        : null
      if (f) {
        facts.initOk = f.initOk
        facts.imageOk = f.imageOk
        facts.pluginsMountOk = f.pluginsMountOk
        facts.browserMountOk = f.browserMountOk
        facts.networkOk = f.networkOk
        staleImage = f.staleImage
      } else {
        facts.networkOk = network === 'none' ? false : undefined
      }
    } else {
      // G2: un container nato PRIMA di --init non raccoglie gli zombie (PID 1 è
      // `sleep infinity`) e con --pids-limit condiviso li accumula a ogni comando
      // in background: si ricrea. Si rimuove SOLO il container — il volume con i
      // dati dei bot non si tocca MAI. Inspect fallito/output inatteso: si tiene
      // il container che funziona (la ricreazione è ottimale, non vitale).
      const init = await dockerRunner(engine.argv.boxInitCheck!(BOX_CONTAINER), { timeoutMs: 15_000 })
      facts.initOk = !(init.exitCode === 0 && boxNeedsRecreateForInit(init.stdout))
      if (facts.initOk) {
        // punto 1: container nato con un'IMMAGINE DIVERSA (Dockerfile cambiato)
        // → stessa regola di G2/H1. L'inspect fallito NON ricrea (imageOk resta
        // undefined): un falso positivo fermerebbe i bot senza bisogno; con la
        // build fallita non si ricrea nemmeno (l'immagine nuova non c'è).
        if (imageOk) {
          const img = await dockerRunner(engine.argv.containerImage!(BOX_CONTAINER), { timeoutMs: 15_000 })
          facts.imageOk = img.exitCode === 0 ? img.stdout.trim() === image : undefined
          if (facts.imageOk === false && img.stdout.trim().startsWith(`${BOX_IMAGE_REPO}:`)) staleImage = img.stdout.trim()
        }
        // M4 + P2: container nato PRIMA del volume dei plugin / del volume del
        // browser → manca il mount corrispondente → si ricrea (solo il
        // container; i volumi restano intatti). Inspect fallito: come sopra,
        // NON si ricrea
        const mounts = await dockerRunner(engine.argv.boxMounts!(BOX_CONTAINER), { timeoutMs: 15_000 })
        facts.pluginsMountOk = mounts.exitCode === 0 ? boxHasPluginsMountRo(mounts.stdout) : undefined
        facts.browserMountOk = mounts.exitCode === 0 ? boxHasBrowserMountRw(mounts.stdout) : undefined
        // BR3 (fase box-rete): la RETE del box esistente contro quella che la
        // modalità corrente richiede — la rete si legge solo alla creazione, un
        // box nato bridge resta bridge dopo il passaggio a none. Inspect caduto:
        // in `none` si ricrea (fail closed: mai un box none non verificato), in
        // `bridge` la regola di oggi (si tiene il box che funziona)
        const netInsp = await dockerRunner(engine.argv.containerNetwork!(BOX_CONTAINER), { timeoutMs: 15_000 })
        facts.networkOk = netInsp.exitCode === 0
          ? netInsp.stdout.trim() === engine.networkNameOf(network)
          : network === 'none' ? false : undefined
      }
    }
    if (facts.initOk) {
      const start = await dockerRunner(engine.argv.start(BOX_CONTAINER), { timeoutMs: 30_000 })
      if (start.exitCode !== 0) throw new BoxEngineError(`box start (${BOX_CONTAINER}) failed: ${start.stderr}`)
      const w = await dockerRunner(engine.argv.boxWritable(BOX_CONTAINER), { timeoutMs: 15_000 })
      facts.writable = w.exitCode === 0
    }
  }
  const plan = boxEnsurePlan(facts)
  // BX2: il terreno del MOTORE, se ne ha uno (apple-container: la rete interna
  // --internal e il suo GATEWAY, prima del run; docker non prepara nulla).
  // BR1: la rete preparata è quella della MODALITÀ corrente (homun-box o
  // homun-box-isolated) e gira SEMPRE, anche quando il container si riusa:
  // la rete isolata di none dev'esserci anche col box già avanti, e in none
  // la sua creazione fallisce CHIUSA
  if (engine.prepareNetwork) {
    if (isolated) {
      try {
        await engine.prepareNetwork(dockerRunner, network)
      } catch (e) {
        await isolationFailClosed(e)
      }
    } else {
      await engine.prepareNetwork(dockerRunner, network)
    }
  }
  // BRR1 (fase box-rete-riavvio): col box che si RIUSA l'isolamento si
  // VERIFICA, non si ricorda — con Apple ogni container è una VM: un box
  // fermato e ripartito (riavvio del Mac, `container system stop/start`)
  // fa un boot NUOVO e le interfacce tornano SU, anche se il box resta sulla
  // rete host-only isolata. PRIMA di ogni exec del bot: la SOLA verifica
  // (un exec come root); se non passa, link down e verifica di nuovo
  // (isolateBoxNetwork); se non passa ancora → come alla creazione: il box
  // si rimuove e l'azione del bot fallisce in parole. Nessuna cache «già
  // verificato»: un riavvio della VM tra due comandi non si vede da qui.
  if (plan.kind === 'use') {
    if (isolated && engine.isolationCheck && engine.isolateBoxNetwork) {
      try {
        await engine.isolationCheck(dockerRunner)
      } catch {
        try {
          await engine.isolateBoxNetwork(dockerRunner)
        } catch (e) {
          await isolationFailClosed(e)
        }
      }
    }
    // D7 (fase deleghe): il collegamento /workspace → /box/workspace vale
    // ANCHE per i box nati PRIMA (check leggero, ln solo se manca)
    await ensureBoxWorkspaceLink(dockerRunner, BOX_CONTAINER)
    // CC2 (fase computer-card): l'ensure È RIUSCITO col box riusato — il
    // computer del bot GIRA (un fatto che già sappiamo, nessuno spawn in più)
    setBoxRuntime('running')
    return
  }
  // N1 (fase 13 correzioni 3): il MOTIVO di ogni ricreazione una riga nel log
  // del daemon (stdout/stderr finiscono in data/daemon.log) — un ciclo di
  // ricreazioni a ogni comando si vede nei log invece di passare inosservato
  if (plan.kind === 'recreate') {
    console.error(`[sandbox] ricreazione del container ${BOX_CONTAINER}: ${plan.reason}`)
  }
  // H2: il container sta per essere creato o ricreato — le home assicurate
  // finora non contano più: il ricordo si rifa dal container vero
  ensuredBotHomes.clear()
  if (plan.kind === 'recreate') {
    const rm = await dockerRunner(requireBoxEngine().argv.boxRm(BOX_CONTAINER), { timeoutMs: 30_000 })
    if (rm.exitCode !== 0) throw new BoxEngineError(`box removal (${plan.reason}) failed: ${rm.stderr}`)
  }
  // M4 + P2 + BAV3 (fase box-apple-cli-vera): i volumi DEDICATI esistono
  // PRIMA del create che li monta. Con Apple la `volume create` NON è
  // idempotente (esce 1 se il volume c'è — la morte del secondo comando dal
  // vivo): engine.ensureVolume LEGGE prima e RILEGGE se la create cade. Con
  // Docker resta la create diretta di sempre (lì idempotente per davvero).
  if (engine.ensureVolume) {
    await engine.ensureVolume(dockerRunner, BOX_VOLUME)
    await engine.ensureVolume(dockerRunner, PLUGINS_VOLUME)
    await engine.ensureVolume(dockerRunner, BROWSER_VOLUME)
  } else {
    const pvc = await dockerRunner(engine.argv.pluginsVolumeCreate(), { timeoutMs: 15_000 })
    if (pvc.exitCode !== 0) throw new BoxEngineError(`creation of volume ${PLUGINS_VOLUME} failed: ${pvc.stderr}`)
    const bvc = await dockerRunner(engine.argv.browserVolumeCreate(), { timeoutMs: 15_000 })
    if (bvc.exitCode !== 0) throw new BoxEngineError(`creation of volume ${BROWSER_VOLUME} failed: ${bvc.stderr}`)
  }
  const browserRoot = await dockerRunner(requireBoxEngine().argv.browserRoot(image), { timeoutMs: 60_000 })
  if (browserRoot.exitCode !== 0) throw new BoxEngineError(`init of volume ${BROWSER_VOLUME} failed: ${browserRoot.stderr}`)
  // creazione (prima volta o ricreazione G2/H1): il one-shot rende il volume
  // NON vuoto (workspace e home) e lo consegna all'utente del container; il
  // mount :nocopy del create non dipende dal copy-up di docker
  // 0c: creazione e one-shot con l'immagine NOSTRA del box (tag dal Dockerfile)
  const chown = await dockerRunner(requireBoxEngine().argv.boxChown(BOX_VOLUME, image), { timeoutMs: 60_000 })
  if (chown.exitCode !== 0) throw new BoxEngineError(`init of volume ${BOX_VOLUME} failed: ${chown.stderr}`)
  const create = await dockerRunner(engine.argv.boxCreate(BOX_CONTAINER, BOX_VOLUME, network, boxLimits(), image), { timeoutMs: 60_000 })
  if (create.exitCode !== 0) throw new BoxEngineError(`box create (${BOX_CONTAINER}) failed: ${create.stderr}`)
  const start = await dockerRunner(engine.argv.start(BOX_CONTAINER), { timeoutMs: 30_000 })
  if (start.exitCode !== 0) throw new BoxEngineError(`box start (${BOX_CONTAINER}) failed: ${start.stderr}`)
  // D7 (fase deleghe): il collegamento /workspace → /box/workspace, come
  // root, nello stesso punto dell'avvio del box (idempotente: il box riusato
  // lo ricontrolla nel percorso use qui sopra)
  await ensureBoxWorkspaceLink(dockerRunner, BOX_CONTAINER)
  // BR1: col motore Apple in none, SUBITO dopo il run -d e prima di OGNI
  // exec del bot — interfacce GIÙ come root e VERIFICA operstate. Ogni
  // fallimento è CHIUSO: il box si rimuove, l'azione del bot lo dice in
  // parole. L'utente del bot (1000:1000, senza setuid) non può rialzarle.
  if (isolated && engine.isolateBoxNetwork) {
    try {
      await engine.isolateBoxNetwork(dockerRunner)
    } catch (e) {
      await isolationFailClosed(e)
    }
  }
  const w = await dockerRunner(engine.argv.boxWritable(BOX_CONTAINER), { timeoutMs: 15_000 })
  const check = boxCreateCheck(w.exitCode === 0)
  if (!check.ok) {
    boxNotWritableError = check.error
    throw new Error(check.error)
  }
  // BX3: il box è ripartito con l'immagine NUOVA — la vecchia si elimina
  // (fire-and-forget: se fallisce resta un'immagine in più, si ritenta al
  // prossimo aggiornamento; MAI la nuova, MAI i volumi)
  if (staleImage) {
    void dockerRunner(requireBoxEngine().argv.removeImage(staleImage), { timeoutMs: 60_000 })
      .then((r) => {
        if (r.exitCode !== 0) console.warn(`[sandbox] la vecchia immagine ${staleImage} non si è tolta: ${(r.stderr || '').slice(0, 200)}`)
      })
      .catch(() => undefined)
  }
  // CC2 (fase computer-card): l'ensure È RIUSCITO col box nato o ricreato —
  // il computer del bot GIRA (se l'ensure FALLISCE non si arriva qui: lo
  // stato non si indovina — la rilettura best-effort del catch CCK4 lo dice
  // subito, non al prossimo tick)
  setBoxRuntime('running')
}

export async function execCommand(agentId: string, command: string, opts: ExecOptions = {}): Promise<ExecResult> {
  if (sandboxMode() === 'box') return execDocker(agentId, command, opts)
  return execHost(command, boxDir(agentId), opts)
}

// ---- operazioni file (passano sempre dal backend attivo e dai confini del box) ----

/** Il path di un tool risolto e validato per la modalità attiva (host: fs reale; docker: forma). */
function checkedBoxPath(agentId: string, path: string): string {
  // fase 12 (punto 1): i confini sono quelli della home del PROPRIETARIO —
  // la home condivisa col padre (boxDir e boxHomeOf fanno già il redirect)
  const owner = boxOwnerOf(agentId)
  if (sandboxMode() === 'box') {
    // nel box il filesystem sta nel container: solo controllo di FORMA
    // (realpath non è disponibile senza un exec in più per operazione)
    const r = resolveBoxPath(path, BOX_MOUNT, boxHomePath(owner), (p) => p)
    if (!r.ok) throw new Error(r.reason)
    return r.abs!
  }
  const r = resolveBoxPath(path, boxRoot(), boxDir(agentId), realpathSyncHost)
  if (!r.ok) throw new Error(r.reason)
  return r.abs!
}

/**
 * Fase 12 (punto 3): un path del box è VALIDO per la home di questo agente
 * (come lo controllerebbe write-file), senza toccare il filesystem? Serve alla
 * validazione di report_path in wake_parent.
 */
export function validBoxPathOf(agentId: string, path: string): boolean {
  try {
    checkedBoxPath(agentId, path)
    return true
  } catch {
    return false
  }
}

export async function readFileInBox(agentId: string, path: string): Promise<string> {
  const abs = checkedBoxPath(agentId, path)
  if (sandboxMode() === 'box') {
    const r = await docker((await resolveBoxEngine()).argv.readFile(BOX_CONTAINER, abs), { timeoutMs: 30_000 })
    if (r.exitCode !== 0) throw new Error(r.stderr || `read fallito (${path})`)
    return r.stdout
  }
  return readFile(abs, 'utf8')
}

export async function writeFileInBox(agentId: string, path: string, content: string): Promise<void> {
  const abs = checkedBoxPath(agentId, path)
  if (sandboxMode() === 'box') {
    // path come argomento posizionale, contenuto via stdin: byte per byte
    // identico, scritto su temporaneo e rinominato (atomico, come in host)
    const r = await docker((await resolveBoxEngine()).argv.writeFile(BOX_CONTAINER, abs), { timeoutMs: 30_000, input: content })
    if (r.exitCode !== 0) throw new Error(r.stderr || `write fallito (${path})`)
    return
  }
  // scrittura ATOMICA (punto 1): temporaneo nella STESSA cartella, poi rename —
  // un altro bot non legge mai un file scritto a metà
  await mkdir(dirname(abs), { recursive: true })
  const tmp = join(dirname(abs), `.${basename(abs)}.sandbot-tmp-${randomUUID().slice(0, 8)}`)
  await writeFile(tmp, content)
  await rename(tmp, abs)
}

export async function listDirectoryInBox(agentId: string, path: string): Promise<string> {
  const abs = checkedBoxPath(agentId, path)
  if (sandboxMode() === 'box') {
    const r = await docker((await resolveBoxEngine()).argv.listDir(BOX_CONTAINER, abs), { timeoutMs: 30_000 })
    if (r.exitCode !== 0) throw new Error(r.stderr || `ls fallito (${path})`)
    return r.stdout
  }
  const entries = await readdir(abs, { withFileTypes: true })
  return entries.map((e) => `${e.isDirectory() ? 'd' : e.isSymbolicLink() ? 'l' : '-'} ${e.name}`).join('\n')
}

// ---- fase 11 (punto 4): copia di file tra Mac e box (byte-exact) ----

/**
 * Fase 19b (T0): il tetto dei file caricati DENTRO il box in modalità docker
 * (upload dell'utente e copia Mac → box del bot): 100 MB per file.
 */
export const COPY_INTO_BOX_MAX_BYTES = 100 * 1024 * 1024

/**
 * Copia un file dal Mac DENTRO il box (host: fs copyFile). I confini del path
 * del box li ha già validati il chiamante.
 *
 * Fase 19b (T0, BUG della fase 11): in docker NON si usa più `docker cp` — il
 * file arrivava con proprietario 501:0 (l'uid del Mac) e permessi 644, e il
 * bot (uid 1000) non poteva più modificarlo né cancellarlo. Il daemon legge i
 * byte sul Mac e li scrive con dockerWriteFileArgv (lo script COSTANTE:
 * temporaneo + rename atomico) passandoli sullo STDIN BINARIO: l'exec gira
 * come utente di default del container (1000), quindi il file è SUO. Tetto di
 * COPY_INTO_BOX_MAX_BYTES: oltre, errore chiaro e NESSUNA scrittura. La copia
 * box → Mac (copyBoxOntoMac) non cambia: sul Mac il file diventa dell'utente.
 */
export async function copyMacIntoBox(agentId: string, macPath: string, boxAbsPath: string): Promise<void> {
  if (sandboxMode() === 'box') {
    const size = await stat(macPath).then((s) => s.size).catch(() => {
      throw new Error(`File not found on the Mac: "${macPath}".`)
    })
    if (size > COPY_INTO_BOX_MAX_BYTES) {
      throw new Error(`File too large (${size} bytes, limit ${COPY_INTO_BOX_MAX_BYTES}): not copied into the box.`)
    }
    const bytes = await readFile(macPath) // i byte veri, mai una stringa UTF-8
    const r = await docker((await resolveBoxEngine()).argv.writeFile(BOX_CONTAINER, boxAbsPath), { timeoutMs: 120_000, input: bytes })
    if (r.exitCode !== 0) throw new Error(`write into the box failed: ${r.stderr || `exit ${r.exitCode}`}`)
    return
  }
  await mkdir(dirname(boxAbsPath), { recursive: true })
  await copyFile(macPath, boxAbsPath)
}

/**
 * Copia un file dal box al Mac (host: fs copyFile; docker: `docker cp`).
 * La destinazione sul Mac la decide il chiamante (già validata dalla policy).
 */
export async function copyBoxOntoMac(agentId: string, boxAbsPath: string, macPath: string): Promise<void> {
  if (sandboxMode() === 'box') {
    const engine = await resolveBoxEngine()
    const r = await runProcess(engine.command(), engine.argv.cpFromBox(BOX_CONTAINER, boxAbsPath, macPath), { timeoutMs: 120_000, env: engine.childEnv(process.env) })
    if (r.exitCode !== 0) throw new Error(`docker cp fallito: ${r.stderr}`)
    return
  }
  await mkdir(dirname(macPath), { recursive: true })
  await copyFile(boxAbsPath, macPath)
}

// ---- migrazione una tantum dal layout vecchio (punto 1) ----

/** Il marker dell'idempotenza, dentro il box (host: file reale; docker: /box/.migrated-v1). */
const HOST_MIGRATION_MARKER = '.migrated-v1'

export interface BoxMigration {
  migrated: Array<{ agentId: string; from: string; to: string }>
  alreadyDone: boolean
  /** F9: copie FALLITE — niente marker, si riprovano al prossimo avvio */
  failed: Array<{ agentId: string; from: string }>
}

/**
 * Migrazione del layout VECCHIO (un box per agente) a quello condiviso, SENZA
 * cancellare nulla (punto 1): host copia `~/SandBot/<agentId>/box` nella nuova
 * home `<dir dati>/box/home/<agentId>`; docker copia i vecchi volumi
 * `sandbot-<agentId>-box` in `/box/home/<agentId>` con container one-shot.
 * Gli originali restano dove sono: la cancellazione la decide l'utente.
 * Idempotente: un marker nel box, scritto SOLO se TUTTE le copie sono riuscite
 * (F9) — una copia fallita finisce in `failed` e si riprova al prossimo avvio.
 * Le dipendenze sono iniettabili per i test (nessuna home reale).
 */
export async function migrateLegacyBoxes(
  agents: ReadonlyArray<{ id: string }>,
  deps: { legacyRoot?: string; runDocker?: (argv: string[]) => Promise<{ exitCode: number | null; stdout: string }> } = {}
): Promise<BoxMigration> {
  const root = boxRoot()
  if (sandboxMode() === 'box') {
    // difetto della tappa 1: al boot la migrazione aspetta la sonda dell'auto
    const engine = await resolveBoxEngine()
    const defaultRun = (argv: string[]): Promise<{ exitCode: number | null; stdout: string }> =>
      runProcess(engine.command(), argv, { timeoutMs: 120_000, env: engine.childEnv(process.env) })
    const run = deps.runDocker ?? defaultRun
    const image = boxImage()
    const check = await run(engine.argv.boxMarkerCheck(image))
    if (check.exitCode === 0) return { migrated: [], alreadyDone: true, failed: [] }
    const migrated: Array<{ agentId: string; from: string; to: string }> = []
    const failed: Array<{ agentId: string; from: string }> = []
    for (const a of agents) {
      const oldVolume = `sandbot-${a.id}-box`
      // BAV2: l'elenco dei volumi lo legge il MOTORE (Apple: volume ls
      // --format json + parse puro; Docker: il suo volume ls --filter)
      const ls = await run(engine.reads ? engine.reads.volumeLsArgv() : engine.argv.volumeLs(oldVolume))
      const names = engine.reads ? engine.reads.volumeNames(ls.stdout) : ls.stdout.trim().split('\n')
      if (ls.exitCode === 0 && (names ?? []).includes(oldVolume)) {
        const copy = await run(engine.argv.boxMigrate(oldVolume, a.id, image))
        if (copy.exitCode === 0) migrated.push({ agentId: a.id, from: `volume docker ${oldVolume}`, to: `/box/home/${a.id}` })
        else failed.push({ agentId: a.id, from: `volume docker ${oldVolume}` })
      }
    }
    // F9: il marker SOLO se tutto è andato bene — con copie fallite la
    // migrazione di quel bot va ritentata al prossimo avvio
    if (!failed.length) await run(engine.argv.boxMarkerWrite(image))
    return { migrated, alreadyDone: false, failed }
  }
  const legacyRoot = deps.legacyRoot ?? join(homedir(), 'SandBot')
  const marker = join(root, HOST_MIGRATION_MARKER)
  if (existsSync(marker)) return { migrated: [], alreadyDone: true, failed: [] }
  const migrated: Array<{ agentId: string; from: string; to: string }> = []
  const failed: Array<{ agentId: string; from: string }> = []
  for (const a of agents) {
    const from = join(legacyRoot, a.id, 'box')
    if (!existsSync(from)) continue
    const to = boxDir(a.id)
    try {
      await cp(from, to, { recursive: true, force: true }) // COPIA: gli originali restano
      migrated.push({ agentId: a.id, from, to })
    } catch {
      failed.push({ agentId: a.id, from })
    }
  }
  // F9 come in docker: niente marker se una copia è fallita
  if (!failed.length) writeFileSync(marker, new Date().toISOString())
  return { migrated, alreadyDone: false, failed }
}
