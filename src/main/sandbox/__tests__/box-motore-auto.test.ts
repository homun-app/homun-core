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
vi.mock('../../store/db', () => ({
  getSetting: (key: string, fallback: unknown) => (key in settings.value ? settings.value[key] : fallback),
  dataDir: () => TMP,
  getAgent: () => null
}))

const { setDiskSpaceProbeForTests } = await import('../disk-space')
const { execCommand, setDockerRunnerForTests } = await import('../index')
const {
  engineProbeDeps, refreshAutoEngine, lastBoxEngineFacts, ensureAppleServiceRunning,
  APPLE_SERVICE_START_MIN_INTERVAL_MS, AppleServiceStartError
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

const stubAppleCli = (): void => {
  engineProbeDeps.runCli = (async (_file: string, argv: string[]) => {
    cliCalls.push(argv)
    if (argv[0] === '--version') return { stdout: 'container version 1.7.1 (fake)', stderr: '', exitCode: 0 }
    if (argv.join(' ') === 'system status --format json') {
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
  setDockerRunnerForTests(fakeBoxRunner)
})

beforeEach(() => {
  // la macchina descritta è FISSA (darwin, arm64, macOS 26): mai quella che gira i test (la CI è macOS 15)
  vi.stubEnv('SANDBOT_TEST_FAKE_PLATFORM', 'darwin')
  vi.stubEnv('SANDBOT_TEST_FAKE_ARCH', 'arm64')
  vi.stubEnv('SANDBOT_TEST_FAKE_MACOS_MAJOR', '26')
  // ogni test parte fuori dalla finestra dei 5 minuti del precedente
  clock.now += APPLE_SERVICE_START_MIN_INTERVAL_MS + 1
  serviceRunning = false
  startAnswer = { exitCode: 0, stderr: '' }
  cliCalls.length = 0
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
