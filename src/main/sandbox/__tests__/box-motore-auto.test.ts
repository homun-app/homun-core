// Fase box-motore-auto (B2): il servizio del motore Apple SPENTO si accende da
// solo quando serve il box. Il caso vero della beta.23 (28/11): «apiserver is
// not running and not registered with launchd» — e dopo `container system
// start` fatto a mano Homun restava comunque su docker. Qui TUTTO finto: la
// CLI di Apple per la sonda e l'avvio (engineProbeDeps.runCli), la CLI finta
// del repo per il box (scripts/fake-container.mjs), l'orologio. Mai `container`
// o `docker` veri, nessuna attesa vera.
import { describe, expect, it, beforeAll, afterAll, afterEach, beforeEach, vi } from 'vitest'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../../test-tmp'
import { NEUTRAL_APP_ROOT, SYSTEM_STATUS_JSON, KERNEL_TARGET_BYTES } from './system-status-fixtures'

const ROOT = join(import.meta.dirname, '..', '..', '..', '..')
const FAKE = join(ROOT, 'scripts', 'fake-container.mjs')
const TMP = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-box-motore-auto-test-'))

const settings = vi.hoisted(() => ({ value: {} as Record<string, unknown> }))
/** le notice scritte dal modulo (B3: «Il computer dei bot è spento: lo sto riaccendendo»). */
const notices = vi.hoisted(() => ({ list: [] as Array<{ agentId: string; kind: string; content: string; meta: Record<string, unknown> }> }))
vi.mock('../../store/db', () => ({
  getSetting: (key: string, fallback: unknown) => (key in settings.value ? settings.value[key] : fallback),
  dataDir: () => TMP,
  getAgent: () => null,
  listAgents: () => [{ id: 'main_x', name: 'Principale' }],
  appendEntry: (e: { agentId: string; kind: string; content: string; meta: Record<string, unknown> }) => { notices.list.push(e) }
}))

const { setDiskSpaceProbeForTests } = await import('../disk-space')
const { execCommand, setDockerRunnerForTests, boxDockerfilePath } = await import('../index')
const {
  engineProbeDeps, refreshAutoEngine, lastBoxEngineFacts, ensureAppleServiceRunning,
  APPLE_SERVICE_START_MIN_INTERVAL_MS, AppleServiceStartError,
  activeBoxEngine, setActiveEngineForTests, resetAutoEngineForTests, NoBoxEngineError,
  AUTO_ENGINE_PROBE_MAX_WAIT_MS, BoxEngineStartingError, BoxEngineError, describeBoxEngineError
} = await import('../engine')
const { appleSystemStartArgv } = await import('../apple-container-argv')

// il controllo dello spazio leggeva il disco VERO: qui si finge (come fa disk-space.test.ts)
setDiskSpaceProbeForTests(() => 20_000_000_000)

/** `system status --format json` col servizio SPENTO (la 1.7.1 vera, status cambiato). */
const STOPPED_STATUS_JSON = SYSTEM_STATUS_JSON.replace('"status":"running"', '"status":"stopped"')
const START_ARGV = appleSystemStartArgv().join(' ')
const isStart = (a: string[]): boolean => a.join(' ') === START_ARGV

// ---- la CLI di Apple FINTA (sonda + avvio) e l'orologio FINTO ----
const realRunCli = engineProbeDeps.runCli
const realStatFile = engineProbeDeps.statFile
const realNow = engineProbeDeps.now
const clock = { now: 1_700_000_000_000 }
/** lo stato VERO (finto) del servizio: lo cambia solo `system start` riuscito. */
let serviceRunning = false
/** cosa risponde `system start`. */
let startAnswer: { exitCode: number; stderr: string } = { exitCode: 0, stderr: '' }
/** ogni argv ricevuto dalla CLI di Apple finta. */
const cliCalls: string[][] = []
/** quando c'è, `system status` aspetta LUI prima di rispondere (la sonda in corso). */
let statusGate: Promise<void> | null = null

