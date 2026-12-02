// Il BROWSER del bot (fase 11b, punto 2): Playwright MCP nel container, UNA
// istanza per bot, AVVIO LAZY alla prima azione. Il trasporto è StdioClient-
// Transport con command 'docker' e argv PURI (wrapper COSTANTE che scrive il
// pid nella home del bot + flag obbligatori del server). Lo snapshot
// (albero di accessibilità con i ref) è ciò che il modello legge: costa pochi
// token e funziona anche senza visione. Il loop intercetta le chiamate e ci
// mette il confine: classificazione del rischio (browser-guard), blocco
// evidenza, contaminazione del turno, troncamento.
//
// Ciclo di vita: chiusura dopo 10 minuti senza azioni (nostri + --idle-timeout
// del server), al massimo 3 browser per box, kill dell'orfano dal pid file al
// boot e prima di ogni avvio (se il daemon muore, il processo nel container
// non muore da solo). Il trasporto che si chiude toglie SUBITO la sessione e
// l'azione riparte UNA volta con una sessione nuova (solo browser_open ripete:
// le altre dicono di riaprire la pagina). Le azioni NON restituiscono lo
// snapshot inline (0.0.83 lo scrive in un file): lo chiede il daemon e il
// result al modello è il montaggio compatto di righe di pagina + snapshot.
// SOLO in docker con rete bridge: mai un browser sul Mac dell'utente; il flag
// di test SANDBOT_TEST_FAKE_BROWSER_MCP=<path> sostituisce `docker exec …`
// con `node <path>` (verifica d'integrazione, non esiste in produzione).
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
// fase rilascio (A7): docker fuori dal PATH del Terminale
import { requireBoxEngine } from '../sandbox/engine'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import type { ToolDef } from './llm'
import { checkUrl } from './web-guard'
import {
  refInfo, truncateSnapshot, snapshotChallenge, browserPageUrl, composeBrowserResult,
  errorSection, fieldIsCredential, parseEvaluateResult, parseEvaluateJson, SNAPSHOT_BLOCKED_NOTE,
  type RefInfo, type FieldProbeInfo
} from './browser-guard'
// fase 19a (correzioni 3, M5): la nota sul form di login nel result del browser
import { findLoginForOrigin, loginFormNote } from './credentials'
import {
  BOX_CONTAINER, BROWSER_MOUNT, BROWSER_USER,
  BROWSER_IDLE_MS, BROWSERS_PER_BOX_MAX, boxHomePath, browserPidFile, browserStateDir
} from '../sandbox/docker-argv'
import {
  sandboxMode, sandboxNetwork, browserSandboxOk, ensureBoxContainer, ensureBotHome, runDockerRaw, runDockerArgv,
  boxOwnerOf, isSubagent
} from '../sandbox'
import { boxNetworkGateway, boxNetworkSubnet, ensureAppleBoxNetwork } from '../sandbox/apple-container-engine'
import { uiError, UI } from '../ui-language'
import { ensureBrowserProxy, ensureBrowserProxyGateway } from './browser-proxy'
// BRB1 (fase browser-riavvio-box): i parse puri del pid file col boot_id e
// dell'uscita della lettura pid+boot (un solo exec)
import { parseBrowserPidFile, parsePidBootRead } from './shells'
// fase 19a (V2): il timer di inattività si SOSPENDE mentre lo schermo del bot
// è in uso (vista, controllo o richiesta di presa di controllo), e la chiusura
// della sessione revoca connessioni e capability dello schermo. screen.ts
// importa browser.ts SOLO dinamicamente: nessun ciclo statico.
// fase 19a (correzioni 3, M5.3): userControlActive — mai la nota del login
// mentre l'utente sta accedendo lui sullo schermo del bot.
import { browserHoldMs, screenBrowserClosed, screenBrowserOpened, userControlActive } from './screen'
import { randomUUID } from 'node:crypto'

/** Il browser è disponibile? (docker + rete bridge; il flag di test attiva il percorso in host). */
export function browserAvailable(): boolean {
  if (fakeBrowserMcpPath()) return true
  return browserSandboxOk()
}

/**
 * Fase 14 (verifica): il server MCP FINTO del browser sull'host — attivato SOLO
 * da una variabile SANDBOT_TEST_* (SANDBOT_TEST_FAKE_BROWSER_MCP, o l'alias
 * SANDBOT_TEST_FAKE_BROWSER_CMD della fase 14): senza una delle due, in
 * produzione, il percorso non esiste.
 */
export function fakeBrowserMcpPath(): string | null {
  return process.env.SANDBOT_TEST_FAKE_BROWSER_MCP ?? process.env.SANDBOT_TEST_FAKE_BROWSER_CMD ?? null
}

/** Il result quando il browser non c'è (mai un browser sul Mac dell'utente). */
export const BROWSER_UNAVAILABLE =
  'The browser requires docker mode (Settings → Sandbox): it is not available here. Tell the user they can enable it there.'

/** L'attesa massima di browser_wait (secondi). */
export const BROWSER_WAIT_MAX_SEC = 30

/** I tool del browser (punto 2): nomi SandBot, dietro c'è la chiamata MCP. */
export const browserToolDefs: ToolDef[] = [
  {
    name: 'browser_open',
    description: 'Opens a URL in the bot\'s browser (http/https only) and returns the page snapshot. It is the step after web_search/web_fetch: for JavaScript-built sites, forms and pages that web_fetch cannot read.',
    parameters: {
      type: 'object',
      properties: { url: { type: 'string', description: 'http/https URL of the page' } },
      required: ['url']
    }
  },
  {
    name: 'browser_snapshot',
    description: 'Reprints the snapshot of the current page (accessibility tree with the refs). With ref or depth it narrows to one element or to one depth: that is how a long snapshot gets narrowed.',
    parameters: {
      type: 'object',
      properties: {
        ref: { type: 'string', description: 'Ref of the element to start from (optional)' },
        depth: { type: 'number', description: 'Maximum depth of the tree (optional)' }
      },
      required: []
    }
  },
  {
    name: 'browser_click',
    description: 'Clicks the element by ITS ref taken from the snapshot (never by coordinates). Clicks that submit, buy or book ask the user for confirmation first.',
    parameters: {
      type: 'object',
      properties: { ref: { type: 'string', description: 'Ref of the element from the snapshot' } },
      required: ['ref']
    }
  },
  {
    name: 'browser_type',
    description: 'Types text into the field by its ref (submit: true also presses Enter and submits the form). NEVER types passwords or card details: the user does those steps.',
    parameters: {
      type: 'object',
      properties: {
        ref: { type: 'string', description: 'Ref of the field from the snapshot' },
        text: { type: 'string', description: 'Text to type' },
        submit: { type: 'boolean', description: 'True to also submit the form (asks for confirmation)' }
      },
      required: ['ref', 'text']
    }
  },
  {
    name: 'browser_select',
    description: 'Selects the values of a dropdown menu by its ref.',
    parameters: {
      type: 'object',
      properties: {
        ref: { type: 'string', description: 'Ref of the menu from the snapshot' },
        values: { type: 'array', items: { type: 'string' }, description: 'Values to select' }
      },
      required: ['ref', 'values']
    }
  },
  {
    name: 'browser_press_key',
    description: 'Presses a key on the page (e.g. "Enter", "Tab", "Escape").',
    parameters: {
      type: 'object',
      properties: { key: { type: 'string', description: 'Key or combo (e.g. Enter, Control+a)' } },
      required: ['key']
    }
  },
  {
    name: 'browser_back',
    description: 'Goes back to the previous page.',
    parameters: { type: 'object', properties: {}, required: [] }
  },
  {
    name: 'browser_wait',
    description: 'Waits on the current page (at most 30 s): until a text appears, or for the seconds given.',
    parameters: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Text to wait for (optional)' },
        seconds: { type: 'number', description: 'Seconds to wait (optional, maximum 30)' }
      },
      required: []
    }
  },
  {
    name: 'browser_tabs',
    description: 'Manages the browser tabs: action new|select|close, with index or url.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['new', 'select', 'close'], description: 'Action on the tab' },
        index: { type: 'number', description: 'Index of the tab (for select/close)' },
        url: { type: 'string', description: 'URL of the new tab (for new)' }
      },
      required: ['action']
    }
  },
  {
    name: 'browser_screenshot',
    description: 'Takes a screenshot of the page (or of only the element of the last snapshot given with ref) and saves it in the computer: the result gives the path of the png file and how to show it to the user.',
    parameters: {
      type: 'object',
      properties: {
        ref: { type: 'string', description: 'optional: capture only this element (a ref of the last snapshot), not the whole page' }
      },
      required: []
    }
  },
  {
    name: 'browser_close',
    description: 'Closes the current page of the browser.',
    parameters: { type: 'object', properties: {}, required: [] }
  }
]

