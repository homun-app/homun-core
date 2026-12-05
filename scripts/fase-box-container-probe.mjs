#!/usr/bin/env node
// Sonda Electron della fase box-container (BX5). L'app VERA (build di
// sviluppo in out/) su cartella dati TEMPORANEA (mkdtemp), guidata via CDP;
// il motore del box è Apple container con la CLI FINTA scripts/fake-container.mjs
// (SANDBOT_TEST_USER_DATA + SANDBOT_TEST_CONTAINER_CLI: il motore la usa al
// posto della vera SOLO in questo modo). Copre:
//   - Impostazioni › «Computer dei bot» nei QUATTRO stati della CLI finta
//     (not-installed, stopped, kernel-missing, ready): il testo in parole e
//     i bottoni/link giusti per ciascuno;
//   - «Spazio su disco» con le dimensioni FINTE del df della CLI finta;
//   - «Libera spazio» → la CLI finta riceve SOLO comandi di pulizia sicura;
//   - «Rimuovi» l'immagine → riceve lo STOP e la DELETE DELL'IMMAGINE,
//     MAI la delete dei volumi;
//   - «Elimina i file dei bot» → dopo la conferma, la DELETE dei volumi.
// Nessun motore vero, nessun download, nessuna rete fuori da 127.0.0.1 (il
// provider non serve: nessun turno di modello). A fine OGNI giro l'app si
// chiude E il daemon di sviluppo pure (stopProbeDaemons); la cartella dati
// si rimuove. Mai il Portachiavi vero, mai i dati veri dell'utente.
import { spawn, spawnSync } from 'node:child_process'
import { createServer } from 'node:http'
import * as net from 'node:net'
import * as os from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync, readFileSync, writeFileSync, chmodSync, mkdirSync, existsSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { findProbeDaemons, stopProbeDaemons } from './lib/probe-daemons.mjs'

const ROOT = resolve(import.meta.dirname, '..')
// Vincoli della fase: temporanei SOLO con mkdtemp nella cartella indicata
const PREFIX = 'sandbot-fase-box-container-'
const TMP = mkdtempSync(`/var/folders/nb/r6fbsdsn3z58bkbb9w55nn780000gn/T/${PREFIX}`)
const SHOTS = join(ROOT, 'docs', 'catture', 'box-container')
mkdirSync(SHOTS, { recursive: true })

// la CLI finta come wrapper ESEGUIBILE nel TMP: il PATH del daemon è minimo
// (niente node), quindi lo shebang `env node` non partirebbe — il wrapper
// invoca il node ESPPLICITO (process.execPath) con la fake .mjs. Il wrapper
// registra anche OGNI argv che riceve (BRV): lo spawn del LAUNCHER del
// browser MCP non porta l'env della finta (getDefaultEnvironment del SDK
// MCP), quindi il SUO argv — quello col --proxy-server — si vede SOLO qui.
const FAKE_SRC = join(ROOT, 'scripts', 'fake-container.mjs')
const FAKE_CLI = join(TMP, 'container')
const SPAWN_ARGV_LOG = join(TMP, 'argv-passanti.log')
writeFileSync(FAKE_CLI, `#!/bin/sh\nprintf '%s\\036' "$@" >> ${JSON.stringify(SPAWN_ARGV_LOG)}; printf '\\n' >> ${JSON.stringify(SPAWN_ARGV_LOG)}\nexec "${process.execPath}" "${FAKE_SRC}" "$@"\n`)
chmodSync(FAKE_CLI, 0o755)

/** Gli argv passati al wrapper della CLI (una riga per spawn, campi da US). */
const readSpawnArgv = () => {
  try {
    return readFileSync(SPAWN_ARGV_LOG, 'utf8').split('\n').filter(Boolean).map((l) => l.split('\u001e').filter(Boolean))
  } catch {
    return []
  }
}

const log = (...a) => console.log('[sonda]', ...a)

/**
 * Chiude l'app E l'aspetta davvero: SIGTERM, 3 s, poi SIGKILL. Un'app viva
 * RISPAWNA il suo daemon (ensureConnected) anche dopo che stopProbeDaemons
 * l'ha chiuso — la fuga si chiude solo chiudendo l'app per davvero.
 */
const stopAppHard = async (proc) => {
  if (!proc || proc.exitCode !== null || proc.signalCode !== null) return
  const gone = new Promise((r) => proc.once('exit', r))
  try { proc.kill('SIGTERM') } catch { return }
  const killer = setTimeout(() => { try { proc.kill('SIGKILL') } catch { /* già via */ } }, 3_000)
  await Promise.race([gone, sleep(5_000)])
  clearTimeout(killer)
}

/** Le app residue delle corse precedenti (env della sonda + porta di debug): si chiudono PRIMA di partire. */
const stopProbeApps = async () => {
  const out = spawnSync('/bin/ps', ['eww', '-ax', '-o', 'pid=,command='], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 })
  const pids = (out.stdout ?? '')
    .split('\n')
    .filter((line) => line.includes('--remote-debugging-port=93') && line.includes(PREFIX) && !line.includes('--homun-daemon'))
    .map((line) => Number(line.trim().split(/\s+/, 1)[0]))
    .filter((pid) => Number.isInteger(pid) && pid > 1 && pid !== process.pid)
  if (!pids.length) return 0
  for (const pid of pids) { try { process.kill(pid, 'SIGTERM') } catch { /* già via */ } }
  await sleep(2500)
  for (const pid of pids) {
    try { process.kill(pid, 0); process.kill(pid, 'SIGKILL') } catch { /* già via */ }
  }
  return pids.length
}

let failures = 0
const checks = []
const check = (id, ok, note = '') => {
  checks.push({ id, ok, note })
  if (!ok) failures++
  console.log(`${ok ? 'OK ' : 'KO '} ${id}${note ? ` — ${note}` : ''}`)
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** Il log degli argv ricevuti dalla CLI finta (una riga JSON per chiamata). */
const readCliLog = (file) => {
  try {
    return readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l).argv)
  } catch {
    return []
  }
}

// ---- l'app Electron (build di sviluppo) con dati temporanei ----
const ELECTRON = join(ROOT, 'node_modules', 'electron', 'dist', 'Electron.app', 'Contents', 'MacOS', 'Electron')
const DEBUG_PORT_BASE = 9366

/** Lancia l'app in una modalità della CLI finta; torna {app, stop, cliLog}. */
const launchApp = (mode, giro) => {
  const dataDir = join(TMP, `data-${mode}`)
  mkdirSync(join(dataDir, 'data'), { recursive: true })
  // come fase-impostazioni-probe: provider FINTI pre-seminati perché la
  // autodiscovery non parli con Ollama/LM Studio VERI del Mac (se ci sono)
  const db = new DatabaseSync(join(dataDir, 'data', 'sandbot.db'))
  db.exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)')
  db.exec('CREATE TABLE IF NOT EXISTS agents (id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT DEFAULT \'\', provider_id TEXT, model TEXT, status TEXT DEFAULT \'offline\', unread INTEGER DEFAULT 0, created_at INTEGER)')
  db.prepare('INSERT OR REPLACE INTO settings(key, value) VALUES (?, ?)').run(
    'providers',
    JSON.stringify([{ id: 'finto', name: 'Finto (locale)', kind: 'openai-compatible', baseUrl: 'http://127.0.0.1:1/v1', apiKey: 'k', enabled: true }])
  )
  // i giri degli STATI del motore Apple girano col selettore ESPLICITO su
  // apple-container: in auto, su un Mac dove Docker risponde, la scelta
  // giusta è docker (e la riga lo dice — lo provano i test dell'auto);
  // solo il giro ready lascia 'auto' (apple pronto vince su docker)
  if (mode !== 'ready') {
    db.prepare('INSERT OR REPLACE INTO settings(key, value) VALUES (?, ?)').run('sandbox.engine', '"apple-container"')
  }
  // fase guida: la guida ora CHIEDE i permessi e la scelta scriverebbe
  // approvals.mode — questa sonda non prova la guida (c'è la sua, apposta):
  // si semina un principale GIÀ fatto e la guida non parte
  db.prepare('INSERT OR REPLACE INTO settings(key, value) VALUES (?, ?)').run('onboarding.done', 'true')
  db.prepare('INSERT OR REPLACE INTO agents(id, name, description, status, unread, created_at) VALUES (?, ?, ?, ?, 0, ?)').run('agent_main', 'Bot', '', 'idle', Date.now())
  db.prepare('INSERT OR REPLACE INTO settings(key, value) VALUES (?, ?)').run('mainAgentId', '"agent_main"')
  db.close()
  const cliLogFile = join(TMP, `cli-${mode}-${giro}.jsonl`)
  try { rmSync(cliLogFile) } catch { /* nuovo giro */ }
  // OBV5: l'appRoot di prova della CLI finta (il kernel è un FILE lì dentro)
  const appRootDir = join(TMP, `app-root-${mode}-${giro}`)
  let appLog = ''
  const proc = spawn(ELECTRON, ['.', `--remote-debugging-port=${DEBUG_PORT_BASE + giro}`], {
    cwd: ROOT,
    env: {
      HOME: process.env.HOME,
      PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
      SANDBOT_TEST_USER_DATA: dataDir,
      SANDBOT_TEST_FAKE_KEYCHAIN: join(dataDir, 'keychain-finta.json'),
      SANDBOT_TEST_FAKE_SAFESTORAGE: join(dataDir, 'safestorage-finta.json'),
      // BX5.2: il motore usa la CLI finta SOLO con queste due variabili
      SANDBOT_TEST_CONTAINER_CLI: FAKE_CLI,
      SANDBOT_TEST_CONTAINER_MODE: mode,
      SANDBOT_TEST_CONTAINER_LOG: cliLogFile,
      SANDBOT_TEST_CONTAINER_APP_ROOT: appRootDir
    },
    stdio: ['ignore', 'pipe', 'pipe']
  })
  proc.stdout.on('data', (d) => { appLog += d.toString() })
  proc.stderr.on('data', (d) => { appLog += d.toString() })
  return {
    proc,
    dataDir,
    cliLogFile,
    getAppLog: () => appLog,
    stop: () => stopAppHard(proc)
  }
}