const stubAppleCli = (): void => {
  engineProbeDeps.runCli = (async (_file: string, argv: string[]) => {
    cliCalls.push(argv)
    if (argv[0] === '--version') return { stdout: 'container version 1.7.1 (fake)', stderr: '', exitCode: 0 }
    if (argv.join(' ') === 'system status --format json') {
      if (statusGate) await statusGate
      return { stdout: serviceRunning ? SYSTEM_STATUS_JSON : STOPPED_STATUS_JSON, stderr: '', exitCode: 0 }
    }
    if (argv.join(' ') === START_ARGV) {
      if (startAnswer.exitCode === 0) serviceRunning = true
      return { stdout: startAnswer.exitCode === 0 ? 'starting (fake): service is running' : '', stderr: startAnswer.stderr, exitCode: startAnswer.exitCode }
    }
    return { stdout: '', stderr: `unsupported: ${argv.join(' ')}`, exitCode: 1 }
  }) as typeof realRunCli
  // il kernel c'è (file non vuoto sotto l'appRoot della fixture)
  engineProbeDeps.statFile = ((p: string) =>
    p === join(NEUTRAL_APP_ROOT, 'kernels', 'default.kernel-arm64') ? { isFile: true, size: KERNEL_TARGET_BYTES } : null) as typeof realStatFile
  engineProbeDeps.now = () => clock.now
}

// ---- il box con la CLI finta del repo (come apple-box-idempotent.test.ts) ----
const LOG = join(TMP, 'cli-box.jsonl')
/** Il runner che passa OGNI argv alla CLI finta vera (spawn), servizio del box acceso. */
const fakeBoxRunner = async (argv: string[]): Promise<{ stdout: string; stderr: string; exitCode: number | null; signal: null }> => {
  const r = spawnSync(process.execPath, [FAKE, ...argv], {
    encoding: 'utf8',
    env: { ...process.env, SANDBOT_TEST_CONTAINER_MODE: 'ready', SANDBOT_TEST_CONTAINER_LOG: LOG }
  })
  return { stdout: r.stdout ?? '', stderr: r.stderr ?? '', exitCode: r.status, signal: null }
}
/**
 * B3: il box «caduto per il motore» — con il servizio SPENTO (realistico: senza
 * servizio il box non risponde) o finché `boxDown` vale, OGNI argv del box
 * fallisce (exit 1), come quando il servizio si spegne fra due comandi; poi
 * risponde la CLI finta.
 */
let boxDown = false
/** gli argv passati al runner del box (B3: conta i tentativi). */
const boxCalls: string[][] = []
const flakyBoxRunner = async (argv: string[]): Promise<{ stdout: string; stderr: string; exitCode: number | null; signal: null }> => {
  boxCalls.push(argv)
  if (boxDown || !serviceRunning) return { stdout: '', stderr: 'service down (fake)', exitCode: 1, signal: null }
  // il COMANDO dell'utente che deve fallire (B3: il suo exit non è il motore)
  const fail = failingCommand
  if (fail && argv.some((a) => a.includes(fail))) return { stdout: '', stderr: 'exit 3 (fake)', exitCode: 3, signal: null }
  // B3: il motore RISPONDE ma la build cade (box assente, immagine che non c'è)
  if (buildBroken) {
    // l'elenco del motore risponde (box assente): Apple `ls`, Docker `ps`
    if (argv[0] === 'ls' || argv[0] === 'ps') return { stdout: '[]', stderr: '', exitCode: 0, signal: null }
    if (argv[0] === 'image' && argv[1] === 'inspect') return { stdout: '', stderr: 'no such image (fake)', exitCode: 1, signal: null }
    if (argv[0] === 'build') return { stdout: '', stderr: 'build failed (fake)', exitCode: 1, signal: null }
  }
  return fakeBoxRunner(argv)
}
/** quando c'è, l'exec che porta questo testo esce con 3 (il comando dell'utente fallisce). */
let failingCommand: string | null = null
/** B3: il motore risponde, ma immagine e build cadono. */
let buildBroken = false