// ---- lo stato per bot: client MCP, ultimo snapshot, ultima URL, timer di inattività ----

interface BrowserSession {
  client: Client
  /** ultimo snapshot ricevuto (grezzo, capato): è la verità per i ref */
  snapshot: string
  /** ultima URL della pagina (dal result MCP o dall'apertura) */
  url: string
  lastActionAt: number
  closeTimer: NodeJS.Timeout
  /**
   * fase 14 (7d-5): i valori compilati da fill_credential (username, password,
   * TOTP). Vivono qui PER BOT per la vita della sessione del browser: OGNI
   * result di tool di quel bot passa da redactBrowserSecrets, quindi uno
   * snapshot successivo non li rivela. Con la sessione se ne vanno.
   */
  filledValues: string[]
  /**
   * fase 19a (correzioni 3, M5.3): l'ultima URL (SENZA hash) per cui è già
   * stata aggiunta la nota sul form di login. La nota va UNA volta sola per
   * pagina: gli snapshot successivi sulla stessa URL non la ripetono; una
   * navigazione verso un'altra URL la riattiva.
   */
  loginNoteUrl: string
}

const sessions = new Map<string, BrowserSession>()

/** L'ultimo snapshot ricevuto per un bot (null se mai aperto): è da qui che i ref si verificano. */
export function lastSnapshotOf(agentId: string): string | null {
  return sessions.get(agentId)?.snapshot ?? null
}

/** L'ultima URL nota della pagina di un bot (per la card delle azioni). */
export function lastUrlOf(agentId: string): string | null {
  return sessions.get(agentId)?.url ?? null
}

/** Il ruolo+nome di un ref nell'ultimo snapshot del bot (puro via browser-guard). */
export function refInfoOf(agentId: string, ref: string): RefInfo | null {
  return refInfo(lastSnapshotOf(agentId), ref)
}

/** Solo per i test: azzera le sessioni (chiudendo i client). */
export async function resetBrowserForTests(): Promise<void> {
  sessionFlights.clear()
  for (const [id, s] of sessions) {
    clearTimeout(s.closeTimer)
    await s.client.close().catch(() => undefined)
    sessions.delete(id)
    screenBrowserClosed(id)
  }
}

/** L'istanza browser (PRINCIPALE) di un bot è attiva? (fase 19a: screen:status). */
export function isBrowserRunning(agentId: string): boolean {
  return sessions.has(agentId)
}

/**
 * Chiude l'istanza browser di un bot (idle, fine turno del daemon, test).
 * Fase 19a (revoca): a OGNI chiusura le connessioni dello schermo di quel bot
 * si chiudono e le capability non usate si invalidano (screenBrowserClosed è
 * idempotente: la chiama anche l'onclose del trasporto).
 */
export async function closeBrowser(agentId: string): Promise<void> {
  const s = sessions.get(agentId)
  if (!s) return
  clearTimeout(s.closeTimer)
  sessions.delete(agentId)
  screenBrowserClosed(agentId)
  await s.client.close().catch(() => undefined)
}

function touchSession(agentId: string, s: BrowserSession): void {
  s.lastActionAt = Date.now()
  armCloseTimer(agentId, s)
}

/**
 * La chiusura per inattività, lato nostro (10 minuti senza azioni; il server
 * ha pure il suo --idle-timeout: due sveglie indipendenti). Fase 19a (V2): con
 * lo schermo aperto quella chiusura la decide il daemon — il timer è SOSPESO
 * mentre c'è una vista o un controllo aperto sullo schermo di quel bot, o una
 * richiesta di presa di controllo in attesa; la sospensione dura al massimo
 * 30 minuti, poi il browser si chiude comunque.
 */
function armCloseTimer(agentId: string, s: BrowserSession): void {
  clearTimeout(s.closeTimer)
  s.closeTimer = setTimeout(() => {
    const hold = browserHoldMs(agentId, Date.now())
    if (hold !== null) {
      // sospeso: ci si riprova entro il resto della sospensione (o un minuto)
      s.closeTimer = setTimeout(() => armCloseTimer(agentId, s), Math.min(hold, 60_000))
      s.closeTimer.unref?.()
      return
    }
    void closeBrowser(agentId).catch(() => undefined)
  }, BROWSER_IDLE_MS)
  s.closeTimer.unref?.()
}

/**
 * BRB1 (fase browser-riavvio-box): l'esito del controllo dell'orfano. Il
 * volume /browser SOPRAVVIVE allo stop del box (riavvio del Mac, system
 * stop, «Rimuovi immagine», stop dalla CLI) e tiene il pid file di un
 * avvio PRECEDENTE; ogni avvio del box è una VM nuova con hostname e pid
 * piccoli e ripetibili — il numero del pid file vecchio può essere il gruppo
 * di un ALTRO processo di pwuser (per esempio il browser di un altro bot).
 * Il kill parte SOLO se il pid file porta il boot_id di ADESSO.
 */
export interface BrowserOrphanCheck {
  /** la lettura pid+boot è riuscita (altrimenti niente kill e niente rm) */
  read: boolean
  /** il contenuto del pid file com'era (null = assente o lettura caduta) */
  pidRaw: string | null
  /** il boot_id del box ADESSO (null = non leggibile: avvio sconosciuto) */
  bootId: string | null
  /** il pid file è di QUESTO avvio, col pgid valido (l'unico caso col kill) */
  sameBoot: boolean
  /** il pgid del pid file (null se non valido) */
  pgid: number | null
}

/**
 * Kill dell'eventuale ORFANO del bot, dal pid file (argv puri, come G1): se il
 * daemon è morto senza chiudere, il server nel container è ancora vivo e
 * terrà il profilo bloccato. Chiamato al boot e prima di ogni avvio.
 * P2 (fase 14 correzioni): il pid file sta nel volume /browser (di 1001) e il
 * processo è di pwuser — lettura E kill girano come 1001:1001 (un kill come
 * 1000 riceverebbe EPERM e l'orfano terrebbe il SingletonLock del profilo).
 * BRB1: pid file e boot_id del box si leggono nello STESSO exec (script
 * COSTANTE, il path come $1); il kill parte SOLO se il boot_id del file è
 * quello di adesso. Il vecchio formato (solo il numero) e un avvio diverso
 * non uccidono NULLA: meglio un orfano mancato, che è già morto con la VM,
 * che il gruppo di un altro processo ucciso.
 */
async function checkAndKillBrowserOrphan(pidFile: string): Promise<BrowserOrphanCheck> {
  const r = await runDockerRaw(requireBoxEngine().browserPidBootRead(BOX_CONTAINER, pidFile), { timeoutMs: 15_000 }).catch(() => null)
  if (!r || r.exitCode !== 0) return { read: false, pidRaw: null, bootId: null, sameBoot: false, pgid: null }
  const { pidRaw, bootId } = parsePidBootRead(r.stdout)
  const parsed = parseBrowserPidFile(pidRaw)
  const sameBoot = parsed.ok && parsed.bootId !== null && parsed.bootId === bootId
  if (parsed.ok && !sameBoot) {
    console.warn(`[browser] pid file ${pidFile} di un altro avvio (pid ${parsed.pgid}, boot ${parsed.bootId ?? 'sconosciuto'} ≠ ${bootId ?? 'sconosciuto'}): NESSUN kill — il numero può essere di un altro processo di questa VM`)
  }
  if (sameBoot) {
    await runDockerRaw(requireBoxEngine().argv.killGroup(BOX_CONTAINER, parsed.pgid, 'TERM', BROWSER_USER), { timeoutMs: 15_000 }).catch(() => undefined)
  }
  return { read: true, pidRaw, bootId, sameBoot, pgid: parsed.ok ? parsed.pgid : null }
}