// ---- CDP ----
const httpJson = async (port, path) => (await fetch(`http://127.0.0.1:${port}${path}`).then((r) => r.json()))
async function openCdp(url) {
  const sock = new WebSocket(url)
  await new Promise((res, rej) => { sock.onopen = res; sock.onerror = rej })
  let id = 0
  const waits = new Map()
  sock.onmessage = (m) => {
    const v = JSON.parse(m.data)
    if (v.id && waits.has(v.id)) { const w = waits.get(v.id); waits.delete(v.id); v.error ? w.rej(new Error(v.error.message)) : w.res(v.result) }
  }
  return {
    send: (method, params = {}) => new Promise((res, rej) => {
      const mid = ++id
      waits.set(mid, { res, rej })
      sock.send(JSON.stringify({ id: mid, method, params }))
    }),
    close: () => { try { sock.close() } catch { /* già chiusa */ } }
  }
}
async function waitForPage(port, predicate, timeoutMs = 40_000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    try {
      const list = await httpJson(port, '/json/list')
      const target = list.find((t) => t.type === 'page' && predicate(t))
      if (target) return await openCdp(target.webSocketDebuggerUrl)
    } catch { /* il debugger non è ancora su */ }
    if (Date.now() > deadline) return null
    await sleep(250)
  }
}
const pageEval = async (page, expr) => {
  const r = await page.send('Runtime.evaluate', {
    expression: `((async () => { ${expr} })())`,
    awaitPromise: true,
    returnByValue: true
  })
  if (r.exceptionDetails) throw new Error('eccezione nel renderer: ' + JSON.stringify(r.exceptionDetails.exception?.description ?? r.exceptionDetails).slice(0, 400))
  return r?.result?.value
}
const waitDom = async (page, exprTrue, timeoutMs = 30_000, step = 300) => {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    if (await pageEval(page, `return !!(${exprTrue})`).catch(() => false)) return true
    if (Date.now() > deadline) return false
    await sleep(step)
  }
}
/** fase onboarding-a: al primo avvio c'è la GUIDA a tutta finestra — la si
 *  attraversa (benvenuto → modello saltato → autorizzazioni «Chiedi prima»)
 *  per avere la shell vera con le Impostazioni; se la guida non c'è, no-op. */
const crossOnboardingGuide = async (page) => {
  if (!(await waitDom(page, `!!document.querySelector('[data-testid="guide-step-welcome"]')`, 20_000))) return true
  const click = (testid) => pageEval(page, `
    const el = document.querySelector('[data-testid=${JSON.stringify(testid)}]')
    if (!el) throw new Error('elemento non trovato: ' + ${JSON.stringify(testid)})
    el.click()
    return 'cliccato'
  `)
  await click('guide-continue')
  if (!(await waitDom(page, `!!document.querySelector('[data-testid="guide-step-model"]')`, 10_000))) return false
  await click('guide-skip')
  if (!(await waitDom(page, `!!document.querySelector('[data-testid="guide-step-approvals"]')`, 10_000))) return false
  // le autorizzazioni si SALTANO: questa sonda semina il suo approvals.mode
  // nei dati (per esempio «never») e la guida non deve sovrascriverlo
  await click('guide-skip')
  return waitDom(page, `!!document.querySelector('form textarea')`, 20_000)
}

/** Apre le Impostazioni con ⌘, (input TRUSTED) e aspetta la colonna delle sezioni. */
const openSettings = async (page) => {
  const NAV = `!!document.querySelector('[role="dialog"] nav button')`
  for (let attempt = 0; attempt < 3; attempt++) {
    await page.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: ',', code: 'Comma', windowsVirtualKeyCode: 188, nativeVirtualKeyCode: 188, modifiers: 4 })
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ',', code: 'Comma', windowsVirtualKeyCode: 188, nativeVirtualKeyCode: 188, modifiers: 4 })
    if (await waitDom(page, NAV, 5000)) return true
  }
  return false
}
const shot = (page, name) => page.send('Page.captureScreenshot', { format: 'png' }).then((r) => {
  writeFileSync(join(SHOTS, name), Buffer.from(r.data, 'base64'))
  log('cattura', name)
})

/** Il testo della riga di stato del motore (+ i bottoni visibili della riga). */
const engineFacts = (page) => pageEval(page, `return (() => {
  const sec = document.querySelector('[data-testid="engine-section"]')
  if (!sec) return null
  const txt = sec.querySelector('[data-testid="engine-status-text"]')
  const btns = [...sec.querySelectorAll('button')].filter((b) => b.offsetParent !== null).map((b) => b.textContent.trim())
  const hint = document.querySelector('[data-testid="engine-install-hint"]')
  return {
    status: txt ? txt.textContent.trim() : null,
    buttons: btns,
    hasGithubLink: !!(hint && hint.querySelector('a') && hint.querySelector('a').href.includes('github.com/apple/container/releases')),
    autoActive: btns.includes('Automatico')
  }
})()`)

/** I fatti della sezione «Spazio su disco»: righe, dimensioni, bottoni. */
const diskFacts = (page) => pageEval(page, `return (() => {
  const sec = document.querySelector('[data-testid="disk-space-section"]')
  if (!sec) return null
  const rows = [...sec.querySelectorAll('[data-testid^="disk-space-"]')].filter((el) => el.dataset.testid !== 'disk-space-section' && el.dataset.testid !== 'disk-space-error').map((el) => ({
    id: el.dataset.testid.replace('disk-space-', ''),
    text: el.querySelector('p') ? el.querySelector('p').textContent.trim() : '',
    size: el.querySelectorAll('p')[1] ? el.querySelectorAll('p')[1].textContent.trim() : '',
    disabled: el.querySelector('button') ? el.querySelector('button').disabled : null,
    action: el.querySelector('button') ? el.querySelector('button').textContent.trim() : ''
  }))
  return rows
})()`)

/** Il click del bottone di una riga (per testid della riga). */
const clickRowAction = (page, rowId) => pageEval(page, `
  const row = document.querySelector('[data-testid="disk-space-${rowId}"]')
  if (!row) return { ok: false, why: 'riga non trovata' }
  const btn = row.querySelector('button')
  if (!btn) return { ok: false, why: 'bottone non trovato' }
  if (btn.disabled) {
    const rows = [...document.querySelectorAll('[data-testid^="disk-space-"]')].map((el) => ({ id: el.dataset.testid, size: el.querySelectorAll('p')[1]?.textContent.trim() ?? '' }))
    const err = document.querySelector('[data-testid="disk-space-error"]')?.textContent?.trim() ?? ''
    return { ok: false, why: 'bottone DISABILITATO', rows, err }
  }
  btn.click()
  return { ok: true }
`)

/** Aspetta che nel log della CLI finta compaia un argv che soddisfa il predicato. */
const waitForArgv = async (cliLogFile, pred, timeoutMs = 20_000) => {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    if (readCliLog(cliLogFile).some(pred)) return true
    if (Date.now() > deadline) return false
    await sleep(300)
  }
}

/** Un argv che TOGLIE l'immagine del box (image delete/rm col NOSTRO tag). */
const isImageRemove = (argv) => argv[0] === 'image' && (argv[1] === 'delete' || argv[1] === 'rm') && String(argv[2] ?? '').startsWith('sandbot-box:')
/** Un argv che TOGLIE un volume (volume delete/rm). */
const isVolumeRemove = (argv) => argv[0] === 'volume' && (argv[1] === 'delete' || argv[1] === 'rm')
/** Un argv di pulizia SICURA (image prune senza -a, o builder prune). */
const isSafePrune = (argv) => (argv[0] === 'image' && argv[1] === 'prune' && !argv.includes('-a')) || (argv[0] === 'builder' && argv[1] === 'prune')

// ---- i quattro stati della CLI finta ----
const GIRI = [
  { mode: 'not-installed', expect: (f) => f.status.includes('Da installare') && f.hasGithubLink },
  { mode: 'stopped', expect: (f) => f.status.includes('Spento') && f.buttons.includes('Accendi') },
  { mode: 'kernel-missing', expect: (f) => f.status.includes('kernel') && f.buttons.includes('Installa il kernel') },
  { mode: 'ready', expect: (f) => f.status.includes('Pronto') && f.status.includes('Apple container') }
]