beforeAll(() => {
  settings.value = { 'sandbox.mode': 'box', 'sandbox.engine': 'auto', 'sandbox.network': 'bridge' }
  // il mondo del vivo: i volumi restano dai giri di prima (apple-box-idempotent)
  for (const v of ['sandbot-box', 'sandbot-plugins', 'sandbot-browser']) {
    spawnSync(process.execPath, [FAKE, 'volume', 'create', v], {
      encoding: 'utf8',
      env: { ...process.env, SANDBOT_TEST_CONTAINER_MODE: 'ready', SANDBOT_TEST_CONTAINER_LOG: LOG }
    })
  }
  stubAppleCli()
  setDockerRunnerForTests(flakyBoxRunner)
})

beforeEach(async () => {
  // la macchina descritta è FISSA (darwin, arm64, macOS 26): mai quella che gira i test (la CI è macOS 15)
  vi.stubEnv('SANDBOT_TEST_FAKE_PLATFORM', 'darwin')
  vi.stubEnv('SANDBOT_TEST_FAKE_ARCH', 'arm64')
  vi.stubEnv('SANDBOT_TEST_FAKE_MACOS_MAJOR', '26')
  // ogni test parte fuori dalla finestra dei 5 minuti del precedente
  clock.now += APPLE_SERVICE_START_MIN_INTERVAL_MS + 1
  serviceRunning = false
  startAnswer = { exitCode: 0, stderr: '' }
  cliCalls.length = 0
  statusGate = null
  boxDown = false
  buildBroken = false
  boxCalls.length = 0
  failingCommand = null
  // le notice del modulo sono best-effort e ASINCRONE (import a parte): quelle
  // del test precedente arrivano qui — si aspetta un attimo e si riparte vuoti
  await new Promise((r) => setTimeout(r, 40))
  notices.list.length = 0
})

afterEach(() => {
  vi.unstubAllEnvs()
})

afterAll(() => {
  engineProbeDeps.runCli = realRunCli
  engineProbeDeps.statFile = realStatFile
  engineProbeDeps.now = realNow
  setDockerRunnerForTests(null)
  settings.value = {}
  rmSync(TMP, { recursive: true, force: true })
})