export async function killBrowserOrphan(agentId: string): Promise<void> {
  if (sandboxMode() !== 'box') return
  // fase 12 (punto 1): il pid file di un FIGLIO sta nella cartella del padre
  // e porta il suo id nel nome
  const owner = boxOwnerOf(agentId)
  const child = isSubagent(agentId)
  const pidFile = browserPidFile(owner, child ? agentId : undefined)
  // best effort: senza container o senza pid file non c'è nessun orfano
  await checkAndKillBrowserOrphan(pidFile)
}

/**
 * BRB2 (fase browser-riavvio-box): i lock di Chromium (SingletonLock,
 * SingletonSocket, SingletonCookie) e di xauth (Xauthority-c/-l) lasciati
 * nel volume da un avvio PRECEDENTE si tolgono dal profilo del browser
 * PRINCIPALE prima dell'avvio — Chromium legge SingletonLock come
 * «hostname-pid» e se nella VM nuova un processo qualsiasi ha quel pid,
 * rifiuta il profilo («Browser is already in use», il difetto vivo di una
 * corsa su quattro). SOLO se nessun MCP di QUESTO avvio è vivo per quel
 * proprietario: pid file assente, di un altro avvio, o col processo morto
 * (il segnale 0 del gruppo, come i comandi in background). Con un MCP vivo
 * dello stesso avvio i lock sono SUOI e non si toccano. Best effort: un rm
 * che fallisce lascia una riga nel log del daemon, il browser parte lo
 * stesso.
 */
async function rmBrowserStaleLocks(orphan: BrowserOrphanCheck, owner: string): Promise<void> {
  if (!orphan.read) return // lettura caduta: non si sa nulla, niente rm
  if (orphan.sameBoot && orphan.pgid !== null) {
    const alive = await runDockerRaw(requireBoxEngine().argv.killGroup(BOX_CONTAINER, orphan.pgid, '0', BROWSER_USER), { timeoutMs: 15_000 }).catch(() => null)
    if (alive && alive.exitCode === 0) return // un MCP di QUESTO avvio è vivo: i lock sono suoi
  }
  const rm = await runDockerRaw(requireBoxEngine().argv.browserLocksRm(BOX_CONTAINER, owner), { timeoutMs: 15_000 }).catch(() => null)
  if (rm && rm.exitCode !== 0) {
    console.warn(`[browser] rimozione dei lock di un avvio precedente fallita (${rm.stderr || `exit ${rm.exitCode}`}): l'avvio del browser può fallire con «already in use»`)
  }
}

/** Al boot del daemon: kill degli orfani di TUTTI i bot (solo docker). */
export async function killBrowserOrphans(agentIds: ReadonlyArray<string>): Promise<void> {
  if (sandboxMode() !== 'box') return
  for (const id of agentIds) await killBrowserOrphan(id).catch(() => undefined)
}

/**
 * L'istanza browser di un bot, AVVIO LAZY: docker exec col wrapper costante
 * (o `node <path>` col flag di test). Prima dell'avvio: container, home e kill
 * dell'orfano. Oltre BROWSERS_PER_BOX_MAX istanze non si parte (Chromium pesa).
 * SINGLE-FLIGHT per bot: due chiamate concorrenti condividono la stessa
 * partenza, mai due server per lo stesso bot (I4).
 */
const sessionFlights = new Map<string, Promise<BrowserSession>>()

async function startBrowserSession(agentId: string): Promise<BrowserSession> {
  if (sessions.size >= BROWSERS_PER_BOX_MAX) {
    throw new Error(`Limit reached: at most ${BROWSERS_PER_BOX_MAX} browsers at the same time per computer (Chromium is heavy and the computer has shared memory). Close one with browser_close or try again later.`)
  }
  let proxyPort = await ensureBrowserProxy()
  // fase rilascio (A7): il PERCORSO risolto, non il nome semplice
  let command = requireBoxEngine().command()
  let args: string[]
  let env: Record<string, string> | undefined
  const fakeMcp = fakeBrowserMcpPath()
  if (fakeMcp) {
    // MODALITÀ TEST: il server MCP finto al posto di docker exec — SOLO il suo
    // path, senza i flag (sono del server vero e node li leggerebbe come suoi;
    // il wrapper e il pid file restano un percorso docker: qui non ci sono orfani)
    command = 'node'
    args = [fakeMcp]
    // flag del finto per la sessione morta (I4): la N-esima chiamata muore senza
    // rispondere. Si consuma QUI (una morte sola: le sessioni dopo restano vive)
    const dieOnCall = process.env.SANDBOT_TEST_FAKE_BROWSER_MCP_DIE_ON_CALL
    if (dieOnCall) {
      env = { SANDBOT_TEST_FAKE_BROWSER_MCP_DIE_ON_CALL: dieOnCall }
      delete process.env.SANDBOT_TEST_FAKE_BROWSER_MCP_DIE_ON_CALL
    }
    // CCK2 (fase computer-card-correzioni): il ritardo pilotato di OGNI
    // chiamata del finto — la finestra «Acceso» della card «Computer» deve
    // durare più dei poll della sonda, MAI affidata alla velocità di uno
    // spawn caldo. Come DIE_ON_CALL si passa ESPPLICITO: l'env del launcher
    // MCP non eredita quello del daemon. Flag solo-test, fuori dalle prove
    // non esiste e non cambia niente
    const delayMs = process.env.SANDBOT_TEST_FAKE_BROWSER_MCP_DELAY_MS
    if (delayMs) {
      env = { ...env, SANDBOT_TEST_FAKE_BROWSER_MCP_DELAY_MS: delayMs }
    }
    // SV6 (fase schermo-vivo): il FILE che fa uscire il finto MCP — la sonda
    // chiude così il browser del bot in modo deterministico (→ «Ultima
    // immagine» nell'anteprima). Come gli altri flag: solo-test, esplicito
    const exitFile = process.env.SANDBOT_TEST_FAKE_BROWSER_MCP_EXIT_FILE
    if (exitFile) {
      env = { ...env, SANDBOT_TEST_FAKE_BROWSER_MCP_EXIT_FILE: exitFile }
    }
  } else {
    await ensureBoxContainer()
    await ensureBotHome(agentId) // la home del proprietario serve ai file del BOT
    // fase 12 (punto 1) + P2: il browser di un FIGLIO ha istanza e pid file
    // SUOI (--isolated, output- e pid col suo id) ma gira ANCH'ESSO come 1001
    // nello stato del PADRE (/browser/<owner>)
    const child = isSubagent(agentId)
    const owner = boxOwnerOf(agentId)
    // BRB1 (fase browser-riavvio-box): il controllo dell'orfano legge pid file
    // e boot_id del box in UN SOLO exec; il kill parte SOLO se il pid file è
    // di QUESTO avvio (il volume /browser sopravvive allo stop del box)
    const orphan = await checkAndKillBrowserOrphan(browserPidFile(owner, child ? agentId : undefined))
    // BRB2: i lock di Chromium/xauth di un avvio precedente si tolgono dal
    // profilo del PRINCIPALE (i figli --isolated non usano il profilo),
    // DOPO il controllo dell'orfano e PRIMA dell'avvio
    if (!child) await rmBrowserStaleLocks(orphan, owner)
    // P2 (fase 14 correzioni): il terreno del browser — TUTTO nello stato di
    // 1001 nel volume /browser. Il controllo come 1001 (radice di 1001 e
    // scrivibile) è la verifica del one-shot della radice che ensureBoxContainer
    // gira a ogni (ri)creazione; il profilo VECCHIO rimasto nella home del bot
    // (fase 14 7a) si cancella COME 1000: file del bot, nessun privilegio, e
    // un rm di una cartella assente non costa nulla
    // BR2 (fase box-rete): col motore Apple in bridge il browser del box
    // raggiunge il Mac al GATEWAY di homun-box (host.docker.internal non
    // esiste): il proxy apre un SECONDO ascolto lì — MAI su 0.0.0.0, MAI sul
    // gateway della isolata — e i flag del browser usano la SUA porta.
    // BRV4 (fase box-apple-rete-vera): il gateway o la sottorete mancanti si
    // rileggono UNA volta (ensureAppleBoxNetwork ripopola la cache — col
    // parse BRV3 la CLI vera li dice); se mancano ANCORA lo strumento del
    // browser fallisce IN PAROLE dal catalogo it/en e Chromium NON parte:
    // MAI un browser avviato verso un proxy irraggiungibile (il difetto dal
    // vivo: warn e via, il bot vedeva «No internet» e non capiva)
    if (requireBoxEngine().id === 'apple-container' && sandboxNetwork() === 'bridge') {
      let gw = boxNetworkGateway()
      let subnet = boxNetworkSubnet()
      if (!gw || !subnet) {
        await ensureAppleBoxNetwork(runDockerRaw, 'bridge')
        gw = boxNetworkGateway()
        subnet = boxNetworkSubnet()
      }
      if (!gw || !subnet) {
        console.error(`[browser] gateway o sottorete di homun-box non noti nemmeno dopo la rilettura (gateway=${boxNetworkGateway()} sottorete=${boxNetworkSubnet()}): il browser del box resterebbe senza proxy, non parte`)
        throw uiError(UI.browserBoxNetwork)
      }
      const listen = await ensureBrowserProxyGateway(gw, subnet)
      proxyPort = listen.port
    }
    const w = await runDockerRaw(requireBoxEngine().argv.browserWritable(BOX_CONTAINER), { timeoutMs: 15_000 })
    if (w.exitCode !== 0) {
      throw new Error(`the browser volume is not owned by ${BROWSER_USER} and 0700 (test -O/-w /browser failed as 1001): the browser state is not secure, the browser does not start. The volumes were not touched.`)
    }
    if (!child) {
      const rm = await runDockerRaw(requireBoxEngine().argv.browserOldProfileRm(BOX_CONTAINER, owner), { timeoutMs: 30_000 })
      if (rm.exitCode !== 0) {
        throw new Error(`removal of the old browser profile failed: ${rm.stderr || `exit ${rm.exitCode}`}`)
      }
    }
    // fase 12 (punto 1) + P2: il browser di un FIGLIO ha istanza e pid file
    // SUOI (--isolated, output- e pid col suo id) ma gira ANCH'ESSO come 1001
    // nello stato del PADRE (/browser/<owner>)
    args = requireBoxEngine().argv.browserMcp(agentId, proxyPort, { child, owner })
  }
  const client = new Client({ name: 'sandbot', version: '0.1.0' })
  await client.connect(new StdioClientTransport(env ? { command, args, env } : { command, args }))
  const session: BrowserSession = {
    client, snapshot: '', url: '', lastActionAt: Date.now(), closeTimer: setTimeout(() => undefined, BROWSER_IDLE_MS), filledValues: [], loginNoteUrl: ''
  }
  // I4: il trasporto chiuso (server morto o idle timeout del server) toglie la
  // sessione dalla mappa e ferma il suo timer, subito — mai "Not connected"
  // per i dieci minuti del timer nostro. Fase 19a: revoca anche dello schermo.
  client.onclose = () => {
    clearTimeout(session.closeTimer)
    if (sessions.get(agentId) === session) {
      sessions.delete(agentId)
      screenBrowserClosed(agentId)
    }
  }
  sessions.set(agentId, session)
  // CC1 (fase computer-card): l'evento `screen` parte pure all'APERTURA —
  // la card «Computer» non aspetta più la chiusura per sapere che c'è un browser
  screenBrowserOpened(agentId)
  touchSession(agentId, session)
  return session
}