let app = null
try {
  // nessuna app né daemon di prove precedenti in giro (porte e carico): si
  // parte puliti — PRIMA le app, che altrimenti RISPAWNANO i loro daemon
  {
    const apps = await stopProbeApps()
    const pre = await stopProbeDaemons(PREFIX)
    if (apps > 0 || pre.found > 0) log(`pulizia iniziale: ${apps} app e ${pre.found} daemon lasciati da corse precedenti, chiusi`)
  }
  for (let giro = 0; giro < GIRI.length; giro++) {
    const { mode, expect } = GIRI[giro]
    log(`--- giro ${giro + 1}/4: CLI finta «${mode}» ---`)
    app = launchApp(mode, giro)
    const port = DEBUG_PORT_BASE + giro
    let page = await waitForPage(port, (t) => (t.url ?? '').startsWith('http') || (t.url ?? '').startsWith('homun://'))
    if (!page) throw new Error(`nessuna pagina app (${mode}): log:\n${app.getAppLog().slice(-1500)}`)
    if (!(await waitDom(page, `typeof window.sandbot !== 'undefined'`, 40_000))) throw new Error('window.sandbot non disponibile')
    if (!(await crossOnboardingGuide(page))) throw new Error(`la guida del primo avvio non si attraversa (${mode})`)
    if (!(await openSettings(page))) throw new Error(`le Impostazioni non si aprono (${mode})`)

    // la riga «Computer dei bot»: testo e azioni dello stato
    if (!(await waitDom(page, `!!document.querySelector('[data-testid="engine-status-text"]') && document.querySelector('[data-testid="engine-status-text"]').textContent.trim().length > 3`, 25_000))) {
      check(`BX5 ${mode}: la riga «Computer dei bot» esiste e dice lo stato`, false, 'testo mancante')
    } else {
      // la sonda del daemon può metterci un attimo: si aspetta che il testo
      // diventi STABILE su uno degli stati attesi
      let f = null
      for (let i = 0; i < 40; i++) {
        f = await engineFacts(page)
        if (f && f.status !== 'Sto guardando…' && !/checking/i.test(f.status ?? '')) break
        await sleep(500)
      }
      check(`BX5 ${mode}: la riga «Computer dei bot» dice lo stato giusto in parole`, !!f && expect(f), JSON.stringify(f))
      check(`BX5 ${mode}: il selettore mostra Automatico/Apple container/Docker`, f?.autoActive === true, `bottoni: ${JSON.stringify(f?.buttons)}`)
    }
    await shot(page, `engine-${mode}.png`)
    page.close()
    await app.stop()
    await sleep(1200)
    const d = await stopProbeDaemons(PREFIX)
    log(`daemon dopo ${mode}: ${d.found} trovati, ${d.closed} chiusi, ${d.left} rimasti`)
  }

  // ---- il giro READY completo: Spazio su disco + le tre azioni ----
  log('--- giro 5/5: le azioni di «Spazio su disco» (CLI finta pronta) ---')
  const giro = 4
  app = launchApp('ready', giro)
  // BAV: il mondo del df della finta severa — l'immagine ESISTE (c'è una
  // build nel suo log) e i TRE volumi pure: il df Apple (BAV2) dice byte
  // VERI, non le voci Type/Size di Docker. (DOPO launchApp: il lancio
  // ricrea il log da zero.)
  {
    const seed = (argv) => spawnSync(process.execPath, [FAKE_SRC, ...argv], {
      encoding: 'utf8',
      env: { PATH: process.env.PATH, SANDBOT_TEST_CONTAINER_MODE: 'ready', SANDBOT_TEST_CONTAINER_LOG: app.cliLogFile }
    })
    seed(['build', '-t', 'sandbot-box:abab9640c765', '.'])
    for (const v of ['sandbot-box', 'sandbot-plugins', 'sandbot-browser']) seed(['volume', 'create', v])
  }
  const port = DEBUG_PORT_BASE + giro
  let page = await waitForPage(port, (t) => (t.url ?? '').startsWith('http') || (t.url ?? '').startsWith('homun://'))
  if (!page) throw new Error('nessuna pagina app (ready-azioni): log:\n' + app.getAppLog().slice(-1500))
  if (!(await waitDom(page, `typeof window.sandbot !== 'undefined'`, 40_000))) throw new Error('window.sandbot non disponibile')
  if (!(await crossOnboardingGuide(page))) throw new Error('la guida del primo avvio non si attraversa (ready-azioni)')
  if (!(await openSettings(page))) throw new Error('le Impostazioni non si aprono (ready-azioni)')
  if (!(await waitDom(page, `!!document.querySelector('[data-testid="disk-space-section"]')`, 25_000))) {
    throw new Error('la sezione «Spazio su disco» non compare')
  }
  // le dimensioni FINTE del df della CLI finta
  let rows = null
  for (let i = 0; i < 40 && !rows; i++) {
    const r = await diskFacts(page)
    if (r && r.some((x) => x.size && x.size !== '—')) rows = r
    else await sleep(500)
  }
  const by = Object.fromEntries((rows ?? []).map((r) => [r.id, r]))
  const daemonTail = () => { try { return readFileSync(join(app.dataDir, 'data', 'daemon.log'), 'utf8').slice(-1500) } catch { return '(niente daemon.log)' } }
  check('BX5 Spazio su disco: le CINQUE righe ci sono', (rows ?? []).length === 5, JSON.stringify((rows ?? []).map((r) => r.id)) + '\ndaemon.log:\n' + daemonTail())
  // U4 (fase prima-release, 16/11, commit 8f355a9c7, decisione di Fabio in
  // prompts/fase-prima-release.md «U4 — Libera spazio libera davvero»; DOPO il
  // 15/11 di questa sonda): la riga «recuperabile» NON è più la somma grezza
  // del df (images.reclaimable 244 MB + cache + container fermi), è la stima
  // della pulizia SICURA di Apple — appleCleanupReclaimableBytes in
  // src/main/sandbox/disk-space.ts: SOLO containers.reclaimable, e SOLO se
  // TUTTI i container fermi sono builder; le immagini non si contano. Qui
  // l'unico fermo è il box, che non è un builder → 0 kB (test U4 «con il BOX
  // fermo … NON si conta: 0»). La CLI finta è già la forma VERA della fixture
  // system-df-json (images.reclaimable 244289536 e containers.reclaimable 0 in
  // entrambe): vecchia era l'aspettativa della sonda, non la lettura dell'app.
  check('BAV5 le dimensioni del df APPLE (forma vera: oggetto con sizeInBytes): immagine 1.3 GB, file dei bot 120 MB, recuperabile 0 kB (U4: l\'unico fermo è il box, non un builder)',
    by['box-image']?.size === '1.3 GB' && by['box-files']?.size === '120 MB' && by.reclaimable?.size === '0 kB',
    `immagine=${by['box-image']?.size} file=${by['box-files']?.size} recuperabile=${by.reclaimable?.size}`)
  // lo 0 kB è la DECISIONE presa dall'elenco dei container (applePsArgv: «ls -a
  // --format json»), non un df non letto: la CLI finta deve aver ricevuto il
  // df E l'elenco
  check('BAV5/U4 la stima nasce dal df e dall\'elenco dei container: la CLI finta ha ricevuto «system df --format json» e «ls -a --format json»',
    (() => { const seen = readCliLog(app.cliLogFile).map((argv) => argv.join(' ')); return seen.includes('system df --format json') && seen.includes('ls -a --format json') })(),
    JSON.stringify(readCliLog(app.cliLogFile).map((argv) => argv.join(' ')).filter((a) => a.startsWith('ls ') || a.startsWith('system ')).slice(-4)))
  check('BX5 senza modelli installati le righe modello restano senza dimensione (bottone spento)',
    by.model?.size === '—' && by.model?.disabled === true && by['memory-model']?.size === '—' && by['memory-model']?.disabled === true,
    `model=${by.model?.size}/${by.model?.disabled} memoria=${by['memory-model']?.size}/${by['memory-model']?.disabled}`)

  // le conferme si accettano tutte (il testo giusto lo provano i test del renderer)
  await pageEval(page, 'window.confirm = () => true; return true')

  // «Libera spazio»: SOLO pulizia sicura
  {
    const cliLog = app.cliLogFile
    const before = readCliLog(cliLog).length
    void before
    const clicked = await clickRowAction(page, 'reclaimable')
    check('BX5 «Libera spazio» si può cliccare (riga recuperabile attiva)', clicked?.ok === true, String(clicked?.why ?? ''))
    const got = await waitForArgv(cliLog, isSafePrune)
    const all = readCliLog(cliLog)
    check('BX5 «Libera spazio» → la CLI finta riceve SOLO pulizia sicura (prune)', got === true, JSON.stringify(all.slice(-4)))
    check('BX5 «Libera spazio» NON tocca né l\'immagine né i volumi', !all.some(isImageRemove) && !all.some(isVolumeRemove), 'nessun image delete / volume delete nel log')
    await waitDom(page, `!!document.querySelector('[data-testid="disk-space-reclaimable"]')`, 5000).catch(() => undefined)
  }

  // «Rimuovi» l'immagine: STOP + DELETE DELL'IMMAGINE, MAI i volumi
  {
    const cliLog = app.cliLogFile
    const clicked = await clickRowAction(page, 'box-image')
    check('BX5 «Rimuovi» l\'immagine si può cliccare', clicked?.ok === true, String(clicked?.why ?? ''))
    const gotRemove = await waitForArgv(cliLog, isImageRemove)
    const all = readCliLog(cliLog)
    const gotStop = all.some((argv) => argv[0] === 'stop' && argv[1] === 'sandbot-box')
    check('BX5 «Rimuovi» l\'immagine → STOP del box e DELETE dell\'immagine (col NOSTRO tag)', gotRemove && gotStop, JSON.stringify(all.filter((a) => a[0] === 'stop' || a[0] === 'image').slice(-4)))
    check('BX5 «Rimuovi» l\'immagine NON tocca i volumi', !all.some(isVolumeRemove), 'nessun volume delete nel log')
  }

  // «Elimina i file dei bot»: CONFERMA e poi la DELETE dei volumi
  {
    const cliLog = app.cliLogFile
    const clicked = await clickRowAction(page, 'box-files')
    check('BX5 «Elimina i file dei bot» si può cliccare', clicked?.ok === true, String(clicked?.why ?? ''))
    const gotVolume = await waitForArgv(cliLog, (argv) => isVolumeRemove(argv) && argv.includes('sandbot-box'))
    const all = readCliLog(cliLog)
    const gotRm = all.some((argv) => (argv[0] === 'rm' || argv[0] === 'delete') && argv.includes('sandbot-box'))
    check('BX5 «Elimina i file dei bot» → rimozione del container e DELETE del volume del box', gotVolume && gotRm, JSON.stringify(all.filter((a) => a[0] === 'rm' || a[0] === 'volume').slice(-4)))
  }

  await shot(page, 'spazio-dopo-azioni.png')
  page.close()

  // ---- BR (fase box-rete): la rete del box — none ISOLATA e VERIFICATA, e il cambio che RICREA ----
  // Tre giri con la sandbox PILOTA (sandbox.mode=box, motore apple-container,
  // rete scelta nel DB) e un TURNO VERO del bot (provider finto su 127.0.0.1):
  // la CLI finta ricorda container e reti NEL SUO LOG, quindi il giro 2 vede
  // il box nato bridge del giro 1 e lo RICREA su homun-box-isolated.
  log('--- BR: la rete del box (none isolata, cambio che ricrea) ---')
  const chatRequests = []
  const replies = []
  // CCK2 (fase computer-card-correzioni): la reply SCRIPTATA PER FORMA — la
  // RICHIESTA decide cosa ricevere, non la posizione in coda (vedi b2)
  let scriptReply = null
  const providerServer = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    if (req.method === 'POST' && url.pathname.endsWith('/chat/completions')) {
      let body = ''
      req.on('data', (c) => (body += c))
      req.on('end', async () => {
        chatRequests.push(JSON.parse(body))
        const scripted = scriptReply ? scriptReply(JSON.parse(body)) : null
        const next = scripted ?? replies.shift() ?? { text: 'ok' }
        // CC (fase computer-card): una risposta può RITARDARE di qualche
        // secondo — tiene il turno del bot APERTO mentre un tool gira, così
        // la card «Computer» si legge DURANTE l'attività
        if (next.delayMs) await sleep(next.delayMs)
        res.writeHead(200, { 'content-type': 'text/event-stream' })
        const chunk = (delta, finish = null) =>
          res.write(`data: ${JSON.stringify({ id: 'chatcmpl-finto', object: 'chat.completion.chunk', created: 1, model: 'finto', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`)
        chunk({ role: 'assistant', content: '' })
        if (next.text) chunk({ content: next.text })
        for (const [i, tc] of (next.toolCalls ?? []).entries()) {
          chunk({ tool_calls: [{ index: i, id: `call_${i}`, type: 'function', function: { name: tc.name, arguments: JSON.stringify(tc.arguments) } }] })
        }
        chunk({}, next.toolCalls ? 'tool_calls' : 'stop')
        res.write('data: [DONE]\n\n')
        res.end()
      })
      return
    }
    res.writeHead(404).end()
  })
  await new Promise((r) => providerServer.listen(0, '127.0.0.1', r))
  const providerPort = providerServer.address().port
  const pushTool = (name, args) => replies.push({ toolCalls: [{ name, arguments: args }] })
  const pushText = (text) => replies.push({ text })
  /** CC: una risposta libera (col delayMs che tiene il turno aperto). */
  const pushReply = (r) => replies.push(r)

  /** L'app col box PILOTATO: settings seminati nel DB, log della CLI finta scelto, env extra a piacere.
   *  CCK2: noSeed=true RIAPRE l'app sugli STESSI dati senza toccare il DB né il
   *  log della CLI (il daemon VIVO ce li ha aperti: la finestra si riapre come
   *  farebbe l'app dal Dock, col daemon più VECCHIO della finestra). */
  const launchBoxApp = (giro, opts) => {
    const dataDir = join(TMP, `data-br-${giro}`)
    mkdirSync(join(dataDir, 'data'), { recursive: true })
    if (!opts.noSeed) {
      const db = new DatabaseSync(join(dataDir, 'data', 'sandbot.db'))
      db.exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)')
      db.exec('CREATE TABLE IF NOT EXISTS agents (id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT DEFAULT \'\', provider_id TEXT, model TEXT, status TEXT DEFAULT \'offline\', unread INTEGER DEFAULT 0, created_at INTEGER)')
      db.prepare('INSERT OR REPLACE INTO settings(key, value) VALUES (?, ?)').run(
        'providers',
        JSON.stringify([{ id: 'finto', name: 'Finto (locale)', kind: 'openai-compatible', baseUrl: `http://127.0.0.1:${providerPort}/v1`, apiKey: 'k', enabled: true }])
      )
      db.prepare('INSERT OR REPLACE INTO settings(key, value) VALUES (?, ?)').run('sandbox.engine', '"apple-container"')
      db.prepare('INSERT OR REPLACE INTO settings(key, value) VALUES (?, ?)').run('sandbox.mode', '"box"')
      db.prepare('INSERT OR REPLACE INTO settings(key, value) VALUES (?, ?)').run('sandbox.network', JSON.stringify(opts.network))
      // i turni della sonda non chiedono approvazioni: si scrive un FILE del
      // bot (nessun comando da approvare, nessun output da aspettare)
      db.prepare('INSERT OR REPLACE INTO settings(key, value) VALUES (?, ?)').run('approvals.mode', '"never"')
      // fase guida: la guida ora CHIEDE i permessi (niente più Salta), e la
      // scelta scriverebbe approvals.mode sopra il «never» seminato. Questa
      // sonda non prova la guida (c'è la sua, fase-onboarding-a-probe): si
      // semina un principal GIÀ fatto con modello pronto, e la guida non parte
      db.prepare('INSERT OR REPLACE INTO settings(key, value) VALUES (?, ?)').run('models.main', JSON.stringify({ providerId: 'finto', model: 'finto', thinking: null }))
      db.prepare('INSERT OR REPLACE INTO settings(key, value) VALUES (?, ?)').run('onboarding.done', 'true')
      db.prepare('INSERT OR REPLACE INTO agents(id, name, description, status, unread, created_at) VALUES (?, ?, ?, ?, 0, ?)').run('agent_main', 'Bot', '', 'idle', Date.now())
      db.prepare('INSERT OR REPLACE INTO settings(key, value) VALUES (?, ?)').run('mainAgentId', '"agent_main"')
      // CC (fase computer-card): un box.setup seminato fa RIPARTIRE la
      // preparazione al boot (resumeAtBoot) — awaiting-installer resta FERMA
      // ad aspettare l'utente: la card «Computer» dice «In preparazione»
      if (opts.setupPhase) {
        db.prepare('INSERT OR REPLACE INTO settings(key, value) VALUES (?, ?)').run(
          'box.setup',
          JSON.stringify({ phase: opts.setupPhase, bytes: null, total: null, buildPhase: null, error: null, startedAt: Date.now(), neededBytes: null, skipped: [], phaseStartedAt: null })
        )
      }
      db.close()
    }
    const cliLogFile = opts.cliLogFile
    let appLog = ''
    const proc = spawn(ELECTRON, ['.', `--remote-debugging-port=${DEBUG_PORT_BASE + giro}`], {
      cwd: ROOT,
      env: {
        HOME: process.env.HOME,
        PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
        SANDBOT_TEST_USER_DATA: dataDir,
        SANDBOT_TEST_FAKE_KEYCHAIN: join(dataDir, 'keychain-finta.json'),
        SANDBOT_TEST_FAKE_SAFESTORAGE: join(dataDir, 'safestorage-finta.json'),
        SANDBOT_TEST_CONTAINER_CLI: FAKE_CLI,
        SANDBOT_TEST_CONTAINER_MODE: opts.mode ?? 'ready',
        SANDBOT_TEST_CONTAINER_LOG: cliLogFile,
        // OBV5: l'appRoot di prova della CLI finta (accanto al suo log)
        SANDBOT_TEST_CONTAINER_APP_ROOT: `${cliLogFile}-app-root`,
        ...(opts.extraEnv ?? {})
      },
      stdio: ['ignore', 'pipe', 'pipe']
    })
    proc.stdout.on('data', (d) => { appLog += d.toString() })
    proc.stderr.on('data', (d) => { appLog += d.toString() })
    // CCK2: stopHard chiude l'app e la ASPETTA davvero (SIGTERM, 3 s, SIGKILL)
    // — il daemon NON si tocca: deve restare VIVO per la finestra riaperta
    return {
      proc, dataDir, cliLogFile, getAppLog: () => appLog,
      stop: () => { try { proc.kill('SIGTERM') } catch { /* già via */ } },
      stopHard: () => stopAppHard(proc)
    }
  }

  /** Apre la pagina dell'app GIÀ lanciata (debug, finestra, guida, focus). */
  const openBotUi = async (giro) => {
    const port = DEBUG_PORT_BASE + giro
    const page = await waitForPage(port, (t) => (t.url ?? '').startsWith('http') || (t.url ?? '').startsWith('homun://'))
    if (!page) throw new Error(`nessuna pagina app (giro ${giro}): log:\n${app.getAppLog().slice(-1500)}`)
    if (!(await waitDom(page, `typeof window.sandbot !== 'undefined'`, 40_000))) throw new Error('window.sandbot non disponibile')
    // fase onboarding-a: la guida del primo avvio va attraversata anche qui
    if (!(await crossOnboardingGuide(page))) throw new Error('la guida del primo avvio non si attraversa')
    if (await waitDom(page, `!!document.querySelector('[data-testid="focus-dismiss"]')`, 8_000)) {
      await pageEval(page, `document.querySelector('[data-testid="focus-dismiss"]').click(); return 'chiusa'`)
    }
    return page
  }

  /** Collega il bot al provider finto e prepara il compositore (1440×900). */
  const connectBot = async (page) => {
    const rpc = (callExpr) => pageEval(page, `return await window.sandbot.${callExpr}`)
    const agents = await rpc('listAgents()')
    if (!agents?.[0]) throw new Error('nessun bot')
    await rpc(`updateAgent(${JSON.stringify(agents[0].id)}, ${JSON.stringify({ providerId: 'finto', model: 'finto' })})`)
    await page.send('Page.reload')
    if (!(await waitDom(page, `!!document.querySelector('form textarea')`, 25_000))) throw new Error('compositore non pronto')
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, mobile: false, deviceScaleFactor: 2 })
    await sleep(700)
  }

  /** MANDA un messaggio in chat (setter nativo + Enter). */
  const sendChat = (page, userText) => pageEval(page, `
    const ta = document.querySelector('form textarea')
    if (!ta) throw new Error('compositore non trovato')
    const set = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set
    set.call(ta, ${JSON.stringify(userText)})
    ta.dispatchEvent(new Event('input', { bubbles: true }))
    await new Promise((r) => setTimeout(r, 120))
    ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    return 'inviato'
  `)

  /** Aspetta la risposta del bot che chiude il turno (testo scriptato). */
  const waitBotReply = async (page, giro, replyWhen) => {
    const seen = await waitDom(page, `[...document.querySelectorAll('div')].some((d) => d.textContent.trim() === ${JSON.stringify(replyWhen)})`, 60_000)
    if (!seen) {
      const chatText = await pageEval(page, `return document.body.innerText.slice(0, 1200)`).catch(() => '(chat illeggibile)')
      throw new Error(`la risposta del bot non è arrivata (giro ${giro}) — richieste al provider: ${chatRequests.length}; chat:\n${chatText}\n--- log app:\n${app.getAppLog().slice(-1200)}`)
    }
    await sleep(600)
    return true
  }

  /** Apre l'app, collega il bot al provider finto e MANDA un messaggio in chat. */
  const boxTurn = async (giro, opts, userText, replyWhen) => {
    app = launchBoxApp(giro, opts)
    const page = await openBotUi(giro)
    await connectBot(page)
    await sendChat(page, userText)
    // la risposta del bot chiude il turno (il testo atteso arriva col reply scriptato)
    await waitBotReply(page, giro, replyWhen)
    return page
  }

  // BR-A: il box nasce in BRIDGE (stato nel log della CLI finta)
  const brLog = join(TMP, 'cli-br.jsonl')
  try { rmSync(brLog) } catch { /* nuovo giro */ }
  {
    pushTool('write-file', { path: 'rete-prova-bridge.txt', content: 'bridge' })
    pushText('Fatto in bridge.')
    const page = await boxTurn(10, { network: 'bridge', cliLogFile: brLog }, 'Scrivi il file rete-prova-bridge.txt', 'Fatto in bridge.')
    const log = readCliLog(brLog)
    const run = log.find((a) => a[0] === 'run' && a.includes('-d'))
    check('BR il box nasce in bridge sulla rete homun-box', !!run && run[run.indexOf('--network') + 1] === 'homun-box', JSON.stringify(run?.slice(0, 10)))
    check('BR in bridge NESSUN --no-dns e nessun isolamento', !run.includes('--no-dns') && !log.some((a) => a[0] === 'exec' && a[1] === '-u' && a[2] === '0'), 'bridge non isola')
    const hasPath = (argv, name) => argv.some((x) => typeof x === 'string' && x.includes(name))
    check('BR la scrittura del bot è girata nel box', log.some((a) => a[0] === 'exec' && hasPath(a, 'rete-prova-bridge.txt')), 'nessun exec di scrittura')
    await shot(page, 'br-box-bridge-turno.png')
    page.close()
  }
  await app.stop()
  await sleep(1200)
  await stopProbeDaemons(PREFIX)

  // BR-B: si passa a NONE a app RIAPERTA (stesso log): il box bridge si RICREA
  // su homun-box-isolated, con link down e VERIFICA
  {
    const beforeBridge = readCliLog(brLog).length
    pushTool('write-file', { path: 'rete-prova-none.txt', content: 'none' })
    pushText('Fatto in none.')
    const page = await boxTurn(11, { network: 'none', cliLogFile: brLog }, 'Scrivi il file rete-prova-none.txt', 'Fatto in none.')
    const log = readCliLog(brLog)
    const after = log.slice(beforeBridge)
    const ricreato = after.find((a) => a[0] === 'run' && a.includes('-d'))
    check('BR5a none: il run -d porta --network homun-box-isolated --no-dns',
      !!ricreato && ricreato[ricreato.indexOf('--network') + 1] === 'homun-box-isolated' && ricreato.includes('--no-dns'),
      JSON.stringify(ricreato?.slice(0, 12)))
    check('BR5b la CLI finta registra il link down COME ROOT e la verifica operstate',
      after.some((a) => a[0] === 'exec' && a[1] === '-u' && a[2] === '0' && (a[a.indexOf('-c') + 1] ?? '').includes('ip link set')) &&
      after.some((a) => a[0] === 'exec' && a[1] === '-u' && a[2] === '0' && (a[a.indexOf('-c') + 1] ?? '').includes('operstate')),
      'manca il link down o la verifica')
    check('BR5c il passaggio bridge → none RICREA il box (rm del container, MAI dei volumi)',
      after.some((a) => a[0] === 'rm' && a.includes('sandbot-box')) && !after.some((a) => a[0] === 'volume' && (a[1] === 'rm' || a[1] === 'delete')),
      'rm del container atteso')
    check('BR5 la scrittura del bot gira anche nel box ISOLATO', after.some((a) => a[0] === 'exec' && a.some((x) => typeof x === 'string' && x.includes('rete-prova-none.txt'))), 'nessun exec di scrittura')
    await shot(page, 'br-bridge-none-ricreato.png')
    page.close()
  }
  await app.stop()
  await sleep(1200)
  await stopProbeDaemons(PREFIX)

  // BR-C: la VERIFICA FALLISCE (operstate = up): NESSUN box, l'errore in parole
  // nella chat del bot
  {
    const chatFrom = chatRequests.length
    const failLog = join(TMP, 'cli-br-fail.jsonl')
    try { rmSync(failLog) } catch { /* nuovo giro */ }
    pushTool('run-command', { command: 'echo non-partira' })
    pushText('Non riesco a isolare il computer del bot dalla rete: per sicurezza non l\'ho avviato.')
    const page = await boxTurn(12, { network: 'none', cliLogFile: failLog, extraEnv: { SANDBOT_TEST_CONTAINER_OPERSTATE: 'up' } }, 'Esegui echo non-partira', "Non riesco a isolare il computer del bot dalla rete: per sicurezza non l'ho avviato.")
    const log = readCliLog(failLog)
    const runAt = log.findIndex((a) => a[0] === 'run' && a.includes('-d'))
    const rmAt = log.findIndex((a) => a[0] === 'rm' && a.includes('sandbot-box'))
    // il giro usa un COMANDO vero: l'isolamento cade PRIMA di ogni exec del
    // bot, quindi il comando non deve MAI arrivare alla CLI
    check('BR5d verifica fallita: il box si è RIMOSSO (rm -f DOPO il run) e il comando NON è mai girato',
      runAt >= 0 && rmAt > runAt && !log.some((a) => a[0] === 'exec' && a.some((x) => typeof x === 'string' && x.includes('echo non-partira'))),
      `run=${runAt} rm=${rmAt}`)
    // l'errore IN PAROLE arriva al modello come risultato del tool: è la chat del bot
    const toolTexts = chatRequests
      .slice(chatFrom)
      .flatMap((r) => (r.messages ?? []).filter((m) => m.role === 'tool').map((m) => String(m.content)))
      .join('\n---\n')
    check('BR5e l\'errore in parole nella chat del bot («Non riesco a isolare…»)',
      toolTexts.includes('Non riesco a isolare il computer del bot dalla rete: per sicurezza non l\'ho avviato'),
      toolTexts.slice(0, 160))
    await shot(page, 'br-chat-errore-isolamento.png')
    page.close()
  }

  // ---- BRR (fase box-rete-riavvio): il box none FERMATO E RIPARTITO si
  // VERIFICA di nuovo ----
  // Il box none del giro BR-B è nel log della CLI finta, con le interfacce
  // GIÙ. Lo si FERMA (stop): il suo start sarà un BOOT NUOVO e le interfacce
  // tornano SU. Il comando del bot dopo: l'ensure del riuso VERIFICA, poi
  // link down e verifica di nuovo, e il comando GIRA.
  {
    log('--- BRR: il riavvio del box none (stop → comando del bot) ---')
    const stop = spawnSync(process.execPath, [FAKE_SRC, 'stop', 'sandbot-box'], {
      encoding: 'utf8',
      env: { ...process.env, SANDBOT_TEST_CONTAINER_MODE: 'ready', SANDBOT_TEST_CONTAINER_LOG: brLog }
    })
    if (stop.status !== 0) throw new Error(`lo stop del box non è riuscito: ${stop.stderr}`)
    const afterStop = readCliLog(brLog).length
    pushTool('write-file', { path: 'rete-prova-riavvio.txt', content: 'riavviato' })
    pushText('Fatto dopo il riavvio.')
    const page = await boxTurn(13, { network: 'none', cliLogFile: brLog }, 'Scrivi il file rete-prova-riavvio.txt', 'Fatto dopo il riavvio.')
    const after = readCliLog(brLog).slice(afterStop)
    const isRootExec = (a) => a[0] === 'exec' && a[1] === '-u' && a[2] === '0'
    const sh = (a) => (a[a.indexOf('-c') + 1] ?? '')
    const checkAt = after.map((a, i) => (isRootExec(a) && sh(a).includes('operstate') ? i : -1)).filter((i) => i >= 0)
    const downAt = after.findIndex((a) => isRootExec(a) && sh(a).includes('ip link set'))
    check('BRR il box FERMATO si RIUSA (nessun run -d nuovo, nessun rm) e il suo start è un BOOT NUOVO',
      after.some((a) => a[0] === 'start' && a.includes('sandbot-box')) && !after.some((a) => a[0] === 'run' && a.includes('-d')) && !after.some((a) => a[0] === 'rm'),
      JSON.stringify(after.filter((a) => ['start', 'run', 'rm'].includes(a[0])).map((a) => a.slice(0, 3))))
    check('BRR la verifica CADE sul boot, poi LINK DOWN e la verifica PASSA',
      downAt >= 0 && checkAt.length === 2 && checkAt[0] < downAt && checkAt[1] > downAt,
      `verifiche=${JSON.stringify(checkAt)} linkDown=${downAt}`)
    check('BRR e il comando del bot GIRA nel box riusato e ri-verificato',
      after.some((a) => a[0] === 'exec' && a.some((x) => typeof x === 'string' && x.includes('rete-prova-riavvio.txt'))),
      'nessun exec di scrittura')
    await shot(page, 'brr-riavvio-riuso-verificato.png')
    page.close()
  }
  // ---- BAV (fase box-apple-cli-vera): OGNI comando DUE volte di fila sullo
  // STESSO box — il caso che dal vivo moriva al secondo giro (volume create
  // non idempotente + sintassi Docker rifiutata). Quattro turni veri del
  // bot (provider finto su 127.0.0.1), tutti sullo stesso log della CLI
  // finta severa: shell due volte, file due volte. Il box nasce UNA volta e
  // non si tocca più: zero rm, zero run -d dopo la nascita, zero volume
  // create dopo il primo giro.
  {
    log('--- BAV: ogni comando DUE volte di fila sullo stesso box ---')
    const bavLog = join(TMP, 'cli-bav-due-volte.jsonl')
    try { rmSync(bavLog) } catch { /* nuovo giro */ }
    const nascitaDelBox = async () => {
      // il primo turno fa nascere il box (create del container e dei volumi)
      pushTool('run-command', { command: 'echo uno' })
      pushText('Fatto uno.')
      const page = await boxTurn(20, { network: 'bridge', cliLogFile: bavLog }, 'Esegui echo uno', 'Fatto uno.')
      await shot(page, 'bav-due-volte-1.png')
      page.close()
    }
    await nascitaDelBox()
    await app.stop()
    await sleep(1200)
    await stopProbeDaemons(PREFIX)

    const dopoNascita = readCliLog(bavLog).length
    const nati = readCliLog(bavLog).filter((a) => a[0] === 'run' && a.includes('-d'))
    check('BAV-due-volte: il box è nato UNA volta sola (run -d con --init, la help vera)', nati.length === 1 && nati[0].includes('--init'), JSON.stringify(nati.map((a) => a.slice(0, 4))))
    check('BAV-due-volte: alla nascita i volumi sono create-and-forget (poi MAI più)', readCliLog(bavLog).filter((a) => a[0] === 'volume' && a[1] === 'create').length === 3,
      JSON.stringify(readCliLog(bavLog).filter((a) => a[0] === 'volume')))

    // il SECONDO giro di comandi, due volte CIASCUNO, sullo stesso box
    pushTool('run-command', { command: 'echo due' })
    pushText('Fatto due.')
    let page = await boxTurn(21, { network: 'bridge', cliLogFile: bavLog }, 'Esegui echo due', 'Fatto due.')
    page.close()
    await app.stop()
    await sleep(1200)
    await stopProbeDaemons(PREFIX)
    pushTool('write-file', { path: 'due-volte-1.txt', content: 'prima' })
    pushText('Scritto una.')
    page = await boxTurn(22, { network: 'bridge', cliLogFile: bavLog }, 'Scrivi il file due-volte-1.txt', 'Scritto una.')
    page.close()
    await app.stop()
    await sleep(1200)
    await stopProbeDaemons(PREFIX)
    pushTool('write-file', { path: 'due-volte-2.txt', content: 'seconda' })
    pushText('Scritto due.')
    page = await boxTurn(23, { network: 'bridge', cliLogFile: bavLog }, 'Scrivi il file due-volte-2.txt', 'Scritto due.')
    await shot(page, 'bav-due-volte-2.png')
    page.close()

    const dopo = readCliLog(bavLog).slice(dopoNascita)
    const tutto = readCliLog(bavLog)
    check('BAV-due-volte: la SHELL gira DUE volte di fila sullo stesso box', tutto.some((a) => a[0] === 'exec' && a.some((x) => typeof x === 'string' && x.includes('echo uno'))) && dopo.some((a) => a[0] === 'exec' && a.some((x) => typeof x === 'string' && x.includes('echo due'))),
      'echo uno (nascita) / echo due (riuso)')
    check('BAV-due-volte: i FILE si scrivono DUE volte di fila sullo stesso box', dopo.some((a) => a[0] === 'exec' && a.some((x) => typeof x === 'string' && x.includes('due-volte-1.txt'))) && dopo.some((a) => a[0] === 'exec' && a.some((x) => typeof x === 'string' && x.includes('due-volte-2.txt'))),
      'due-volte-1.txt / due-volte-2.txt')
    check('BAV-due-volte: NESSUN volume create dopo la nascita (il caso che dal vivo moriva)', dopo.filter((a) => a[0] === 'volume' && a[1] === 'create').length === 0,
      JSON.stringify(dopo.filter((a) => a[0] === 'volume')))
    check('BAV-due-volte: il box non si TOCCA più (zero rm, zero run -d dopo la nascita)', dopo.some((a) => a[0] === 'rm') === false && dopo.some((a) => a[0] === 'run' && a.includes('-d')) === false,
      JSON.stringify(dopo.filter((a) => ['rm', 'run'].includes(a[0])).map((a) => a.slice(0, 3))))
  }
  // ---- BRV (fase box-apple-rete-vera): il browser del box verso il PROXY ----
  // Un turno vero col motore Apple in bridge e la CLI finta che dichiara la
  // RETE nella forma della fixture: il browser del bot riceve --proxy-server
  // http://<GATEWAY DICHIARATO DALLA FINTA>:<porta del SECONDO ASCOLTO> e il
  // secondo ascolto STA su quel gateway, MAI su 0.0.0.0 (si prova a
  // collegarsi: dal gateway sì, da un ALTRO indirizzo locale no). Il gateway
  // dichiarato in questa corsa è 127.0.0.1 (SANDBOT_TEST_CONTAINER_GATEWAY):
  // l'unico ascoltabile senza la vmnet attiva — come i test del proxy
  // iniettano l'host, la logica provata è QUALE indirizzo e QUALE porta; il
  // 192.168.128.1 della fixture lo prova il parse (BRV3) e la forma della
  // finta (BRV2).
  {
    log('--- BRV: il browser del box riceve il proxy al GATEWAY della rete ---')
    const brvLog = join(TMP, 'cli-brv-browser.jsonl')
    try { rmSync(brvLog) } catch { /* nuovo giro */ }
    const knob = { SANDBOT_TEST_CONTAINER_GATEWAY: '127.0.0.1', SANDBOT_TEST_CONTAINER_SUBNET: '127.0.0.0/8' }
    // il gateway che la FINTA dichiara (stesso env del turno, log a parte per
    // non toccare quello del giro): è la verità con cui confrontare i flag
    const declared = JSON.parse(spawnSync(process.execPath, [FAKE_SRC, 'network', 'inspect', 'homun-box'], {
      encoding: 'utf8',
      env: { ...process.env, SANDBOT_TEST_CONTAINER_MODE: 'ready', SANDBOT_TEST_CONTAINER_LOG: join(TMP, 'cli-brv-ask.jsonl'), ...knob }
    }).stdout)[0].status
    check('BRV la finta dichiara la rete nella FORMA della fixture (gateway e sottorete pilotati)', declared.ipv4Gateway === '127.0.0.1' && declared.ipv4Subnet === '127.0.0.0/8', JSON.stringify(declared))
    // il gruppo browser si ATTIVA alla prima chiamata («call it again»): la
    // chiamata DOPO gira davvero e arriva al launcher col --proxy-server. Se
    // ne spingono TRE: una la può consumare una richiesta spuria dell'app
    // (titolo/routine all'apertura della chat), una attiva il gruppo, una
    // gira — in ogni ordine il launcher parte almeno una volta
    const chatFrom = chatRequests.length
    pushTool('browser_open', { url: 'https://example.com/' })
    pushTool('browser_open', { url: 'https://example.com/' })
    pushTool('browser_open', { url: 'https://example.com/' })
    pushText('Browser fatto.')
    const page = await boxTurn(30, { network: 'bridge', cliLogFile: brvLog, extraEnv: knob }, 'Apri https://example.com/ nel browser', 'Browser fatto.')
    const turnTools = chatRequests
      .slice(chatFrom)
      .flatMap((r) => (r.messages ?? []).filter((m) => m.role === 'tool').map((m) => String(m.content).slice(0, 160)))
      .join(' | ')
    // il flag del launcher si legge dal registro degli SPAWN (il launcher MCP
    // gira senza l'env della finta: il suo argv non finisce nel log della
    // CLI). Lo script del wrapper porta CAPOLINEI: la riga dello spawn si
    // frantuma — ma --proxy-server e il suo valore sono CAMPI ADIACENTI,
    // restano nello stesso frammento
    const spawnLines = (() => {
      try {
        return readFileSync(SPAWN_ARGV_LOG, 'utf8').split('\n').filter((l) => l.includes('\u001e'))
      } catch {
        return []
      }
    })()
    const fields = spawnLines.find((l) => l.includes('--proxy-server'))?.split('\u001e').filter(Boolean) ?? []
    const pi = fields.indexOf('--proxy-server')
    const token = pi >= 0 ? String(fields[pi + 1] ?? '') : ''
    const m = /^http:\/\/(127\.0\.0\.1):(\d+)$/.exec(token)
    const why = `token=${token || '(nessuno)'} gateway dichiarato=${declared.ipv4Gateway} — tool del turno: ${turnTools || '(nessuno)'} (spawn visti: ${readSpawnArgv().length}; richieste: ${chatRequests.slice(chatFrom).map((r) => `${(r.messages ?? []).length}${(r.messages ?? []).at(-1)?.role === 'tool' ? 'T' : ''}`).join(' ')})`
    check('BRV il browser del box riceve --proxy-server=http://<gateway della finta>:<porta del secondo ascolto>',
      !!m && m[1] === declared.ipv4Gateway, why)
    // il SECONDO ASCOLTO sta sul gateway dichiarato (ci si collega), MAI su
    // 0.0.0.0 (da un ALTRO indirizzo locale si rifiuta: un ascolto su 0.0.0.0
    // accetterebbe anche lì)
    if (m) {
      const port = Number(m[2])
      const canConnect = (host, p, ms = 4000) => new Promise((resolve) => {
        const s = net.connect({ host, port: p })
        const done = (ok) => { try { s.destroy() } catch { /* già chiusa */ } resolve(ok) }
        s.setTimeout(ms, () => done(false))
        s.on('connect', () => done(true))
        s.on('error', () => done(false))
      })
      check('BRV il secondo ascolto STA sul gateway dichiarato (la porta risponde lì)', await canConnect(m[1], port), `connect ${m[1]}:${port}`)
      const otherIp = Object.values(os.networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal).map((a) => a.address)[0] ?? null
      check('BRV il secondo ascolto NON è su 0.0.0.0 (da un ALTRO indirizzo locale si rifiuta)',
        otherIp ? !(await canConnect(otherIp, port, 2500)) : true, otherIp ? `connect ${otherIp}:${port} rifiutato` : 'nessun altro indirizzo locale (saltato)')
      // e il daemon NON è passato per le vie d'uscita: niente EADDRNOTAVAIL
      // esaurito, niente errore in parole del gateway mancante
      const dlog = (() => { try { return readFileSync(join(app.dataDir, 'data', 'daemon.log'), 'utf8') } catch { return '' } })()
      check('BRV il daemon.log NON ha le vie d\'uscita (mai comparso / gateway non noto)', !dlog.includes('non è mai comparso') && !dlog.includes('non noti nemmeno dopo la rilettura'), dlog.slice(-400))
    }
    await shot(page, 'brv-browser-proxy-gateway.png')
    page.close()
  }

  // ---- CC (fase computer-card): la card «Computer» dice lo stato VERO del
  // computer del bot. Due lanci: (1) la PREPARAZIONE in corsa (box.setup
  // seminato ad awaiting-installer: riparte al boot e resta FERMA ad aspettare
  // l'utente) → «In preparazione»; (2) il box acceso col provider finto che
  // TIENE APERTO il turno qualche secondo (delayMs): durante un run-command
  // la card dice «Acceso / esegue un comando…» SENZA il testo del comando,
  // durante browser_open «Acceso» con la frase del browser; dopo il turno
  // «In attesa» e «Browser aperto» (l'evento screen dell'APERTURA, CC1); e
  // dopo «Rimuovi immagine» dalle Impostazioni la card dice «Spento». Il
  // browser del bot è il server MCP FINTO del repo (node nel PATH del
  // lancio), la CLI del motore resta la finta. Catture dei quattro stati,
  // chiaro e scuro, in docs/catture/computer-card/.
  {
    log('--- CC: la card «Computer» dice lo stato vero del computer del bot ---')
    const SHOTS_CC = join(ROOT, 'docs', 'catture', 'computer-card')
    mkdirSync(SHOTS_CC, { recursive: true })
    const shotCc = (page, name) => page.send('Page.captureScreenshot', { format: 'png' }).then((r) => {
      writeFileSync(join(SHOTS_CC, name), Buffer.from(r.data, 'base64'))
      log('cattura', name)
    })
    const dark = (page, on) => pageEval(page, `document.documentElement.classList.${on ? 'add' : 'remove'}('dark'); return true`)
    /** Il testo della card «Computer»: stato, riga sotto, tutto il testo. */
    const cardFacts = (page) => pageEval(page, `return (() => {
      const card = document.querySelector('[data-testid="bot-computer-card"]')
      if (!card) return null
      const status = card.querySelector('[data-testid="bot-computer-status"]')
      const line = card.querySelector('[data-testid="bot-computer-line"]')
      return { all: card.textContent.trim(), status: status ? status.textContent.trim() : '', line: line ? line.textContent.trim() : '' }
    })()`)
    const waitCard = async (page, pred, timeoutMs = 25_000) => {
      const deadline = Date.now() + timeoutMs
      for (;;) {
        const f = await cardFacts(page).catch(() => null)
        if (f && pred(f)) return f
        if (Date.now() > deadline) return null
        await sleep(300)
      }
    }

    // CC-1: la preparazione in corsa → «In preparazione», STABILE. Con la CLI
    // finta NOT-INSTALLED il setup ripartito resta AD AWAITING-INSTALLER per
    // davvero (aspetta il pacchetto: col motore pronto scavalcherebbe e
    // finirebbe in secondi, come il daemon.log della prima corsa)
    {
      const prepLog = join(TMP, 'cli-cc-prep.jsonl')
      try { rmSync(prepLog) } catch { /* nuovo giro */ }
      app = launchBoxApp(40, { network: 'bridge', cliLogFile: prepLog, setupPhase: 'awaiting-installer', mode: 'not-installed' })
      const page = await openBotUi(40)
      await connectBot(page)
      const f = await waitCard(page, (x) => x.status.includes('In preparazione'))
      check('CC durante la preparazione del computer la card dice «In preparazione»', !!f, JSON.stringify(await cardFacts(page).catch(() => null)))
      await shotCc(page, 'cc-preparazione-1440-chiaro.png')
      await dark(page, true)
      await shotCc(page, 'cc-preparazione-1440-scuro.png')
      await dark(page, false)
      page.close()
      await app.stop()
      await sleep(1200)
      await stopProbeDaemons(PREFIX)
    }

    // CC-2: i fatti dal vivo — comando, browser, rimozione dell'immagine
    {
      const ccLog = join(TMP, 'cli-cc-card.jsonl')
      try { rmSync(ccLog) } catch { /* nuovo giro */ }
      // il browser del bot: il server MCP FINTO del repo (serve `node` nel
      // PATH del daemon: il lancio di questa sonda gira col node della sonda)
      const ccEnv = {
        SANDBOT_TEST_FAKE_BROWSER_MCP: join(ROOT, 'scripts', 'fake-browser-mcp.mjs'),
        // CCK2: ogni chiamata al browser finto dura 3 s — la finestra
        // «Acceso» della card dura più dei suoi poll (300 ms), sempre
        PATH: `${dirname(process.execPath)}:/usr/bin:/bin:/usr/sbin:/sbin`,
        SANDBOT_TEST_FAKE_BROWSER_MCP_DELAY_MS: '3000'
      }
      app = launchBoxApp(41, { network: 'bridge', cliLogFile: ccLog, extraEnv: ccEnv })
      let page = await openBotUi(41)
      await connectBot(page)

      // a) il box nasce col primo comando; la risposta finale RITARDA: il
      // turno resta APERTO e la card si legge DURANTE il comando
      pushReply({ toolCalls: [{ name: 'run-command', arguments: { command: 'echo cc-komando-segreto-8721' } }] })
      pushReply({ text: 'Fatto il comando.', delayMs: 6_000 })
      await sendChat(page, 'Esegui echo cc-komando-segreto-8721')
      {
        const f = await waitCard(page, (x) => x.status.includes('Acceso'))
        check('CC durante un run-command la card dice «Acceso» con la riga «esegue un comando…»',
          !!f && f.line === 'esegue un comando…', JSON.stringify(f))
        check('CC il TESTO del comando NON compare MAI nella card (la chat lo mostra abbreviato, la card no)',
          !!f && !f.all.includes('cc-komando-segreto-8721'), JSON.stringify(f))
      }
      await waitBotReply(page, 41, 'Fatto il comando.')
      // b) fine turno, browser chiuso: «In attesa», senza riga
      {
        const f = await waitCard(page, (x) => x.status.includes('In attesa') && x.line === '')
        check('CC a box nato e bot fermo la card dice «In attesa» (senza riga)', !!f, JSON.stringify(f))
        await shotCc(page, 'cc-in-attesa-1440-chiaro.png')
        await dark(page, true)
        await shotCc(page, 'cc-in-attesa-1440-scuro.png')
        await dark(page, false)
      }

      // CCK2 (fase computer-card-correzioni): la FINESTRA RIAPRE col box GIÀ
      // ACCESO — il caso dell'app installata (daemon all'avvio del Mac,
      // finestra aperta dopo): il box NON cambia stato, NESSUN evento `box`
      // parte, la card lo può sapere SOLO rileggendo la RPC. Nessun comando
      // del bot in mezzo. Prima il Page.reload via CDP (la finestra che si
      // ricarica), poi la finestra NUOVA: l'app si chiude (SIGTERM, aspettata)
      // col daemon che RESTA VIVO (su macOS le finestre chiuse non fermano i
      // bot, §6.2) e si RIAPRE sugli stessi dati — come l'app dal Dock
      {
        await page.send('Page.reload')
        if (!(await waitDom(page, `!!document.querySelector('[data-testid="bot-computer-card"]')`, 25_000))) {
          throw new Error('la card «Computer» non torna dopo il Page.reload (CCK2)')
        }
        const f = await waitCard(page, (x) => x.status.includes('In attesa') && x.line === '', 8_000)
        check('CCK2 Page.reload col box GIÀ acceso: la card torna a «In attesa» DA SOLA, senza eventi né comandi', !!f,
          JSON.stringify(f ?? (await cardFacts(page).catch(() => null))))
      }
      {
        await app.stopHard()
        await sleep(1500)
        const vivi = findProbeDaemons(PREFIX)
        check('CCK2 la finestra chiusa NON ferma il daemon (il box resta acceso)', vivi.length >= 1,
          `${vivi.length} daemon di sviluppo vivi dopo la chiusura dell'app`)
        app = launchBoxApp(41, { network: 'bridge', cliLogFile: ccLog, extraEnv: ccEnv, noSeed: true })
        const page2 = await openBotUi(41)
        await connectBot(page2)
        const f = await waitCard(page2, (x) => x.status.includes('In attesa') && x.line === '', 15_000)
        check('CCK2 la finestra NUOVA (app riaperta, daemon sopravvissuto) trova il box GIÀ acceso: «In attesa» senza eventi', !!f,
          JSON.stringify(f ?? (await cardFacts(page2).catch(() => null))))
        page.close()
        page = page2
      }

      // b2) browser_open: la card «Acceso» con la frase del browser; dopo il
      // turno il browser resta APERTO → «In attesa» + «Browser aperto».
      // CCK2 (fase computer-card-correzioni): le reply del browser sono
      // SCRIPTATE PER FORMA (scriptReply), NON in coda. Con la coda, la
      // finestra RIAPERTA riparte col suo picco di richieste spurie (titolo,
      // presenza, routine) e una di loro poteva RUBARE la reply del
      // browser_open: apriva il browser PRIMA del turno, e il browser_open
      // dell'utente diventava un no-op Veloce (invisibile ai poll della
      // card), col turno che finiva pure nella guardia anti-loop delle
      // chiamate identiche — la marginalità della fase CC (50/51) diventava
      // sistematica col riavvio della finestra. Qui: il messaggio «Apri …»
      // dell'utente riceve il browser_open (se il gruppo non è attivo, la
      // chiamata lo ATTIVA e la successiva DEL TURNO gira DAVVERO col
      // browser ancora chiuso), le richieste spurie ricevono 'ok' e non
      // toccano niente, e la chiusura del turno RITARDA di 20 s — il turno
      // resta APERTO e la card si legge e si cattura DURANTE il browser
      replies.length = 0
      {
        let browserTurn = 0
        scriptReply = (r) => {
          const msgs = r.messages ?? []
          const last = msgs.at(-1)
          const isBrowserUser = !!last && last.role === 'user' && String(last.content ?? '').includes('Apri https://it.wikipedia.org')
          const turnGoing = browserTurn > 0 && !!last && last.role === 'tool'
          if (!isBrowserUser && !turnGoing) return null
          browserTurn += 1
          if (browserTurn <= 2) return { toolCalls: [{ name: 'browser_open', arguments: { url: 'https://it.wikipedia.org' } }] }
          if (browserTurn === 3) return { text: 'Letto dal browser.', delayMs: 20_000 }
          return null
        }
      }
      try {
        await sendChat(page, 'Apri https://it.wikipedia.org nel browser')
        {
          let last = null
          const f = await waitCard(page, (x) => { last = x; return x.status.includes('Acceso') }, 30_000)
          check('CC durante browser_open la card dice «Acceso» con la frase del browser',
            !!f && f.line === 'apre it.wikipedia.org…', 'ultima card vista: ' + JSON.stringify(last))
          await shotCc(page, 'cc-acceso-browser-1440-chiaro.png')
          await dark(page, true)
          await shotCc(page, 'cc-acceso-browser-1440-scuro.png')
          await dark(page, false)
        }
        await waitBotReply(page, 41, 'Letto dal browser.')
      } finally {
        scriptReply = null
      }
      {
        const f = await waitCard(page, (x) => x.status.includes('In attesa') && x.line.includes('Browser aperto'))
        check('CC dopo il browser: «In attesa» con la riga «Browser aperto» (l\'evento screen dell\'APERTURA, CC1)', !!f, JSON.stringify(f))
      }

      // c) «Rimuovi immagine» dalle Impostazioni: stop + delete dell'immagine
      // alla CLI finta, e la card passa a «Spento» (l'evento box dello stop).
      // La riga dell'immagine arriva quando le dimensioni sono lette
      await openSettings(page)
      if (!(await waitDom(page, `!!document.querySelector('[data-testid="disk-space-section"]')`, 25_000))) {
        throw new Error('la sezione «Spazio su disco» non compare (CC)')
      }
      if (!(await waitDom(page, `!!document.querySelector('[data-testid="disk-space-box-image"] button:not([disabled])')`, 20_000))) {
        throw new Error('la riga «Rimuovi immagine» non arriva (CC)')
      }
      await pageEval(page, 'window.confirm = () => true; return true')
      {
        const clicked = await clickRowAction(page, 'box-image')
        check('CC «Rimuovi immagine» si può cliccare', clicked?.ok === true, String(clicked?.why ?? ''))
        const gotRemove = await waitForArgv(ccLog, isImageRemove)
        const all = readCliLog(ccLog)
        const gotStop = all.some((argv) => argv[0] === 'stop' && argv[1] === 'sandbot-box')
        check('CC «Rimuovi immagine» → STOP del box e DELETE dell\'immagine', gotRemove && gotStop,
          JSON.stringify(all.filter((a) => a[0] === 'stop' || a[0] === 'image').slice(-3)))
      }
      // le Impostazioni si chiudono (Escape trusted) e la card si riguarda
      await page.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 })
      await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 })
      await waitDom(page, `!document.querySelector('[role="dialog"] nav')`, 8_000)
      {
        const f = await waitCard(page, (x) => x.status.includes('Spento'))
        check('CC dopo «Rimuovi immagine» la card dice «Spento»', !!f, JSON.stringify(f))
        await shotCc(page, 'cc-spento-1440-chiaro.png')
        await dark(page, true)
        await shotCc(page, 'cc-spento-1440-scuro.png')
        await dark(page, false)
      }
      page.close()
      await app.stop()
      await sleep(1200)
      await stopProbeDaemons(PREFIX)
    }
  }

  // ---- BRB (fase browser-riavvio-box): il browser RIPARTE dopo un box
  // FERMATO. Il volume /browser sopravvive allo stop e tiene i lock di
  // Chromium e il pid file del server MCP dell'avvio di prima, coi pid
  // PICCOLI che la VM nuova riusa (la finta li scrive sempre 33, come dal
  // vivo: mcp.pid → 33, SingletonLock → sandbot-box-66). Tre passi sullo
  // STESSO log della CLI finta (il volume vive lì), motore Apple in bridge:
  // (1) un browser_open VERO — il launcher del server MCP parte e la finta
  //     scrive nel volume il pid file col boot DI QUESTO avvio, coi lock;
  // (2) lo STOP del box (come «Rimuovi immagine»): il volume RESTA com'è;
  // (3) un SECONDO browser_open — il box riparte (boot NUOVO): NESSUN kill
  //     sul gruppo vecchio nella decisione della prima apertura (avvio
  //     diverso), i lock di un avvio precedente TOLTI prima del launcher, e
  //     il pid file riscritto col boot nuovo (stesso pid 33).
  {
    log('--- BRB: il browser riparte dopo un box fermato ---')
    const brbLog = join(TMP, 'cli-brb-restart.jsonl')
    try { rmSync(brbLog) } catch { /* nuovo giro */ }
    const gatewayKnob = { SANDBOT_TEST_CONTAINER_GATEWAY: '127.0.0.1', SANDBOT_TEST_CONTAINER_SUBNET: '127.0.0.0/8' }
    // il launcher MCP non passa dall'env della finta (getDefaultEnvironment
    // del SDK): il SUO argv si vede solo nel registro degli spawn del wrapper.
    // E perché la finta viva il VOLUME (il wrapper del browser «scrive» il pid
    // file nel log), il wrapper della CLI inietta il log di QUESTO giro come
    // DEFAULT: lo spawn del launcher finisce nello STESSO log del daemon
    writeFileSync(FAKE_CLI, `#!/bin/sh\nprintf '%s\\036' "$@" >> ${JSON.stringify(SPAWN_ARGV_LOG)}; printf '\\n' >> ${JSON.stringify(SPAWN_ARGV_LOG)}\nexport SANDBOT_TEST_CONTAINER_LOG="\${SANDBOT_TEST_CONTAINER_LOG:-${brbLog}}"\nexec "${process.execPath}" "${FAKE_SRC}" "$@"\n`)
    const launcherSpawns = () => readSpawnArgv().filter((f) => f.some((x) => typeof x === 'string' && x.includes('exec playwright-mcp')))
    // la lettura pid+boot COME LA FA IL DAEMON (script COSTANTE, il path come $1)
    const PID_BOOT_SH = 'if [ -f "$1" ]; then cat "$1"; fi\nprintf \'boot %s\\n\' "$(cat /proc/sys/kernel/random/boot_id 2>/dev/null)"'
    const fakeExec = (argv) => spawnSync(process.execPath, [FAKE_SRC, ...argv], {
      encoding: 'utf8',
      env: { ...process.env, SANDBOT_TEST_CONTAINER_MODE: 'ready', SANDBOT_TEST_CONTAINER_LOG: brbLog }
    })
    const readPidBoot = () => String(fakeExec(['exec', '-i', '-u', '1001:1001', '-w', '/browser', 'sandbot-box', 'sh', '-c', PID_BOOT_SH, 'sh', '/browser/agent_main/mcp.pid']).stdout ?? '')
    const lockExists = (name) => fakeExec(['exec', '-u', '1001:1001', 'sandbot-box', 'test', '-e', `/browser/agent_main/profile/${name}`]).status === 0
    const pidLineOf = (out) => out.split('\n').find((l) => l && !l.startsWith('boot '))
    const bootLineOf = (out) => { const l = out.split('\n').find((l) => l.startsWith('boot ')); return l ? l.slice(5).trim() : null }

    // (1) il primo browser_open: il launcher parte e il volume si riempie
    const launchersBefore = launcherSpawns().length
    pushTool('browser_open', { url: 'https://example.com/' })
    pushTool('browser_open', { url: 'https://example.com/' })
    pushTool('browser_open', { url: 'https://example.com/' })
    pushText('Browser fatto.')
    {
      const page = await boxTurn(60, { network: 'bridge', cliLogFile: brbLog, extraEnv: gatewayKnob }, 'Apri il browser', 'Browser fatto.')
      page.close()
    }
    await app.stop()
    await sleep(1200)
    await stopProbeDaemons(PREFIX)
    const firstRead = readPidBoot()
    const firstBoot = bootLineOf(firstRead)
    check('BRB 1 il primo browser_open fa partire il launcher del server MCP e il volume ha pid file e lock del primo avvio',
      launcherSpawns().length > launchersBefore && pidLineOf(firstRead)?.startsWith('33 ') === true && firstBoot !== null && lockExists('SingletonLock'),
      `launcher +${launcherSpawns().length - launchersBefore}; lettura: ${JSON.stringify(firstRead)}; lock: ${lockExists('SingletonLock')}`)

    // (2) lo STOP del box: il volume resta com'è (pid file e lock con il pid 33)
    const stop = spawnSync(process.execPath, [FAKE_SRC, 'stop', 'sandbot-box'], {
      encoding: 'utf8',
      env: { ...process.env, SANDBOT_TEST_CONTAINER_MODE: 'ready', SANDBOT_TEST_CONTAINER_LOG: brbLog }
    })
    if (stop.status !== 0) throw new Error('lo stop del box non è riuscito')
    const afterStop = readPidBoot()
    check('BRB 2 dopo lo STOP il volume tiene il pid file e i lock dell\'avvio di prima (lo stesso pid 33 che la VM nuova riusa)',
      pidLineOf(afterStop) === pidLineOf(firstRead) && bootLineOf(afterStop) === firstBoot && lockExists('SingletonLock'),
      `prima=${JSON.stringify(firstRead)} dopo=${JSON.stringify(afterStop)}`)

    // (3) il secondo browser_open: boot NUOVO, NESSUN kill sul gruppo vecchio
    // nella decisione della prima apertura, RM dei lock, launcher
    const launchersBefore2 = launcherSpawns().length
    const stopAt = readCliLog(brbLog).length
    pushTool('browser_open', { url: 'https://example.org/' })
    pushTool('browser_open', { url: 'https://example.org/' })
    pushTool('browser_open', { url: 'https://example.org/' })
    pushText('Browser rifatto.')
    {
      const page = await boxTurn(61, { network: 'bridge', cliLogFile: brbLog, extraEnv: gatewayKnob }, 'Apri di nuovo il browser', 'Browser rifatto.')
      page.close()
    }
    await app.stop()
    await sleep(1200)
    await stopProbeDaemons(PREFIX)
    // la decisione si guarda DAL RIAVVIO del box in poi: il controllo orfani
    // del BOOT del daemon (che sulla CLI VERA cadrebbe: il box è FERMO e
    // l'exec non risponde — la finta invece serve anche da fermo) può aver
    // visto il vecchio boot come attuale e mandato un TERM prima dello start
    const all2 = readCliLog(brbLog)
    const startIdx = all2.findIndex((a, i) => i >= stopAt && a[0] === 'start' && a.includes('sandbot-box'))
    const after = all2.slice(startIdx)
    const rmAt = after.findIndex((a) => a[0] === 'exec' && a.includes('rm') && a.some((x) => typeof x === 'string' && x.includes('SingletonLock')))
    const killBeforeRm = after.slice(0, rmAt).some((a) => a[0] === 'exec' && a.includes('kill'))
    check('BRB 3 il secondo browser_open: il box RIPARTE (start, boot nuovo) e NESSUN kill sul gruppo vecchio nella decisione dopo il riavvio',
      startIdx >= 0 && rmAt >= 0 && !killBeforeRm,
      `start@${startIdx} rm@${rmAt} killPrimaDelRm=${killBeforeRm}`)
    check('BRB 3 il secondo browser_open: l\'RM dei lock (Singleton* e xauth) arriva PRIMA del nuovo launcher',
      rmAt >= 0 && launcherSpawns().length > launchersBefore2,
      `rm@${rmAt} launcher +${launcherSpawns().length - launchersBefore2}`)
    const secondRead = readPidBoot()
    check('BRB 4 il boot è CAMBIATO col nuovo avvio e il pid file ora porta il boot NUOVO (stesso pid 33)',
      bootLineOf(secondRead) !== null && bootLineOf(secondRead) !== firstBoot && pidLineOf(secondRead)?.startsWith(`33 ${bootLineOf(secondRead)}`) === true,
      `primo=${firstBoot} secondo=${JSON.stringify(secondRead)}`)
  }
  try { providerServer.closeAllConnections?.(); providerServer.close() } catch { /* già chiusa */ }
} catch (e) {
  failures++
  console.error('\n[sonda] ERRORE:', e.message ?? e)
  try { console.error('--- daemon.log ---\n' + readFileSync(join(app?.dataDir ?? TMP, 'data', 'daemon.log'), 'utf8').slice(-2500)) } catch { /* niente log */ }
} finally {
  console.log(`\n${failures === 0 ? 'TUTTI I CONTROLLI OK' : 'CONTROLLI FALLITI'}: ${checks.filter((c) => c.ok).length}/${checks.length}`)
  console.log(`catture in ${SHOTS}`)
  try { await app?.stop() } catch { /* già via */ }
  await sleep(1000)
  // 0 app e 0 daemon a fine sonda (le app vive RESPAWNANO i daemon: prima loro)
  await stopProbeApps()
  const { found, closed, left } = await stopProbeDaemons(PREFIX)
  console.log(`daemon di sviluppo: ${found} trovati, ${closed} chiusi, ${left} rimasti`)
  if (left > 0) {
    failures++
    console.error('daemon rimasti:\n' + findProbeDaemons(PREFIX).map((d) => d.line).join('\n'))
  }
  try { rmSync(TMP, { recursive: true, force: true }) } catch { /* l'app può essere ancora viva */ }
  process.exit(failures ? 1 : 0)
}