describe('B2: il servizio del motore Apple SPENTO si accende da solo quando serve il box', () => {
  it('servizio spento → `system start` chiamato UNA volta → il comando del bot riesce; poi non si riaccende più', async () => {
    // la sonda del boot: Apple installato, servizio spento → (B1) apple-container
    const { chosen } = await refreshAutoEngine()
    expect(chosen).toBe('apple-container')
    expect(lastBoxEngineFacts()?.containerServiceRunning).toBe(false)
    cliCalls.length = 0

    const r = await execCommand('agent_x', 'echo acceso')
    expect(r.exitCode).toBe(0)

    const starts = cliCalls.filter(isStart)
    expect(starts).toHaveLength(1)
    expect(starts[0]).toEqual(['system', 'start', '--disable-kernel-install'])
    // lo stato si è RILETTO dopo l'avvio: ora il servizio risulta acceso
    expect(serviceRunning).toBe(true)
    expect(lastBoxEngineFacts()?.containerServiceRunning).toBe(true)
    // il kernel NON si tocca da qui (lo installa solo la preparazione): nessun `system kernel …`
    expect(cliCalls.some((a) => a[0] === 'system' && a[1] === 'kernel')).toBe(false)

    // il comando dopo NON accende niente: il servizio è acceso
    const again = await execCommand('agent_x', 'echo ancora')
    expect(again.exitCode).toBe(0)
    expect(cliCalls.filter(isStart)).toHaveLength(1)
  }, 20_000)

  it('due richieste INSIEME col servizio spento → UN solo avvio (mai due start insieme)', async () => {
    await refreshAutoEngine()
    cliCalls.length = 0
    await Promise.all([ensureAppleServiceRunning(), ensureAppleServiceRunning(), ensureAppleServiceRunning()])
    expect(cliCalls.filter(isStart)).toHaveLength(1)
    expect(serviceRunning).toBe(true)
    // e lo stato riletto lo dice
    expect(lastBoxEngineFacts()?.containerServiceRunning).toBe(true)
  })

  it('l\'avvio NON riesce → errore chiaro (col codice), e NESSUN secondo tentativo prima di 5 minuti (orologio finto)', async () => {
    startAnswer = { exitCode: 1, stderr: 'Error: apiserver failed to start (fake)' }
    await refreshAutoEngine()
    cliCalls.length = 0
    const attemptAt = clock.now

    await expect(execCommand('agent_x', 'echo')).rejects.toThrow(AppleServiceStartError)
    await expect(execCommand('agent_x', 'echo')).rejects.toThrow(/not starting/)
    expect(cliCalls.filter(isStart)).toHaveLength(1)
    expect(serviceRunning).toBe(false)

    // a un minuto, a due, a quattro meno un secondo: l'errore resta, ma NON si riprova
    let elapsed = 0
    for (const step of [60, 60, 60, 59]) {
      elapsed += step * 1_000
      clock.now = attemptAt + elapsed
      await expect(execCommand('agent_x', 'echo')).rejects.toThrow(AppleServiceStartError)
    }
    clock.now = attemptAt + (APPLE_SERVICE_START_MIN_INTERVAL_MS - 1_000)
    await expect(execCommand('agent_x', 'echo')).rejects.toThrow(AppleServiceStartError)
    expect(cliCalls.filter(isStart), 'un tentativo soltanto in 5 minuti').toHaveLength(1)

    // a 5 minuti esatti si riprova — una volta
    clock.now = attemptAt + APPLE_SERVICE_START_MIN_INTERVAL_MS
    await expect(execCommand('agent_x', 'echo')).rejects.toThrow(AppleServiceStartError)
    expect(cliCalls.filter(isStart)).toHaveLength(2)
    clock.now = attemptAt + APPLE_SERVICE_START_MIN_INTERVAL_MS + 1_000
    await expect(execCommand('agent_x', 'echo')).rejects.toThrow(AppleServiceStartError)
    expect(cliCalls.filter(isStart)).toHaveLength(2)
  }, 20_000)

  it('l\'errore per il modello è breve, non nomina Docker né riavvii; il motivo tecnico sta a parte', async () => {
    startAnswer = { exitCode: 1, stderr: 'Error: apiserver failed to start (fake)' }
    await refreshAutoEngine()
    let caught: unknown = null
    try {
      await execCommand('agent_x', 'echo')
    } catch (e) {
      caught = e
    }
    expect(caught).toBeInstanceOf(AppleServiceStartError)
    const err = caught as { code: string; message: string; reason: string }
    expect(err.code).toBe('BOX_SERVICE_START_FAILED')
    expect(err.message).toMatch(/not starting/)
    expect(err.message).not.toMatch(/docker|riavvia|restart/i)
    expect(err.reason).toContain('apiserver failed to start')
  }, 20_000)

  it('il servizio è GIÀ acceso, o il motore è Docker: la CLI di Apple non si tocca', async () => {
    serviceRunning = true
    await refreshAutoEngine()
    expect(lastBoxEngineFacts()?.containerServiceRunning).toBe(true)
    await ensureAppleServiceRunning()
    expect(cliCalls.filter(isStart)).toHaveLength(0)

    // motore Docker (la scelta esplicita dell'utente): mai un `system start` di Apple
    settings.value['sandbox.engine'] = 'docker'
    try {
      await ensureAppleServiceRunning()
      expect(cliCalls.filter(isStart)).toHaveLength(0)
    } finally {
      settings.value['sandbox.engine'] = 'auto'
    }
  })
})