async function getBrowserSession(agentId: string): Promise<BrowserSession> {
  const existing = sessions.get(agentId)
  if (existing) {
    touchSession(agentId, existing)
    return existing
  }
  const inFlight = sessionFlights.get(agentId)
  if (inFlight) return inFlight
  const p = startBrowserSession(agentId).finally(() => {
    sessionFlights.delete(agentId)
  })
  sessionFlights.set(agentId, p)
  return p
}

/** Il testo di un result MCP (parti text, come il client dei connettori). */
function mcpText(res: unknown): string {
  const content = (res as { content?: Array<{ type: string; text?: string }> }).content
  return (content ?? []).filter((p) => p.type === 'text').map((p) => p.text ?? '').join('\n')
}

export interface BrowserToolResult {
  output: string
  meta: Record<string, unknown>
}

/**
 * Le azioni che possono cambiare la pagina (I3): dopo ognuna il daemon chiama
 * browser_snapshot, perché le azioni di Playwright MCP 0.0.83 scrivono lo
 * snapshot in un FILE (il result porta solo il link) e senza chiederlo a parte
 * il modello non vedrebbe mai la pagina né i ref.
 */
const SNAPSHOT_AFTER_ACTIONS = new Set([
  'browser_open', 'browser_click', 'browser_type', 'browser_select',
  'browser_press_key', 'browser_back', 'browser_tabs', 'browser_wait'
])

/** L'errore di una sessione morta: il trasporto chiuso rigetta così (I4). */
const isConnectionError = (e: unknown): boolean =>
  /connection closed|not connected/i.test(e instanceof Error ? e.message : String(e))

// ---- fase 19a (correzioni 3, M5.3): la nota sul login accanto alla nota della sfida ----

/** La nota del form di login con il suo tipo (per meta.loginForm). */
interface LoginNote {
  kind: 'saved' | 'none'
  text: string
}

/**
 * La nota sul form di login da aggiungere in fondo al result (M5.3): la regola
 * arriva COL DATO, nel momento in cui il modello vede la pagina di login — non
 * solo nel prompt di sistema (la tecnica di SNAPSHOT_BLOCKED_NOTE, che al caso
 * 40 basta da sola). Vale per i tool il cui risultato porta lo snapshot della
 * pagina (SNAPSHOT_AFTER_ACTIONS e browser_snapshot) e SOLO se NON c'è la
 * sfida anti-bot: in quel caso vince la nota della sfida. Niente nota per i
 * FIGLI (non hanno né fill_credential né request_takeover: il controllo è
 * isSubagent, lo stesso delle altre decisioni per figlio), né mentre l'utente
 * ha il controllo dello schermo (è lui che sta accedendo), e UNA volta sola
 * per pagina (l'URL senza l'hash). La sonda (LOGIN_FORM_FN) decide se c'è un
 * campo password visibile; se fallisce, niente nota e nessun errore: la nota
 * è un consiglio, non un confine. Il vault chiuso (keychain non disponibile)
 * non blocca il result: niente nota e via.
 */
async function loginNoteFor(agentId: string, session: BrowserSession, tool: string): Promise<LoginNote | null> {
  // solo i result che portano lo snapshot della pagina
  if (tool !== 'browser_snapshot' && !SNAPSHOT_AFTER_ACTIONS.has(tool)) return null
  // i FIGLI non hanno fill_credential né request_takeover: la nota non li riguarda
  if (isSubagent(agentId)) return null
  // mai durante la presa di controllo dell'utente: è l'utente che sta accedendo
  if (userControlActive(agentId)) return null
  // UNA volta sola per pagina: l'URL senza l'hash
  const pageUrl = session.url.split('#')[0] ?? ''
  if (!pageUrl || pageUrl === session.loginNoteUrl) return null
  // la sonda del form: solo un input[type=password] visibile accende la nota
  if ((await evaluateInPage(agentId, LOGIN_FORM_FN)) !== true) return null
  let logins: Array<{ id: string; label: string; origins: string[] }>
  try {
    const { listLogins } = await import('../vault')
    logins = await listLogins()
  } catch {
    return null // vault bloccato: nessun valore in gioco, il result resta com'è
  }
  const text = loginFormNote(pageUrl, logins)
  if (text === null) return null
  session.loginNoteUrl = pageUrl
  return { kind: findLoginForOrigin(pageUrl, logins) ? 'saved' : 'none', text }
}

// ---- fase 12 (0a): il tipo di campo letto DENTRO la pagina ----

/**
 * La funzione COSTANTE della verifica interna del campo (0a): lo schema reale
 * di browser_evaluate nella 0.0.83 è {function, target?, element?} — obbligatorio
 * solo `function`. La funzione è del daemon, MAI del modello: il result non
 * entra nel contesto, non contamina e non aggiorna lo snapshot.
 * Giro K1: si allinea al NOME ACCESSIBILE (Chromium calcola l'accname
 * completo nello snapshot — il probe serve ai campi SENZA nome): TUTTE le
 * label dell'elemento (in quotes.toscrape.com/login il campo username ne ha
 * DUE, "Username" e "Password"), aria-label più il testo degli elementi di
 * aria-labelledby risolti per id, e il title dell'elemento.
 * P3 (fase 14 correzioni): il probe riporta anche l'ORIGINE del FRAME del
 * campo (location.origin del documento che lo contiene) e se il campo sta nel
 * documento TOP — l'origine si verifica al momento del fill, non sull'ultima
 * URL nota della sessione (che per browser_open è l'URL richiesta, non quella
 * finale dopo i redirect).
 */
export const FIELD_PROBE_FN =
  "(el) => ({ type: el.type || '', autocomplete: el.autocomplete || '', name: el.name || '', id: el.id || '', placeholder: el.placeholder || '', label: Array.from(el.labels || []).map((l) => l.textContent || '').join(' '), aria: [el.getAttribute('aria-label') || ''].concat((el.getAttribute('aria-labelledby') || '').split(/\\s+/).filter(Boolean).map((i) => (document.getElementById(i) || {}).textContent || '')).join(' ').trim(), title: el.title || '', origin: (el.ownerDocument && el.ownerDocument.defaultView) ? el.ownerDocument.defaultView.location.origin : '', top: !!(el.ownerDocument && el.ownerDocument.defaultView && el.ownerDocument.defaultView.top && el.ownerDocument.defaultView === el.ownerDocument.defaultView.top) })"

/**
 * Chiama INTERNAMENTE browser_evaluate sul campo del ref (0a): serve al
 * daemon per sapere se browser_type finisce in un campo di credenziali anche
 * quando il campo NON ha nome accessibile nello snapshot. Mai esposto al
 * modello: il result non entra nel contesto. ok:false su errore MCP o result
 * non leggibile (il chiamante in quel caso chiede all'utente, mai free).
 * Correzione J3: il result reale della 0.0.83 è markdown (`### Result` col
 * JSON, poi `### Ran Playwright code` e `### Page`), NON JSON nudo — lo
 * legge il parser puro parseEvaluateResult.
 */
export async function probeFieldType(
  agentId: string,
  ref: string
): Promise<{ ok: true; info: FieldProbeInfo } | { ok: false }> {
  try {
    const session = await getBrowserSession(agentId)
    const res = await session.client.callTool({
      name: 'browser_evaluate',
      arguments: { function: FIELD_PROBE_FN, target: ref }
    })
    if ((res as { isError?: boolean }).isError) return { ok: false }
    const info = parseEvaluateResult(mcpText(res))
    return info ? { ok: true, info } : { ok: false }
  } catch {
    return { ok: false }
  }
}

/** Il tipo di campo del ref è di credenziali/pagamento? (0a, per il loop). */
export async function fieldIsCredentialRef(agentId: string, ref: string): Promise<boolean | null> {
  const probe = await probeFieldType(agentId, ref)
  return probe.ok ? fieldIsCredential(probe.info) : null
}

// ---- fase 19a (V2/V6): il desktop del bot e i probe del computer use ----

/**
 * Il browser del bot per lo SCHERMO (V3.1): avvio LAZY col percorso che già
 * esiste e, se non c'è ancora una pagina nota, navigazione interna su
 * about:blank perché il desktop mostri la finestra (la chiamata non passa dal
 * gate del modello: la fa il daemon, come i probe).
 */
export async function ensureBrowserForScreen(agentId: string): Promise<void> {
  const session = await getBrowserSession(agentId)
  if (session.url) return
  try {
    await session.client.callTool({ name: 'browser_navigate', arguments: { url: 'about:blank' } })
    session.url = 'about:blank'
  } catch {
    // il server non accetta la navigazione: il desktop resta com'è
  }
}

/**
 * La valutazione INTERNA nel contesto della pagina (fase 19a, V6): come
 * probeFieldType ma per funzioni qualunque del daemon (mai del modello). Il
 * result NON entra nel contesto del modello e non aggiorna lo snapshot.
 * null su errore MCP o result non leggibile.
 */
export async function evaluateInPage(agentId: string, fn: string): Promise<unknown> {
  try {
    const session = await getBrowserSession(agentId)
    const res = await session.client.callTool({ name: 'browser_evaluate', arguments: { function: fn } })
    if ((res as { isError?: boolean }).isError) return null
    return parseEvaluateJson(mcpText(res))
  } catch {
    return null
  }
}

/**
 * La sonda del FORM DI LOGIN (fase 19a, correzioni 3, M5.2): true se nella
 * pagina c'è almeno un `input[type=password]` VISIBILE (client rects non vuote,
 * visibility non hidden, non disabled). Gli iframe non contano: la funzione
 * gira nel documento TOP (browser_evaluate interna, come le altre sonde — mai
 * esposta al modello). Se la sonda fallisce (null, errore MCP, risultato non
 * booleano) chi la chiama non aggiunge NESSUNA nota: la nota è un consiglio,
 * non un confine — non chiede e non nega mai nulla.
 */
export const LOGIN_FORM_FN =
  "() => Array.from(document.querySelectorAll('input[type=password]')).some((el) => !el.disabled && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden')"

/**
 * L'offset del viewport nella finestra (V6, decisione 3): window.screenX/screenY
 * e l'altezza della barra (outerHeight - innerHeight). Il daemon lo calcola
 * UNA volta per chiamata di computer_act.
 */
export const VIEWPORT_OFFSET_FN =
  '() => ({ screenX: window.screenX, screenY: window.screenY, outerHeight: window.outerHeight, innerHeight: window.innerHeight, innerWidth: window.innerWidth })'

/** La forma dell'offset del viewport (px, py = coordinate in pagina). */
export interface ViewportOffset {
  offX: number
  offY: number
  width: number
  height: number
}

/** Il probe dell'offset del viewport → ViewportOffset (null = fallito). */
export async function probeViewportOffset(agentId: string): Promise<ViewportOffset | null> {
  const v = await evaluateInPage(agentId, VIEWPORT_OFFSET_FN)
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const nums = ['screenX', 'screenY', 'outerHeight', 'innerHeight', 'innerWidth'].map((k) => Number(o[k]))
  if (nums.some((n) => !Number.isFinite(n))) return null
  const [screenX, screenY, outerHeight, innerHeight, innerWidth] = nums as [number, number, number, number, number]
  return {
    offX: Math.round(screenX),
    offY: Math.round(screenY + Math.max(outerHeight - innerHeight, 0)),
    width: Math.round(innerWidth),
    height: Math.round(innerHeight)
  }
}

/**
 * La sonda del punto (fase 19a correzioni, L3): si chiede AL BROWSER dove sta
 * il puntatore, invece di calcolare l'offset dalla finestra. Il daemon installa
 * la cattura del mousemove, muove il puntatore sul punto con xdotool (doppio
 * mousemove: il primo nella barra delle schede, FUORI dalla pagina, così
 * l'evento parte anche se il puntatore era già lì), aspetta e legge
 * window.__sbHit. Verifica: la cattura tiene l'ULTIMO evento, non il primo —
 * con `once` e un pre-spostamento a x−1 dentro la pagina la sonda leggeva il
 * pixel ACCANTO al punto del click (bypass sul bordo di un bottone). Il
 * listener si installa una volta per documento. Misurato: un
 * `mousemove` vero di xdotool arriva alla pagina con clientX/clientY esatti;
 * `:hover` invece NON funziona sotto Playwright (mai usarlo). La funzione è la
 * funzione è costruita dal daemon con una CHIAVE casuale per ogni sonda.
 * Revisione di sicurezza: niente flag globale prevedibile (una pagina poteva
 * pre-impostare `__sbHitArmed` e impedire la cattura, poi scrivere coordinate
 * false), solo eventi `isTrusted` (niente mousemove sintetici), e il listener
 * si toglie alla lettura. Limite noto: la sonda gira nel mondo della PAGINA
 * (browser_evaluate di Playwright MCP), come le sonde del campo dalla fase 12 —
 * una pagina ostile che riscrive le API del DOM può ancora ingannarla; il
 * mondo isolato richiede CDP, che Playwright MCP non espone. Senza evento si
 * va sul ripiego della formula, che fuori dai frame dà unknown → ask.
 */
export function mouseHitArmFn(key: string): string {
  return `() => {
  const k = ${JSON.stringify(key)};
  const h = (e) => { if (e.isTrusted) window[k] = { x: e.clientX, y: e.clientY } };
  window[k] = null;
  window[k + 'h'] = h;
  addEventListener('mousemove', h, { capture: true });
  return 1
}`
}

/** La lettura della sonda del punto (null = nessun evento); toglie il listener. */
export function mouseHitReadFn(key: string): string {
  return `() => {
  const k = ${JSON.stringify(key)};
  const v = window[k] ?? null;
  if (window[k + 'h']) removeEventListener('mousemove', window[k + 'h'], { capture: true });
  delete window[k]; delete window[k + 'h'];
  return v
}`
}