// ---- il difetto della tappa 1 (dal revisore): «mai sondato» NON è «nessun motore» ----
// In auto l'esito della sonda si MEMORIZZA; prima della risposta (il boot la lancia e
// non l'aspetta) la cache valeva null — cioè «nessun motore» — e il primo comando del
// bot cadeva con BOX_NO_ENGINE anche su un Mac dove Apple è pronto. Adesso chi serve
// il box aspetta la sonda in corso (o la lancia) con un tempo massimo.
describe('difetto della tappa 1: chi serve il box aspetta la sonda dell\'auto', () => {
  it('auto, sonda del boot NON ancora finita, il bot chiede il box → aspetta la sonda e usa apple-container (prima: BOX_NO_ENGINE)', async () => {
    resetAutoEngineForTests()
    serviceRunning = true
    // la sonda del boot parte e RESTA in corso: `system status` non ha ancora risposto
    let release!: () => void
    statusGate = new Promise<void>((r) => { release = r })
    const probing = refreshAutoEngine()
    await Promise.resolve()
    // nel frattempo la cache NON ha ancora un motore (la sonda non ha risposto)
    expect(activeBoxEngine()).toBeNull()

    // il bot chiede il box PRIMA della risposta: aspetta, non cade
    const cmd = execCommand('agent_x', 'echo aspetta')
    let settled = false
    void cmd.then(() => { settled = true }, () => { settled = true })
    for (let i = 0; i < 20; i++) await Promise.resolve()
    expect(settled, 'il comando aspetta la sonda, non fallisce subito').toBe(false)

    release()
    statusGate = null
    const r = await cmd
    await probing
    expect(r.exitCode).toBe(0)
    expect(activeBoxEngine()?.id).toBe('apple-container')
    // UNA sola sonda: il comando si è agganciato a quella in corso
    expect(cliCalls.filter((a) => a[0] === '--version')).toHaveLength(1)
    // il servizio era acceso: nessun avvio
    expect(cliCalls.filter(isStart)).toHaveLength(0)
    setActiveEngineForTests('apple-container')
  }, 20_000)

  it('auto MAI sondato, nessuna sonda in corso → la lancia e aspetta quella', async () => {
    resetAutoEngineForTests()
    serviceRunning = true
    cliCalls.length = 0
    const r = await execCommand('agent_x', 'echo lanciata')
    expect(r.exitCode).toBe(0)
    expect(cliCalls.filter((a) => a[0] === '--version')).toHaveLength(1)
    expect(activeBoxEngine()?.id).toBe('apple-container')
    setActiveEngineForTests('apple-container')
  }, 20_000)

  it('la sonda non risponde entro il tempo massimo → l\'errore chiaro di «sta partendo» (codice fisso, senza Docker né riavvii)', async () => {
    resetAutoEngineForTests()
    statusGate = new Promise<void>(() => undefined) // mai
    const maxWait = AUTO_ENGINE_PROBE_MAX_WAIT_MS
    vi.useFakeTimers()
    try {
      const outcome = execCommand('agent_x', 'echo').then(() => null, (e: unknown) => e)
      await vi.advanceTimersByTimeAsync(maxWait - 1)
      // un millisecondo prima della scadenza: sta ancora aspettando
      const early = await Promise.race([outcome, Promise.resolve('pending')])
      expect(early).toBe('pending')
      await vi.advanceTimersByTimeAsync(2)
      const err = await outcome
      expect(err).toBeInstanceOf(BoxEngineStartingError)
      const e = err as { code: string; message: string; reason: string }
      expect(e.code).toBe('BOX_ENGINE_STARTING')
      expect(e.message).toBe("the bots' computer is starting, retry in a moment")
      expect(e.message).not.toMatch(/docker|riavvia|restart/i)
    } finally {
      vi.useRealTimers()
      statusGate = null
      setActiveEngineForTests('apple-container')
    }
  }, 20_000)

  it('auto GIÀ sondato e NESSUN motore → BOX_NO_ENGINE subito, senza sondare di nuovo', async () => {
    setActiveEngineForTests(null)
    serviceRunning = true
    cliCalls.length = 0
    await expect(execCommand('agent_x', 'echo')).rejects.toThrow(NoBoxEngineError)
    expect(cliCalls).toHaveLength(0)
    setActiveEngineForTests('apple-container')
  }, 20_000)
})