/**
 * Il descrittore di nome e ruolo di un elemento (fase 19a correzioni, L4):
 * stringa COSTANTE eseguita nella pagina, condivisa dalla sonda del punto
 * (elementAtPointFn) e dal probe del fuoco attivo (ACTIVE_FIELD_FN).
 * Il NOME, nell'ordine: aria-label; il testo degli id di aria-labelledby;
 * per input submit/button/reset/image il value, poi l'alt; l'alt di un'img;
 * title; innerText — tutto troncato a 120 caratteri. Il RUOLO: esplicito,
 * altrimenti a→link, button o input submit/button/reset/image→button,
 * select→combobox, textarea o input di testo→textbox, label→label, il resto
 * generic. Così un `<input type=submit value="Acquista">` (innerText vuoto) e
 * un svg dentro un bottone con aria-label non passano più da nome vuoto.
 */
const ELEMENT_DESCRIBE_JS = [
  "const cut = (s) => String(s == null ? '' : s).trim().slice(0, 120);",
  "const labelText = (el) => ((el.labels && Array.from(el.labels).map((l) => l.textContent || '').join(' ')) || '')",
  "const labelledBy = (el) => (el.getAttribute('aria-labelledby') || '').split(/\\s+/).filter(Boolean).map((i) => (document.getElementById(i) || {}).textContent || '').join(' ').trim()",
  "const nameOf = (el) => {",
  "  const t = el.tagName ? el.tagName.toLowerCase() : '';",
  "  const isButton = t === 'button' || (t === 'input' && ['submit', 'button', 'reset', 'image'].indexOf(el.type) >= 0);",
  "  let n = cut(el.getAttribute('aria-label') || '');",
  "  if (!n) n = cut(labelledBy(el));",
  "  if (!n && t === 'input' && ['submit', 'button', 'reset', 'image'].indexOf(el.type) >= 0) {",
  "    n = cut(el.value || '');",
  "    if (!n) n = cut(el.getAttribute('alt') || '');",
  "  }",
  "  if (!n && t === 'img') n = cut(el.getAttribute('alt') || '');",
  "  if (!n) n = cut(el.title || '');",
  "  if (!n) n = cut(el.innerText || '');",
  "  return n;",
  "}",
  "const roleOf = (el) => {",
  "  const t = el.tagName ? el.tagName.toLowerCase() : '';",
  "  const r = el.getAttribute && el.getAttribute('role');",
  "  if (r) return r;",
  "  if (t === 'a') return 'link';",
  "  if (t === 'button' || (t === 'input' && ['submit', 'button', 'reset', 'image'].indexOf(el.type) >= 0)) return 'button';",
  "  if (t === 'select') return 'combobox';",
  "  if (t === 'textarea' || (t === 'input' && ['text', 'search', 'email', 'url', 'tel', 'password'].indexOf(el.type) >= 0)) return 'textbox';",
  "  if (t === 'label') return 'label';",
  "  return 'generic';",
  "}"
].join('\n')

/** Il selettore del CONTROLLO interattivo da cui risalire (L4). */
const CONTROL_CLOSEST =
  "'a[href],button,input,select,textarea,summary,label,[role=button],[role=link],[role=menuitem],[role=tab],[role=checkbox],[role=radio],[role=switch],[role=option],[onclick],[tabindex]:not([tabindex=\"-1\"])'"

/**
 * Il probe dell'elemento in un punto della pagina (V6 + L4 delle correzioni):
 * parte da document.elementFromPoint(x, y), scende nei shadowRoot APERTI
 * ripetendo elementFromPoint, riconosce i frame (IFRAME/FRAME/EMBED/OBJECT →
 * { kind: 'frame' }) e risale al controllo interattivo vero con closest —
 * così il nome è quello del BOTTONE, non del svg o dello span profondo.
 * Il campo (field) si legge sul controllo trovato, non sull'elemento profondo.
 * Le coordinate entrano come INTERI validati o letti dalla sonda: nessuna
 * interpolazione pericolosa.
 */
export function elementAtPointFn(px: number, py: number): string {
  return `() => { ${ELEMENT_DESCRIBE_JS}
let el = document.elementFromPoint(${px}, ${py});
if (!el) return null;
for (let i = 0; el.shadowRoot && i < 32; i++) {
  const inner = el.shadowRoot.elementFromPoint(${px}, ${py});
  if (!inner || inner === el) break;
  el = inner;
}
const tag = el.tagName ? el.tagName.toLowerCase() : '';
if (tag === 'iframe' || tag === 'frame' || tag === 'embed' || tag === 'object') return { kind: 'frame' };
const ctl = (el.closest && el.closest(${CONTROL_CLOSEST})) || el;
// fase 19b (T8.3): a click on the EMPTY part of the page finds body or html:
// empty name and text (before, the name was the whole body innerText)
const ct0 = ctl.tagName ? ctl.tagName.toLowerCase() : '';
if (ct0 === 'body' || ct0 === 'html') return { kind: 'element', role: 'generic', name: '', text: '' };
let name = nameOf(ctl);
if (ctl.tagName && ctl.tagName.toLowerCase() === 'label' && ctl.control && !name) name = nameOf(ctl.control);
const ct = ctl.tagName ? ctl.tagName.toLowerCase() : '';
const field = (ct === 'input' || ct === 'textarea') ? { type: ctl.type || '', autocomplete: ctl.autocomplete || '', name: ctl.name || '', id: ctl.id || '', placeholder: ctl.placeholder || '', label: labelText(ctl).trim(), aria: ctl.getAttribute('aria-label') || '', title: ctl.title || '', origin: location.origin, top: true } : null;
return { kind: 'element', role: roleOf(ctl), name, text: cut(ctl.innerText || ''), field } }`
}

/**
 * Il probe del fuoco ATTIVO (document.activeElement) per type e key (V6, L6
 * delle correzioni). Ora restituisce anche gli elementi che NON sono input o
 * textarea: contenteditable → campo di testo (le stesse informazioni del
 * campo); qualunque altro elemento focalizzato (bottone, link) →
 * { element: { role, name, text } } con la logica di nome e ruolo di L4;
 * body/html → { page: true } (il fuoco non sta in un controllo: per il
 * confine è ask, vedi computerActRisk). null resta SOLO per il probe fallito.
 * Nota misurata: document.hasFocus() resta true anche col fuoco nella barra
 * degli indirizzi — NON serve a capire dove va la tastiera.
 */
export const ACTIVE_FIELD_FN = `() => { ${ELEMENT_DESCRIBE_JS}
const el = document.activeElement;
if (!el || el === document.body || el === document.documentElement) return { page: true };
const t = el.tagName ? el.tagName.toLowerCase() : '';
if (t === 'input' || t === 'textarea' || el.isContentEditable) return { type: el.type || '', autocomplete: el.autocomplete || '', name: el.name || '', id: el.id || '', placeholder: el.placeholder || '', label: labelText(el).trim(), aria: el.getAttribute('aria-label') || '', title: el.title || '', origin: location.origin, top: true };
return { element: { role: roleOf(el), name: nameOf(el), text: cut(el.innerText || '') } } }`

/**
 * Esegue un tool del browser mappandolo sulla chiamata MCP (punto 2). I tool
 * che riportano contenuto di pagina (snapshot) portano meta.browserPage: il
 * loop lo incarta nel blocco evidenza e contamina il turno. Lo screenshot
 * salva il file nel box e dà il path: nessun contenuto di pagina in contesto.
 * I4: un errore di connessione (server morto) toglie la sessione e RIPROVA UNA
 * volta con una sessione nuova — ma SOLO browser_open ripete l'azione: un click
 * ripetuto su un browser nuovo agirebbe su una pagina diversa, quindi le altre
 * azioni ricevono il result che dice di riaprire la pagina.
 */
export async function callBrowserTool(agentId: string, tool: string, input: Record<string, unknown>): Promise<BrowserToolResult> {
  try {
    return await runBrowserTool(agentId, tool, input)
  } catch (e) {
    if (!isConnectionError(e)) throw e
    const msg = e instanceof Error ? e.message : String(e)
    await closeBrowser(agentId) // via la sessione morta (e il suo timer)
    if (tool !== 'browser_open') {
      return {
        output: `Browser error: ${msg}. The session was restarted and the page state is lost: reopen the page with browser_open, then repeat the action.`,
        meta: { browserError: true, browserRestarted: true }
      }
    }
    return await runBrowserTool(agentId, tool, input) // UNA volta, sessione NUOVA
  }
}

/**
 * La copia dello screenshot dal volume PRIVATO del browser alla home del bot
 * (P2, fase 14 correzioni), in tre argv puri di docker-argv: lettura dei byte
 * COME 1001 (base64: il PNG nel canale stdout di una stringa JS non si
 * corrompe), scrittura atomica COME 1000 nella home del bot (temporaneo nella
 * stessa cartella + rename, la forma di DOCKER_WRITE_SH) e cancellazione
 * dell'originale COME 1001. Torna null se tutto è andato bene, altrimenti
 * l'errore CHIARO (mai contenuti di pagina). Esportata per i test (runner
 * docker finto): il flusso dal vivo lo prova il revisore.
 */
export async function copyBrowserScreenshot(owner: string, name: string, dest: string): Promise<string | null> {
  const src = `${browserStateDir(owner)}/${name}`
  const read = await runDockerArgv(requireBoxEngine().argv.browserReadB64(BOX_CONTAINER, src), { timeoutMs: 30_000 })
  if (read.exitCode !== 0) return `failed to read the screenshot in the browser volume: ${read.stderr || `exit ${read.exitCode}`}`
  // base64 troncato dal tetto dell'output = PNG corrotto: meglio fermarsi
  if (read.trimmed) return 'screenshot too large to copy (read truncated): try again with a simpler page'
  const write = await runDockerArgv(requireBoxEngine().argv.browserWriteB64(BOX_CONTAINER, dest), { timeoutMs: 30_000, input: read.stdout })
  if (write.exitCode !== 0) return `failed to write the screenshot in the bot's home: ${write.stderr || `exit ${write.exitCode}`}`
  const rm = await runDockerArgv(requireBoxEngine().argv.browserRmFile(BOX_CONTAINER, src), { timeoutMs: 30_000 })
  if (rm.exitCode !== 0) return `failed to delete the original in the browser state: ${rm.stderr || `exit ${rm.exitCode}`}`
  return null
}

/**
 * SV8 (fase schermo-vivo): gli argomenti per lo strumento di cattura del
 * browser MCP. Col ref (l'elemento dell'ultimo snapshot) si cattura SOLO
 * quell'elemento: il Playwright MCP 0.0.83 accetta { element, target } nel
 * browser_take_screenshot (optionalElementSchema) e fa
 * locator.screenshot(). PURA, esportata per i test.
 */
export function screenshotMcpArgs(filename: string, ref: string): Record<string, string> {
  return {
    filename,
    type: 'png',
    ...(ref
      ? { element: 'the element with this ref from the last snapshot', target: ref }
      : {})
  }
}

/**
 * SV8: la riga in coda al result dello screenshot — dice al modello COME
 * mostrare la foto all'utente (show_images col path nel computer del bot).
 */
export const SCREENSHOT_SHOW_HINT = (dest: string): string =>
  `To show it to the user: show_images with paths: [${dest}].`

// ---- T4 (fase web-strategia): i menu a tendina dei campi di ricerca ----

/** T4: quanto si aspettano le opzioni della listbox dopo la scrittura. */
export const COMBOBOX_OPTIONS_WAIT_MS = 3_000
/** T4: il sonno fra uno snapshot e l'altro mentre le opzioni arrivano. */
export const COMBOBOX_OPTIONS_POLL_MS = 400

/** T4: la riga che dice la mossa giusta quando le opzioni sono nello snapshot. */
export const COMBOBOX_CHOOSE_LINE =
  'Combobox field: no submit — choose one of the options below with browser_click.'

/**
 * T4 (PURO): le righe option di una listbox nello snapshot, CON i loro ref
 * (il modello ci clicca sopra con browser_click). Le pagine che carica in
 * ritardo le mostrano solo dopo la scrittura; senza opzioni → vuoto.
 */
export function comboboxOptionsOf(snapshot: string | null): string[] {
  if (!snapshot) return []
  return snapshot.split('\n').filter((l) => /^\s*-\s+option\b/.test(l))
}