// ---- B3: il fallimento che dipende dal motore rifà la scelta e riprova UNA volta; errori in parole ----
// Il caso 2 della beta.23: la scelta dell'auto si rifaceva solo all'avvio del
// daemon. Qui il servizio si spegne DOPO la sonda (i fatti ricordati dicono
// «acceso»): il primo tentativo cade per il motore, la scelta si rifà (i fatti
// nuovi dicono «spento») e il secondo accende il servizio (B2) e riesce.
describe('B3: il fallimento che dipende dal motore rifà la scelta e riprova UNA volta', () => {
  const probes = (): number => cliCalls.filter((a) => a[0] === '--version').length
  const starts = (): number => cliCalls.filter(isStart).length
  const psCalls = (): number => boxCalls.filter((a) => a[0] === 'ls').length
  const catchOf = async (p: Promise<unknown>): Promise<{ code: string; message: string; reason: string; name: string }> => {
    try {
      await p
    } catch (e) {
      return e as never
    }
    throw new Error('atteso un errore')
  }

  it('servizio spento DOPO la sonda → cade per il motore, rifà la scelta, riprova: UN avvio (B2) e il comando riesce', async () => {
    serviceRunning = true
    await refreshAutoEngine()
    expect(activeBoxEngine()?.id).toBe('apple-container')
    cliCalls.length = 0
    boxCalls.length = 0
    // il servizio si spegne: i fatti ricordati dicono ancora «acceso», il box non risponde
    serviceRunning = false

    const r = await execCommand('agent_x', 'echo riprova')
    expect(r.exitCode).toBe(0)
    // UNA scelta rifatta (la sonda del ripiego), poi B2 rilegge lo stato dopo l'avvio: due sonde, UN avvio
    expect(probes()).toBe(2)
    expect(starts()).toBe(1)
    expect(serviceRunning).toBe(true)
    expect(lastBoxEngineFacts()?.containerServiceRunning).toBe(true)
    // due tentativi del box: il primo caduto, il secondo riuscito
    expect(psCalls()).toBe(2)
  }, 20_000)

  it('il fallimento RESTA (il box non risponde) → UNA ripetizione sola (due sonde in tutto, due tentativi), poi l\'errore chiaro col codice', async () => {
    serviceRunning = true
    await refreshAutoEngine()
    cliCalls.length = 0
    boxCalls.length = 0
    boxDown = true

    const err = await catchOf(execCommand('agent_x', 'echo'))
    expect(err.name).toBe('BoxEngineError')
    expect(err.code).toBe('BOX_ENGINE_FAILED')
    expect(probes(), 'una scelta rifatta sola').toBe(1)
    expect(psCalls(), 'due tentativi del box: il primo e la ripetizione').toBe(2)
    // il servizio era acceso: nessun avvio
    expect(starts()).toBe(0)
  }, 20_000)

  it('il fallimento RESTA e il servizio è spento → la ripetizione accende il servizio (B2); se non parte, l\'errore è quello di B2', async () => {
    serviceRunning = true
    await refreshAutoEngine()
    cliCalls.length = 0
    startAnswer = { exitCode: 1, stderr: 'Error: apiserver failed to start (fake)' }
    serviceRunning = false

    const err = await catchOf(execCommand('agent_x', 'echo'))
    expect(err.name).toBe('AppleServiceStartError')
    expect(err.code).toBe('BOX_SERVICE_START_FAILED')
    // la sonda del ripiego e la riletta di B2 dopo l'avvio caduto: due, non di più
    expect(probes()).toBe(2)
    expect(starts()).toBe(1)
  }, 20_000)

  it('il fallimento del COMANDO dell\'utente non rifà la scelta: nessuna sonda, l\'uscita è la sua', async () => {
    serviceRunning = true
    await refreshAutoEngine()
    cliCalls.length = 0
    failingCommand = 'exit 3'
    const r = await execCommand('agent_x', 'exit 3')
    expect(r.exitCode).toBe(3)
    expect(probes()).toBe(0)
    expect(boxCalls.filter((a) => a.some((x) => x.includes('exit 3')))).toHaveLength(1)
  }, 20_000)

  it('il motore non risponde nemmeno all\'elenco (servizio spento) → errore del motore SUBITO, senza build né notice «Preparo il computer dei bot»', async () => {
    serviceRunning = true
    await refreshAutoEngine()
    cliCalls.length = 0
    boxCalls.length = 0
    // il box non risponde MAI (nemmeno dopo il ripiego) e il servizio, per i fatti, resta acceso
    boxDown = true
    notices.list.length = 0
    const err = await catchOf(execCommand('agent_x', 'echo'))
    expect(err.code).toBe('BOX_ENGINE_FAILED')
    expect(err.reason).toBe('the box engine does not answer (apple-container): service down (fake)')
    expect(err.reason).not.toMatch(/docker/i)
    expect(boxCalls.filter((a) => a[0] === 'build'), 'nessuna build senza motore').toHaveLength(0)
  }, 20_000)

  it('il messaggio della build (sandbox/index.ts) col motore Apple: codice, testo breve, e mai «docker» né il Dockerfile', async () => {
    serviceRunning = true
    await refreshAutoEngine()
    buildBroken = true

    const err = await catchOf(execCommand('agent_x', 'echo'))
    expect(err.code).toBe('BOX_ENGINE_FAILED')
    // al modello: breve, inglese, l'azione; niente Docker né riavvii
    expect(err.message).toBe("the bots' computer is not starting: tell the user to open Settings → Bots' computer")
    expect(err.message).not.toMatch(/docker|riavvia|restart/i)
    // il motivo tecnico (Dettagli tecnici): la build caduta, col log del MOTORE Apple
    expect(err.reason).toMatch(/^box image build \(sandbot-box:[^)]+\) failed: check the daemon logs \(container build\)$/)
    expect(err.reason).not.toMatch(/docker/i)
    expect(err.reason).not.toContain(boxDockerfilePath())
    // e la frase del catalogo è quella dell'azione
    expect(describeBoxEngineError(err)?.uiId).toBe('notice.boxEngineNotStarting')
  }, 20_000)

  it('col motore Docker ESPPLICITO il testo di oggi resta (docker build, il Dockerfile) e la scelta non si rifà', async () => {
    settings.value['sandbox.engine'] = 'docker'
    serviceRunning = true // il runner del box risponde solo a servizio acceso: qui il motore è Docker, il servizio Apple non conta
    buildBroken = true
    try {
      cliCalls.length = 0
      boxCalls.length = 0
      const err = await catchOf(execCommand('agent_x', 'echo'))
      expect(err.code).toBe('BOX_ENGINE_FAILED')
      expect(err.reason).toContain('check the daemon logs (docker build)')
      expect(err.reason).toContain(`the Dockerfile is ${boxDockerfilePath()}`)
      expect(cliCalls.filter((a) => a[0] === '--version'), 'setting esplicito: nessuna scelta da rifare').toHaveLength(0)
      expect(boxCalls.filter((a) => a[0] === 'build'), 'una build sola: senza ripiego').toHaveLength(1)
      expect(starts()).toBe(0)
    } finally {
      settings.value['sandbox.engine'] = 'auto'
    }
  }, 20_000)

  it('mentre B2 accende il servizio, l\'utente vede «Il computer dei bot è spento: lo sto riaccendendo» (una notice al bot principale, una volta per avvio)', async () => {
    settings.value['ui.activeLanguage'] = 'it'
    try {
      await refreshAutoEngine()
      expect(lastBoxEngineFacts()?.containerServiceRunning).toBe(false)
      expect((await execCommand('agent_x', 'echo acceso')).exitCode).toBe(0)
      // la notice è best-effort e asincrona (import a parte): arriva subito dopo
      const starting = (): Array<{ agentId: string; content: string }> => notices.list.filter((n) => (n.meta.ui as { id?: string } | undefined)?.id === 'notice.boxEngineStarting')
      await vi.waitFor(() => expect(starting()).toHaveLength(1))
      expect(starting()[0]!.agentId).toBe('main_x')
      expect(notices.list.find((n) => (n.meta.ui as { id?: string }).id === 'notice.boxEngineStarting')!.kind).toBe('notice')
      expect(starting()[0]!.content).toBe('Il computer dei bot è spento: lo sto riaccendendo')
      // il comando dopo, col servizio acceso, non lo ripete
      await execCommand('agent_x', 'echo ancora')
      await new Promise((r) => setTimeout(r, 100))
      expect(starting()).toHaveLength(1)
    } finally {
      delete settings.value['ui.activeLanguage']
    }
  }, 20_000)
})