async function runBrowserTool(agentId: string, tool: string, input: Record<string, unknown>): Promise<BrowserToolResult> {
  const session = await getBrowserSession(agentId)
  const ref = String(input.ref ?? '')
  let mcpName: string
  let mcpArgs: Record<string, unknown>
  // T4 (fase web-strategia): il campo appena scritto è una COMBOBOX? Su una
  // combobox browser_type NON fa submit: le opzioni si aspettano e si scelgono
  let comboboxTyped = false
  switch (tool) {
    case 'browser_open': {
      // URL validato con checkUrl (come web_fetch): solo http/https, niente credenziali
      const check = checkUrl(String(input.url ?? ''))
      if (!check.ok) return { output: `Invalid URL: ${check.reason}`, meta: { browserError: true } }
      mcpName = 'browser_navigate'
      mcpArgs = { url: check.url.toString() }
      break
    }
    case 'browser_snapshot':
      mcpName = 'browser_snapshot'
      mcpArgs = { ...(ref ? { target: ref } : {}), ...(input.depth !== undefined ? { depth: Number(input.depth) } : {}) }
      break
    case 'browser_click':
      mcpName = 'browser_click'
      mcpArgs = { target: ref }
      break
    case 'browser_type': {
      const text = String(input.text ?? '')
      // T4: su un elemento combobox (i menu a tendina dei campi di ricerca)
      // il submit NON sceglie niente: si scrive, si aspettano le opzioni e si
      // clicca quella giusta — il submit si IGNORA anche se il modello lo chiede
      comboboxTyped = refInfoOf(agentId, ref)?.role === 'combobox'
      mcpName = 'browser_type'
      mcpArgs = { target: ref, text, ...(input.submit === true && !comboboxTyped ? { submit: true } : {}) }
      break
    }    case 'browser_select':
      mcpName = 'browser_select_option'
      mcpArgs = { target: ref, values: Array.isArray(input.values) ? input.values.map(String) : [] }
      break
    case 'browser_press_key':
      mcpName = 'browser_press_key'
      mcpArgs = { key: String(input.key ?? '') }
      break
    case 'browser_back':
      mcpName = 'browser_navigate_back'
      mcpArgs = {}
      break
    case 'browser_wait': {
      const text = input.text !== undefined ? String(input.text) : undefined
      const seconds = input.seconds !== undefined ? Math.min(BROWSER_WAIT_MAX_SEC, Math.max(0, Number(input.seconds))) : undefined
      if (!text && seconds === undefined) {
        return { output: 'browser_wait needs at least a text to wait for or the seconds (at most 30).', meta: { browserError: true } }
      }
      mcpName = 'browser_wait_for'
      mcpArgs = { ...(text ? { text } : {}), ...(seconds !== undefined ? { time: seconds } : {}) }
      break
    }
    case 'browser_tabs': {
      mcpName = 'browser_tabs'
      const action = String(input.action ?? '')
      mcpArgs = { action, ...(input.index !== undefined ? { index: Number(input.index) } : {}), ...(input.url !== undefined ? { url: String(input.url) } : {}) }
      break
    }
    case 'browser_screenshot': {
      // P2 (fase 14 correzioni): lo screenshot nasce nello STATO PRIVATO del
      // browser (cwd del server = /browser/<owner>, di 1001: lì non arriva la
      // shell del bot) e il DAEMON lo copia nella home del bot — lettura come
      // 1001, scrittura atomica come 1000, cancellazione dell'originale come
      // 1001. Il modello vede lo STESSO path di prima; uno screenshot mostra i
      // campi password mascherati, ma comunque non resta nel volume privato.
      // SV8 (fase schermo-vivo): il ref facoltativo cattura SOLO l'elemento
      // dell'ultimo snapshot — il Playwright MCP 0.0.83 lo supporta
      // (optionalElementSchema: { element, target } nel browser_take_screenshot)
      const id = randomUUID().slice(0, 8)
      const owner = boxOwnerOf(agentId)
      const name = `screenshot-${id}.png`
      const ref = typeof input.ref === 'string' && input.ref.trim() ? input.ref.trim() : ''
      const res = await session.client.callTool({ name: 'browser_take_screenshot', arguments: screenshotMcpArgs(name, ref) })
      // fase 12 (0c): al modello solo il path del file e l'eventuale errore —
      // niente `### Ran Playwright code` né link alle uscite del server
      const err = errorSection(mcpText(res))
      const dest = `${boxHomePath(owner)}/.browser/screens/${id}.png`
      if (fakeBrowserMcpPath()) {
        // MODALITÀ TEST (server finto sull'host): nessun file vero da copiare
        return {
          output: `Screenshot saved in the computer: ${dest}${err ? `\n${err}` : ''}\n${SCREENSHOT_SHOW_HINT(dest)}`,
          meta: { screenshot: dest }
        }
      }
      const copyErr = await copyBrowserScreenshot(owner, name, dest)
      if (copyErr) return { output: copyErr, meta: { browserError: true } }
      return {
        output: `Screenshot saved in the computer: ${dest}${err ? `\n${err}` : ''}\n${SCREENSHOT_SHOW_HINT(dest)}`,
        meta: { screenshot: dest }
      }
    }
    case 'browser_close':
      mcpName = 'browser_close'
      mcpArgs = {}
      break
    default:
      throw new Error(`Unknown browser tool: ${tool}`)
  }
  const res = await session.client.callTool({ name: mcpName, arguments: mcpArgs })
  const raw = mcpText(res)
  // I3: lo snapshot per lo stato e per il modello si chiede A PARTE dopo le
  // azioni (l'azione lo scrive in un file); anche dopo un errore dell'azione,
  // perché la pagina può essere cambiata lo stesso. browser_snapshot invece lo
  // restituisce inline: aggiorna lo stato direttamente
  let snapshotRaw = ''
  if (SNAPSHOT_AFTER_ACTIONS.has(tool)) {
    const snap = await session.client.callTool({ name: 'browser_snapshot', arguments: {} })
    snapshotRaw = mcpText(snap)
    // 7d-5: lo snapshot di STATO passa dalla redazione (un "mostra password"
    // seguito da uno snapshot non rivela il valore compilato)
    if (snapshotRaw) session.snapshot = redactBrowserSecrets(agentId, snapshotRaw).slice(0, 200_000)
  } else if (raw.includes('[ref=')) {
    session.snapshot = redactBrowserSecrets(agentId, raw).slice(0, 200_000)
  }
  // T4 (fase web-strategia): scritta una COMBOBOX, le opzioni della listbox
  // si ASPETTANO (≤ 3 s, la pagina le carica in ritardo) e restano nello
  // snapshot del result: il modello sceglie con browser_click sull'opzione
  if (comboboxTyped) {
    const deadline = Date.now() + COMBOBOX_OPTIONS_WAIT_MS
    while (comboboxOptionsOf(snapshotRaw).length === 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, COMBOBOX_OPTIONS_POLL_MS))
      const again = await session.client.callTool({ name: 'browser_snapshot', arguments: {} })
      snapshotRaw = mcpText(again)
    }
    if (snapshotRaw) session.snapshot = redactBrowserSecrets(agentId, snapshotRaw).slice(0, 200_000)
  }
  // l'URL corrente: dal result dell'azione, o dallo snapshot ricevuto a parte
  const pageUrl = browserPageUrl(raw) ?? browserPageUrl(snapshotRaw)
  if (pageUrl) session.url = pageUrl
  else if (tool === 'browser_open') session.url = String(mcpArgs.url ?? session.url)
  // il result al modello è COMPATTO e uguale per tutte le azioni: righe di
  // pagina ed eventuali Error/Modal state dall'azione, più lo snapshot inline
  // — e passa dalla REDAZIONE dei valori compilati (7d-5)
  const composed = SNAPSHOT_AFTER_ACTIONS.has(tool) ? composeBrowserResult(raw, snapshotRaw) : raw
  const redacted = redactBrowserSecrets(agentId, composed)
  const truncated = truncateSnapshot(redacted)
  const challenge = snapshotChallenge(redacted)
  // fase 19a (correzioni 3, M5.3): con la sfida vince la nota della sfida; la
  // nota del login va in fondo DOPO una riga vuota, come quella della sfida
  const loginNote = challenge ? null : await loginNoteFor(agentId, session, tool)
  let output = challenge ? `${truncated.text}\n\n${SNAPSHOT_BLOCKED_NOTE}` : truncated.text
  if (loginNote) output = `${output}\n\n${loginNote.text}`
  // T4: le opzioni della combobox ci sono → la riga che dice la mossa giusta
  if (comboboxTyped && comboboxOptionsOf(snapshotRaw).length > 0) {
    output = `${output}\n\n${COMBOBOX_CHOOSE_LINE}`
  }
  // T2 (fase web-strategia): per browser_open la CAUSA giusta in testa — il
  // registro del proxy del browser distingue «questo host non esiste» (DNS
  // che non risolve) dal tunnel rifiutato per altro; l'URL finale not-found,
  // la sfida anti-bot e la manutenzione si leggono dal result. Mai concludere
  // «il sito mi blocca» davanti a un nome che non risolve.
  let webErrorKind: 'host-missing' | 'page-missing' | 'anti-bot' | 'maintenance' | null = null
  if (tool === 'browser_open') {
    const { classifyBrowserOpenError } = await import('./web-errors')
    const { browserProxyDnsRefusedRecently } = await import('./browser-proxy')
    let host = ''
    try {
      host = new URL(String(mcpArgs.url ?? '')).hostname
    } catch {
      host = ''
    }
    webErrorKind = classifyBrowserOpenError({
      resultText: composed.slice(0, 2_000),
      finalUrl: session.url,
      hostDnsRefused: host ? browserProxyDnsRefusedRecently(host) : false
    })
  }
  if (webErrorKind) {
    const { WEB_ERROR_LINES } = await import('./web-errors')
    output = `${WEB_ERROR_LINES[webErrorKind]}\n\n${output}`
  }
  return {
    output,
    meta: {
      browserPage: true,
      url: session.url,
      ...(truncated.truncated ? { snapshotTruncated: true } : {}),
      ...(challenge ? { challenge: true } : {}),
      ...(loginNote ? { loginForm: loginNote.kind } : {}),
      ...(webErrorKind ? { webError: webErrorKind } : {})
    }
  }
}

// ---- fase 14 (punto 7d): il fill dei campi col valore del vault ----

/**
 * Il DAEMON compila un campo col valore del login (7d-4): chiama browser_type
 * di Playwright MCP col valore; il result GREZZO (che contiene il codice
 * Playwright col valore) NON torna né al modello né al transcript — SI BUTTA.
 * Il valore entra nella lista di redazione del bot (7d-5), che vive quanto la
 * sessione del browser.
 */
export async function typeIntoFieldForFill(agentId: string, ref: string, value: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!value) return { ok: false, error: 'empty value: nothing to type into the field' }
  try {
    const session = await getBrowserSession(agentId)
    const res = await session.client.callTool({ name: 'browser_type', arguments: { target: ref, text: value } })
    // 7d-4: il result contiene il codice Playwright col valore — non si legge
    // nemmeno per l'errore: si guarda solo isError
    if ((res as { isError?: boolean }).isError) {
      return { ok: false, error: 'typing into the field failed (browser MCP server error)' }
    }
    registerFilledValues(agentId, [value])
    return { ok: true }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}

/** Registra i valori compilati per la redazione (7d-5): vita della sessione. */
export function registerFilledValues(agentId: string, values: string[]): void {
  const s = sessions.get(agentId)
  if (!s) return
  for (const v of values) {
    if (v && !s.filledValues.includes(v)) s.filledValues.push(v)
  }
}

/** I valori compilati di un bot (per i test e la verifica). */
export function filledValuesOf(agentId: string): string[] {
  return [...(sessions.get(agentId)?.filledValues ?? [])]
}

/**
 * redactBrowserSecrets (7d-5): oscura i valori compilati in OGNI result di
 * tool del bot (snapshot, testo di pagina, comandi, web): un "mostra password"
 * seguito da uno snapshot non rivela niente. Oltre al valore letterale oscura
 * le codifiche più comuni (come redactSecrets dei comandi).
 */
export function redactBrowserSecrets(agentId: string, text: string): string {
  const s = sessions.get(agentId)
  if (!s || !s.filledValues.length) return text
  let out = text
  for (const v of s.filledValues) {
    if (!v) continue
    for (const x of [v, Buffer.from(v, 'utf8').toString('base64'), encodeURIComponent(v)]) {
      if (x && x.length >= 4) out = out.split(x).join('[redacted:credential]')
    }
  }
  return out
}
