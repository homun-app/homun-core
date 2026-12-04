// Metodi RPC del daemon: gli handler che in fase 1 vivevano in ipc.ts, ora
// raggiungibili dalla UI via WebSocket. I parametri viaggiano come array
// posizionale (stessa firma degli ipcMain.handle), così preload e renderer
// non cambiano. chat:send accoda un job invece di girare il turno in linea.
import { cancelAgentJobs, cancelTaskJobs } from '../main/store/jobs'
// fase prove-rilascio (A): il checkpoint del WAL con l'esito letto (dopo l'oblio)
import { checkpointTruncate, type CheckpointResult } from '../main/store/checkpoint'
import * as store from '../main/store/db'
import { db, dataDir } from '../main/store/db'
// PL3 (fase plugin): l'indice dell'uso degli strumenti (tabella «Collegati»)
import { toolUseSummaries } from '../main/store/tool-use'
import * as loop from '../main/agent/loop'
import * as permissions from '../main/agent/permissions'
import { executeTool } from '../main/agent/tools'
import { isExternalSend, applyDraftBody, DEFAULT_EXTERNAL_SEND_TOOLS, type ExternalSendConfig } from '../main/agent/external-send'
// fase memoria-engramma (M6): la sezione Memoria legge e scrive sul motore
import * as memoryRpc from '../main/memory/memory-rpc'
// fase skill: la libreria unica (finestra «Skill»), le versioni e l'import
import {
  libraryItemsForUi, pluginSkillGroups, readSkillMd, deleteLibrarySkill, setSkillEnabledFor, setSkillEnabled,
  readSupportFile, listSkillVersions, restoreSkillVersion, exportSkillFolder,
  libraryDir, skillsLibrary, writeLibrarySkill, saveSkillVersion,
  assertSkillFolder, invocableSkillList, renameLibraryFolder
} from '../main/agent/skills'
import {
  previewSkillsFromGithub, addSkillsFromStaging, previewSkillUpdate, applySkillUpdate
} from '../main/agent/skill-github'
// fase skill · catalogo (K2/K3): il catalogo attivo (repo, o finto nei test)
import { activeSkillCatalog } from '../main/agent/skill-catalog'
import { applySkillsImport } from '../main/agent/skill-import'
import { skillMdIssues, isValidSkillName, parseSkillMd } from '../shared/skill-md'
import * as providers from '../main/agent/providers'
import { suggestRoutines } from '../main/routines'
import { llmStream } from '../main/agent/llm'
// fase 18b (H5.1): il catalogo pi-ai per l'unione di models:list (l'adattatore
// resta l'unico file che importa pi-ai; qui si importa l'adattatore)
import { catalogModelInfos, modelCapabilities } from '../main/agent/llm'
import { secondaryPrompts } from '../main/agent/prompts'
import { parseCron } from './cron'
import { MAX_GROUP_MEMBERS } from '../main/agent/group-turns'
import { isValidTimeZone } from './tz'
import { nextScheduleRun, nextPollAt } from './triggers'
import { triggerShapeErrors, manualServerPollError } from '../shared/triggers'
import { avatarValidationError } from '../shared/avatar'
import { generateWebhookToken } from './webhooks'
import { enqueueJob } from '../main/store/jobs'
import { enqueueUserMessage, enqueueWidgetResponse } from './enqueue'
import { recordNotifiedServerState } from './mcp-state-sync'
import { PLUGIN_ENABLED_RESUME } from '../main/agent/connectors-policy'
// fase pagine · ritocchi (P1): la pagina letta si risolve sul daemon, sulla
// voce della libreria (il renderer manda solo l'identità)
import { resolveReadingPage } from '../main/agent/reading-page'
import { getLibraryItem } from '../main/store/library'

/**
 * Fase pagine · ritocchi (P1): la riga «stai leggendo la pagina» la costruisce
 * il DAEMON — il renderer manda solo l'identità (id, version) e comunque il
 * titolo del renderer NON conta: si risolve tutto sulla voce della libreria
 * (titolo ripulito: una riga sola, tetto 120; versione valida o la corrente).
 * L'id che non è un documento della libreria non produce NESSUNA riga.
 */
function resolveReadingPageForChat(raw: unknown): ReadingPageMeta | undefined {
  return resolveReadingPage(raw, (id) => getLibraryItem(id))
}
import { noteHumanText, currentUserLanguage } from '../main/agent/user-language'
import { loadTemplates, templateById, buildKickstartMessage } from '../main/templates'
import { deliverHeldForAgent } from './outbox'
// B2 (fase beta.4): il turno di presentazione del bot creato dal dialogo
import { maybeEnqueueBotIntro } from '../main/agent/bot-intro'
import type { JobWorker } from './worker'
import type { ConnectorsManager } from '../main/connectors'
import type { Presence } from './presence'
import type { Onboarding } from './onboarding'
import { answerableOnboardingFocus } from './onboarding-focus'
import { releaseJobsHeldForModel } from '../main/store/jobs'
import type { OnboardingStepId } from '../shared/types'
import type { SandbotEvent, SendMessagePayload, McpServerSecret, RoutineInfo, RoutineTrigger, AutoReviewSettings, ModelInfo, ModelPriceMap, ThinkingSetting, MainModel, ProviderKind, ReadingPageMeta, AppsConnectResult } from '../shared/types'
// B3 (fase b20-bug): ogni esito del «Connetti» in un passo arriva alla riga
import type { AppConnectFailReason, AppConnectFailureInfo } from '../shared/app-connect'
import { awaitAppStart, connectDetailOf, appStartTimeoutMs, type AppStartOutcome } from '../main/connectors/app-connect-start'
import type { ComposioGatewayManager } from '../main/connectors/composio-gateway'
// fase 18b (K3): la lettura /api/show condivisa col check dei tool e col loop
import { readOllamaCapabilities } from '../main/agent/live-models'
import { DEFAULT_AUTO_REVIEW, SECRET_KIND } from '../shared/types'
// fase 17c (C2/C3): testi del catalogo UI — errori RPC nella lingua
// dell'interfaccia, meta.ui sui messaggi [sistema] (il testo per il modello
// resta inglese) e sulle notice
import { uiLanguage, uiText, formatUi, ui, uiError } from '../main/ui-language'
// K1.8 (fase rilascio — correzioni): l'errore tipizzato delle chiavi master
// PP2 (fase plugin-pulita): la scrittura del segreto di un server — la funzione PURA condivisa da mcp:save e mcp:replace-secret
import { planServerSecret, applyServerSecretPlan, needsAuthAfterSecret, type ServerSecretOld } from './server-secret'
import { UI } from '../shared/ui-messages'
// fase cartelle-mac (CM1): le cartelle del Mac collegate al bot
import { linkedFolders, linkFolder, unlinkFolder, setLinkedFolderMode } from '../main/agent/linked-folders'
// A4 (fase approvazioni-chiare): l'insieme fisso (invii, pagamenti) — puro condiviso
import { fixedAskOf } from '../shared/tool-classify'
import { UiError } from '../shared/ui-text'
// fase rilascio (A7): lo stato di docker per la UI (percorso risolto, senza spawn)
import { isToolResolved, resolveTool, invalidateToolCache } from '../main/tool-paths'
// M10 (fase 0.3.1001): prefisso dei nomi del box di prova non valido → riga nella UI
import { INVALID_TEST_BOX_PREFIX } from '../main/sandbox/docker-argv'
// BX1: la risoluzione del percorso di docker vive nel modulo del motore
import { dockerToolStatusInfo } from '../main/sandbox/docker-engine'
// OBR1: osascript col PERCORSO ASSOLUTO, mai per nome nel PATH
import { SYSTEM_OSASCRIPT } from '../main/sandbox/system-tools'
// R2 (fase app — ritocchi): l'esito degli invii si ripulisce come gli errori Composio
import { redactComposioSecrets } from '../main/connectors/composio-actions'
import { existsSync } from 'node:fs'
import { readFileSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
// X2 (fase sicurezza-beta16): la categoria chiusa degli errori dei server MCP
import { mcpErrorCategoryText, sanitizeServerNoteName, clipErrorText, classifyMcpError, type McpErrorCategory } from '../main/mcp/error-category'

// ---- fase skill (S6): gli staging delle anteprime GitHub, vivi finché
// l'utente decide (o 10 minuti); mai path al renderer, solo id opachi ----
interface PendingSkillImport {
  staging: string
  at: number
  preview?: import('../shared/types').SkillGithubPreview
  diff?: import('../shared/types').SkillGithubUpdatePreview
}
const skillImports = new Map<string, PendingSkillImport>()
let skillImportSeq = 0
const releaseSkillImport = (id: string): void => {
  const pending = skillImports.get(id)
  if (pending) {
    try { rmSync(pending.staging, { recursive: true, force: true }) } catch { /* già via */ }
    skillImports.delete(id)
  }
}
const pruneSkillImports = (): void => {
  const cutoff = Date.now() - 10 * 60_000
  for (const [id, pending] of skillImports) {
    if (pending.at < cutoff) releaseSkillImport(id)
  }
}
/** I test (e la sonda) clonano da file:// col flag; in produzione MAI. */
const testSkillCloneDeps = (): { allowFileUrlsForTests?: boolean } =>
  process.env.SANDBOT_TEST_ALLOW_FILE_URLS === '1' ? { allowFileUrlsForTests: true } : {}

// ---- fase skill · catalogo (K3): le anteprime delle voci vivono finché
// l'utente decide (lo staging scade comunque col TTL, come gli import) ----
interface PendingSkillCatalog {
  staging: string
  at: number
  preview: import('../shared/types').SkillCatalogPreview
}
const skillCatalogPreviews = new Map<string, PendingSkillCatalog>()
let skillCatalogSeq = 0
const releaseSkillCatalogPreview = (id: string): void => {
  const pending = skillCatalogPreviews.get(id)
  if (pending) {
    try { rmSync(pending.staging, { recursive: true, force: true }) } catch { /* già via */ }
    skillCatalogPreviews.delete(id)
  }
}
const pruneSkillCatalogPreviews = (): void => {
  const cutoff = Date.now() - 10 * 60_000
  for (const [id, pending] of skillCatalogPreviews) {
    if (pending.at < cutoff) releaseSkillCatalogPreview(id)
  }
}

/**
 * Fase box-container (BX1): lo stato del motore DOCKER per la RPC storica
 * box:docker-status — la risoluzione del percorso vive nel modulo del motore
 * (dockerToolStatusInfo); M10: il prefisso dei nomi del box di prova, se
 * PRESENTE e non valido, compare come riga nella UI (la sandbox non parte).
 */
function dockerToolStatus(): { installed: boolean; running: boolean; path: string; testPrefixInvalid: boolean } {
  return { ...dockerToolStatusInfo(), testPrefixInvalid: INVALID_TEST_BOX_PREFIX !== null }
}
import type { UiText } from '../shared/types'

type Emitter = (e: SandbotEvent) => void

/**
 * R2 (fase app — ritocchi): il nome umano dell'app di uno strumento d'invio —
 * il toolkit per Composio (describeTool), il nome del server per MCP — per i
 * testi delle notice delle bozze. MAI l'id dello strumento: se il nome non si
 * conosce si torna '' e il messaggio dice «l'app collegata».
 */
async function sendAppName(tool: string): Promise<string> {
  try {
    if (tool.startsWith('composio__')) {
      const { describeComposioTool } = await import('../main/connectors/composio')
      return describeComposioTool(tool)?.app ?? tool.split('__')[1] ?? ''
    }
    if (tool.startsWith('mcp__')) {
      const { listServers } = await import('../main/mcp')
      const id = tool.split('__')[1] ?? ''
      return listServers().find((s) => s.id === id)?.name ?? ''
    }
  } catch {
    // elenco non disponibile: il messaggio resta generico
  }
  return ''
}

/**
 * K2 (fase team-bot): il percorso di eliminazione DURA di un bot — righe,
 * memoria dimenticata in coda, righe di sistema per i gruppi che eleggono
 * un nuovo coordinatore. È quello che faceva agents:delete; oggi lo chiama
 * la PULIZIA dei 30 giorni (purgeRemoved), dopo la finestra di recupero.
 */
async function hardDeleteAgent(id: string, emit: (e: import('../shared/types').SandbotEvent) => void, worker: { poke(): void }): Promise<void> {
  loop.interrupt(id)
  cancelAgentJobs(db(), id)
  const elections = store.deleteAgent(id)
  // fase memoria-engramma (M5): memorie e storia del bot eliminato si
  // purgano IN CODA (job memory-forget-agent: la purga è lenta)
  const { enqueueForgetAgent } = await import('../main/memory/engine')
  enqueueForgetAgent(db(), id)
  worker.poke()
  // fase 16b (S1.1): i gruppi che hanno eletto un nuovo coordinatore
  // ricevono la riga di sistema nel gruppo
  if (elections.length) {
    const groups = await import('../main/store/groups')
    const { coordinatorNowText } = await import('../main/agent/group-turns')
    for (const el of elections) {
      const name = store.getAgent(el.coordinatorId)?.name ?? el.coordinatorId
      groups.addGroupMessage({
        groupId: el.groupId, authorKind: 'system', authorId: null, authorName: 'sistema',
        text: coordinatorNowText(name)
      })
    }
    emit({ type: 'groups' })
  }
  emit({ type: 'agents' })
}

/** K2: il bot principale non si archivia né si elimina — rifiuto dal daemon. */
function refuseMainAgent(id: string): void {
  if (store.getSetting<string | null>('mainAgentId', null) === id) throw uiError(UI.rpcAgentIsMain)
}

/** K2: la finestra di recupero dell'eliminazione (30 giorni, come il cestino del Mac). */
export const REMOVED_RETENTION_MS = store.REMOVED_RETENTION_MS

/**
 * K2: la pulizia dei rimossi — i bot e i team eliminati da più di 30 giorni
 * si cancellano DAVVERO (percorso duro). Il tempo passa da `now` (orologio
 * finto nei test); il tick del daemon la chiama ogni 30 s, la SQL è leggera.
 */
export async function purgeRemoved(opts: {
  emit: (e: import('../shared/types').SandbotEvent) => void
  worker: { poke(): void }
  now?: number
}): Promise<{ agents: number; groups: number }> {
  const now = opts.now ?? Date.now()
  let agents = 0
  for (const id of store.expiredRemovedAgentIds(now)) {
    await hardDeleteAgent(id, opts.emit, opts.worker)
    agents++
  }
  let groups = 0
  if (true) {
    const groupsMod = await import('../main/store/groups')
    for (const gid of groupsMod.expiredRemovedGroupIds(now, REMOVED_RETENTION_MS)) {
      groupsMod.deleteGroup(db(), gid)
      groups++
    }
  }
  if (agents) opts.emit({ type: 'agents' })
  if (groups) opts.emit({ type: 'groups' })
  // fase prove-rilascio (A — decisione di Fabio del 4/12): «dimenticato» vale
  // anche per i FILE di SQLite. Dopo le DELETE le immagini vecchie delle pagine
  // (i messaggi del bot, i testi del team) restano nel WAL: checkpoint TRUNCATE
  // sulla connessione di questo processo. VACUUM non serve: secure_delete ha
  // già azzerato le pagine nel file principale. Se il WAL era occupato e il
  // checkpoint è rimasto in sospeso, si riprova QUI a ogni pulizia finché riesce.
  if (agents || groups || store.getSetting<boolean>(FORGET_CHECKPOINT_PENDING, false)) checkpointAfterForget()
  return { agents, groups }
}

/** Il flag persistente «checkpoint dopo l'oblio in sospeso» (database occupato: si riprova). */
export const FORGET_CHECKPOINT_PENDING = 'removed.forgetCheckpointPending'

/**
 * Il checkpoint del WAL dopo l'oblio, con l'esito letto: SQLite NON lancia se
 * un altro processo (il main) tiene aperta una lettura — risponde busy = 1 e
 * il WAL NON è troncato. Allora il flag resta acceso e si riprova alla
 * prossima pulizia e all'avvio del demone (retryForgetCheckpoint), finché
 * riesce. Il flag si spegne PRIMA del tentativo: così la riga del setting
 * «fatto» non riscrive niente nel WAL dopo il troncamento. Nel log solo
 * l'esito e i numeri: nessun testo, nessun id di bot.
 */
export function checkpointAfterForget(): CheckpointResult {
  if (store.getSetting<boolean>(FORGET_CHECKPOINT_PENDING, false)) store.setSetting(FORGET_CHECKPOINT_PENDING, false)
  const r = checkpointTruncate(db())
  if (r.ok) {
    console.log(`[sandbotd] checkpoint dopo l'oblio: fatto (busy ${r.busy}, log ${r.log}, checkpointed ${r.checkpointed})`)
    return r
  }
  store.setSetting(FORGET_CHECKPOINT_PENDING, true)
  console.warn(`[sandbotd] checkpoint dopo l'oblio in sospeso: database occupato (busy ${r.busy}, log ${r.log}, checkpointed ${r.checkpointed}), riprovo alla prossima pulizia`)
  return r
}

/** All'avvio del demone: un checkpoint rimasto in sospeso si riprova subito (idempotente). */
export function retryForgetCheckpoint(): void {
  if (!store.getSetting<boolean>(FORGET_CHECKPOINT_PENDING, false)) return
  checkpointAfterForget()
}

export function buildApiMethods(
  emit: Emitter,
  worker: JobWorker,
  connectors?: ConnectorsManager,
  presence?: Presence,
  opts: {
    webhookPort?: number
    onboarding?: Onboarding
    marketplaces?: import('../main/connectors/marketplace-manager').MarketplaceManager
    /** fase app: il manager Composio del daemon (niente RPC senza) */
    composio?: import('../main/connectors/composio').ComposioManager
    /** fase Composio OAuth (C5): il gateway delle app dentro il server Composio */
    composioGateway?: import('../main/connectors/composio-gateway').ComposioGatewayManager
    /**
     * B3 (fase b20-bug): il tempo massimo (ms) con cui apps:connect aspetta
     * l'avvio di un'app Composio. Di serie APP_CONNECT_DAEMON_TIMEOUT_MS (o
     * l'override della sonda, SANDBOT_TEST_APP_CONNECT_TIMEOUT_MS); i test lo
     * accorciano da qui.
     */
    appConnectTimeoutMs?: number
    /** OB1 (fase onboarding-b): la preparazione del computer del bot */
    boxSetup?: import('./box-setup').BoxSetupController
  } = {}
): Record<string, (params: unknown[]) => unknown> {
  const mcp = () => import('../main/mcp')
  const vault = () => import('../main/vault')
  /** fase 13: il wiring del daemon registra qui i deps d'installazione */
  const installBridge = () => import('../main/connectors/install-bridge')

  /** URL del webhook di una routine (per copiarlo dalla UI). */
  const webhookUrl = (r: { id: number; trigger?: RoutineTrigger | null }): string | undefined =>
    r.trigger?.type === 'webhook' && opts.webhookPort
      ? `http://127.0.0.1:${opts.webhookPort}/hooks/${r.id}`
      : undefined

  // fase 3: notice di sistema e entry aggiornata, emesse alla UI come le altre.
  // Fase 17c (C2): col testo del catalogo UI — content nella lingua
  // dell'interfaccia, meta.ui per la ritraduzione
  const appendLocalNotice = (agentId: string, text: UiText): void => {
    store.appendEntry({ agentId, kind: 'notice', role: 'system', content: formatUi(text, uiLanguage()), meta: { ui: text } })
    emit({ type: 'entries', agentId, entries: store.getEntries(agentId).slice(-1) })
  }
  const emitUpdatedEntry = (agentId: string, entryId: number): void => {
    const updated = store.getEntries(agentId).find((e) => e.id === entryId)
    if (updated) emit({ type: 'entries', agentId, entries: [updated] })
  }

  /** Il cron della colonna schedule per un trigger (i non-cron non ne hanno: stringa vuota). */
  const cronOfTrigger = (t: RoutineTrigger | null): string =>
    t?.type === 'schedule' && t.kind === 'cron' ? t.cron : ''

  /**
   * Fase locale correzioni 2 (LD1): il provider «Integrato» esiste — crea è
   * IDEMPOTENTE (lo chiama la fine del download E la riparazione di
   * local-model:status). Il nome passa dal catalogo UI (it/en), non più
   * scritto a mano. Torna true se lo ha CREATO (con l'evento agents).
   * OBV4 (fase onboarding-b-dal-vivo): il modello integrato PRONTO diventa
   * anche il modello PRINCIPALE se models.main è vuoto — l'id dal catalogo
   * (localModelMain, pura), mai scritto a mano; una scelta dell'utente non
   * si tocca. Vale da fine download, dalla riparazione dello status e da
   * Impostazioni (chi chiama questa funzione sa che il modello c'è).
   */
  const ensureLocalModelProvider = async (): Promise<boolean> => {
    const created = !providers.getProvider('homun-local')
    if (created) {
      await providers.saveProvider({
        id: 'homun-local', name: uiText(UI.localModelProviderName), kind: 'homun-local',
        baseUrl: '', enabled: true
      })
      emit({ type: 'agents' })
    }
    // OBV4: models.main vuoto → il modello del provider integrato
    const lm = await import('./local-model')
    const main = lm.localModelMain(store.getSetting<MainModel | null>('models.main', null), lm.localModelCatalogEntry())
    if (main) {
      store.setSetting('models.main', main)
      // GC6.1: il modello principale è cambiato → la finestra si ricarica
      emit({ type: 'models' })
    }
    if (created) {
      // GC6.1 (fase guida-correzioni): i provider sono cambiati → la finestra
      // si ricarica l'elenco (e il modello principale se è questo il caso)
      emit({ type: 'models' })
    }
    return created
  }

  // LD1: il lavoro di fine download (provider + agents + onboarding) sta in
  // UN SOLO posto — lo registra qui il demone, una volta; a notificare è
  // startLocalModelDownload (l'unico punto di partenza di OGNI download:
  // Riprendi, Ricomincia e le strade future)
  void import('./local-model').then((lm) => {
    lm.onLocalModelReady(() => {
      void ensureLocalModelProvider()
      // OA3 (fase onboarding-a): il modello integrato pronto chiude il passo
      // model della guida da solo. OA5: e i messaggi in attesa ripartono
      opts.onboarding?.modelBecameReady()
      const releasedLm = releaseJobsHeldForModel(db(), Date.now())
      if (releasedLm > 0) console.log(`[sandbotd] ${releasedLm} messaggi in attesa ripartono col modello integrato`)
    })
  }).catch(() => undefined) // senza il modulo locale il demone parte lo stesso

  /**
   * Validazione completa di un trigger: forma (triggerShapeErrors), cron,
   * orari HH:MM e — per i connector_poll — il tool deve esistere sul server
   * del connettore ed essere in SOLA LETTURA (readOnlyHint), altrimenti il
   * trigger viene rifiutato (spec §fase 6 punto 1).
   */
  async function validateTrigger(t: RoutineTrigger): Promise<RoutineTrigger> {
    if (!t || typeof t !== 'object' || typeof t.type !== 'string') throw uiError(UI.rpcTriggerInvalidObject)
    // fase 17c/18a (E0): gli errori di forma sono UiText, si formattano qui
    // nella lingua dell'interfaccia (il result del modello in tools.ts è 'en')
    const lang = uiLanguage()
    const errors = triggerShapeErrors(t).map((e) => formatUi(e, lang))
    if (t.type === 'schedule' && t.kind === 'cron' && !parseCron(t.cron)) {
      errors.unshift(uiText(UI.rpcCronInvalid, { cron: t.cron }))
    }
    if (t.type === 'connector_poll') {
      const mcpMod = await mcp()
      let tools: Awaited<ReturnType<typeof mcpMod.toolsOfServer>> | null = null
      try {
        tools = await mcpMod.toolsOfServer(t.connectorId)
      } catch {
        errors.push(uiText(UI.rpcConnectorUnreachable, { id: t.connectorId }))
      }
      if (tools) {
        const tool = tools.find((x) => x.name === t.tool)
        if (!tool) errors.push(uiText(UI.rpcToolUnavailable, { tool: t.tool, id: t.connectorId }))
        else if (!tool.annotations?.readOnlyHint) {
          errors.push(uiText(UI.rpcToolNotReadOnly, { tool: t.tool }))
        }
      }
      // fase 7 (residuo 0a): poll su un server NON del catalogo → serve la
      // conferma esplicita dell'utente (readOnlyHint lì è autodichiarato)
      const server = mcpMod.listServers().find((s) => s.id === t.connectorId)
      if (server) {
        const manual = manualServerPollError(t, !!server.catalogId)
        if (manual) errors.push(formatUi(manual, lang))
      }
    }
    if (errors.length) throw uiError(UI.rpcTriggerInvalid, { errors: errors.join('; ') })
    return t
  }

  /**
   * Fase 18b (H7): validazione del modello PROPRIo di una routine — il
   * provider deve esistere (e non essere un sottoagente) e il modello non
   * può essere vuoto; altrimenti uiError. providerId nullo = bot del turno.
   */
  function routineModelPatch(m?: { providerId?: string | null; model?: string | null; thinking?: string | null }): {
    providerId: string | null
    model: string | null
    thinking: ThinkingSetting | null
  } {
    if (m === undefined) return { providerId: null, model: null, thinking: null }
    if (m.providerId === null || m.providerId === undefined || m.providerId === '') {
      return { providerId: null, model: null, thinking: null }
    }
    const p = providers.getProvider(String(m.providerId))
    if (!p) throw uiError(UI.rpcRoutineModelProvider, { provider: String(m.providerId) })
    const model = typeof m.model === 'string' ? m.model.trim() : ''
    if (!model) throw uiError(UI.rpcRoutineModelEmpty)
    const levels: ThinkingSetting[] = ['default', 'off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']
    const thinking = m.thinking && levels.includes(m.thinking as ThinkingSetting) ? (m.thinking as ThinkingSetting) : null
    return { providerId: p.id, model, thinking }
  }

  // ---- fase catalogo app (P4): lo stato del collegamento «in un passo» ----

  /** L'intenzione di collegare un'app appena il login di Composio riesce (10 minuti, UNA sola). */
  let appConnectIntent: { appId: string; slug: string; name: string; at: number } | null = null
  const APP_INTENT_TTL_MS = 10 * 60_000
  /** il login di Composio in corso (un secondo clic lo RIUSA, non lo doppia) */
  let composioLoginInFlight: Promise<unknown> | null = null

  // ---- B3 (fase b20-bug): OGNI esito del «Connetti» arriva alla riga ----
  // Prima apps:connect rispondeva «partito» (started true, phase app) PRIMA di
  // sapere com'era andata la chiamata a Composio — l'esito di connectApp
  // finiva in una promessa orfana — e i flussi che continuano in background
  // (il login di Composio, il connettore diretto) non dicevano a nessuno
  // quando finivano male: la riga restava «Completa il login…» per sempre.
  /**
   * L'esito negativo dell'ULTIMA prova di «Connetti» (una sola): la riga lo
   * legge da composio-gateway:status mentre un flusso è in corso. Lo scrive
   * apps:connect quando l'esito è subito noto, e lo pubblicano i flussi in
   * background quando finiscono male. Una prova nuova (o Annulla) sulla
   * stessa riga lo toglie.
   */
  let appConnectFailure: AppConnectFailureInfo | null = null
  /** le prove in corso per riga (il connettore DIRETTO): una prova annullata o rifatta non parla più */
  const appConnectTokens = new Map<string, number>()
  let appConnectSeq = 0

  /** Pubblica l'esito negativo di una prova: la UI lo rilegge con l'evento. */
  const publishAppConnectFailure = (appId: string, reason: AppConnectFailReason, error: string, detail?: string): void => {
    appConnectFailure = { appId, at: Date.now(), reason, error, ...(detail ? { detail } : {}) }
    emit({ type: 'connectors' })
  }
  /** L'esito d'avvio di un'app Composio → ciò che la riga mostra (testo nella lingua dell'interfaccia). */
  const appStartFailureOf = (appId: string, o: Extract<AppStartOutcome, { ok: false }>): AppConnectFailureInfo => ({
    appId, at: Date.now(), reason: o.reason, error: uiText(o.message, o.values), ...(o.detail ? { detail: o.detail } : {})
  })
  /**
   * L'avvio di un'app dentro Composio (connectApp: list, add, il link aperto
   * nel browser) con il tempo massimo del daemon: si aspetta l'ESITO — mai
   * una promessa orfana. Oltre il tempo risponde «timeout» e connectApp non
   * apre più il browser (notAfter).
   */
  const startComposioApp = (gateway: ComposioGatewayManager, slug: string, name: string): Promise<AppStartOutcome> => {
    const timeoutMs = opts.appConnectTimeoutMs ?? appStartTimeoutMs()
    const start = Promise.resolve().then(() => gateway.connectApp(slug, { name, notAfter: Date.now() + timeoutMs }))
    return awaitAppStart(start, timeoutMs, name)
  }
  /** Composio non c'è (nel daemon non c'è il gateway, o la voce del catalogo): lo si dice, niente login che non parte. */
  const composioUnavailable = (row: { id: string }): AppsConnectResult => {
    publishAppConnectFailure(row.id, 'connect-failed', uiText(UI.appConnectUnavailable))
    return { started: false, phase: 'login', reason: 'connect-failed', error: appConnectFailure!.error }
  }

  /**
   * La riga dell'elenco app per id: la stessa fusione PUra di loadAppCatalog,
   * con le curate static «pronte» solo se il client OAuth è davvero salvato.
   */
  const resolveAppRow = async (appId: string) => {
    const { loadAppCatalog } = await import('../shared/app-catalog')
    const staticReady = new Set<string>()
    if (connectors) {
      for (const e of connectors.catalog) {
        if (e.gateway || e.clientRegistration !== 'static') continue
        if (await connectors.hasStaticClient(e.id)) staticReady.add(e.id)
      }
    }
    return loadAppCatalog({ staticClientsReady: staticReady }).find((r) => r.id === appId) ?? null
  }

  /**
   * Il login di Composio con l'intenzione in mano: quando il connettore risulta
   * connesso (e l'intenzione è ancora viva e non scaduta) il daemon prosegue
   * DA SOLO con connectApp per l'app scelta. Un secondo clic mentre il login
   * gira non parte un secondo flusso: sostituisce l'intenzione e aspetta.
   * B3: quando finisce male — il login non riesce, l'intenzione scade, l'app
   * non parte — l'esito arriva alla riga (publishAppConnectFailure), a meno
   * che l'utente non l'abbia annullata (l'intenzione non c'è più).
   */
  const runComposioLoginWithIntent = async (): Promise<void> => {
    if (composioLoginInFlight || !connectors) return
    const entry = connectors.catalog.find((e) => e.id === 'composio')
    if (!entry) return
    const promise = connectors.runConnect(entry)
    composioLoginInFlight = promise
    try {
      const r = await promise
      if (r.status === 'connected') await notifyConnectorConnected(entry.id, entry.name, emit, worker).catch(() => undefined)
      // l'intenzione conta QUI: può essere stata annullata (null) o sostituita
      // da un clic su un'altra riga mentre il login girava
      const intent = appConnectIntent
      if (!intent) return
      appConnectIntent = null
      if (r.status !== 'connected') {
        publishAppConnectFailure(intent.appId, 'connect-failed', uiText(UI.appConnectLoginFailed, { name: intent.name }), connectDetailOf(r.message))
        return
      }
      if (Date.now() - intent.at > APP_INTENT_TTL_MS) {
        publishAppConnectFailure(intent.appId, 'connect-failed', uiText(UI.appConnectExpired, { name: intent.name }))
        return
      }
      if (!opts.composioGateway) {
        publishAppConnectFailure(intent.appId, 'connect-failed', uiText(UI.appConnectUnavailable))
        return
      }
      const outcome = await startComposioApp(opts.composioGateway, intent.slug, intent.name)
      if (!outcome.ok) publishAppConnectFailure(intent.appId, outcome.reason, uiText(outcome.message, outcome.values), outcome.detail)
    } catch {
      // B3: il login (o l'avvio dell'app) è CADUTO: lo si dice alla riga, se la prova è ancora sua
      const intent = appConnectIntent
      if (intent) {
        appConnectIntent = null
        publishAppConnectFailure(intent.appId, 'connect-failed', uiText(UI.appConnectLoginFailed, { name: intent.name }))
      }
    } finally {
      composioLoginInFlight = null
      // la fine del login è il segnale con cui la UI si aggiorna (anche quando l'intenzione non c'è più)
      emit({ type: 'connectors' })
    }
  }

  return {
    // ---- agenti ----
    // X1 (fase sicurezza-beta16): la UI ha bisogno ANCHE dei rimossi (la
    // sezione «Archiviati» e il ripristino): la strada esplicita completa
    'agents:list': () => store.listAgentsIncludingRemoved(),
    'agents:create': ([name, description]) => {
      // B2 (fase beta.4): il dialogo «Nuovo» passa di qui — il nome scritto
      // resta (birthName: update_self potrà cambiarlo solo finché è ancora
      // questo) e il bot SI PRESENTA da solo (un turno BOT_INTRO, solo se c'è
      // un modello utilizzabile). create_agent e i modelli NON passano di qui.
      const a = store.createAgent(name as string, (description as string) ?? '', { birthName: String(name ?? '') })
      const intro = maybeEnqueueBotIntro(a.id, {
        getAgent: (id) => store.getAgent(id) ?? undefined,
        getEntries: store.getEntries,
        listProviders: store.listProviders,
        getSetting: store.getSetting,
        enqueue: (job) => enqueueJob(db(), job),
        now: () => Date.now()
      })
      if (intro) worker.poke()
      emit({ type: 'agents' })
      return a
    },
    'agents:update': async ([id, patch]) => {
      const p = patch as { providerId?: string | null; model?: string | null; avatar?: unknown }
      // fase 16 (U2): l'aspetto si valida qui (famiglia tra le 5, colore
      // c1–c7, null = predefinito) — la UI non è fonte di verità
      if (p.avatar !== undefined) {
        // fase 18a (E0): UiText del catalogo, formato nella lingua dell'interfaccia
        const err = avatarValidationError(p.avatar)
        if (err) throw new Error(formatUi(err, uiLanguage()))
      }
      // fase 9 (punto 1): prima di assegnare provider+modello verifica che il
      // modello supporti i tool (Ollama: /api/show → capabilities "tools");
      // senza → errore leggibile e nessuna assegnazione
      if (p.model !== undefined || p.providerId !== undefined) {
        const a = store.getAgent(id as string)
        const providerId = p.providerId !== undefined ? p.providerId : a?.providerId ?? null
        const model = p.model !== undefined ? p.model : a?.model ?? null
        const provider = providerId ? providers.getProvider(providerId) : undefined
        if (providerId && model && provider) {
          const check = await providers.modelSupportsTools(provider, model)
          if (!check.ok) throw new Error(check.error)
        }
      }
      store.updateAgent(id as string, patch as Parameters<typeof store.updateAgent>[1])
      emit({ type: 'agents' })
    },
    // K2 (fase team-bot): eliminazione MORBIA — il turno si ferma, i job
    // escono dalla coda, le routine si fermano e il bot prende deleted_at.
    // Chat, memoria e routine restano TUTTE al loro posto: recuperabile in
    // «Archiviati › Eliminati» per 30 giorni, poi purgeRemoved chiama il
    // percorso duro (hardDeleteAgent). Mai sul bot principale.
    'agents:delete': async ([id]) => {
      refuseMainAgent(id as string)
      loop.interrupt(id as string)
      cancelAgentJobs(db(), id as string)
      store.pauseRoutinesOfAgent(id as string)
      store.setAgentDeleted(id as string, Date.now())
      emit({ type: 'agents' })
    },
    // K2: archivia — stesso fermo (turni e routine) ma NIENTE si perde e il
    // bot torna com'era col Ripristina (le routine restano in pausa: decide
    // l'utente se riaccenderle)
    'agents:archive': ([id]) => {
      refuseMainAgent(id as string)
      loop.interrupt(id as string)
      cancelAgentJobs(db(), id as string)
      store.pauseRoutinesOfAgent(id as string)
      store.setAgentArchived(id as string, Date.now())
      emit({ type: 'agents' })
      return { ok: true }
    },
    'agents:unarchive': ([id]) => {
      store.setAgentArchived(id as string, null)
      emit({ type: 'agents' })
      return { ok: true }
    },
    'agents:restore': ([id]) => {
      store.setAgentDeleted(id as string, null)
      emit({ type: 'agents' })
      return { ok: true }
    },
    // fase 7: il bot principale è UNO (setting mainAgentId) — si cambia dalle
    // impostazioni dell'agente ("Rendi principale")
    'agents:set-main': ([id]) => {
      const a = store.getAgent(id as string)
      if (!a) throw uiError(UI.rpcAgentNotFound)
      store.setSetting('mainAgentId', a.id)
      emit({ type: 'agents' })
      return { ok: true }
    },

    // ---- fase 7: template dei bot + kickstart ----
    'templates:list': () => loadTemplates(),
    'agents:create-from-template': async ([templateId]) => {
      const t = templateById(String(templateId))
      if (!t) throw uiError(UI.rpcTemplateUnknown, { id: String(templateId) })
      // fase 17c (C4/C5): nome/descrizione e kickstart nella lingua dell'utente
      const { pickLang } = await import('../shared/localized')
      const kickLang = currentUserLanguage()
      const a = store.createAgent(pickLang(t.name, kickLang), pickLang(t.description, kickLang))
      // fase 16c (C3.3/C7): con models.main il bot da template nasce «Come gli
      // altri» (null/null: seguirà il principale); senza, il turno di sempre —
      // provider attivo e modello PREDEFINITO (capability "tools" verificata)
      const { assignDefaultModel, newAgentModel } = await import('../main/agent/model-defaults')
      type ModelDefaultsMap = import('../main/agent/model-defaults').ModelDefaultsMap
      if (newAgentModel(store.getSetting<MainModel | null>('models.main', null)) === 'assign-default') {
        const assignment = await assignDefaultModel({
          listProviders: () => store.listProviders(),
          getOverrides: () => store.getSetting<ModelDefaultsMap>('providers.modelDefaults', {}),
          supportsTools: (p, model) => {
            const full = providers.getProvider(p.id)
            return full ? providers.modelSupportsTools(full, model) : Promise.resolve({ ok: false, checked: false, error: uiText(UI.rpcProviderNotFoundLower) })
          }
        })
        if (assignment) store.updateAgent(a.id, { providerId: assignment.providerId, model: assignment.model })
      }
      // il kickstart parte come job della coda: un riavvio a metà lo riprende
      // come gli altri turni (payload.entryId, fase 2)
      const now = Date.now()
      enqueueJob(db(), {
        agentId: a.id,
        kind: 'user-message',
        payload: {
          text: buildKickstartMessage(t, kickLang),
          initiator: 'TEMPLATE_IMPORT',
          extraMeta: { templateName: pickLang(t.name, kickLang) }
        },
        runAt: now,
        now
      })
      worker.poke()
      emit({ type: 'agents' })
      return a
    },

    // ---- transcript ----
    'agents:entries': ([agentId, afterId]) => store.getEntries(agentId as string, (afterId as number) ?? 0),
    // ---- fase cartelle-mac (CM1): le cartelle del Mac collegate al bot ----
    // elenco, aggiungi (il confine rifiuta la casa intera, la radice e le zone
    // segrete, in parole), togli, cambia il permesso. Il percorso lo sceglie
    // l'utente nella finestra di sistema (dialog:pick-folder del main)
    'agent-folders:list': ([agentId]) => linkedFolders(String(agentId)),
    'agent-folders:add': ([agentId, path]) => linkFolder(String(agentId), path),
    'agent-folders:remove': ([agentId, path]) => { unlinkFolder(String(agentId), path); return { ok: true as const } },
    'agent-folders:set-mode': ([agentId, path, mode]) => setLinkedFolderMode(String(agentId), path, mode),
    // OA1 (fase onboarding-a): lo stato del primo avvio — la finestra resta in
    // caricamento finché il daemon non risponde (niente chat vuota, niente
    // «Bot» che compare da sola prima del tempo).
    // OA2: lo stato della GUIDA (onboarding.state) con la sequenza dei passi,
    // e le mosse che la fanno avanzare o riaprire
    'onboarding:state': async () => {
      const base = opts.onboarding?.status() ?? { needed: false, state: null, sequence: ['welcome', 'model', 'approvals', 'chat'] as import('../shared/types').OnboardingStepId[], modelReady: false, guideOpen: false }
      // OA3: le strade del passo modello richiedono la scoperta dei servizi
      // locali — solo qui, che è async
      if (!opts.onboarding) return base
      return { ...base, providerPaths: await opts.onboarding.providerPaths() }
    },
    'onboarding:advance': ([step, outcome]) => {
      if (!opts.onboarding) return false
      return opts.onboarding.advance(step as OnboardingStepId, outcome === 'skipped' ? 'skipped' : 'done')
    },
    'onboarding:reopen': ([target]) => {
      if (!opts.onboarding) return false
      return opts.onboarding.reopen(target as OnboardingStepId | 'restart')
    },
    // OA4: chiudere la card del focus senza scegliere (dismissFocus di Rakazo)
    'onboarding:focus-dismiss': ([entryId]) => {
      if (!opts.onboarding) return { ok: false }
      opts.onboarding.dismissFocus(entryId as number)
      return { ok: true }
    },
    'chat:send': ([agentId, text, images, readingPage]) => {
      // fase pagine (G2/G6): la pagina aperta mentre l'utente scrive.
      // Ritocchi (P1): il meta lo risolve il daemon sulla libreria (fonte di
      // verità) — quello risolto è il meta salvato nell'entry, così la storia
      // ricostruisce sempre la stessa riga
      const page = resolveReadingPageForChat(readingPage)
      // OA4 (fase onboarding-a): un messaggio scritto mentre la card del focus
      // è APERTA diventa la sua RISPOSTA LIBERA (come BC3 per le ask_user):
      // la card si chiude e il messaggio è il primo turno vero del bot
      if (!(images as string[] | undefined)?.length) {
        const focusCard = answerableOnboardingFocus(store.getEntries(agentId as string))
        if (focusCard) {
          const job = enqueueWidgetResponse(db(), agentId as string, focusCard.id, text as string, emit)
          if (job) worker.poke()
          return
        }
      }
      enqueueUserMessage(db(), agentId as string, text as string, images as string[] | undefined, emit, undefined, undefined, undefined, page)
      worker.poke()
    },
    'chat:interrupt': ([agentId]) => {
      loop.interrupt(agentId as string)
    },

    // ---- fase 19a (V3): lo schermo del bot ----
    'screen:open': async ([agentId, mode, opts]) => {
      const { screenOpen } = await import('../main/agent/screen')
      return screenOpen(
        String(agentId ?? ''),
        mode === 'control' ? 'control' : 'view',
        opts && typeof opts === 'object' && (opts as { peek?: unknown }).peek === true ? { peek: true } : undefined
      )
    },
    'screen:release': async ([agentId, note]) => {
      const { screenRelease } = await import('../main/agent/screen')
      return screenRelease(String(agentId ?? ''), typeof note === 'string' ? note : undefined)
    },
    'screen:status': async ([agentId]) => {
      const { screenStatus } = await import('../main/agent/screen')
      return screenStatus(String(agentId ?? ''))
    },

    // ---- fase 19b (T2/T3/T4): terminale, file e attività del computer ----
    /** terminal:open — capability monouso per l'endpoint /term/<cap> (solo docker) */
    'terminal:open': async ([agentId]) => {
      const { terminalOpen } = await import('../main/agent/terminal')
      return terminalOpen(String(agentId ?? ''))
    },
    'files:list': async ([agentId, path]) => {
      const { listBotFiles } = await import('../main/agent/computer-files')
      return listBotFiles(String(agentId ?? ''), path)
    },
    'files:read': async ([agentId, path]) => {
      const { readBotFile } = await import('../main/agent/computer-files')
      return readBotFile(String(agentId ?? ''), path)
    },
    // files:export e files:import NON sono canali della UI: li chiama SOLO il
    // main dopo il dialog del Mac (il renderer non vede né sceglie mai un
    // path del Mac se non da quei dialog o dal trascinamento)
    'files:export': async ([agentId, path, macPath]) => {
      const { exportBotFile } = await import('../main/agent/computer-files')
      return exportBotFile(String(agentId ?? ''), path, macPath)
    },
    'files:import': async ([agentId, dirPath, macPath, overwrite]) => {
      const { importMacFile } = await import('../main/agent/computer-files')
      return importMacFile(String(agentId ?? ''), dirPath, macPath, overwrite === true ? true : undefined)
    },
    'activity:list': async ([agentId, limit]) => {
      const { listComputerActivity } = await import('../main/agent/computer-activity')
      return listComputerActivity(String(agentId ?? ''), Number(limit) || undefined)
    },
    'activity:output': async ([agentId, id]) => {
      const { computerActivityOutput } = await import('../main/agent/computer-activity')
      return { text: await computerActivityOutput(String(agentId ?? ''), String(id ?? '')) }
    },

    // ---- fase 16c (C5): l'Attività globale ----
    /**
     * I dati del feed Attività: task di tutti i bot, esecuzioni delle routine
     * (routine_runs) e i bot che aspettano te. L'ordine, i filtri e la ricerca
     * li fa la funzione pura activityRows del renderer — qui solo i dati.
     */
    'activity:global': async ([limit]) => {
      const { listRoutineRuns } = await import('../main/store/routine-runs')
      const cap = typeof limit === 'number' && limit > 0 ? Math.min(Math.floor(limit), 500) : 200
      const tasks = store.listTasks().slice(0, cap).map((t) => ({
        id: t.id,
        agentId: t.agent_id,
        title: t.title,
        status: t.status as 'working' | 'needs_input' | 'done' | 'failed' | 'cancelled',
        automatic: (t.automatic ?? 0) === 1 ? (1 as const) : (0 as const),
        createdAt: t.created_at,
        updatedAt: t.updated_at,
        summary: t.summary ?? null
      }))
      const runs = listRoutineRuns(db(), Date.now() - 90 * 86_400_000, cap).map((r) => ({
        id: r.id,
        routineId: r.routine_id,
        agentId: r.agent_id,
        title: r.title,
        startedAt: r.started_at,
        endedAt: r.ended_at,
        outcome: r.outcome,
        reason: r.reason
      }))
      // i bot che aspettano te: approvazione o card in sospeso
      const waiting = store.listAgents().filter((a) => a.status === 'paused-for-approval').map((a) => a.id)
      return { tasks, runs, waiting }
    },

    // ---- fase 16c (C4): la ricerca del registro per la finestra Collega app ----
    'connectors:search-registry': async ([query]) => {
      const q = String(query ?? '').trim()
      if (q.length < 2) return []
      const { registrySearchRows } = await import('../main/connectors/apps-search')
      return registrySearchRows(q)
    },

    // ---- fase 3: risposta ai widget ask_user ----
    'widget:respond': async ([agentId, entryId, value]) => {
      const widget = store.getEntries(agentId as string).find((e) => e.id === (entryId as number))
      // fase 6: risposta alla domanda sulle routine in pausa per assenza —
      // "Riattiva tutte" riprende SOLO quelle con pausedForAway, in modo
      // deterministico (non quelle fermate a mano dall'utente)
      if (widget?.meta?.awayResume && presence) {
        const chosen = Array.isArray(value) ? value : [value]
        if (chosen.includes('resume-away')) {
          const resumed = presence.resumeAwayPaused()
          appendLocalNotice(agentId as string, resumed > 0 ? ui(UI.routinesResumed, { count: resumed }) : ui(UI.noRoutinesToResume))
        }
      }
      // OA4 (fase onboarding-a): la card del focus è DETERMINISTICA — il clic
      // su una delle 4 opzioni non apre alcun turno del modello (zero token);
      // il testo libero (da «Scrivi tu…») passa dalla strada delle risposte ai
      // widget: la card si chiude come risposta libera e il messaggio diventa
      // il primo turno vero del bot
      // OAC3 (fase guida): IDEMPOTENTE nel daemon — una card già risolta o
      // chiusa risponde { ok: false }, nessun effetto e nessun job (il
      // controllo e la marcatura stanno in transazione in answerOnboardingFocus);
      // il testo libero sulla card APERTA sveglia il worker come gli altri widget
      if (widget?.meta?.onboardingFocus && opts.onboarding) {
        const meta = widget.meta as { respondedValue?: unknown; widgetDismissed?: boolean }
        if (meta.respondedValue !== undefined || meta.widgetDismissed) return { ok: false }
        const v = Array.isArray(value) ? String(value[0] ?? '') : String(value ?? '')
        if (await opts.onboarding.answerFocus(entryId as number, v)) return { ok: true }
        const freeJob = enqueueWidgetResponse(db(), agentId as string, entryId as number, value as string | string[], emit)
        if (freeJob) worker.poke()
        return { ok: freeJob !== null }
      }
      const job = enqueueWidgetResponse(db(), agentId as string, entryId as number, value as string | string[], emit)
      if (job) worker.poke()
      return { ok: !!job }
    },

    // ---- fase 3: azioni sulle bozze (l'invio vero avviene SOLO qui, al click) ----
    'draft:send': async ([agentId, entryId, body]) => {
      const aid = agentId as string
      const entry = store.getEntries(aid).find((x) => x.id === (entryId as number))
      const message = entry?.meta?.message as SendMessagePayload | undefined
      if (!entry || entry.kind !== 'send-message' || message?.type !== 'draft') throw uiError(UI.rpcDraftNotFound)
      const meta = entry.meta ?? {}
      if (meta.status === 'sent' || meta.status === 'discarded') {
        throw uiError(meta.status === 'sent' ? UI.rpcDraftAlreadySent : UI.rpcDraftAlreadyDiscarded)
      }
      // body modificato inline nella card: persistito prima dell'invio
      // D1: aggiorna anche via.args (l'argomento che verrà davvero inviato)
      if (typeof body === 'string' && body.trim() && body !== message.body) applyDraftBody(message, body)
      const via = message.via
      const notice = (text: UiText): void => {
        appendLocalNotice(aid, text)
      }
      if (!via) {
        notice(ui(UI.rpcDraftNoVia))
        return { ok: false }
      }
      // D1 (difesa in profondità): si eseguono SOLO tool di invio esterno,
      // anche per le bozze salvate nel DB prima della correzione — il click su
      // Invia non può mai eseguire un tool arbitrario lasciato dal modello.
      // Fase 0.3.1001 (M1): lo STESSO classificatore del loop (annotazioni +
      // nome, cfg come sovrascrittura), non più il solo elenco fisso — una
      // bozza con via mcp__ufficio__send_email si può davvero inviare
      const externalCfg = store.getSetting<ExternalSendConfig>('externalSendTools', DEFAULT_EXTERNAL_SEND_TOOLS)
      // fase Composio OAuth (C7 punto 3): la via di una bozza estratta dal
      // blocco è il blocco stesso con UNA sola voce d'invio — si passa anche
      // via.args, così il classificatore la riconosce
      if (!isExternalSend(via.tool, permissions.mcpAnnotationsOf(via.tool), externalCfg, via.args)) {
        // R2 (ritocchi): testo umano col nome dell'app, mai l'id dello strumento
        const app = await sendAppName(via.tool)
        notice(ui(UI.rpcDraftViaRejected, { known: app ? 'yes' : 'no', ...(app ? { app } : {}) }))
        return { ok: false }
      }
      // il click su Invia è il consenso esplicito dell'utente (ha visto tutto il
      // contenuto), ma il gate dei permessi resta in mezzo: una regola blocked
      // nega comunque l'invio
      const verdict = await permissions.check(via.tool, via.args, aid)
      if (verdict.kind === 'deny') {
        const app = await sendAppName(via.tool)
        notice(ui(UI.rpcDraftBlocked, { known: app ? 'yes' : 'no', ...(app ? { app } : {}) }))
        return { ok: false }
      }
      try {
        const { output } = await executeTool(aid, via.tool, via.args)
        // R2 (ritocchi): l'esito (troncato a 2 KB, ripulito) vive nel meta della
        // card; NESSUNA notice di conferma — la card è l'unica conferma
        store.updateEntryMeta(entry.id, {
          ...meta, message, status: 'sent',
          sendResult: redactComposioSecrets(output.slice(0, 2048))
        })
        emitUpdatedEntry(aid, entry.id)
        return { ok: true }
      } catch (e) {
        store.updateEntryMeta(entry.id, { ...meta, message, status: 'error' })
        emitUpdatedEntry(aid, entry.id)
        notice(ui(UI.rpcDraftSendError, { error: redactComposioSecrets(e instanceof Error ? e.message : String(e)) }))
        return { ok: false }
      }
    },
    'draft:discard': ([agentId, entryId]) => {
      const aid = agentId as string
      const entry = store.getEntries(aid).find((x) => x.id === (entryId as number))
      const message = entry?.meta?.message as SendMessagePayload | undefined
      if (!entry || entry.kind !== 'send-message' || message?.type !== 'draft') throw uiError(UI.rpcDraftNotFound)
      if (entry.meta?.status === 'sent') throw uiError(UI.rpcDraftAlreadySent)
      store.updateEntryMeta(entry.id, { ...(entry.meta ?? {}), status: 'discarded' })
      emitUpdatedEntry(aid, entry.id)
      return { ok: true }
    },
    'draft:update': ([agentId, entryId, body]) => {
      const aid = agentId as string
      const entry = store.getEntries(aid).find((x) => x.id === (entryId as number))
      const message = entry?.meta?.message as SendMessagePayload | undefined
      if (!entry || entry.kind !== 'send-message' || message?.type !== 'draft') throw uiError(UI.rpcDraftNotFound)
      if (entry.meta?.status === 'sent' || entry.meta?.status === 'discarded') throw uiError(UI.rpcDraftAlreadyClosed)
      // D1: il body modificato aggiorna anche via.args (il campo mappato sul corpo)
      applyDraftBody(message, String(body ?? ''))
      store.updateEntryMeta(entry.id, { ...(entry.meta ?? {}), message })
      emitUpdatedEntry(aid, entry.id)
      return { ok: true }
    },

    // ---- quick-ask (domanda effimera, non inquina il transcript) ----
    quickask: async ([agentId, question]) => {
      // fase 17b (A2): la domanda della quick ask è testo di una persona
      noteHumanText(String(question ?? ''))
      const agent = store.getAgent(agentId as string)
      // fase 16c (C3.3): il modello risolto («Come gli altri» compreso)
      const { resolveAgentModel } = await import('../main/agent/model-defaults')
      const resolved = agent ? resolveAgentModel(agent, store.getSetting<MainModel | null>('models.main', null)) : null
      if (!resolved) throw uiError(UI.rpcConfigureProvider)
      const provider = providers.getProvider(resolved.providerId)
      if (!provider) throw uiError(UI.rpcProviderNotFound)
      // fase 3: ciò che il bot ha DETTO all'utente sono le send-message (il
      // testo libero è ragionamento interno e non entra nel contesto)
      const context = store.getEntries(agentId as string)
        .slice(-20)
        .filter((e) => e.kind === 'message' || e.kind === 'send-message')
        .map((e) => `${e.role === 'user' ? 'USER' : 'BOT'}: ${e.content.slice(0, 400)}`)
        .join('\n')
      const prompt = secondaryPrompts.quickAsk(context, question as string, currentUserLanguage())
      const controller = new AbortController()
      const stream = llmStream(provider, resolved.model, [{ role: 'user', content: prompt }], [], controller.signal)
      let acc = ''
      let usage: import('../main/agent/llm').LlmChunk['usage'] | undefined
      for await (const ch of stream) {
        if (ch.textDelta) acc += ch.textDelta
        if (ch.usage) usage = ch.usage
      }
      // fase 18a (E4): uso registrato della quick ask
      if (usage) {
        store.recordModelUsage({
          agentId: agentId as string,
          providerId: provider.id,
          providerKind: provider.kind,
          model: resolved.model,
          source: 'quick-ask',
          input: usage.input,
          output: usage.output,
          cacheRead: usage.cacheRead ?? 0,
          cacheWrite: usage.cacheWrite ?? 0,
          costUsd: usage.costUsd ?? null
        })
      }
      return acc
    },

    // ---- routine (la validazione della schedule è la stessa del parser cron dello scheduler) ----
    'routines:list': ([agentId]) => {
      // fase 6: prossima esecuzione calcolata dal daemon (trigger e fuso orario)
      const now = Date.now()
      return store.listRoutines(agentId as string | undefined).map((r): RoutineInfo => {
        const next = r.trigger?.type === 'connector_poll'
          ? nextPollAt(r.last_poll ?? null, r.created_at, r.trigger.intervalMin)
          : r.trigger?.type === 'webhook' || r.trigger?.type === 'presence_return'
            ? null
            : nextScheduleRun(r, now)
        const url = webhookUrl(r)
        return { ...r, next_run: next, ...(url ? { webhook_url: url } : {}) }
      })
    },
    'routines:create': ([agentId, title, prompt, schedule, model]) => {
      // fase 12 (punto 1): niente routine su un SOTTOAGENTE (non è un bot)
      const refusalUi = store.subagentRefusalUi(String(agentId ?? ''))
      // fase 17c: il rifiuto delle routine è SOLO UI (il modello vede la
      // versione inglese nei result dei tool): testo tradotto subito
      if (refusalUi) throw new Error(formatUi(refusalUi, uiLanguage()))
      if (!parseCron(String(schedule))) throw uiError(UI.rpcScheduleInvalid)
      return store.createRoutine(agentId as string, title as string, prompt as string, schedule as string,
        // fase 18b (H7): modello proprio facoltativo, stessa validazione.
        // fase risposta (sonda): l'ipc serializza undefined → null, e null
        // vale come «nessun modello proprio» (prima: TypeError su .providerId)
        model != null ? routineModelPatch(model as Parameters<typeof routineModelPatch>[0]) : {})
    },
    'routines:create-trigger': async ([agentId, title, prompt, trigger, timezone, model]) => {
      // fase 12 (punto 1): niente routine su un SOTTOAGENTE (non è un bot)
      const refusalUi = store.subagentRefusalUi(String(agentId ?? ''))
      if (refusalUi) throw new Error(formatUi(refusalUi, uiLanguage()))
      let t = trigger as RoutineTrigger
      // il webhook nasce col token generato dal server (prima della validazione:
      // il client non lo manda, la UI lo copia dopo la creazione)
      if (t?.type === 'webhook' && !t.token) t = { ...t, token: generateWebhookToken() }
      t = await validateTrigger(t)
      const tz = timezone ? String(timezone) : ''
      if (tz && !isValidTimeZone(tz)) throw uiError(UI.rpcTzInvalid, { tz })
      const created = store.createRoutine(agentId as string, title as string, prompt as string, cronOfTrigger(t), {
        timezone: tz,
        trigger: t,
        // fase 18b (H7): modello proprio (validato: provider esistente, modello non vuoto)
        ...(model != null ? routineModelPatch(model as Parameters<typeof routineModelPatch>[0]) : {})
      })
      const url = webhookUrl(created)
      return { ...created, ...(url ? { webhook_url: url } : {}) }
    },
    'routines:update-trigger': async ([id, patch]) => {
      const p = (patch ?? {}) as { title?: string; prompt?: string; enabled?: number; paused_for_away?: number; trigger?: RoutineTrigger | null; timezone?: string; providerId?: string | null; model?: string | null; thinking?: string | null }
      const cur = store.getRoutine(id as number)
      if (!cur) throw uiError(UI.rpcRoutineNotFound)
      let final: RoutineTrigger | null | undefined
      if (p.trigger !== undefined) {
        if (!p.trigger) {
          final = null // il trigger si toglie: la routine torna al cron della colonna schedule
        } else {
          let incoming = p.trigger
          // il webhook senza token in arrivo mantiene il suo (non si rigenera a ogni modifica)
          if (incoming.type === 'webhook' && !incoming.token) {
            const old = cur.trigger?.type === 'webhook' ? cur.trigger.token : ''
            incoming = { ...incoming, token: old || generateWebhookToken() }
          }
          final = await validateTrigger(incoming)
        }
      }
      if (p.timezone !== undefined && p.timezone && !isValidTimeZone(p.timezone)) {
        throw uiError(UI.rpcTzInvalid, { tz: p.timezone })
      }
      // fase 18b (H7): il modello proprio si aggiorna SOLO se la patch lo tocca
      const hasModel = p.providerId !== undefined || p.model !== undefined || p.thinking !== undefined
      const modelPatch = hasModel
        ? routineModelPatch({
            providerId: p.providerId !== undefined ? p.providerId : cur.providerId,
            model: p.model !== undefined ? p.model : cur.model,
            thinking: p.thinking !== undefined ? p.thinking : cur.thinking
          })
        : null
      store.updateRoutine(id as number, {
        ...(p.title !== undefined ? { title: p.title } : {}),
        ...(p.prompt !== undefined ? { prompt: p.prompt } : {}),
        ...(p.enabled !== undefined ? { enabled: p.enabled } : {}),
        ...(p.paused_for_away !== undefined ? { paused_for_away: p.paused_for_away } : {}),
        ...(p.timezone !== undefined ? { timezone: p.timezone } : {}),
        ...(final !== undefined ? { trigger: final, schedule: cronOfTrigger(final) } : {}),
        ...(modelPatch ? modelPatch : {})
      })
      const updated = store.getRoutine(id as number)
      const url = updated ? webhookUrl(updated) : undefined
      return updated ? { ...updated, ...(url ? { webhook_url: url } : {}) } : null
    },
    'routines:update': ([id, patch]) => {
      if (patch && typeof patch === 'object' && 'schedule' in (patch as Record<string, unknown>) && !parseCron(String((patch as Record<string, unknown>).schedule))) {
        throw uiError(UI.rpcScheduleInvalid)
      }
      store.updateRoutine(id as number, patch as Parameters<typeof store.updateRoutine>[1])
    },
    'routines:delete': ([id]) => {
      store.deleteRoutine(id as number)
    },
    'routines:suggest': ([agentId]) => suggestRoutines(agentId as string),

    // ---- fase 6: presenza (§3ter T2) e consegna dell'outbox ----
    'presence:signal': ([kind]) => {
      if (!presence) throw uiError(UI.rpcPresenceUnavailable)
      presence.onSignal(kind === 'typing' ? 'typing' : 'active')
    },
    'presence:viewing': ([agentId]) => {
      if (!presence) throw uiError(UI.rpcPresenceUnavailable)
      presence.onViewing(typeof agentId === 'string' && agentId ? agentId : null)
    },

    // A4 (fase centro-autorizzazioni): il fuoco della finestra (focus/blur)
    'presence:window-focus': ([focused]) => {
      if (!presence) throw uiError(UI.rpcPresenceUnavailable)
      presence.onWindowFocus(focused === true)
    },
    'outbox:opened': ([agentId]) => {
      // l'utente ha aperto la chat di questo agente: la sua outbox si consegna subito
      const delivered = deliverHeldForAgent(agentId as string, emit, {
        now: Date.now(),
        lastSeen: store.getSetting<number>('presence.lastSeen', 0)
      })
      return { delivered: delivered.length }
    },

    // ---- fase 8 (§3bis L7): task thread ----
    'tasks:list': ([agentId]) => {
      const rows = store.listTasks(typeof agentId === 'string' && agentId ? agentId : undefined)
      return rows.map((t): import('../shared/types').TaskInfo => ({
        id: t.id, agentId: t.agent_id, title: t.title, status: t.status,
        createdAt: t.created_at, updatedAt: t.updated_at, summary: t.summary
      }))
    },
    'tasks:cancel': ([taskId]) => {
      const t = store.getTask(taskId as number)
      if (!t) throw uiError(UI.rpcTaskNotFound)
      if (t.status === 'done' || t.status === 'failed' || t.status === 'cancelled') return { ok: true }
      // prima si ferma il turno (se è quello del task), poi si tolgono i job
      // in coda e infine lo stato: le transizioni dai task chiusi sono bloccate
      loop.interruptTask(t.agent_id, taskId as number)
      cancelTaskJobs(db(), taskId as number)
      store.updateTask(taskId as number, { status: 'cancelled' })
      emit({ type: 'tasks' })
      return { ok: true }
    },

    // ---- fase 12: sottoagenti (card in chat, pannello del figlio, Ferma) ----
    'subagents:list': async ([parentId]) => {
      const { listSubagentsOf } = await import('../main/store/subagents')
      return listSubagentsOf(db(), String(parentId ?? '')).map((r): import('../shared/types').SubagentInfo => {
        // AH2/AH3: per il figlio APERTO si legge il transcript UNA volta —
        // le approvazioni pending per la chat del padre e i passi per la card
        const open = r.status === 'queued' || r.status === 'running'
        const entries = open ? store.getEntries(r.id) : []
        return {
          id: r.id, parentId: r.parent_id, parentTaskId: r.parent_task_id, batchId: r.batch_id, title: r.title, status: r.status,
          summary: r.summary, reportPath: r.report_path,
          createdAt: r.created_at, startedAt: r.started_at, finishedAt: r.finished_at, deadlineAt: r.deadline_at,
          // stato live dell'agente figlio (paused-for-approval = card in attesa)
          agentStatus: store.getAgent(r.id)?.status ?? null,
          // AH3 (fase aiutanti): i PASSI fatti (le chiamate di strumento)
          steps: entries.filter((e) => e.kind === 'tool-call').length,
          // AH2 (fase aiutanti): le approvazioni PENDING del figlio APERTO, lette
          // dal SUO transcript — la chat del padre le mostra sotto la card
          // «Aiutante» (la STESSA approvazione, nessuna copia nel DB)
          pendingApprovals: entries.filter((e) => e.kind === 'approval' && e.meta?.status === 'pending')
        }
      })
    },
    'subagents:stop': async ([id]) => {
      // lo stesso di stop_subagent: interrompe il turno, cancella i job in
      // coda, chiude stopped e controlla il lotto
      const { getSubagent, closeSubagent } = await import('../main/store/subagents')
      const { onSubagentTerminal } = await import('./subagent-ops')
      const row = getSubagent(db(), String(id ?? ''))
      if (!row) throw uiError(UI.rpcSubagentNotFound)
      loop.interrupt(row.id)
      cancelAgentJobs(db(), row.id)
      const closed = closeSubagent(db(), row.id, { status: 'stopped', finishedAt: Date.now() })
      if (closed) onSubagentTerminal(db(), row.id, emit)
      emit({ type: 'subagents', parentId: row.parent_id })
      return { ok: true }
    },

    // ---- fase 10: gruppi di bot (sidebar "Gruppi", vista gruppo) ----
    'groups:list': async () => {
      const { listGroups, groupWithMembers } = await import('../main/store/groups')
      return listGroups().map(groupWithMembers)
    },
    'groups:messages': async ([groupId]) => {
      const { groupMessages } = await import('../main/store/groups')
      return groupMessages(Number(groupId)).map((m) => ({
        id: m.id, groupId: m.group_id, authorKind: m.author_kind, authorId: m.author_id,
        authorName: m.author_name, text: m.text, replyTo: m.reply_to, createdAt: m.created_at,
        // fase 16b (S1.2): il riepilogo di chiusura del coordinatore
        summary: m.summary === 1
      }))
    },
    'groups:send-user': async ([groupId, text]) => {
      // l'utente scrive nel gruppo: messaggio depth 0 (apre la catena) e
      // pianificazione dei turni per i membri
      const groups = await import('../main/store/groups')
      const g = groups.getGroup(Number(groupId))
      if (!g) throw uiError(UI.rpcGroupNotFound)
      const t = String(text ?? '').trim()
      if (!t) throw uiError(UI.rpcTextMissing)
      // fase 17b (A2): il post dell'utente nel gruppo è testo di una persona
      noteHumanText(t)
      const msg = groups.addGroupMessage({
        // fase 17c correzioni (D2): authorName inglese — il MODELLO lo legge
        // come "[user] user: …"; la UI non mostra il nome dell'utente (bolla a destra)
        groupId: g.id, authorKind: 'user', authorId: null, authorName: 'user', text: t, depth: 0
      })
      groups.scheduleTurnsForMessage(msg, emit)
      emit({ type: 'groups' })
      worker.poke()
      return { ok: true, id: msg.id }
    },

    // ---- fase 16b (S1.3): squadre create e modificate dalla UI ----

    'groups:create': async ([name, memberIds, coordinatorId, description]) => {
      const groups = await import('../main/store/groups')
      const n = String(name ?? '').trim()
      if (!n) throw uiError(UI.rpcGroupNameMissing)
      const members = [...new Set((Array.isArray(memberIds) ? memberIds : []).map((m) => String(m)))]
      const agents = store.listAgents()
      // fase 12 (punto 1): un id di figlio non è un bot
      for (const id of members) {
        const refusal = store.subagentRefusal(id)
        if (refusal) throw new Error(refusal)
      }
      const missing = members.filter((id) => !agents.some((a) => a.id === id))
      if (missing.length) throw uiError(UI.rpcGroupMemberUnknown, { ids: missing.join(', ') })
      const coord = String(coordinatorId ?? '')
      if (!coord) throw uiError(UI.rpcGroupCoordinatorRequired)
      if (!members.includes(coord)) throw uiError(UI.rpcGroupCoordinatorNotMember)
      if (members.length < 1 || members.length > MAX_GROUP_MEMBERS) throw uiError(UI.rpcGroupMembersRange)
      // created_by 'user': la crea l'utente — niente card di approvazione
      const group = groups.createGroup(n, String(description ?? '').trim(), 'user', members, coord)
      emit({ type: 'groups' })
      return groups.groupWithMembers(group)
    },

    'groups:update': async ([groupId, patch]) => {
      const groups = await import('../main/store/groups')
      const gid = Number(groupId)
      const g = groups.getGroup(gid)
      if (!g) throw uiError(UI.rpcGroupNotFound)
      const p = (patch ?? {}) as { name?: string; description?: string; addMemberIds?: string[]; removeMemberIds?: string[]; coordinatorId?: string; autonomy?: 'ask' | 'box' | 'box_review' }
      const add = [...new Set(Array.isArray(p.addMemberIds) ? p.addMemberIds.map((m) => String(m)) : [])]
      const remove = [...new Set(Array.isArray(p.removeMemberIds) ? p.removeMemberIds.map((m) => String(m)) : [])]
      // fase 16b correzioni (P4): l'ESITO si valida PRIMA di modificare —
      // membri finali = (attuali + aggiunte − rimozioni), 1 ≤ n ≤ 6: una
      // squadra non può restare senza bot né scavalcare il tetto. Rifiuto
      // senza toccare nulla (nome e descrizione compresi).
      const finalMembers = new Set([...groups.groupMemberIds(gid), ...add].filter((id) => !remove.includes(id)))
      if (finalMembers.size < 1 || finalMembers.size > MAX_GROUP_MEMBERS) throw uiError(UI.rpcGroupMembersRange)
      // seconda regola: se la patch porta un coordinatorId, il nuovo
      // coordinatore deve stare fra i membri FINALI
      if (p.coordinatorId !== undefined) {
        const coord = String(p.coordinatorId ?? '')
        if (!coord || !finalMembers.has(coord)) throw uiError(UI.rpcGroupCoordinatorNotMember)
      }
      if (p.name !== undefined && String(p.name).trim()) groups.updateGroup(gid, { name: String(p.name).trim() })
      if (p.description !== undefined) groups.updateGroup(gid, { description: String(p.description ?? '').trim() })
      // Q1 (fase squadra): l'autonomia della squadra (updateGroup normalizza)
      if (p.autonomy !== undefined) groups.updateGroup(gid, { autonomy: p.autonomy })
      const agents = store.listAgents()
      for (const id of add) {
        const refusal = store.subagentRefusal(id)
        if (refusal) throw new Error(refusal)
      }
      const missing = add.filter((id) => !agents.some((a) => a.id === id))
      if (missing.length) throw uiError(UI.rpcGroupMemberUnknown, { ids: missing.join(', ') })
      for (const id of add) groups.addGroupMember(gid, id)
      let coordinatorChanged = false
      for (const id of remove) {
        // S1.1: se il coordinatore lascia, il primo membro rimasto prende il
        // posto (removeGroupMember elegge da sé) e la riga di sistema lo dice
        const r = groups.removeGroupMember(gid, id)
        groups.cancelMemberGroupJobs(db(), gid, id)
        if (r.coordinatorChanged) coordinatorChanged = true
      }
      if (p.coordinatorId !== undefined) {
        const coord = String(p.coordinatorId ?? '')
        if (!coord || !groups.isGroupMember(gid, coord)) throw uiError(UI.rpcGroupCoordinatorNotMember)
        if (coord !== groups.getGroup(gid)?.coordinator_id) {
          groups.updateGroup(gid, { coordinator_id: coord })
          coordinatorChanged = true
        }
      }
      const updated = groups.getGroup(gid)
      if (!updated) throw uiError(UI.rpcGroupNotFound)
      if (coordinatorChanged && updated.coordinator_id) {
        const name = store.getAgent(updated.coordinator_id)?.name ?? updated.coordinator_id
        const { coordinatorNowText } = await import('../main/agent/group-turns')
        groups.addGroupMessage({
          groupId: gid, authorKind: 'system', authorId: null, authorName: 'sistema',
          text: coordinatorNowText(name)
        })
      }
      emit({ type: 'groups' })
      return groups.groupWithMembers(updated)
    },

    // Q2 (fase squadra): la coda delle approvazioni della squadra — le card
    // pendenti di tutti i membri e dei loro sottoagenti
    'groups:pending-approvals': async ([groupId]) => {
      const groups = await import('../main/store/groups')
      const gid = Number(groupId)
      // Q2: la coda completa della tavola 2 — pendenti, «Fatto da soli» e
      // «Lasciato passare dal revisore»
      return {
        pending: groups.pendingApprovalsForGroup(gid),
        activity: groups.squadActivityForGroup(gid),
        reviewerPassed: groups.reviewerPassedForGroup(gid)
      }
    },

    // Q5 (fase squadra): la vista del team per il pannello destro — stati,
    // contatori, ruoli e «Prodotto dalla squadra»
    'groups:overview': async ([groupId]) => {
      const groups = await import('../main/store/groups')
      return groups.squadOverviewForGroup(Number(groupId))
    },

    // A1 (fase centro-autorizzazioni): tutte le richieste pendenti che
    // spettano all'utente, dalLA tabella approvals (indice su status) unita
    // alle entry delle card — il costo è del numero delle RICHIESTE
    'approvals:pending-all': async () => {
      const center = await import('../main/store/approvals-center')
      return center.pendingApprovalsAll()
    },

    // A2 (fase approvazioni-chiare): il REGISTRO — le decisioni (chi, come,
    // da dove, quando) e le chiamate passate da sole (grant o regola), dal
    // più recente; query indicizzate col tetto in righe
    'approvals:log': async ([limit]) => {
      const center = await import('../main/store/approvals-center')
      return center.approvalLog(Number(limit) || 200)
    },

    // Q4 (fase squadra): le card di approvazione nate nei turni della squadra,
    // da fondere nella timeline nel punto in cui sono nate
    'groups:approval-cards': async ([groupId]) => {
      const groups = await import('../main/store/groups')
      return groups.squadApprovalCardsForGroup(Number(groupId))
    },

    // K2 (fase team-bot): eliminazione MORBIA del team — i job in coda si
    // chiudono, il flag deleted_at lo toglie dalla barra e da ogni percorso
    // del daemon (niente risvegli, niente deleghe); timeline e impostazioni
    // restano per 30 giorni, poi purgeRemoved chiama deleteGroup (quella
    // dura). I BOT RESTANO — con la casella anche (e solo) quelli CREATI
    // per questo team: createdBy di un membro del team.
    'groups:delete': async ([groupId, alsoDeleteMembers]) => {
      const groups = await import('../main/store/groups')
      const gid = Number(groupId)
      if (!groups.getGroup(gid)) throw uiError(UI.rpcGroupNotFound)
      groups.cancelGroupJobs(db(), gid)
      groups.setGroupDeleted(gid, Date.now())
      if (alsoDeleteMembers === true) {
        const memberIds = groups.groupMemberIds(gid)
        const memberSet = new Set(memberIds)
        for (const mid of memberIds) {
          const a = store.getAgent(mid)
          if (a && !a.parentId && a.createdBy && memberSet.has(a.createdBy)) {
            loop.interrupt(mid)
            cancelAgentJobs(db(), mid)
            store.pauseRoutinesOfAgent(mid)
            store.setAgentDeleted(mid, Date.now())
          }
        }
        emit({ type: 'agents' })
      }
      emit({ type: 'groups' })
      return { ok: true }
    },
    // K2: il team archiviato non sveglia i membri e non riceve deleghe
    // (groupsOfMember e scheduleTurnsForMessage lo saltano); il Ripristina
    // lo riporta com'era
    'groups:archive': async ([groupId]) => {
      const groups = await import('../main/store/groups')
      const gid = Number(groupId)
      if (!groups.getGroup(gid)) throw uiError(UI.rpcGroupNotFound)
      groups.cancelGroupJobs(db(), gid)
      groups.setGroupArchived(gid, Date.now())
      emit({ type: 'groups' })
      return { ok: true }
    },
    'groups:unarchive': async ([groupId]) => {
      const groups = await import('../main/store/groups')
      const gid = Number(groupId)
      if (!groups.getGroup(gid)) throw uiError(UI.rpcGroupNotFound)
      groups.setGroupArchived(gid, null)
      emit({ type: 'groups' })
      return { ok: true }
    },
    'groups:restore': async ([groupId]) => {
      const groups = await import('../main/store/groups')
      const gid = Number(groupId)
      if (!groups.getGroup(gid)) throw uiError(UI.rpcGroupNotFound)
      groups.setGroupDeleted(gid, null)
      emit({ type: 'groups' })
      return { ok: true }
    },

    // ---- memoria (fase 4): sezione nella vista dell'agente ----
    // fase memoria-engramma (M6): un'interfaccia sul motore Engramma — le
    // scritture dall'interfaccia portano l'actor homun:user (il registro dice
    // chi); gli errori portano codici e id, mai contenuti di note
    'memory:overview': ([agentId]) => memoryRpc.memoryOverview(agentId as string, store.getSetting),
    'memory:list': ([agentId, opts]) => memoryRpc.memoryList(agentId as string, (opts ?? {}) as Parameters<typeof memoryRpc.memoryList>[1]),
    'memory:search': ([agentId, query, opts]) => memoryRpc.memorySearch(agentId as string, String(query ?? ''), (opts ?? {}) as { explain?: boolean }),
    'memory:note': ([agentId, id]) => memoryRpc.memoryNote(agentId as string, String(id ?? '')),
    'memory:save': async ([agentId, input]) => {
      const note = await memoryRpc.memorySave(agentId as string, input as Parameters<typeof memoryRpc.memorySave>[1])
      const { enqueueEmbedPending } = await import('../main/memory/engine')
      enqueueEmbedPending(db(), agentId as string)
      return note
    },
    'memory:confirm': ([agentId, id]) => memoryRpc.memoryConfirm(agentId as string, String(id ?? '')),
    'memory:discard': ([agentId, id]) => memoryRpc.memoryDiscard(agentId as string, String(id ?? '')),
    'memory:delete': ([agentId, id]) => memoryRpc.memoryDelete(agentId as string, String(id ?? '')),
    'memory:restore': ([agentId, id]) => memoryRpc.memoryRestore(agentId as string, String(id ?? '')),
    'memory:purge': ([agentId, id]) => memoryRpc.memoryPurge(agentId as string, String(id ?? '')),
    // il modello NON si scarica mai da solo: solo da questo click. Correzioni
    // C8: la v0.4.2 collega l'embedder al motore APERTO (pullModel a caldo) —
    // niente più close/open dopo il download: si accoda l'incorporazione per
    // ogni agente (job memory-embed, nella corsia di ciascuno)
    'memory:model-pull': () => {
      const started = memoryRpc.startModelPull(
        (done, total) => emit({ type: 'memory', phase: 'model-pull', done, total }),
        (outcome) => {
          emit({ type: 'memory', phase: 'model-pull', done: outcome.ok ? 1 : 0, total: 1, finished: true, ...(outcome.ok ? {} : { error: outcome.error ?? 'error' }) })
          if (outcome.ok) {
            void (async () => {
              try {
                const m = await import('../main/memory/engine')
                const st = await m.memoryEngineStatus()
                if (st.available && st.model.present) {
                  console.log('[sandbotd] memoria Engramma: modello collegato (ricerca ibrida), incorporazione in coda')
                  m.enqueueEmbedPendingAll(db(), store.listAgents().map((a) => a.id))
                  worker.poke()
                }
              } catch {
                // il collegamento non è andato: alla prossima, senza errori nei log
              }
            })()
          }
        }
      )
      return { started }
    },

    // ---- fase skill (S2/S4/S5/S6): la finestra «Skill» ----
    // la libreria unica: voci con metadati, validità e file; più i plugin
    'skills:library': () => ({
      library: libraryItemsForUi(),
      plugins: pluginSkillGroups()
    }),
    // K2: l'elenco `/` del compositore — la STESSA selezione del loop
    // (invocableSkillsOf) senza i corpi: un'unica fonte di verità
    'skills:invocable': ([agentId]) => invocableSkillList(String(agentId)),
    // PL6 (fase plugin): «Importa skill» — l'APPLY copia o collega (la HOME
    // arriva dal main, che legge le cartelle al clic dell'utente)
    'skills-import:apply': ([payload]) => applySkillsImport(
      String((payload as { home: string }).home),
      (payload as { picks: never[] }).picks,
      (payload as { mode: 'copy' | 'link' }).mode,
      ((payload as { extraDirs?: never[] }).extraDirs ?? [])
    ),
    // lo SKILL.md intero per l'editor (K5: il nome è una cartella valida)
    'skills:get': ([name]) => readSkillMd(assertSkillFolder(String(name))),
    /**
     * Il salvataggio dalla finestra: validazione S1 (le issue tornano al
     * campo, non come errore generico), versione precedente in .versions/,
     * rename cartella+nome insieme, enabledFor quando arriva. Le importate
     * MODIFICATE diventano source 'user' con origin conservato (S4.2).
     * K3: la rinomina usa renameLibraryFolder, che sposta ANCHE la voce del
     * setting — prima la voce nuova nasceva di default (enabledFor ['*']) e
     * quella vecchia restava orfana: una skill «solo Alfa» diventava di tutti.
     */
    'skills:save': ([rec]) => {
      const r = rec as {
        folder?: string; name: string; description: string; body: string
        frontmatter?: Record<string, unknown>; enabledFor?: string[]
      }
      const issues = skillMdIssues({ name: r.name, description: r.description, frontmatter: { ...(r.frontmatter ?? {}) } })
      if (issues.length) return { ok: false as const, issues: issues.map((i) => ({ english: i.english, uiId: i.ui.id, ...(i.ui.values ? { values: i.ui.values } : {}) })) }
      const name = String(r.name).trim()
      const folder = r.folder && isValidSkillName(r.folder) ? r.folder : name
      const skillDir = join(libraryDir(), folder)
      const entry = skillsLibrary()[folder]
      // PL6 (fase plugin): una skill COLLEGATA non si modifica (sola lettura:
      // cambia con la sua cartella originale)
      if (entry?.linkedPath) throw uiError(UI.skillErrLinkedReadonly)
      // nome già usato da UN'ALTRA skill → errore (mai sovrascrittura silenziosa)
      if (name !== folder && existsSync(join(libraryDir(), name))) {
        throw uiError(UI.skillErrDuplicateName)
      }
      if (existsSync(skillDir) && existsSync(join(skillDir, 'SKILL.md'))) saveSkillVersion(skillDir, 'user')
      if (name !== folder && existsSync(skillDir)) renameLibraryFolder(folder, name)
      const parsedOld = existsSync(join(libraryDir(), name, 'SKILL.md'))
        ? parseSkillMd(readFileSync(join(libraryDir(), name, 'SKILL.md'), 'utf8'))
        : null
      const frontmatter = r.frontmatter ?? (parsedOld?.ok ? parsedOld.skill.frontmatter : undefined)
      writeLibrarySkill(
        { name, description: String(r.description ?? ''), body: String(r.body ?? ''), ...(frontmatter ? { frontmatter } : {}) },
        {
          folder: name,
          entry: {
            // un'importata modificata diventa 'user', l'origin resta (S4.2)
            ...(entry?.source === 'github' ? { source: 'user' as const } : {}),
            ...(r.enabledFor ? { enabledFor: r.enabledFor } : {})
          }
        }
      )
      return { ok: true as const, name }
    },
    'skills:delete': ([name]) => {
      if (!deleteLibrarySkill(String(name))) throw uiError(UI.skillErrNotFound)
    },
    'skills:set-enabled-for': ([name, ids]) => setSkillEnabledFor(assertSkillFolder(String(name)), ids as string[]),
    // V5 (fase stato-vivo): l'interruttore Attivo della voce di libreria — spenta, la skill non entra nel prompt di nessun bot
    'skills:set-enabled': ([name, enabled]) => setSkillEnabled(assertSkillFolder(String(name)), Boolean(enabled)),
    'skills:read-file': ([folder, file]) => readSupportFile(assertSkillFolder(String(folder)), String(file)),
    'skills:versions': ([name]) => listSkillVersions(assertSkillFolder(String(name))),
    'skills:restore-version': ([name, file]) => {
      if (!restoreSkillVersion(assertSkillFolder(String(name)), String(file))) throw uiError(UI.skillErrNotFound)
    },
    'skills:export': ([name]) => exportSkillFolder(assertSkillFolder(String(name))),
    // ---- l'import da GitHub (S6): l'anteprima NON salva niente; lo staging
    // resta vivo finché l'utente decide (o scade dopo 10 minuti) ----
    'skills:github-preview': async ([url]) => {
      const out = await previewSkillsFromGithub(String(url), testSkillCloneDeps())
      if (!out.ok) throw new UiError('skill import failed', out.error)
      const id = `skill-import-${++skillImportSeq}`
      skillImports.set(id, { staging: out.staging, preview: out.preview, at: Date.now() })
      pruneSkillImports()
      return { id, preview: out.preview }
    },
    'skills:github-add': ([id, choices, enabledFor]) => {
      const pending = skillImports.get(String(id))
      if (!pending?.preview) throw uiError(UI.skillErrNoSkills)
      const added = addSkillsFromStaging(pending.staging, pending.preview, choices as Array<{ path: string; name?: string }>, (enabledFor as string[]) ?? ['*'])
      releaseSkillImport(String(id))
      return added
    },
    'skills:github-update-preview': async ([name]) => {
      // K5: il nome arriva dalla UI ma il daemon si difende da solo
      assertSkillFolder(String(name))
      const out = await previewSkillUpdate(String(name), { ...testSkillCloneDeps(), catalog: activeSkillCatalog() })
      if (!out.ok) throw new UiError('skill update failed', out.error)
      const id = `skill-update-${++skillImportSeq}`
      skillImports.set(id, { staging: out.staging, diff: out.diff, at: Date.now() })
      pruneSkillImports()
      return { id, diff: out.diff }
    },
    'skills:github-update-apply': ([id, name]) => {
      // K5: la guardia PRIMA di guardare lo staging (il nome è della UI)
      assertSkillFolder(String(name))
      const pending = skillImports.get(String(id))
      if (!pending?.diff) throw uiError(UI.skillErrNoOrigin)
      // K3 (fase skill · catalogo): una voce del catalogo si aggiorna col
      // catalogo attivo (le note e l'invocation seguono il catalogo nuovo)
      const r = applySkillUpdate(String(name), pending.staging, pending.diff, { catalog: activeSkillCatalog() })
      releaseSkillImport(String(id))
      // K6: l'errore umano del rifiuto (skill non valida, origine persa…)
      if (!r.ok) throw new UiError('skill update failed', r.error)
      return true
    },

    // ---- fase skill · catalogo (K2): l'elenco per Sfoglia — il catalogo
    // CURATO vive nel repo (nessuna rete: la lista arriva subito); nei test e
    // nella sonda SANDBOT_TEST_SKILL_CATALOG lo sostituisce (solo insieme a
    // SANDBOT_TEST_USER_DATA) ----
    'skills:catalog': () => activeSkillCatalog(),
    // ---- (K3): l'anteprima di una voce — staging al COMMIT FISSATO della
    // voce (uno sha diverso si rifiuta), i file che entreranno, fonte,
    // licenza e note per Homun; lo staging resta vivo finché l'utente decide ----
    'skills:catalog-preview': async ([id]) => {
      const { previewCatalogSkill } = await import('../main/agent/skill-catalog')
      const entry = activeSkillCatalog().find((e) => e.id === String(id))
      if (!entry) throw uiError(UI.skillErrCatalogMissing)
      const out = await previewCatalogSkill(entry, testSkillCloneDeps())
      if (!out.ok) throw new UiError('catalog preview failed', out.error)
      const previewId = `skill-catalog-${++skillCatalogSeq}`
      skillCatalogPreviews.set(previewId, { staging: out.staging, preview: out.preview, at: Date.now() })
      pruneSkillCatalogPreviews()
      return { previewId, preview: out.preview }
    },
    // ---- (K3): l'installazione dalla finestra — enabledFor scelto
    // dall'utente («Tutti i bot» o un elenco), cartella = id della voce ----
    'skills:catalog-install': async ([previewId, enabledFor]) => {
      const pending = skillCatalogPreviews.get(String(previewId))
      if (!pending) throw uiError(UI.skillErrCatalogPreviewMissing)
      const ids = Array.isArray(enabledFor) ? enabledFor.map(String).filter(Boolean) : []
      if (!ids.length) throw uiError(UI.skillErrBadEnabledFor)
      if (!pending.preview.valid) throw uiError(UI.skillErrCatalogInvalidSkill)
      const { addCatalogSkillFromStaging } = await import('../main/agent/skill-catalog')
      const r = addCatalogSkillFromStaging(pending.staging, pending.preview, ids)
      if (r.ok) releaseSkillCatalogPreview(String(previewId))
      else throw new UiError('catalog install failed', r.error)
      return { ok: true, name: r.name }
    },

    // ---- MCP ----
    'mcp:list': () => mcp().then((x) => x.listServers()),
    'mcp:save': async ([s, secret]) => {
      const x = await mcp()
      // R1: anche il server manuale ha un toolSlug STABILE (se non ce l'ha già)
      const incoming = s as Parameters<typeof x.saveServers>[0][number]
      if (!incoming.toolSlug) {
        const { toolSlugKeeping } = await import('../main/mcp/slug')
        incoming.toolSlug = toolSlugKeeping(x.listServers(), incoming.id, incoming.name)
      }
      // E1 (fase mcp-env): le VARIABILI del server stdio manuale — i valori
      // NON segreti restano in config, i SEGRETI mai (sanificati qui, vanno
      // cifrati sotto); chi dichiara una riga segreta non vedrà mai il valore
      // tornare indietro da mcp:list
      const storeMod = await import('../main/connectors/sealed-store')
      const { createConnectorsSecretStore } = storeMod
      const { getConnectorsKey } = await import('./keychain')
      const sealed = createConnectorsSecretStore({
        getKey: () => getConnectorsKey(),
        getSetting: store.getSetting,
        setSetting: store.setSetting
      })
      const sec = secret as McpServerSecret | undefined
      // PP2 (fase plugin-pulita): la scrittura del segreto è la funzione PURA
      // condivisa con mcp:replace-secret (planServerSecret) e il suo apply —
      // il piano si fa PRIMA, la config si salva DOPO le scritture: una
      // scrittura che non riescita non lascia un server a metà, e auth.kind
      // entra nella config SALVATA (prima si scriveva sull'oggetto del
      // chiamante e non arrivava mai al database: il resolver non mandava il
      // token del form)
      const envForm = incoming.transport === 'stdio' && Boolean(incoming.envSpec?.length || incoming.envValues || incoming.needsAuth)
      const plan = planServerSecret(sec, {
        env: envForm ? ((await sealed.read<Record<string, string>>(incoming.id, SECRET_KIND.env).catch(() => null)) ?? {}) : {}
      }, {
        mode: 'save',
        transport: incoming.transport,
        form: envForm ? { envSpec: incoming.envSpec, envValues: incoming.envValues } : undefined
      })
      if (envForm) {
        incoming.envValues = plan.envValues
        // U7 (fase mcp-ui): il needsAuth «da compilare» (variabili riferite
        // importate) si PULISCE quando TUTTE le chiavi hanno un valore
        const { manualNeedsAuthAfterFill } = await import('../main/mcp/manual-env')
        incoming.needsAuth = manualNeedsAuthAfterFill(incoming.needsAuth, { ...plan.envValues, ...plan.sealedEnv })
      }
      await applyServerSecretPlan(sealed, incoming.id, plan)
      if (plan.auth) incoming.auth = plan.auth
      x.saveServers([...x.listServers().filter((y) => y.id !== incoming.id), incoming])
      // U5 (fase mcp-ui): dopo ogni aggiunta, modifica o riaccensione il test
      // di connessione parte DA SOLO e i bot abilitati ricevono la nota di
      // sistema («Server MCP collegato: <nome> (N strumenti)» / «non parte:
      // <errore>»); la finestra mostra lo stesso esito col pallino della riga.
      // U7: i server «da compilare» (needsAuth) non si testano: non devono
      // ancora funzionare, aspettano i valori dell'utente
      if (incoming.enabled && !incoming.needsAuth) {
        void (async () => {
          let test: { ok: boolean; tools?: string[]; error?: string }
          try {
            test = await x.testServer(incoming.id)
          } catch (e) {
            test = { ok: false, error: e instanceof Error ? e.message : String(e) }
          }
          await notifyMcpServerState(incoming, test, emit, worker).catch(() => undefined)
        })()
      }
      return x.listServers()
    },
    'mcp:delete': async ([id]) => {
      const x = await mcp()
      x.saveServers(x.listServers().filter((y) => y.id !== id))
    },
    'mcp:test': ([id]) => mcp().then((x) => x.testServer(id as string)),
    // PP2 (fase plugin-pulita): il token di un server si cambia DOVE VIVE il
    // server. RPC stretta: scrive SOLO il segreto cifrato (la funzione
    // condivisa con mcp:save), non tocca nient'altro della config; aggiorna
    // auth.kind se serve; pulisce needsReauth / needsAuth quando ora c'è
    // tutto; poi il test di connessione parte da solo (U5) con la nota di
    // sistema di oggi, e il suo esito torna alla scheda («collegato» / il
    // motivo). Vale per i server manuali E per quelli del catalogo,
    // importati o del registro (stesso id, stesso store). Il valore non si
    // logga mai. Un id inesistente: errore pulito, NESSUNA scrittura.
    'mcp:replace-secret': async ([id, secret]) => {
      const x = await mcp()
      const servers = x.listServers()
      const cfg = servers.find((s) => s.id === id)
      if (!cfg) throw uiError(UI.rpcServerNotFound, { id: String(id) })
      const sec = (secret ?? {}) as McpServerSecret
      if (!sec.bearerToken && Object.keys(sec.headers ?? {}).length === 0 && Object.keys(sec.env ?? {}).length === 0) {
        throw uiError(UI.rpcInvalidValueType, { kind: 'secret' })
      }
      const storeMod = await import('../main/connectors/sealed-store')
      const { getConnectorsKey } = await import('./keychain')
      const sealed = storeMod.createConnectorsSecretStore({
        getKey: () => getConnectorsKey(),
        getSetting: store.getSetting,
        setSetting: store.setSetting
      })
      // i segreti vecchi si rileggono SOLO per ciò che si sostituisce (si fondono, una chiave per volta)
      const old: ServerSecretOld = {}
      if (!sec.bearerToken && sec.headers) old.headers = (await sealed.read<Record<string, string>>(cfg.id, SECRET_KIND.headers).catch(() => null)) ?? {}
      if (cfg.transport === 'stdio' && sec.env) old.env = (await sealed.read<Record<string, string>>(cfg.id, SECRET_KIND.env).catch(() => null)) ?? {}
      const plan = planServerSecret(sec, old, { mode: 'replace', transport: cfg.transport })
      await applyServerSecretPlan(sealed, cfg.id, plan)
      // la config: SOLO auth.kind, needsAuth e needsReauth — e solo se cambiano
      const changed: typeof cfg = { ...cfg }
      let configChanged = false
      if (plan.auth && changed.auth?.kind !== plan.auth.kind) {
        changed.auth = plan.auth
        configChanged = true
      }
      const needsAuth = needsAuthAfterSecret(changed.needsAuth, {
        env: { ...(changed.envValues ?? {}), ...(plan.sealedEnv ?? old.env ?? {}) },
        headers: plan.writes.find((w) => w.kind === 'headers')?.value as Record<string, string> | undefined ?? old.headers ?? {}
      })
      if (needsAuth !== changed.needsAuth) {
        if (needsAuth) changed.needsAuth = needsAuth
        else delete changed.needsAuth
        configChanged = true
      }
      // needsReauth lo dice la pagina da connectors.state (stato «needs_auth»
      // dell'ultima prova): l'ultima prova fallita — errore o token scaduto —
      // si dimentica, e il test che parte adesso la riscrive se il nuovo
      // valore non basta
      const states = store.getSetting<Record<string, { status?: string }>>('connectors.state', {})
      if (plan.writes.length > 0 && states[cfg.id] && (states[cfg.id].status === 'needs_auth' || states[cfg.id].status === 'error')) {
        const rest = { ...states }
        delete rest[cfg.id]
        store.setSetting('connectors.state', rest)
      }
      if (configChanged) x.saveServers(servers.map((s) => (s.id === cfg.id ? changed : s)))
      emit({ type: 'connectors' })
      // U5, come mcp:save — mai per gli spenti e per chi aspetta ancora dei valori
      let test: { ok: boolean; tools?: string[]; error?: string } | null = null
      if (changed.enabled && !needsAuth) {
        try {
          test = await x.testServer(cfg.id)
        } catch (e) {
          test = { ok: false, error: e instanceof Error ? e.message : String(e) }
        }
        await notifyMcpServerState(changed, test, emit, worker).catch(() => undefined)
      }
      return { ok: true, test }
    },
    // PL2 (fase plugin): gli strumenti completi di un server (annotazioni
    // comprese) per la scheda «Autorizzazioni»
    'mcp:tools': ([id]) => mcp().then((x) => x.toolsOfServer(id as string)),
    // PP2 (fase plugin-pulita): i NOMI dei segreti di ogni server, mai i
    // valori — quali intestazioni e quali variabili sono salvate, e dove c'è
    // un token. Lo chiedono la riga «Account» della scheda (un campo per
    // nome) e la Cassaforte «Dei plugin» («intestazioni: 2»). I valori
    // cifrati si aprono qui e restano qui. Se la chiave manca l'errore
    // arriva intero (MasterKeyUnavailableError): un elenco vuoto mentirebbe.
    'mcp:secret-names': async () => {
      const x = await mcp()
      const storeMod = await import('../main/connectors/sealed-store')
      const { getConnectorsKey } = await import('./keychain')
      const sealed = storeMod.createConnectorsSecretStore({
        getKey: () => getConnectorsKey(),
        getSetting: store.getSetting,
        setSetting: store.setSetting
      })
      const names = await Promise.all(x.listServers().map(async (s) => {
        const [bearer, headers, env] = await Promise.all([
          sealed.read<string>(s.id, SECRET_KIND.bearer),
          sealed.read<Record<string, string>>(s.id, SECRET_KIND.headers),
          sealed.read<Record<string, string>>(s.id, SECRET_KIND.env)
        ])
        return {
          id: s.id,
          bearer: Boolean(bearer),
          headers: Object.keys(headers ?? {}).filter((k) => headers?.[k]),
          env: Object.keys(env ?? {}).filter((k) => env?.[k])
        }
      }))
      return names.filter((n) => n.bearer || n.headers.length > 0 || n.env.length > 0)
    },
    // PL3 (fase plugin): l'aggregato INDICIZZATO dell'uso degli strumenti
    // (ultimo uso + settimana) per la tabella «Collegati»
    'plugins:usage': () => toolUseSummaries(db(), Date.now() - 7 * 24 * 3600 * 1000),

    // ---- fase 5: connettori del catalogo ("Connetti app") ----
    'connectors:list': () => {
      if (!connectors) throw uiError(UI.rpcConnectorsUnavailable)
      return connectors.list()
    },
    'connectors:connect': async ([id]) => {
      if (!connectors) throw uiError(UI.rpcConnectorsUnavailable)
      const entry = connectors.catalog.find((e) => e.id === id)
      if (!entry) throw uiError(UI.rpcConnectorUnknown, { id: String(id) })
      // fase Composio OAuth (C6): le due strade di Composio non possono essere
      // attive insieme (gli strumenti si doppiano) — attivare il login chiede
      // prima di disattivare la chiave di progetto
      if (entry.id === 'composio' && opts.composio && (await opts.composio.status()).active) {
        return { started: false, conflict: 'composio-key' as const }
      }
      // il flusso OAuth dura fino a 10 minuti (browser): parte in parallelo e
      // la UI segue gli eventi {type:'connectors'}
      void connectors.runConnect(entry).then(async (r) => {
        // il connettore è attivo: gli agenti con offerte pendenti ricevono un
        // messaggio di sistema (meta.initiator CONNECTOR_CONNECTED)
        if (r.status === 'connected') await notifyConnectorConnected(entry.id, entry.name, emit, worker)
      })
      return { started: true }
    },
    'connectors:disconnect': ([id]) => {
      if (!connectors) throw uiError(UI.rpcConnectorsUnavailable)
      return connectors.disconnect(String(id))
    },
    'connectors:set-tools': ([id, disabledTools]) => {
      if (!connectors) throw uiError(UI.rpcConnectorsUnavailable)
      connectors.setDisabledTools(String(id), (disabledTools as string[]) ?? [])
    },
    'connectors:set-instructions': ([id, instructions]) => {
      if (!connectors) throw uiError(UI.rpcConnectorsUnavailable)
      connectors.setInstructions(String(id), String(instructions ?? ''))
    },
    'connectors:save-static': ([id, clientId, clientSecret]) => {
      if (!connectors) throw uiError(UI.rpcConnectorsUnavailable)
      return connectors.saveStaticClient(String(id), String(clientId ?? ''), String(clientSecret ?? ''))
    },

    // ---- fase 13: connettori su larga scala (registro, plugin, gateway) ----

    /** I server del registro/plugin/gateway e i plugin installati (scheda Installati). */
    'connectors:installed': async () => {
      const mcpMod = await mcp()
      const { installedPlugins } = await import('../main/connectors/install')
      const { getSetting } = store
      // N1 (fase mcp-egress-sicurezza): anche l'errore dell'ultima prova — il
      // foglio del server dice PERCHÉ non parte (es. motore senza recinto)
      const states = getSetting<Record<string, { status?: string; error?: string }>>('connectors.state', {})
      // M2: il bottone di un server OAuth in needs_auth dice "Connetti" se non
      // ha MAI avuto token (plugin appena installato) e "Riconnetti" se la
      // sessione è scaduta — i token, quando ci sono, stanno nello store cifrato
      let storeRead: ((id: string, key: string) => Promise<unknown>) | null = null
      try { storeRead = (await installBridge()).getInstallDeps().store.read } catch { storeRead = null }
      const servers = []
      // PL7 (fase plugin): TUTTI i server, i MANUALI compresi — la casa è la
      // pagina «Plugin» (una volta i manuali stavano solo nella loro finestra)
      for (const s of mcpMod.listServers()) {
        // L1: needsReauth dice alla scheda Installati quando mostrare il bottone
        const needsReauth = s.auth?.kind === 'oauth' && !s.catalogId && states[s.id]?.status === 'needs_auth'
        let neverAuthorized: boolean | undefined
        if (needsReauth && storeRead) neverAuthorized = !(await storeRead(s.id, 'oauth.tokens'))
        // fase mcp-setup (M6.1): lo stato dell'ULTIMA PROVA del server — la
        // riga della finestra App dice «Connessa» solo se è davvero partito
        const stateStatus = states[s.id]?.status
        const stateError = states[s.id]?.error
        servers.push({ ...s, needsReauth, stateStatus, stateError, ...(neverAuthorized !== undefined ? { neverAuthorized } : {}) })
      }
      // punto 4: "nuova versione disponibile" se lo sha del marketplace è
      // cambiato rispetto a quello installato (aggiornare = nuova card)
      const plugins = installedPlugins({ getSetting }).map((p) => ({ ...p, updateAvailable: false }))
      if (opts.marketplaces) {
        const { ok } = await opts.marketplaces.catalogs().catch(() => ({ ok: [], failed: [] }))
        for (const p of plugins) {
          const inMarketplace = ok
            .find((c) => c.parsed.name === p.marketplace)?.parsed.plugins.find((x) => x.name === p.name)
          const sha = inMarketplace && 'sha' in inMarketplace.source ? (inMarketplace.source as { sha?: string }).sha : undefined
          if (sha && sha !== p.sha) p.updateAvailable = true
        }
      }
      return {
        servers: servers.map((s) => ({ ...s, tools: undefined, toolsCount: null })),
        plugins
      }
    },
    /** Il click su Aggiungi/No della card "Aggiungi server MCP" (codice del daemon). */
    'connectors:resolve-mcp-server': async ([agentId, entryId, decision]) => {
      const aid = agentId as string
      const entry = store.getEntries(aid).find((e) => e.id === (entryId as number))
      const message = entry?.meta?.message as SendMessagePayload | undefined
      if (!entry || entry.kind !== 'send-message' || message?.type !== 'mcp-server') throw uiError(UI.rpcMcpProposalNotFound)
      const status = entry.meta?.status as string | undefined
      // L8: lo stato 'installing' si segna PRIMA di iniziare — due click ravvicinati
      // non installano due volte
      if (status === 'installed' || status === 'declined') throw uiError(UI.rpcProposalHandled)
      if (status === 'installing') throw uiError(UI.rpcInstalling)
      if (decision !== 'add') {
        store.updateEntryMeta(entry.id, { ...entry.meta, status: 'declined' })
        emitUpdatedEntry(aid, entry.id)
        return { ok: true, installed: false }
      }
      store.updateEntryMeta(entry.id, { ...entry.meta, status: 'installing' })
      emitUpdatedEntry(aid, entry.id)
      // M5: l'installazione è protetta — un'eccezione (cpSync/mkdirSync col
      // disco pieno, errore inatteso del registro) NON lascia la card in
      // 'installing' per sempre (ogni click dopo risponderebbe "in corso").
      // X2: anche l'eccezione prende la sua categoria (dal codice/tipo)
      let r: { ok: true; message: string } | { ok: false; error: string; category?: McpErrorCategory }
      try {
        const { installMcpServer } = await import('../main/connectors/install')
        r = await installMcpServer(message, aid, (await installBridge()).getInstallDeps())
      } catch (e) {
        r = { ok: false, error: e instanceof Error ? e.message : String(e), category: classifyMcpError(e) }
      }
      // K3 (fase conversione-chat): accanto al testo tecnico va il suo CODICE
      // (dove l'errore nasce: installErrorCodeOf) — la card mostra la frase del
      // catalogo, il testo solo nei «Dettagli tecnici»; il codice torna anche al click
      const { installErrorCodeOf } = await import('../main/connectors/install')
      const code = r.ok ? undefined : (installErrorCodeOf(r.error) ?? undefined)
      store.updateEntryMeta(entry.id, { ...entry.meta, status: r.ok ? 'installed' : 'error', ...(r.ok ? {} : { error: r.error, ...(code ? { errorCode: code } : {}) }) })
      emitUpdatedEntry(aid, entry.id)
      // fase mcp-setup (M5.2): se il server è GIÀ partito (niente da
      // configurare), il bot riceve subito CONNECTOR_CONNECTED; se invece
      // serve il modulo, la notifica arriva dal clic di «Accedi con…»
      if (r.ok) {
        const { serverIdFor, parseMcpServerId } = await import('../main/connectors/install')
        const parsed = parseMcpServerId(message.id)
        const sid = message.serverId
          ?? ('error' in parsed ? null
            : parsed.kind === 'registry' ? serverIdFor({ kind: 'registry', name: parsed.name })
              : parsed.kind === 'npm'
                ? serverIdFor({ kind: 'npm', name: parsed.name, version: parsed.version ?? '' })
                : serverIdFor({ kind: 'url', url: parsed.url }))
        const cfg = sid ? (await mcp()).listServers().find((s) => s.id === sid) : null
        if (cfg && !cfg.needsAuth) await notifyMcpServerConnected([message.id], cfg, emit, worker)
      }
      // E3 (fase mcp-env): se l'aggiunta fallisce su un INDIRIZZO proposto
      // dal bot (url:) o con l'odore del not-mcp, la guida dice la strada
      // giusta: niente colpa al servizio, card offer_mcp_window e la frase
      // dell'import da Cursor/Claude/ZCode (il bot NON legge quei file)
      const { classifyConnectError } = await import('../main/connectors/install')
      const { MCP_WINDOW_IMPORT_GUIDANCE } = await import('../main/agent/connectors-policy')
      const guidaImport = !r.ok && (message.id.startsWith('url:') || classifyConnectError(r.error) === 'not-mcp')
        ? ` ${MCP_WINDOW_IMPORT_GUIDANCE}` : ''
      // fase 17c (C2, MU): il testo per il modello resta inglese; meta.ui
      // dice alla UI cosa mostrare nella lingua dell'interfaccia.
      // X2 (fase sicurezza-beta16): l'errore NON entra nel testo al bot — SOLO
      // la categoria fissa (il corpo può averlo scelto il server); il nome è
      // ripulito. Il testo completo resta alla UI, tagliato a 300.
      const text = r.ok
        ? `[sistema] ${r.message}`
        : `[sistema] Server "${sanitizeServerNoteName(message.name)}" NOT added: ${mcpErrorCategoryText(r.category ?? 'unknown-error')}.${guidaImport}`
      enqueueUserMessage(db(), aid, text, undefined, emit, undefined, 'CONNECTOR_INSTALLED', {
        ui: r.ok ? ui(UI.sistemaServerAdded, { name: message.name }) : ui(UI.sistemaServerAddFailed, { name: message.name, error: clipErrorText(r.error) })
      })
      worker.poke()
      return r.ok ? r : { ...r, ...(code ? { code } : {}) }
    },
    /** Il click su Installa/No della card "Installa plugin" (codice del daemon). */
    // V6 (fase stato-vivo): il click su Attiva/Non ora della scheda offer_enable_plugin
    'plugins:enable': async ([agentId, entryId, decision]) => {
      const aid = agentId as string
      return resolveEnablePluginCard(aid, Number(entryId), decision === 'enable' ? 'enable' : 'not-now', emit, worker)
    },
    'plugins:resolve': async ([agentId, entryId, decision]) => {
      const aid = agentId as string
      const entry = store.getEntries(aid).find((e) => e.id === (entryId as number))
      const message = entry?.meta?.message as SendMessagePayload | undefined
      if (!entry || entry.kind !== 'send-message' || message?.type !== 'plugin') throw uiError(UI.rpcPluginProposalNotFound)
      const status = entry.meta?.status as string | undefined
      // L8: come la card del server — 'installing' prima di iniziare
      if (status === 'installed' || status === 'declined') throw uiError(UI.rpcProposalHandled)
      if (status === 'installing') throw uiError(UI.rpcInstalling)
      if (decision !== 'install') {
        // L7: il "No" cancella lo staging che la card teneva in attesa
        const { discardPluginProposal } = await import('../main/connectors/install')
        discardPluginProposal(String(message.id))
        store.updateEntryMeta(entry.id, { ...entry.meta, status: 'declined' })
        emitUpdatedEntry(aid, entry.id)
        return { ok: true, installed: false }
      }
      store.updateEntryMeta(entry.id, { ...entry.meta, status: 'installing' })
      emitUpdatedEntry(aid, entry.id)
      // M5: come la card del server — l'eccezione diventa status 'error' col
      // messaggio, e il bot riceve comunque il [sistema]
      let r: { ok: true; message: string } | { ok: false; error: string }
      try {
        const { installPlugin } = await import('../main/connectors/install')
        r = await installPlugin(message, aid, (await installBridge()).getInstallDeps(), store.setSetting, store.getSetting)
      } catch (e) {
        r = { ok: false, error: e instanceof Error ? e.message : String(e) }
      }
      // K3 (fase conversione-chat): come la card del server — il codice accanto al testo tecnico, e al click
      const { installErrorCodeOf } = await import('../main/connectors/install')
      const code = r.ok ? undefined : (installErrorCodeOf(r.error) ?? undefined)
      store.updateEntryMeta(entry.id, { ...entry.meta, status: r.ok ? 'installed' : 'error', ...(r.ok ? {} : { error: r.error, ...(code ? { errorCode: code } : {}) }) })
      emitUpdatedEntry(aid, entry.id)
      // fase 17c (C2, MU): come la card del server — testo inglese al modello, ui alla vista
      const text = r.ok ? `[sistema] ${r.message}` : `[sistema] Plugin "${message.name}" NOT installed: ${r.error}`
      enqueueUserMessage(db(), aid, text, undefined, emit, undefined, 'PLUGIN_INSTALLED', {
        ui: r.ok ? ui(UI.sistemaPluginInstalled, { name: message.name }) : ui(UI.sistemaPluginInstallFailed, { name: message.name, error: r.error })
      })
      worker.poke()
      return r.ok ? r : { ...r, ...(code ? { code } : {}) }
    },
    /** Valori di chiavi/header/variabili/userConfig di un server: SOLO nello store cifrato. */
    'connectors:save-server-values': async ([serverId, kind, values]) => {
      const { getInstallDeps } = await import('../main/connectors/install-bridge')
      const { SECRET_KIND } = await import('../main/connectors/install')
      const deps = getInstallDeps()
      const v = (values ?? {}) as Record<string, string>
      // L1: la UI passa uno dei kind di SECRET_KIND; un kind sconosciuto si rifiuta
      const kindStr = String(kind) as keyof typeof SECRET_KIND
      if (!(kindStr in SECRET_KIND)) throw uiError(UI.rpcInvalidValueType, { kind: String(kind) })
      const storeKey = SECRET_KIND[kindStr]
      if (kindStr === 'bearer') await deps.store.write(String(serverId), storeKey, v.token ?? '')
      else await deps.store.write(String(serverId), storeKey, v)
      // needsAuth si pulisce solo quando TUTTE le chiavi attese sono arrivate
      const mcpMod = await mcp()
      const servers = mcpMod.listServers()
      const cfg = servers.find((x) => x.id === serverId)
      if (cfg?.needsAuth) {
        const saved = (await deps.store.read<Record<string, string>>(String(serverId), storeKey)) ?? {}
        if (cfg.needsAuth.keys.every((k) => saved[k])) {
          cfg.needsAuth = undefined
          mcpMod.saveServers(servers)
        }
      }
      deps.onChange()
      return { ok: true }
    },
    /** Abilitazione per bot: server MCP, plugin (scheda Installati) o toolkit Composio (fase app A5). */
    'connectors:set-enabled-for': async ([kind, id, agentIds]) => {
      const ids = Array.isArray(agentIds) ? agentIds.map(String) : []
      const mcpMod = await mcp()
      if (kind === 'composio') {
        if (!opts.composio) throw uiError(UI.composioNotActive)
        opts.composio.setEnabledFor(String(id ?? ''), ids)
        return { ok: true }
      }
      if (kind === 'server') {
        const servers = mcpMod.listServers()
        const cfg = servers.find((x) => x.id === id)
        if (!cfg) throw uiError(UI.rpcServerNotFound, { id: String(id) })
        cfg.enabledFor = ids.includes('*') ? ['*'] : ids
        mcpMod.saveServers(servers)
        return { ok: true }
      }
      const { installedPlugins, PLUGINS_SETTING } = await import('../main/connectors/install')
      const all = installedPlugins({ getSetting: store.getSetting })
      const idx = all.findIndex((x) => x.name === String(id))
      if (idx < 0) throw uiError(UI.rpcPluginNotFound, { id: String(id) })
      all[idx]!.enabledFor = ids.includes('*') ? ['*'] : ids
      store.setSetting(PLUGINS_SETTING, all)
      return { ok: true }
    },
    /** Disinstallazione di un server del registro/plugin/gateway (solo dalle Impostazioni). */
    'connectors:uninstall-server': async ([id]) => {
      const mcpMod = await mcp()
      const { getInstallDeps } = await import('../main/connectors/install-bridge')
      // L2: i segreti seguono il server (store cifrato) e il client vivo si chiude
      await getInstallDeps().store.removeAll(String(id)).catch(() => undefined)
      mcpMod.disconnectServer(String(id))
      mcpMod.saveServers(mcpMod.listServers().filter((s) => s.id !== id))
      emit({ type: 'connectors' })
      return { ok: true }
    },
    /** L1: la card "Riconnetti" della scheda Installati rifà l'OAuth del server scaduto. */
    'connectors:reconnect-server': async ([id]) => {
      const { reconnectServer } = await import('../main/connectors/install')
      const r = await reconnectServer(String(id), (await installBridge()).getInstallDeps(), store.getSetting, store.setSetting)
      emit({ type: 'connectors' })
      return r
    },
    /**
     * Fase mcp-setup (M3): lo spec del modulo di configurazione di un server
     * installato (card M4 e foglio M6). Le variabili si rileggono dalla voce
     * del registro; i SEGRETI non tornano mai (solo il flag «salvato»).
     */
    'connectors:server-setup': async ([id]) => {
      const { serverSetupSpec } = await import('../main/connectors/install')
      const spec = await serverSetupSpec(String(id), (await installBridge()).getInstallDeps())
      // M6.1: lo stato dell'ultima prova — la card dice «✓ collegato» solo se
      // il server è partito DAVVERO (prove fatte altrove comprese)
      if (spec) spec.stateStatus = store.getSetting<Record<string, { status?: string }>>('connectors.state', {})[String(id)]?.status
      return spec
    },
    /**
     * Fase mcp-setup (M3): il clic su «Accedi con <Nome>» / «Collega» del
     * modulo — salva i valori (i segreti SOLO nello store cifrato), prova la
     * connessione (OAuth col browser quando serve) e avvisa il bot (M5.2).
     */
    'connectors:server-connect': async ([id, input]) => {
      const { connectServerSetup } = await import('../main/connectors/install')
      const i = (input ?? {}) as { vars?: Record<string, string>; token?: string }
      const r = await connectServerSetup(String(id), i, (await installBridge()).getInstallDeps(), store.getSetting, store.setSetting)
      emit({ type: 'connectors' })
      if (r.ok) {
        // M5.2: il bot che ha proposto il server riceve CONNECTOR_CONNECTED
        const cfg = (await mcp()).listServers().find((s) => s.id === id)
        if (cfg?.source?.kind === 'registry') {
          await notifyMcpServerConnected([`registry:${cfg.source.name}`, `url:${cfg.source.name}`], cfg, emit, worker)
        }
      }
      return r
    },
    /** Disinstallazione di un plugin: cartelle (Mac e box), server, skill. */
    'plugins:uninstall': async ([name, marketplace]) => {
      const { installedPlugins, uninstallPlugin } = await import('../main/connectors/install')
      const { getInstallDeps } = await import('../main/connectors/install-bridge')
      const all = installedPlugins({ getSetting: store.getSetting })
      const rec = all.find((x) => x.name === String(name) && x.marketplace === String(marketplace))
      if (!rec) throw uiError(UI.rpcPluginNotFoundPlain)
      await uninstallPlugin(rec, getInstallDeps(), store.setSetting, store.getSetting)
      emit({ type: 'connectors' })
      return { ok: true }
    },
    /** Marketplace registrati (scheda Marketplace). */
    'marketplace:list': async () => {
      if (!opts.marketplaces) throw uiError(UI.rpcMarketplacesUnavailable)
      return opts.marketplaces.list()
    },
    'marketplace:add': ([source]) => {
      if (!opts.marketplaces) throw uiError(UI.rpcMarketplacesUnavailable)
      return opts.marketplaces.add(String(source ?? ''))
    },
    'marketplace:remove': ([source]) => {
      if (!opts.marketplaces) throw uiError(UI.rpcMarketplacesUnavailable)
      opts.marketplaces.remove(String(source ?? ''))
      return { ok: true }
    },
    /** Il modulo Gateway (punto 7): il bot NON può creare gateway, solo l'utente da qui. */
    'connectors:add-gateway': async ([input]) => {
      const { addGateway } = await import('../main/connectors/install')
      const i = input as { name: string; url: string; auth: 'oauth' | 'bearer' | 'headers'; preset?: string; headerName?: string; token?: string; headers?: Record<string, string> }
      const cfg = await addGateway(
        {
          name: i.name, url: i.url, auth: i.auth,
          ...(i.preset ? { preset: i.preset } : {}),
          ...(i.headerName ? { headerName: i.headerName } : {}),
          ...(i.token ? { bearerToken: i.token } : {}),
          ...(i.headers ? { headers: i.headers } : {})
        },
        (await installBridge()).getInstallDeps()
      )
      emit({ type: 'connectors' })
      return cfg
    },
    /** Preset dei gateway e avviso fisso (dati, nessuna chiamata ai fornitori). */
    'connectors:gateway-presets': async () => {
      // fase 17c (C3): l'avviso del gateway è nel catalogo UI
      const { GATEWAY_PRESETS } = await import('../main/connectors/install')
      return { presets: GATEWAY_PRESETS, warning: uiText(UI.installGatewayWarning) }
    },
    /** Impostazione CIMD (punto 6): l'URL del documento ospitato dall'utente. */
    'connectors:set-client-metadata-url': ([url]) => {
      store.setSetting('connectors.oauth.clientMetadataUrl', String(url ?? ''))
      return { ok: true }
    },

    // ---- fase app: Composio con la chiave dell'utente (A2–A4) ----
    // Tutta la logica sta nel manager del daemon (connectors/composio.ts); la
    // chiave NON torna MAI al renderer (solo hasKey e le ultime 4 cifre)
    'composio:status': () => {
      if (!opts.composio) throw uiError(UI.composioNotActive)
      return opts.composio.status()
    },
    // V5 (fase stato-vivo): l'interruttore Attivo del toolkit — spento, nessuno strumento per nessun bot; l'account resta
    'composio:set-connector-enabled': ([slug, enabled]) => {
      if (!opts.composio) throw uiError(UI.composioNotActive)
      opts.composio.setConnectorEnabled(String(slug ?? ''), Boolean(enabled))
      return { ok: true }
    },
    'composio:set-key': ([key]) => {
      if (!opts.composio) throw uiError(UI.composioNotActive)
      const r = opts.composio.setKey(String(key ?? ''))
      if (!r.ok) throw uiError(UI.composioKeyInvalid)
      return r
    },
    'composio:test': async () => {
      if (!opts.composio) throw uiError(UI.composioNotActive)
      // fase Composio OAuth (C6): le due strade non insieme — con il login
      // attivo la prova della chiave chiede prima di disattivarlo
      if (opts.composioGateway && opts.composioGateway.status().active) {
        return { ok: false, reason: 'gateway-active' as const }
      }
      return opts.composio.test()
    },
    'composio:disable': () => {
      if (!opts.composio) throw uiError(UI.composioNotActive)
      return opts.composio.disable()
    },
    // fase catalogo app (P7): niente più 'composio:catalog' per la finestra
    // App — l'elenco è il file CURATO nel repo (shared/app-catalog); il
    // metodo catalog() del manager resta per il bot (offer_connector/search)
    'composio:connect': ([slug]) => {
      if (!opts.composio) throw uiError(UI.composioNotActive)
      const r = opts.composio.connect(String(slug ?? ''))
      if (r.error === 'not-active') throw uiError(UI.composioNotActive)
      return r
    },
    'composio:disconnect': ([slug]) => {
      if (!opts.composio) throw uiError(UI.composioNotActive)
      return opts.composio.disconnect(String(slug ?? ''))
    },

    // ---- fase Composio OAuth (C5): le app dentro il server Composio ----
    'composio-gateway:status': () => {
      if (!opts.composioGateway) throw uiError(UI.composioNotActive)
      // B3: con l'esito dell'ultima prova di «Connetti» — la riga lo legge da
      // qui mentre un flusso continua in background (login di Composio, diretto)
      return { ...opts.composioGateway.status(), appConnect: appConnectFailure }
    },
    'composio-gateway:refresh': () => {
      if (!opts.composioGateway) throw uiError(UI.composioNotActive)
      return opts.composioGateway.refreshAccounts().then(() => opts.composioGateway!.status())
    },
    'composio-gateway:connect': ([slug, name, connectOpts]) => {
      if (!opts.composioGateway) throw uiError(UI.composioNotActive)
      // CA1: `another` salta il controllo «già attivo» e porta l'alias del
      // secondo account; `name` resta l'hint umano della finestra App
      const o = connectOpts && typeof connectOpts === 'object' ? connectOpts as { another?: unknown; alias?: unknown } : {}
      return opts.composioGateway.connectApp(String(slug ?? ''), {
        ...(typeof name === 'string' && name ? { name } : {}),
        ...(o.another === true ? { another: true } : {}),
        ...(typeof o.alias === 'string' && o.alias.trim() ? { alias: o.alias } : {})
      })
    },
    'composio-gateway:remove': ([slug]) => {
      if (!opts.composioGateway) throw uiError(UI.composioNotActive)
      return opts.composioGateway.removeApp(String(slug ?? ''))
    },
    // CA1 punto 3: rinominare e togliere un SINGOLO account
    'composio-gateway:rename-account': ([slug, accountId, alias]) => {
      if (!opts.composioGateway) throw uiError(UI.composioNotActive)
      return opts.composioGateway.renameAccount(String(slug ?? ''), String(accountId ?? ''), typeof alias === 'string' ? alias : undefined)
    },
    'composio-gateway:remove-account': ([slug, accountId]) => {
      if (!opts.composioGateway) throw uiError(UI.composioNotActive)
      return opts.composioGateway.removeAccount(String(slug ?? ''), String(accountId ?? ''))
    },
    'composio-gateway:cancel': () => {
      if (!opts.composioGateway) throw uiError(UI.composioNotActive)
      opts.composioGateway.cancelWait()
      return { ok: true }
    },
    'composio-gateway:card-connect': ([key]) => {
      if (!opts.composioGateway) throw uiError(UI.composioNotActive)
      return opts.composioGateway.cardConnect(String(key ?? ''))
    },

    // ---- fase catalogo app (P4): «Connetti» in un passo ----
    // La RIGA dell'elenco decide la strada: la diretta se è pronta senza
    // configurazione (dynamic, o static col client OAuth salvato), altrimenti
    // Composio. Se Composio non è ancora «entrato», parte il login e
    // l'intenzione di collegare l'app scelta sta NEL DEMONTE (il renderer può
    // chiudere la finestra): scade dopo 10 minuti ed è UNA sola alla volta —
    // un secondo clic la sostituisce (e la risposta lo dice: `replaces`).
    // B3 (fase b20-bug): OGNI esito arriva alla riga. Con Composio già entrato
    // si aspetta l'ESITO DELL'AVVIO (il link aperto nel browser, oppure il
    // motivo) entro il tempo massimo del daemon; i flussi che continuano in
    // background pubblicano l'esito su composio-gateway:status. Mai una
    // promessa orfana, mai una riga in attesa per sempre.
    'apps:connect': async ([appId]) => {
      if (!connectors) throw uiError(UI.rpcConnectorsUnavailable)
      const id = String(appId ?? '')
      const row = await resolveAppRow(id)
      if (!row) return { started: false as const, reason: 'unknown-app' as const }
      // B3: una prova nuova dimentica l'esito della prova vecchia della stessa riga
      if (appConnectFailure?.appId === row.id) appConnectFailure = null
      if (row.via === 'direct' && row.directId) {
        const entry = connectors.catalog.find((e) => e.id === row.directId)
        if (!entry) return { started: false as const, reason: 'unknown-app' as const }
        // B3: l'esito del flusso diretto arriva alla riga anche quando finisce
        // male (prima: promessa orfana, «autorizza nel browser…» per sempre);
        // solo se la prova è ancora questa (non annullata, non rifatta)
        const token = ++appConnectSeq
        appConnectTokens.set(row.id, token)
        void connectors.runConnect(entry).then(
          async (r) => {
            const mine = appConnectTokens.get(row.id) === token
            if (mine) appConnectTokens.delete(row.id)
            if (r.status === 'connected') {
              await notifyConnectorConnected(entry.id, entry.name, emit, worker).catch(() => undefined)
              return
            }
            if (!mine) return
            publishAppConnectFailure(row.id, 'connect-failed', r.message?.trim() || uiText(UI.appConnectGeneric, { name: row.name }))
          },
          (e: unknown) => {
            if (appConnectTokens.get(row.id) !== token) return
            appConnectTokens.delete(row.id)
            publishAppConnectFailure(row.id, 'connect-failed', uiText(UI.appConnectGeneric, { name: row.name }), connectDetailOf(String(e)))
          }
        )
        return { started: true as const, phase: 'direct' as const }
      }
      const slug = row.composioSlug
      if (!slug) return { started: false as const, reason: 'unknown-app' as const }
      // C6: con la chiave di progetto attiva le due strade non stanno insieme
      // — la risposta dice «conflict» e la UI propone di disattivarla
      if (opts.composio && (await opts.composio.status()).active) {
        return { started: false as const, conflict: 'composio-key' as const }
      }
      const gateway = opts.composioGateway
      if (gateway?.status().active) {
        // B3: si aspetta l'esito dell'avvio (col tempo massimo del daemon) —
        // prima si rispondeva «partito» e l'esito di connectApp si perdeva
        const outcome = await startComposioApp(gateway, slug, row.name)
        if (outcome.ok) return { started: true as const, phase: 'app' as const }
        appConnectFailure = appStartFailureOf(row.id, outcome)
        emit({ type: 'connectors' })
        return {
          started: false as const, phase: 'app' as const, reason: outcome.reason, error: appConnectFailure.error,
          ...(outcome.detail ? { detail: outcome.detail } : {})
        }
      }
      // non ancora entrato: login di Composio ora, l'app appena il login riesce
      if (!gateway || !connectors.catalog.some((e) => e.id === 'composio')) return composioUnavailable(row)
      // B3: questo clic sostituisce l'intenzione di un'altra riga: lo si dice
      // (quella riga torna a «Connetti» invece di restare in attesa per sempre)
      const replaces = appConnectIntent && appConnectIntent.appId !== row.id ? appConnectIntent.appId : undefined
      appConnectIntent = { appId: row.id, slug, name: row.name, at: Date.now() }
      emit({ type: 'connectors' })
      void runComposioLoginWithIntent()
      return { started: true as const, phase: 'login' as const, ...(replaces ? { replaces } : {}) }
    },

    /** Annulla sempre disponibile durante l'attesa: l'intenzione se ne va, l'attesa dell'app si ferma. */
    'apps:cancel-connect': async ([appId]) => {
      if (!connectors) throw uiError(UI.rpcConnectorsUnavailable)
      const id = String(appId ?? '')
      const row = await resolveAppRow(id)
      // B3: la prova in corso della riga è annullata — non parla più — e il suo esito vecchio va via
      appConnectTokens.delete(id)
      if (appConnectFailure?.appId === id) appConnectFailure = null
      const slug = row?.composioSlug ?? null
      const mine = appConnectIntent !== null && (appConnectIntent.appId === id || appConnectIntent.slug === slug)
      if (mine) appConnectIntent = null
      if (slug && opts.composioGateway?.status().pending?.slug === slug) opts.composioGateway.cancelWait()
      else if (mine && connectors.stateOf('composio').status !== 'connected') {
        // il login era partito per l'app annullata: si ferma anche quello
        void connectors.disconnect('composio').catch(() => undefined)
      }
      emit({ type: 'connectors' })
      return { ok: true }
    },

    // ---- vault credenziali ----
    'vault:list': () => vault().then((x) => x.listSecretNames()),
    'vault:store': ([name, value]) => vault().then((x) => x.storeSecret(name as string, value as string)),
    'vault:delete': ([name]) => vault().then((x) => x.deleteSecret(name as string)),

    // ---- fase 14 (punto 7b): vault esteso (login, contatti, concessioni) ----
    'vault:items': () => vault().then((x) => x.listVaultItems()),
    'vault:save-login': async ([input]) => {
      const i = input as { id?: string; label: string; origins: string[]; username: string; password: string; totp?: string }
      const id = await vault().then((x) => x.saveLogin(i))
      return { id }
    },
    'vault:save-contact': async ([input]) => {
      const i = input as { id?: string; name: string; emails?: string[]; phones?: string[]; address?: string; notes?: string }
      const id = await vault().then((x) => x.saveContact(i))
      return { id }
    },
    'vault:delete-item': ([kind, key]) => {
      // fase 18a (E0): errore RPC della UI dal catalogo
      if (kind !== 'secret' && kind !== 'login' && kind !== 'contact') throw uiError(UI.rpcInvalidKind, { kind: String(kind) })
      return vault().then((x) => x.deleteVaultItem(kind, String(key)))
    },
    'vault:get-contact': ([id]) => vault().then((x) => x.getContact(String(id))),
    /** Le concessioni "Sempre per questo sito" di fill_credential (Settings → Vault). */
    'fills:grants': async () => {
      const grants = store.listGrants().filter((g) => g.tool === 'fill_credential')
      const logins = await vault().then((x) => x.listLogins())
      return grants.map((g) => {
        const [loginId, origin] = g.target.split('|')
        return {
          id: g.id,
          loginId: loginId ?? g.target,
          label: logins.find((l) => l.id === loginId)?.label ?? loginId ?? '',
          origin: origin ?? '',
          createdAt: g.createdAt
        }
      })
    },
    'fills:revoke': ([id]) => {
      store.removeGrant(Number(id))
      return { ok: true }
    },
    /**
     * Fase 14 (punto 7e): l'utente ha compilato il modulo sicuro. I valori
     * salvano nel vault QUI (mai in chat) e l'esito torna al modello tramite
     * l'approval risolta: solo "salvato: login «label» (id)" / "salvato:
     * secret NOME".
     */
    'secureinput:submit': async ([agentId, approvalId, values]) => {
      const aid = agentId as string
      const entry = store.getEntries(aid).findLast(
        (e) => e.kind === 'send-message' && e.meta?.approvalId === approvalId && e.meta?.status === 'pending'
      )
      const message = entry?.meta?.message as SendMessagePayload | undefined
      if (!entry || message?.type !== 'secure-input') throw uiError(UI.rpcFormNotFound)
      const v = (values ?? {}) as Record<string, string>
      let outcome: string
      if (message.kind === 'login') {
        const origin = String(v.origin ?? message.origin ?? '').trim()
        if (!origin || !v.username || !v.password) throw uiError(UI.rpcLoginValuesMissing)
        const label = String(v.label ?? message.label ?? '').trim() || 'Login'
        const id = await vault().then((x) => x.saveLogin({
          label, origins: [origin], username: v.username, password: v.password,
          ...(v.totp ? { totp: v.totp } : {})
        }))
        outcome = `saved: login "${label}" (${id})`
      } else {
        const name = String(v.name ?? message.name ?? '').trim()
        if (!name || !v.value) throw uiError(UI.rpcSecretValuesMissing)
        await vault().then((x) => x.storeSecret(name, v.value))
        outcome = `saved: secret ${name}`
      }
      store.updateEntryMeta(entry.id, { ...entry.meta, status: 'allowed', savedOutcome: outcome })
      emitUpdatedEntry(aid, entry.id)
      loop.resolveApproval(aid, String(approvalId), 'allow', 'once')
      return { ok: true }
    },

    // ---- fase 14 (punti 1-5): la libreria ----
    // B4 (fase b20-bug): il terzo argomento è il filtro «Archiviati» — `true`
    // chiede SOLO le archiviate, 'all' tutte (la pagina aperta cerca la sua
    // voce anche tra quelle: un link a un documento archiviato resta
    // apribile); senza (o con qualunque altro valore) la vista normale, le
    // archiviate escluse
    'library:list': async ([query, kind, archived]) => {
      const libraryStore = await import('../main/store/library')
      return libraryStore.listLibraryItems({
        ...(typeof query === 'string' && query.trim() ? { query } : {}),
        ...(kind === 'document' || kind === 'chart' || kind === 'file' ? { kind } : {}),
        ...(archived === true || archived === 'all' ? { archived } : {})
      }).map((i): import('../shared/types').LibraryItemInfo => ({
        id: i.id, kind: i.kind, title: i.title, authorAgentId: i.authorAgentId,
        createdAt: i.createdAt, updatedAt: i.updatedAt, pinned: i.pinned, tainted: i.tainted,
        currentVersion: i.currentVersion, chartKind: i.chartKind ?? null,
        fileName: i.fileName ?? null, fileSize: i.fileSize ?? null, fileMime: i.fileMime ?? null,
        archived: i.archived
      }))
    },
    'library:get': async ([id, version]) => {
      const lib = await import('../main/agent/library')
      const item = lib.getLibraryItemPublic(String(id))
      if (!item) throw uiError(UI.rpcItemNotFound)
      if (item.kind === 'document') {
        const r = lib.readDocument({ id: String(id), ...(version !== undefined && version !== null ? { version } : {}) })
        if (!r.ok) throw new Error(r.error)
        return {
          kind: 'document', content: r.value.content, svg: null, fileBase64: null, fileMime: null,
          versions: r.value.versions, authorName: r.value.authorName
        }
      }
      if (item.kind === 'chart') {
        const src = lib.chartSourceOf(String(id))
        return {
          kind: 'chart', content: src, svg: item.chartKind === 'vega-lite' ? lib.chartSvgOf(String(id)) : null,
          fileBase64: null, fileMime: item.chartKind === 'vega-lite' ? 'image/svg+xml' : 'text/plain',
          versions: [1], authorName: store.getAgent(item.authorAgentId)?.name ?? item.authorAgentId
        }
      }
      const file = lib.fileOfItem(item)
      if (!file) throw uiError(UI.rpcItemInconsistent)
      const { readFileSync } = await import('node:fs')
      const isImage = /^image\/(png|jpeg|svg\+xml)$/.test(item.fileMime ?? '')
      return {
        kind: 'file', content: null, svg: null,
        fileBase64: isImage ? readFileSync(file).toString('base64') : null,
        fileMime: item.fileMime ?? 'application/octet-stream',
        versions: [1], authorName: store.getAgent(item.authorAgentId)?.name ?? item.authorAgentId
      }
    },
    'library:delete': async ([id]) => {
      const libraryStore = await import('../main/store/library')
      if (!libraryStore.deleteLibraryItem(String(id))) throw uiError(UI.rpcItemNotFound)
      return { ok: true }
    },
    'library:rename': async ([id, title]) => {
      const libraryStore = await import('../main/store/library')
      if (!libraryStore.getLibraryItem(String(id))) throw uiError(UI.rpcItemNotFound)
      libraryStore.updateLibraryItem(String(id), { title: String(title ?? '').trim() || 'Senza titolo', updatedAt: Date.now() })
      return { ok: true }
    },
    'library:pin': async ([id, pinned]) => {
      const libraryStore = await import('../main/store/library')
      if (!libraryStore.getLibraryItem(String(id))) throw uiError(UI.rpcItemNotFound)
      libraryStore.updateLibraryItem(String(id), { pinned: pinned === true, updatedAt: Date.now() })
      return { ok: true }
    },
    /**
     * B4 (fase b20-bug): archivia (`archived` true) o ripristina (false) una
     * voce — azione dell'UTENTE dalla UI, come pin/rename/delete. Non cancella
     * niente: la voce sparisce solo dalla vista normale. Il flag dev'essere un
     * booleano (un valore mancante o spurio non cambia lo stato: errore).
     */
    'library:archive': async ([id, archived]) => {
      const libraryStore = await import('../main/store/library')
      if (typeof archived !== 'boolean') throw uiError(UI.rpcArchiveFlagInvalid)
      if (!libraryStore.getLibraryItem(String(id))) throw uiError(UI.rpcItemNotFound)
      libraryStore.updateLibraryItem(String(id), { archived })
      return { ok: true }
    },
    /** Fase 14: "ripristina come nuova versione" — la versione vecchia diventa l'ultima (MAI sovrascritta). */
    'library:restore-version': async ([id, version]) => {
      const lib = await import('../main/agent/library')
      const item = lib.getLibraryItemPublic(String(id))
      if (!item || item.kind !== 'document') throw uiError(UI.rpcDocumentNotFound)
      const read = lib.readDocument({ id: String(id), version: Number(version) })
      if (!read.ok) throw new Error(read.error)
      const r = lib.writeDocument(item.authorAgentId, { id: String(id), title: item.title, content: read.value.content }, { userTurn: true })
      if (!r.ok) throw new Error(r.error)
      return { ok: true, version: r.value.version }
    },
    'library:export': async ([id, format]) => {
      // il bottone Esporta della UI: stessa strada dell'export del bot, SENZA
      // la card (l'ha già cliccata l'utente qui); l'esito torna alla UI
      const lib = await import('../main/agent/library')
      const pre = lib.prepareLibraryExport({ id, format })
      if (!pre.ok) throw new Error(pre.error)
      const { getPrintToPdf } = await import('./host-bridge')
      const fn = getPrintToPdf()
      const r = await lib.runLibraryExport(pre.value, fn ? { printToPdf: fn } : {})
      return { ok: true, path: r.finalPath, output: r.output }
    },
    // fase pagine (G2): il SVG di un blocco ```vega-lite di un documento — lo
    // produce il daemon perché la CSP del renderer vieta eval (vega usa new
    // Function); STESSE difese di sempre (validateVegaLiteSpec: dati solo
    // inline, niente url/href/loader) e loader che rifiuta ogni richiesta
    'library:render-chart': async ([specText]) => {
      const { validateVegaLiteSpec } = await import('../main/agent/charts')
      const { renderVegaLiteSvg } = await import('../main/agent/library')
      const check = validateVegaLiteSpec(String(specText ?? ''))
      if (!check.ok) throw new Error(check.error)
      return { svg: await renderVegaLiteSvg(check.spec) }
    },
    'library:stats': async () => {
      const lib = await import('../main/agent/library')
      const bytes = lib.libraryTotalBytes()
      return { bytes, warn: bytes > lib.LIBRARY_TOTAL_WARN_BYTES, warnBytes: lib.LIBRARY_TOTAL_WARN_BYTES }
    },

    // ---- approvazioni ----
    // fase 8 (punto 2): mode 'once' | 'always' (standing grant) | 'turn' (fino
    // a fine turno) | 'minutes10' (fase use-app U3: standing grant con scadenza)
    'approvals:resolve': ([agentId, approvalId, decision, mode, via]) => {
      // Q2 (fase squadra): 'mission' = «Consenti per questa missione» (un grant
      // di 8 ore per OGNI membro, solo sito-interattivo e squadra).
      // A2 (fase approvazioni-chiare): 'server-reads' = «Consenti sempre le
      // letture di <server>» (la grant la scrive permissions:grant-server-reads,
      // qui la card passa e il registro ricorda IL MODO)
      const m = mode === 'always' ? 'always' : mode === 'turn' ? 'turn' : mode === 'minutes10' ? 'minutes10' : mode === 'mission' ? 'mission' : mode === 'site' ? 'site' : mode === 'server-reads' ? 'server-reads' : mode === 'link' ? 'link' : 'once'
      // A2: DA DOVE si decide (chat / center / notification) — finisce nel
      // meta e da lì nella riga del REGISTRO quando la card si chiude
      const v = via === 'center' ? 'center' : via === 'notification' ? 'notification' : 'chat'
      // fase 16b (S6): la modalità finisce nel meta dell'entry — la riga dopo
      // la decisione dice «Consentito una volta / per il turno / sempre»
      const aid = String(agentId)
      const entry = store.getEntries(aid).findLast(
        (x) => (x.kind === 'approval' || x.kind === 'send-message') && x.meta?.approvalId === approvalId
      )
      if (entry) {
        store.updateEntryMeta(entry.id, { ...entry.meta, resolutionMode: m, resolvedVia: v })
        const updated = store.getEntries(aid).find((e) => e.id === entry.id)
        if (updated) emit({ type: 'entries', agentId: aid, entries: [updated] })
      }
      // AH2 (fase aiutanti): la decisione su una card del FIGLIO rinfresca la
      // card «Aiutante» e la card del figlio nella chat del padre (la lista
      // subagents la rilegge: pendingApprovals cambia)
      const parentOf = store.getAgent(aid)?.parentId
      if (parentOf) emit({ type: 'subagents', parentId: parentOf })
      loop.resolveApproval(aid, approvalId as string, decision as 'allow' | 'deny', m)
      // Q2 (fase squadra): la coda della squadra si aggiorna appena la card si chiude
      if (entry?.meta?.squadId) emit({ type: 'groups' })
    },
    // debug/test: risolve l'approval pending più recente di un agente
    'approvals:resolve-latest': ([agentId, decision]) => {
      const pending = store.getEntries(agentId as string).findLast((x) => x.kind === 'approval' && x.meta?.status === 'pending')
      if (!pending) return null
      loop.resolveApproval(agentId as string, String(pending.meta?.approvalId), decision as 'allow' | 'deny', 'once')
      return String(pending.meta?.approvalId)
    },

    // ---- fase 8 (§3bis L5): regola di auto-review proposta dall'agente ----
    // la regola si salva SOLO qui, al click dell'utente sulla card
    'autoreview:rule-decision': ([agentId, entryId, action]) => {
      const aid = agentId as string
      const entry = store.getEntries(aid).find((e) => e.id === (entryId as number))
      const message = entry?.meta?.message as SendMessagePayload | undefined
      if (!entry || entry.kind !== 'send-message' || message?.type !== 'rule') throw uiError(UI.rpcRuleProposalNotFound)
      if (entry.meta?.ruleStatus) throw uiError(UI.rpcProposalHandled)
      if (action === 'add') {
        // copia difensiva: getSetting restituisce il DEFAULT per riferimento e
        // il DEFAULT non si muta mai (è il fallback di ogni lettura)
        const cur = store.getSetting<AutoReviewSettings>('autoReview', DEFAULT_AUTO_REVIEW)
        const cfg: AutoReviewSettings = { ...cur, allowRules: [...cur.allowRules], blockRules: [...cur.blockRules] }
        const list = message.kind === 'block' ? cfg.blockRules : cfg.allowRules
        if (!list.includes(message.text)) list.push(message.text)
        store.setSetting('autoReview', cfg)
        store.updateEntryMeta(entry.id, { ...entry.meta, ruleStatus: 'added' })
      } else {
        store.updateEntryMeta(entry.id, { ...entry.meta, ruleStatus: 'dismissed' })
      }
      emitUpdatedEntry(aid, entry.id)
      return { ok: true }
    },

    // ---- provider ----
    // fase 16c (C1): la chiave NON torna mai al renderer — apiKey sempre '',
    // hasKey e keyHint (ultimi 4) al posto
    'providers:list': () => providers.publicProviders(),
    'providers:save': async ([p]) => {
      await providers.saveProvider(p as import('../main/agent/providers').ProviderSaveInput)
      emit({ type: 'agents' })
      // fase 16c (C3.3): il PRIMO provider collegato diventa il modello
      // principale («Come gli altri») se models.main non c'è ancora.
      // Fase impostazioni (I3): insieme al principale si scrivono anche la
      // RISERVA del tipo (prima voce di models.fallbackChain) e il REVISORE
      // del tipo (autoReview), così la pagina mostra la catena vera
      const { assignFirstMainModel } = await import('../main/agent/model-defaults')
      await assignFirstMainModel({
        getMain: () => store.getSetting<MainModel | null>('models.main', null),
        setMain: (m) => store.setSetting('models.main', m),
        savedProvider: () => providers.getProvider((p as { id: string }).id) ?? null,
        getOverrides: () => store.getSetting<import('../main/agent/model-defaults').ModelDefaultsMap>('providers.modelDefaults', {}),
        supportsTools: (prov, model) => {
          const full = providers.getProvider(prov.id)
          return full ? providers.modelSupportsTools(full, model) : Promise.resolve({ ok: false, checked: false })
        },
        getChain: () => store.getSetting<import('../shared/types').FallbackRoute[]>('models.fallbackChain', []),
        setChain: (chain) => store.setSetting('models.fallbackChain', chain),
        getReviewer: () => ({ ...DEFAULT_AUTO_REVIEW, ...store.getSetting<AutoReviewSettings>('autoReview', DEFAULT_AUTO_REVIEW) }),
        setReviewer: (cfg) => store.setSetting('autoReview', cfg)
      })
      // OA3 (fase onboarding-a): se la guida è al passo model, il passo si
      // chiude da solo — il provider col modello valido è appena arrivato.
      // OA5: e i messaggi rimasti in attesa partono, una volta sola
      if (opts.onboarding?.modelBecameReady() || store.getSetting<import('../shared/types').MainModel | null>('models.main', null)) {
        const released = releaseJobsHeldForModel(db(), Date.now())
        if (released > 0) {
          console.log(`[sandbotd] ${released} messaggi in attesa ripartono col nuovo modello`)
          worker.poke()
        }
      }
      // GC6.1 (fase guida-correzioni): provider nuovo (e forse principale
      // assegnato) → la finestra si ricarica elenco e modello
      emit({ type: 'models' })
    },
    'providers:delete': ([id]) => {
      // fase 16c (C3.3): se era il provider del modello principale, models.main si azzera
      providers.deleteProvider(id as string)
      emit({ type: 'agents' })
      // GC6.1: come sopra — anche TOGLIERE un provider cambia elenco e modello
      emit({ type: 'models' })
    },
    'providers:discover': () => providers.discoverProviders(),
    // ---- fase locale (L3): il modello integrato (download, stato, rimozione) ----
    // Lo stato si POLLa dalla scheda Integrato (nessun evento push nuovo); il
    // download parte SOLO qui, dal consenso esplicito mostrato dalla UI.
    'local-model:status': async () => {
      const lm = await import('./local-model')
      const { localModelStatus } = await import('../main/agent/local-model')
      const entry = lm.localModelCatalogEntry()
      // LC2: il .part da solo non basta — lo stato fonde disco (pure) e
      // processo (download attivo? ultimo errore in memoria nel demone)
      const st = localModelStatus({
        modelsDir: lm.localModelsDir(), entry,
        downloading: lm.localModelDownloading(),
        lastError: lm.localModelDownloadError()
      })
      // LD1: riparazione idempotente — modello ready su disco e provider
      // mancante (per esempio un download finito PRIMA di questa correzione):
      // lo status lo crea, così anche gli stati già rotti si sistemano
      if (st.state === 'ready') await ensureLocalModelProvider()
      const srv = lm.getLocalModelServer().status()
      const gb = (n: number): number => Math.round((n / 1024 ** 3) * 10) / 10
      return {
        state: st.state === 'ready' ? (srv.running ? 'running' : 'ready') : st.state,
        ...(st.state !== 'not-installed' && st.state !== 'ready'
          ? { progress: { bytes: st.bytes, total: st.total } }
          : {}),
        ...(st.state === 'error' ? { error: st.error } : {}),
        model: {
          id: entry.id, label: entry.label, sizeGb: gb(entry.sizeBytes),
          license: entry.license, source: `Hugging Face · ${entry.repo}`,
          ramUseGb: entry.ramUseGb, minRamGb: entry.minRamGb
        },
        eligibility: lm.localEligibilityOfMachine(entry),
        server: srv
      }
    },
    'local-model:install': async () => {
      const lm = await import('./local-model')
      // LC2: l'idoneità si ricontrolla LATO DEMONE prima di partire — la UI
      // può essere vecchia, manipolata o semplicemente non aggiornata
      const refusal = lm.localModelInstallRefusal()
      if (refusal !== null) return { started: false, error: refusal }
      // il consenso lo ha dato l'utente nella UI: qui parte (o riprende) il
      // download; la fine si vede da local-model:status (poll). LD1: il lavoro
      // di fine download (provider, agents, onboarding) NON sta più qui — lo
      // notifica startLocalModelDownload ai listener registrati dal demone
      void lm.startLocalModelDownload()
      return { started: true }
    },
    'local-model:cancel': async () => {
      const lm = await import('./local-model')
      return { cancelled: lm.cancelLocalModelDownload() }
    },
    /**
     * OBV4 (fase onboarding-b-dal-vivo): la «Continua» del pannello
     * Integrato della guida — il modello è pronto: models.main si scrive se
     * manca (ensureLocalModelProvider: l'id dal catalogo) e il passo si
     * CHIUDE (modelBecameReady). Torna il models.main di adesso.
     */
    'local-model:ensure-main': async () => {
      // OBD4b (fase onboarding-b-dettagli): la protezione non sta solo nella
      // UI — il daemon LEGGE lo stato (come local-model:status): senza
      // modello pronto NESSUNA scrittura (prima creava il provider e
      // assegnava models.main col modello che non c'è) e niente modelBecameReady
      const lmStatus = await import('./local-model')
      const { localModelStatus } = await import('../main/agent/local-model')
      const stNow = localModelStatus({
        modelsDir: lmStatus.localModelsDir(),
        entry: lmStatus.localModelCatalogEntry(),
        downloading: lmStatus.localModelDownloading(),
        lastError: lmStatus.localModelDownloadError()
      })
      if (stNow.state !== 'ready') return store.getSetting<MainModel | null>('models.main', null)
      await ensureLocalModelProvider()
      opts.onboarding?.modelBecameReady()
      // OA5: e i messaggi rimasti in attesa ripartono, una volta sola
      const released = releaseJobsHeldForModel(db(), Date.now())
      if (released > 0) {
        console.log(`[sandbotd] ${released} messaggi in attesa ripartono col modello integrato`)
        worker.poke()
      }
      return store.getSetting<MainModel | null>('models.main', null)
    },
    // LC2: «Ricomincia» — cancella il .part e riparte da zero (con paused o
    // error: un .part che non si sa se è buono non si riprende, si ricomincia)
    'local-model:restart': async () => {
      const lm = await import('./local-model')
      const refusal = lm.localModelInstallRefusal()
      if (refusal !== null) return { started: false, error: refusal }
      return await lm.restartLocalModelDownload()
    },
    'local-model:remove': async () => {
      const lm = await import('./local-model')
      const r = await lm.removeLocalModelFromDisk()
      providers.deleteProvider('homun-local')
      emit({ type: 'agents' })
      return { freedGb: r.freedGb }
    },
    'providers:test': ([id]) => {
      const p = providers.getProvider(id as string)
      return p ? providers.testProvider(p) : { ok: false, error: uiText(UI.rpcProviderNotFoundLower) }
    },
    // fase 16c (C3.4): prova una configurazione NON salvata. La chiave va
    // SOLO in questa direzione: non si salva, non si logga, non torna indietro.
    // Fase 16c correzioni (R2.3): accetta anche { providerId } — per provare
    // un provider GIÀ salvato (per esempio dopo averne cambiato l'indirizzo)
    // senza ridigitare la chiave: si usa quella in memoria nel daemon, che
    // non torna mai indietro
    'providers:probe': ([config]) => {
      const c = (config ?? {}) as { kind?: string; baseUrl?: string; apiKey?: string; providerId?: string }
      const kind = (typeof c.kind === 'string' && c.kind ? c.kind : 'openai-compatible') as ProviderKind
      const baseUrl = String(c.baseUrl ?? '').trim()
      if (!/^https?:\/\//.test(baseUrl)) return { ok: false, error: 'error' }
      let apiKey = String(c.apiKey ?? '')
      if (!apiKey && typeof c.providerId === 'string') {
        apiKey = providers.getProvider(c.providerId)?.apiKey ?? ''
      }
      return providers.probeProvider({ kind, baseUrl, apiKey })
    },
    'models:list': async ([providerId]) => {
      const p = providers.getProvider(providerId as string)
      if (!p) throw uiError(UI.rpcProviderNotFoundLower)
      // fase 18b (H5.1): l'UNIONE del catalogo pi-ai (per i 7 kind che lo
      // hanno) e dell'elenco vivo del provider; le capacità di ogni voce
      // vengono da modelCapabilities (cache Ollama e prezzi custom inclusi)
      const prices = store.getSetting<ModelPriceMap>('providers.modelPrices', {})
      const catalog = catalogModelInfos(p, prices)
      let live: ModelInfo[] = []
      let liveError: unknown = null
      try {
        live = await providers.listProviderModels(p)
      } catch (e) {
        liveError = e
      }
      // il vivo fallisce ma il catalogo c'è → si restituisce il catalogo,
      // NESSUN errore; si lancia solo se falliscono entrambi (o il kind non
      // ha catalogo e il vivo fallisce)
      if (live.length === 0 && catalog.length === 0) {
        if (liveError) {
          const error = liveError instanceof Error ? liveError.message : String(liveError)
          throw uiError(UI.rpcModelsListFailed, { error })
        }
        return []
      }
      const byId = new Map<string, ModelInfo>()
      for (const c of catalog) byId.set(c.id, c)
      for (const l of live) {
        const cur = byId.get(l.id)
        byId.set(l.id, cur
          ? { ...cur, ...(l.label ? { label: l.label } : {}), source: 'both' }
          : l)
      }
      // le capacità di OGNI voce vengono da modelCapabilities (cache Ollama e
      // prezzi custom inclusi, H1.2/H1.3); la finestra di contesto resta quella
      // del catalogo (del sintetico sarebbe un reload a caso)
      return [...byId.values()].map((m) => {
        const caps = modelCapabilities(p, m.id, prices)
        return {
          ...m,
          vision: caps.vision,
          tools: caps.tools,
          thinkingLevels: caps.thinkingLevels,
          cost: caps.cost,
          costSource: caps.costSource
        }
      })
    },
    // fase 18b (K3): le capacità di UN modello, SENZA l'elenco completo — per
    // i provider di catalogo nessuna rete (solo modelCapabilities); per
    // ollama, con la cache vuota, UNA sola /api/show per quel modello
    // (helper condiviso col check dei tool, 1500 ms; errori ignorati → null)
    'models:capabilities': async ([providerId, model]) => {
      const p = providers.getProvider(providerId as string)
      if (!p) throw uiError(UI.rpcProviderNotFoundLower)
      if (p.kind === 'ollama') await readOllamaCapabilities(p, model as string)
      return modelCapabilities(p, model as string)
    },
    // fase 18a (E4) → 18b (H6.1): uso registrato dei modelli, aggregato per
    // provider+modello (default), bot o origine in una finestra [fromMs, toMs]
    // facoltativa — solo numeri, mai testo dei messaggi
    'usage:summary': ([fromMs, toMs, groupBy]) =>
      store.modelUsageSummary(
        typeof fromMs === 'number' ? fromMs : undefined,
        typeof toMs === 'number' ? toMs : undefined,
        groupBy === 'agent' || groupBy === 'source' ? groupBy : 'model'
      ),
    // fase 11 (punto 2): chiave per la ricerca web del provider Ollama — vive
    // SOLO nel vault sigillato (mai nei settings in chiaro, mai nel contesto
    // del modello, nei log o in argv); la UI riceve solo un booleano
    'providers:set-web-search-key': async ([providerId, key]) => {
      const p = providers.getProvider(providerId as string)
      if (!p || p.kind !== 'ollama') throw uiError(UI.rpcWebKeyOllama)
      const { setWebSearchKey, clearWebSearchKey } = await import('../main/agent/web-tools')
      const { getConnectorsKey } = await import('./keychain')
      const deps = { getKey: () => getConnectorsKey() }
      if (key === null || key === '') await clearWebSearchKey(deps)
      else await setWebSearchKey(String(key), deps)
    },
    'providers:web-search-key-set': async ([providerId]) => {
      const p = providers.getProvider(providerId as string)
      if (!p || p.kind !== 'ollama') return false
      const { isWebSearchKeySet } = await import('../main/agent/web-tools')
      const { getConnectorsKey } = await import('./keychain')
      return isWebSearchKeySet({ getKey: () => getConnectorsKey() })
    },
    // fase 15 (S5): stato di sola lettura dei provider di ricerca per la UI —
    // disponibile, in raffreddamento fino a quando, ultimo errore (tipo e
    // status, MAI la query)
    'websearch:status': async () => {
      const { webSearchStatus } = await import('../main/agent/web-tools')
      return webSearchStatus()
    },

    // ---- permessi & impostazioni ----
    'permissions:get': () => store.getPermissions(),
    'permissions:set': ([cfg]) => {
      const next = cfg as Parameters<typeof store.setPermissions>[0]
      // A4 (fase approvazioni-chiare): difesa in profondità — la regola
      // «Consenti sempre» NON si può sugli strumenti dell'insieme fisso
      // (invii, pagamenti): chiedono sempre, il gate li fa chiedere anche con
      // la regola (vedi permissions.ts). Errore leggibile, niente scritture.
      for (const r of next?.rules ?? []) {
        if (r.mode !== 'always_allow') continue
        if ((r.tool.startsWith('mcp__') || r.tool.startsWith('composio__')) && fixedAskOf(r.tool)) {
          throw uiError(UI.rpcFixedSetNoAlways, { tool: r.tool })
        }
      }
      store.setPermissions(next)
      return { ok: true }
    },
    // M4 (fase 0.3.1001): le standing grant («Consenti sempre» delle card) si
    // vedono e si revocano da Impostazioni → Approvazioni
    'grants:list': () => store.listGrants(),
    'grants:revoke': ([id]) => {
      store.removeGrant(Number(id))
      return { ok: true }
    },
    // D2 (fase deleghe): lo stato dei job delle deleghe accodate (per la riga
    // di stato in chat: «in coda» finché il job è queued, «consegnato» quando
    // parte, via quando il job non c'è più — annullato o mai nato)
    'delegations:status': async ([jobIds]) => {
      const { getJobById } = await import('../main/store/jobs')
      const ids = Array.isArray(jobIds) ? jobIds.map((x) => Number(x)).filter((x) => Number.isInteger(x) && x > 0) : []
      const out: Record<string, 'queued' | 'delivered' | 'gone'> = {}
      for (const id of ids.slice(0, 100)) {
        const j = getJobById(db(), id)
        out[String(id)] = !j || j.status === 'failed' ? 'gone' : j.status === 'queued' ? 'queued' : 'delivered'
      }
      return out
    },
    // D2: l'Annulla della riga «in coda» — il job esce dalla coda e il
    // messaggio non parte
    'delegations:cancel': async ([jobId]) => {
      const { cancelJob } = await import('../main/store/jobs')
      cancelJob(db(), Number(jobId))
      return { ok: true }
    },
    // B2 (fase b20-bug): il «Riprova» dell'avviso di risposta vuota — lo
    // stesso turno, un'altra volta (turn-retry.ts); poi il worker lo prende
    'turn:retry': async ([agentId, entryId]) => {
      const aid = String(agentId ?? '')
      const entry = store.getEntries(aid).find((e) => e.id === Number(entryId))
      const { retryTurn } = await import('./turn-retry')
      const r = retryTurn(db(), aid, entry)
      if (r.ok) worker.poke()
      return r
    },
    /**
     * M4: «Consenti sempre le letture di <server>» dalla card di un tool MCP
     * con readOnlyHint true — grant `mcp__<server>__*` scope 'readOnly',
     * ricontrollata sulle annotazioni a OGNI chiamata dal gate.
     */
    'permissions:grant-server-reads': ([slug]) => {
      const serverSlug = String(slug ?? '')
      if (!/^[a-z0-9-]+$/.test(serverSlug)) throw uiError(UI.rpcInvalidServerSlug)
      if (!store.listGrants().some((g) => g.tool === `mcp__${serverSlug}__*` && g.scope === 'readOnly')) {
        store.addGrant(`mcp__${serverSlug}__*`, '*', 'readOnly')
      }
      return { ok: true }
    },
    'settings:get': ([key, fallback]) => store.getSetting(key as string, fallback),
    'settings:set': ([key, value]) => {
      store.setSetting(key as string, value)
      // OA3/OA5 (fase onboarding-a): il modello principale scelto (la UI lo
      // scrive da qui) chiude il passo model della guida e fa ripartire, una
      // volta sola, i messaggi rimasti in attesa
      if (key === 'models.main' && value) {
        opts.onboarding?.modelBecameReady()
        const released = releaseJobsHeldForModel(db(), Date.now())
        if (released > 0) {
          console.log(`[sandbotd] ${released} messaggi in attesa ripartono col modello scelto`)
          worker.poke()
        }
      }
      // GC6.1 (fase guida-correzioni): il modello principale è cambiato (la
      // guida, le Impostazioni, o tolto del tutto) → lo store del renderer
      // si ricarica, la finestra non resta su «Nessun modello»
      if (key === 'models.main') emit({ type: 'models' })
    },

    // ---- fase rilascio (A7): docker c'è? si è avviato? ----
    // Lo stato del tool per la UI: installed = trovato su disco (PATH o i
    // posti noti di Docker Desktop); running = c'è un socket/context a cui
    // parlare (NIENTE spawn: il controllo è a costo zero e senza rete).
    'box:docker-status': () => dockerToolStatus(),
    // «Riprova»: la cache dei percorsi si azzera e si rilegge lo stato
    'box:docker-retry': () => {
      invalidateToolCache()
      return dockerToolStatus()
    },

    // ---- fase box-container (BX3): lo spazio su disco ----
    'box:disk-space': async () => {
      const { runDockerRaw, boxImage } = await import('../main/sandbox')
      const { activeBoxEngine } = await import('../main/sandbox/engine')
      const { parseDfJson, diskSpaceRows, freeDiskBytesOf, DISK_MARGIN_BYTES } = await import('../main/sandbox/disk-space')
      // B1 (fase box-motore-auto): senza motore (auto) le righe restano senza
      // dimensione — MAI numeri inventati, e la RPC non cade
      const engine = activeBoxEngine()
      const dfRaw = engine ? await runDockerRaw(engine.argv.df(), { timeoutMs: 15_000 }).catch(() => null) : null
      const df = dfRaw && dfRaw.exitCode === 0 ? parseDfJson(dfRaw.stdout) : null
      // U4 (fase prima-release): la stima Apple conta SOLO ciò che la pulizia
      // toglie davvero (il buildkit fermo se TUTTI i fermi sono builder) —
      // si decide dall'elenco dei container, non dal tipo
      let reclaimable: number | null | undefined
      if (engine?.id === 'apple-container') {
        const { applePsArgv, appleStoppedAllBuildersFromLsJson } = await import('../main/sandbox/apple-container-argv')
        const ls = await runDockerRaw(applePsArgv(), { timeoutMs: 15_000 }).catch(() => null)
        const { appleCleanupReclaimableBytes } = await import('../main/sandbox/disk-space')
        reclaimable = appleCleanupReclaimableBytes(df, ls && ls.exitCode === 0 ? appleStoppedAllBuildersFromLsJson(ls.stdout) : null)
      }
      let boxImageBytes: number | null = null
      if (df && engine) {
        // BAV2 (fase box-apple-cli-vera): la dimensione la legge il MOTORE —
        // Apple dal JSON dell'image inspect (variants[].size), Docker dal
        // numero in USCITA del suo --format {{.Size}}
        const sz = await runDockerRaw(engine.reads ? engine.reads.imageSizeArgv(boxImage()) : engine.argv.imageSize(boxImage()), { timeoutMs: 15_000 }).catch(() => null)
        if (sz && sz.exitCode === 0) {
          boxImageBytes = engine.reads
            ? engine.reads.imageSizeBytes(sz.stdout)
            : (() => { const n = Number(sz.stdout.trim()); return Number.isFinite(n) ? n : null })()
        }
      }
      // il modello locale: la dimensione del file installato, se c'è
      let modelBytes: number | null = null
      try {
        const { stat } = await import('node:fs/promises')
        const lm = await import('./local-model')
        const path = lm.localModelInstalledPathOf()
        modelBytes = path ? await stat(path).then((s) => s.size).catch(() => null) : null
      } catch { /* nessun modello: la riga resta senza dimensione */ }
      // il modello della memoria: lo dice il motore
      let memoryModelBytes: number | null = null
      try {
        const m = await import('../main/memory/engine')
        const st = await m.memoryEngineStatus()
        memoryModelBytes = st.model.present ? st.model.bytes ?? null : null
      } catch { /* memoria non disponibile */ }
      return {
        engine: engine?.id ?? 'none',
        rows: diskSpaceRows({ df, boxImageBytes, modelBytes, memoryModelBytes, reclaimable }),
        freeBytes: freeDiskBytesOf(dataDir()),
        marginBytes: DISK_MARGIN_BYTES
      }
    },
    /** «Rimuovi» l'immagine del box: il box si FERMA, l'immagine si elimina. */
    'box:image-remove': async () => {
      const { runDockerRaw, boxImage } = await import('../main/sandbox')
      const { resolveBoxEngine } = await import('../main/sandbox/engine')
      const { BOX_CONTAINER } = await import('../main/sandbox/docker-argv')
      const { setBoxRuntime } = await import('../main/sandbox/box-runtime')
      const engine = await resolveBoxEngine()
      const stop = await runDockerRaw(engine.argv.stop(BOX_CONTAINER), { timeoutMs: 30_000 }).catch(() => null)
      void stop
      const rm = await runDockerRaw(engine.argv.removeImage(boxImage()), { timeoutMs: 60_000 })
      if (rm.exitCode !== 0) return { ok: false, error: rm.stderr || `exit ${rm.exitCode}` }
      // CC2 (fase computer-card): stop esplicito riuscito — il computer del
      // bot non gira più (il container c'è ancora, fermo)
      setBoxRuntime('stopped')
      return { ok: true }
    },
    /** «Elimina i file dei bot»: IRREVERSIBILE (la UI chiede la conferma). */
    'box:box-files-remove': async () => {
      const { runDockerRaw } = await import('../main/sandbox')
      const { resolveBoxEngine } = await import('../main/sandbox/engine')
      const { BOX_CONTAINER, BOX_VOLUME } = await import('../main/sandbox/docker-argv')
      const { setBoxRuntime } = await import('../main/sandbox/box-runtime')
      const engine = await resolveBoxEngine()
      // il container va via prima: il volume è in suo uso finché esiste
      await runDockerRaw(engine.argv.stop(BOX_CONTAINER), { timeoutMs: 30_000 }).catch(() => null)
      await runDockerRaw(engine.argv.boxRm(BOX_CONTAINER), { timeoutMs: 30_000 }).catch(() => null)
      const rm = await runDockerRaw(engine.argv.removeVolumes([BOX_VOLUME]), { timeoutMs: 60_000 })
      if (rm.exitCode !== 0) return { ok: false, error: rm.stderr || `exit ${rm.exitCode}` }
      // CC2 (fase computer-card): il box non c'è PIÙ (container e volume tolti)
      setBoxRuntime('missing')
      return { ok: true }
    },
    /**
     * CC2 (fase computer-card): lo stato del BOX — il computer del bot — per
     * la card «Computer». La RPC RILEGGE (le reads del motore) e risponde;
     * l'evento `box` arriva poi SOLO se lo stato è cambiato.
     */
    'box:runtime': async () => {
      const m = await import('../main/sandbox/box-runtime')
      await m.refreshBoxRuntime()
      return m.boxRuntime()
    },
    /**
     * «Libera spazio» (U4, fase prima-release): la pulizia SICURA del motore
     * con la MISURA dei byte liberati DAVVERO (spazio libero del disco dopo
     * meno prima). Apple: il builder FERMO si cancella e poi le immagini
     * orfane SENZA --all; a builder ACCESO una build è in corso → nessuna
     * pulizia e l'errore 'build-in-progress' (la UI lo dice a parole). Mai
     * l'immagine in uso, mai i file dei bot.
     */
    'box:space-prune': async () => {
      const { runDockerRaw } = await import('../main/sandbox')
      const { resolveBoxEngine } = await import('../main/sandbox/engine')
      const { freeDiskBytesOf } = await import('../main/sandbox/disk-space')
      const engine = await resolveBoxEngine()
      const before = freeDiskBytesOf(dataDir())
      let argvs = engine.argv.pruneSafe()
      if (engine.id === 'apple-container') {
        const { applePsArgv, appleBuilderRunningFromLsJson, appleCleanupArgv } = await import('../main/sandbox/apple-container-argv')
        const ls = await runDockerRaw(applePsArgv(), { timeoutMs: 15_000 }).catch(() => null)
        const running = ls && ls.exitCode === 0 ? appleBuilderRunningFromLsJson(ls.stdout) : null
        if (running === true) return { ok: false, error: 'build-in-progress' }
        argvs = appleCleanupArgv(running)
      }
      for (const argv of argvs) {
        const r = await runDockerRaw(argv, { timeoutMs: 120_000 }).catch(() => null)
        if (r && r.exitCode !== 0) return { ok: false, error: r.stderr || `exit ${r.exitCode}` }
      }
      const after = freeDiskBytesOf(dataDir())
      const freedBytes = before !== null && after !== null ? Math.max(0, after - before) : null
      return { ok: true, freedBytes }
    },
    // ---- fase box-container (BX4): il motore nelle Impostazioni ----
    /**
     * Lo stato del MOTORE: quale è in uso, come sta il motore Apple in parole
     * (BX1.4) e cosa risponde Docker. La sonda aggiorna la memoria dell'auto.
     */
    'box:engine-status': async () => {
      const e = await import('../main/sandbox/engine')
      const { facts, chosen } = await e.refreshAutoEngine()
      return {
        setting: e.sandboxEngineSetting(),
        chosen,
        appleState: e.appleContainerState(facts),
        dockerRunning: dockerToolStatusInfo().running,
        facts
      }
    },
    /** Il selettore Automatico / Apple container / Docker. */
    'box:engine-set': async ([v]) => {
      const e = await import('../main/sandbox/engine')
      const value = String(v ?? '')
      if (value !== 'auto' && value !== 'apple-container' && value !== 'docker') {
        throw new Error(`invalid sandbox.engine "${value}": auto | apple-container | docker`)
      }
      store.setSetting('sandbox.engine', value)
      const { facts, chosen } = await e.refreshAutoEngine()
      return {
        setting: e.sandboxEngineSetting(),
        chosen,
        appleState: e.appleContainerState(facts),
        dockerRunning: dockerToolStatusInfo().running,
        facts
      }
    },
    /**
     * «Accendi» il servizio del motore Apple: `container system start
     * --disable-kernel-install` — il kernel NON si scarica mai di nascosto.
     */
    'box:engine-start': async () => {
      const { appleContainerEngine, engineProbeDeps } = await import('../main/sandbox/engine')
      const { appleSystemStartArgv } = await import('../main/sandbox/apple-container-argv')
      const r = await engineProbeDeps
        .runCli(appleContainerEngine.command(), appleSystemStartArgv(), 120_000)
        .catch(() => ({ stdout: '', stderr: 'spawn failed', exitCode: null }))
      if (r.exitCode !== 0) return { ok: false, error: r.stderr || `exit ${r.exitCode}` }
      return { ok: true }
    },
    /**
     * Il consenso ESPPLICITO all'installazione del kernel raccomandato (la UI
     * lo chiede solo quando lo stato è kernel-missing): `container system
     * kernel set --recommended`.
     */
    'box:engine-kernel-install': async () => {
      const { appleContainerEngine, engineProbeDeps } = await import('../main/sandbox/engine')
      const { appleKernelSetRecommendedArgv } = await import('../main/sandbox/apple-container-argv')
      const r = await engineProbeDeps
        .runCli(appleContainerEngine.command(), appleKernelSetRecommendedArgv(), 300_000)
        .catch(() => ({ stdout: '', stderr: 'spawn failed', exitCode: null }))
      if (r.exitCode !== 0) return { ok: false, error: r.stderr || `exit ${r.exitCode}` }
      return { ok: true }
    },
    // ---- OB1 (fase onboarding-b): la preparazione del computer del bot ----
    /** Lo stato della preparazione (setting box.setup, evento box-setup). */
    'box:setup-state': async () => opts.boxSetup?.state() ?? null,
    /**
     * OBD2 (fase onboarding-b-dettagli): il piano — i passi che la
     * preparazione FARÀ, dagli stessi fatti della partenza (boxSetupPlan).
     * Il consenso del passo Computer elenca solo questi.
     */
    'box:setup-plan': async () => ({ steps: await opts.boxSetup?.plan() ?? [] }),
    /** «Prepara il computer»: la partenza intelligente (dallo stato del motore). */
    'box:setup-start': async () => (await opts.boxSetup?.start()) ?? null,
    /**
     * MB3 (fase modalita-box): la SCELTA dell'utente dalle Impostazioni —
     * dove girano i comandi del bot. Scrive sandbox.mode E sandbox.modeSet
     * INSIEME: una scelta esplicita non si ribalta MAI (né dalla partenza
     * della preparazione di MB1, né dalla migrazione di MB2).
     */
    'box:mode-set': async ([v]) => {
      const value = String(v ?? '')
      if (value !== 'box' && value !== 'host') {
        throw new Error(`invalid sandbox.mode "${value}": box | host`)
      }
      store.setSetting('sandbox.mode', value)
      store.setSetting('sandbox.modeSet', true)
      return { mode: value, modeSet: true }
    },
    /** «Annulla» (mentre il download o l'immagine corrono). */
    'box:setup-cancel': async () => (await opts.boxSetup?.cancel()) ?? null,
    /** «Riprova» (dall'errore o dall'annullato). */
    'box:setup-retry': async () => (await opts.boxSetup?.retry()) ?? null,
    /** «Apri l'installazione» / «Riapri l'installazione» (su awaiting-installer). */
    'box:setup-open-installer': async () => (await opts.boxSetup?.openInstallerNow()) ?? null,
    /**
     * OB5 (fase onboarding-b) + OBR2: «Disinstalla lo strumento di Apple» —
     * stop best-effort, poi osascript con l'UNICO comando FISSO, e SOLO se la
     * guardia di apple-uninstall.ts passa: lo script è un FILE REGOLARE di
     * root:wheel senza scrittura per gruppo o altri, e anche le cartelle
     * /usr/local/bin e /usr/local sono di root e non scrivibili. Se una
     * condizione non vale, NESSUN osascript: l'errore in parole dice di
     * disinstallare a mano, col comando di Apple come TESTO da copiare (mai
     * eseguito da Homun). Alla fine la sonda dello stato del motore.
     */
    'box:engine-uninstall': async () => {
      const { appleContainerEngine, engineProbeDeps, refreshAutoEngine } = await import('../main/sandbox/engine')
      const u = await import('../main/sandbox/apple-uninstall')
      const { setBoxRuntime } = await import('../main/sandbox/box-runtime')
      // 1. il servizio si spegne, best-effort
      await engineProbeDeps.runCli(appleContainerEngine.command(), ['system', 'stop'], 30_000).catch(() => null)
      // CC2 (fase computer-card): il motore è SPENTO — qualunque cosa faccia
      // la guardia dopo, il computer del bot non gira più
      setBoxRuntime('stopped')
      // 2. la guardia su script E cartelle: senza, NIENTE osascript
      const guard = u.uninstallScriptGuardOk(u.uninstallGuardFacts())
      if (!guard.ok) {
        if (guard.reason === 'missing') return { ok: false, error: uiText(UI.boxUninstallNoScript) }
        return { ok: false, error: uiText(UI.boxUninstallUnsafe, { command: u.UNINSTALL_MANUAL_COMMAND }) }
      }
      // 3. l'UNICO comando privilegiato: una COSTANTE, mai composto con dati
      // (OBR1: osascript col suo percorso di sistema, mai per nome)
      const r = await engineProbeDeps
        .runCli(SYSTEM_OSASCRIPT, [...u.UNINSTALL_OSASCRIPT_ARGV], 600_000)
        .catch(() => null)
      if (!r || r.exitCode !== 0) {
        if (r?.stderr) console.error(`[box-uninstall] osascript stderr: ${r.stderr.split('\n')[0]?.slice(0, 200) ?? ''}`)
        return { ok: false, error: uiText(UI.boxUninstallFailed) }
      }
      // 4. lo stato del motore si riguarda
      await refreshAutoEngine().catch(() => undefined)
      return { ok: true }
    },
    /** «Rimuovi» il modello della memoria: la memoria torna alla ricerca per testo. */
    'memory:model-remove': async () => {
      const m = await import('../main/memory/engine')
      const r = await m.removeMemoryModel(dataDir())
      return r
    },

    // diagnostica
    ping: () => ({ pong: true, pid: process.pid })
  }
}

/**
 * Fase 5: un connettore offerto dal bot è stato connesso dall'utente. Ogni
 * agente con un'offerta ancora pendente per quel connettore riceve un job
 * 'user-message' con meta.initiator 'CONNECTOR_CONNECTED' (specifica §3ter
 * T2-T3) così può proseguire ("Fatto, ora posso…"). Le offerte soddisfatte
 * vengono marcate meta.connected per non ri-notificare.
 * R1: il prefisso degli strumenti è quello VERO del server installato
 * (toolSlug), non l'id del connettore — un toolSlug rinumerato (-2) direbbe
 * il nome sbagliato altrimenti. Fase prefisso-offerta (P2): se il server non
 * si trova, il ripiego è `toolSlugOf({ name })` (lo slug del NOME come alla
 * registrazione) con un warn, mai l'id.
 */
/**
 * OA4 (fase onboarding-a): le card app dell'onboarding (quelle nate dalla
 * scelta del focus) passano a «Collegata» quando l'app si collega, su
 * QUALSIASI strada (diretta, chiave Composio, login Composio): si marca
 * meta.connected e l'entry torna alla UI, come le offerte del bot.
 */
export function markOnboardingAppCards(appIds: ReadonlySet<string>, emit: Emitter): void {
  for (const agent of store.listAgents()) {
    const cards = store.getEntries(agent.id).filter(
      (e) =>
        e.kind === 'send-message' &&
        (e.meta?.message as SendMessagePayload | undefined)?.type === 'connector' &&
        e.meta?.onboardingApp === true &&
        appIds.has(String((e.meta.message as { connectorId?: string }).connectorId ?? '')) &&
        !e.meta?.connected
    )
    for (const c of cards) {
      store.updateEntryMeta(c.id, { ...c.meta, connected: true })
      const updated = store.getEntries(agent.id).find((e) => e.id === c.id)
      if (updated) emit({ type: 'entries', agentId: agent.id, entries: [updated] })
    }
  }
}

export async function notifyConnectorConnected(
  connectorId: string,
  name: string,
  emit: Emitter,
  worker: JobWorker
): Promise<void> {
  // OA4: le card app dell'onboarding passano a «Collegata» (via diretta)
  markOnboardingAppCards(new Set([connectorId]), emit)
  const mcpMod = await import('../main/mcp')
  const server = mcpMod.listServers().find((s) => s.catalogId === connectorId)
  // fase prefisso-offerta (P2): se il server non si trova (non dovrebbe
  // succedere: la notifica arriva DOPO l'installazione) il ripiego è lo slug
  // del NOME come farebbe la registrazione (toolSlugOf), non l'id — per
  // gcalendar il nome Google Calendar dà mcp__google-calendar__*, quello giusto
  if (!server) console.warn(`[connector] catalog server not found for "${connectorId}"`)
  const prefix = mcpMod.serverToolsPrefix(server ?? { name })
  for (const agent of store.listAgents()) {
    const offers = store.getEntries(agent.id).filter(
      (e) =>
        e.kind === 'send-message' &&
        (e.meta?.message as SendMessagePayload | undefined)?.type === 'connector' &&
        ((e.meta?.message as { connectorId?: string }).connectorId === connectorId) &&
        !e.meta?.connected
    )
    if (!offers.length) continue
    for (const e of offers) store.updateEntryMeta(e.id, { ...e.meta, connected: true })
    enqueueUserMessage(
      db(),
      agent.id,
      `[sistema] The user connected ${name}: its ${prefix}__* tools are now available (find the exact names with your tools or by asking the user).`,
      undefined,
      emit,
      undefined,
      'CONNECTOR_CONNECTED',
      // fase 17c (C2, MU): la UI mostra la lingua dell'interfaccia
      { ui: ui(UI.sistemaConnectorConnected, { name, connectorId: prefix.slice('mcp__'.length) }) }
    )
    worker.poke()
  }
}

/**
 * U5 (fase mcp-ui): l'esito del test di connessione automatico che segue ogni
 * import/aggiunta/modifica/riaccensione di un server (mcp:save). Ogni bot per
 * cui il server è abilitato (enabledFor, ['*'] = tutti) riceve la nota di
 * sistema delle card dei connettori (initiator CONNECTOR_INSTALLED): «Server
 * MCP collegato: <nome> (N strumenti)» con la strada di find_tools, oppure
 * «<nome> non parte: <errore>». Il testo per il modello resta inglese; meta.ui
 * porta la lingua dell'interfaccia. PURA rispetto ai suoi input.
 * V3 (fase stato-vivo): con l'id, la nota si RICORDA in
 * mcp.serverNotifiedState — così il sync dell'avvio non ri-notifica quello
 * che la nota di oggi ha già detto.
 */
export async function notifyMcpServerState(
  cfg: { id?: string; name: string; toolSlug?: string; enabledFor?: string[] },
  test: { ok: boolean; tools?: string[]; error?: string; category?: McpErrorCategory },
  emit: Emitter,
  worker: JobWorker
): Promise<void> {
  const { serverToolsPrefix } = await import('../main/mcp')
  const ids = cfg.enabledFor ?? ['*']
  const prefix = serverToolsPrefix(cfg)
  const n = test.tools?.length ?? 0
  // X2 (fase sicurezza-beta16): al bot va SOLO una categoria fissa
  // dell'elenco chiuso — il testo completo dell'errore (che può aver scelto
  // il server) resta alla UI, tagliato a 300. Il nome nella nota è ripulito:
  // niente a capo, niente < >, ≤ 60 caratteri (entra anche nella query di
  // find_tools).
  const name = sanitizeServerNoteName(cfg.name)
  const category = test.ok ? null : (test.category ?? 'unknown-error')
  for (const agent of store.listAgents()) {
    if (!ids.includes('*') && !ids.includes(agent.id)) continue
    const text = test.ok
      ? `[sistema] Server MCP "${name}" connected: ${n} tools available (${prefix}__* — find them with find_tools({query: "${name}"})).`
      : `[sistema] Server MCP "${name}" does not start: ${mcpErrorCategoryText(category!)}.`
    enqueueUserMessage(db(), agent.id, text, undefined, emit, undefined, 'CONNECTOR_INSTALLED', {
      ui: test.ok
        ? ui(UI.sistemaMcpServerOk, { name: cfg.name, count: n })
        : ui(UI.sistemaMcpServerFail, { name: cfg.name, error: clipErrorText(test.error ?? '') })
    })
    worker.poke()
  }
  // V3 (fase stato-vivo): l'ultimo stato notificato si ricorda (senza id non
  // c'è niente da ricordare: le chiamate storiche passano solo il nome)
  if (cfg.id !== undefined) recordNotifiedServerState(cfg.id, test.ok ? 'ok' : 'fail')
}

/**
 * V6 (fase stato-vivo): il click su Attiva / Non ora della scheda
 * offer_enable_plugin. «Attiva» fa esattamente quello che fa l'interruttore
 * V5 (accende, toglie disabledReason, lancia il test U5) e — SOLO se il test
 * riesce — accoda un TURNO NUOVO dello stesso bot (initiator
 * PLUGIN_ENABLED_RESUME) con la nota fissa inglese (nome ripulito, nessun
 * testo del server): gli strumenti si caricano all'inizio del turno
 * (activeTools), cambiarli a metà romperebbe la cache del prompt e il
 * catalogo di find_tools. Se il test fallisce: nessuna ripresa, la scheda
 * mostra la categoria X2 (e il server resta ACCESO con «non parte · Vedi
 * perché», non si rispegne da solo). «Non ora» chiude la scheda senza
 * accendere niente. Un secondo click mentre sta attivando non accoda due
 * job (lo stato 'activating' blocca).
 */
export async function resolveEnablePluginCard(
  agentId: string,
  entryId: number,
  decision: 'enable' | 'not-now',
  emit: Emitter,
  worker: JobWorker
): Promise<{ ok: true; status: 'activated' | 'failed' | 'declined'; toolsCount?: number }> {
  const entry = store.getEntries(agentId).find((e) => e.id === entryId)
  const message = entry?.meta?.message as SendMessagePayload | undefined
  if (!entry || entry.kind !== 'send-message' || message?.type !== 'enable-plugin') throw uiError(UI.rpcMcpProposalNotFound)
  const status = entry.meta?.status as string | undefined
  if (status === 'activated' || status === 'declined' || status === 'failed') throw uiError(UI.rpcProposalHandled)
  if (status === 'activating') throw uiError(UI.rpcInstalling)
  const closeCard = (patch: Record<string, unknown>): void => {
    store.updateEntryMeta(entryId, { ...entry.meta, ...patch })
    const updated = store.getEntries(agentId).find((e) => e.id === entryId)
    if (updated) emit({ type: 'entries', agentId, entries: [updated] })
  }
  if (decision === 'not-now') {
    closeCard({ status: 'declined' })
    return { ok: true, status: 'declined' }
  }
  closeCard({ status: 'activating' })
  const mcpMod = await import('../main/mcp')
  const cfg = mcpMod.listServers().find((x) => x.id === message.pluginId)
  if (!cfg) {
    closeCard({ status: 'failed', error: 'server not found' })
    return { ok: true, status: 'failed' }
  }
  // come l'interruttore V5: accende, TOGLIE IL MOTIVO, lancia il test
  const { disabledReason: _r, ...rest } = cfg
  mcpMod.saveServers(mcpMod.listServers().map((x) => (x.id === cfg.id ? { ...rest, enabled: true } : x)))
  let test: { ok: boolean; tools?: string[]; error?: string; category?: McpErrorCategory }
  try {
    test = await mcpMod.testServer(cfg.id)
  } catch (e) {
    test = { ok: false, error: e instanceof Error ? e.message : String(e), category: 'unknown-error' }
  }
  // V3: anche questa è una notifica — lo stato si ricorda, il sync non ri-notifica
  recordNotifiedServerState(cfg.id, test.ok ? 'ok' : 'fail')
  if (!test.ok) {
    closeCard({ status: 'failed', category: test.category ?? 'unknown-error' })
    return { ok: true, status: 'failed' }
  }
  const n = test.tools?.length ?? 0
  closeCard({ status: 'activated', toolsCount: n })

  // la ripresa automatica, SOLO se il test riesce: un TURNO NUOVO con la nota
  // fissa (inglese, nome ripulito come X2: niente a capo né < >, nessun testo
  // del server) — il bot ripete l'operazione chiesta senza che glielo si chieda
  const { sanitizeServerNoteName } = await import('../main/mcp/error-category')
  const name = sanitizeServerNoteName(mcpMod.listServers().find((x) => x.id === cfg.id)?.name ?? cfg.name)
  enqueueUserMessage(
    db(), agentId,
    `The user turned on ${name} (${n} tools). Resume the user's last request.`,
    undefined, emit, undefined, PLUGIN_ENABLED_RESUME
  )
  worker.poke()
  return { ok: true, status: 'activated', toolsCount: n }
}

/**
 * V3 (fase stato-vivo): il sync dello stato dei server per il daemon VERO —
 * all'avvio (runtime.ts, dopo il worker) e a ogni test periodico dal tick
 * dello scheduler. Delega a syncMcpServerStates (mcp-state-sync.ts) con le
 * funzioni vere del modulo mcp e notifyMcpServerState come nota.
 */
export async function syncDaemonMcpServerStates(emit: Emitter, worker: JobWorker): Promise<{ checked: number; notes: number }> {
  const mcpMod = await import('../main/mcp')
  const { syncMcpServerStates, NOTIFIED_STATE_SETTING } = await import('./mcp-state-sync')
  return syncMcpServerStates(
    {
      listServers: () => mcpMod.listServers(),
      testServer: (id) => mcpMod.testServer(id),
      notify: (cfg, test, e, w) => notifyMcpServerState(cfg, test, e as Emitter, w as JobWorker),
      getNotified: () => store.getSetting<Record<string, 'ok' | 'fail'>>(NOTIFIED_STATE_SETTING, {}),
      setNotified: (states) => store.setSetting(NOTIFIED_STATE_SETTING, states)
    },
    emit,
    worker
  )
}

/**
 * Fase mcp-setup (M5.2): l'utente ha completato il collegamento di un server
 * MCP proposto dal bot (add_mcp_server). Ogni agente con la card ancora
 * aperta riceve il messaggio initiator CONNECTOR_CONNECTED col prefisso dei
 * suoi strumenti (mcp__<toolSlug>__*, R1) e le card si marcano meta.connected
 * (una sola notifica per offerta). `cardIds` sono gli id delle card
 * («registry:<nome>» / «url:<url>»).
 */
export async function notifyMcpServerConnected(
  cardIds: string[],
  cfg: { name: string; toolSlug?: string },
  emit: Emitter,
  worker: JobWorker
): Promise<void> {
  const { serverToolsPrefix } = await import('../main/mcp')
  const name = cfg.name
  const prefix = serverToolsPrefix(cfg)
  for (const agent of store.listAgents()) {
    const offers = store.getEntries(agent.id).filter(
      (e) =>
        e.kind === 'send-message' &&
        (e.meta?.message as SendMessagePayload | undefined)?.type === 'mcp-server' &&
        cardIds.includes(String((e.meta?.message as { id?: string }).id ?? '')) &&
        !e.meta?.connected
    )
    if (!offers.length) continue
    for (const e of offers) store.updateEntryMeta(e.id, { ...e.meta, connected: true })
    enqueueUserMessage(
      db(),
      agent.id,
      `[sistema] The user connected ${name}: its ${prefix}__* tools are now available.`,
      undefined,
      emit,
      undefined,
      'CONNECTOR_CONNECTED',
      // fase 17c (C2, MU): la UI mostra la lingua dell'interfaccia
      { ui: ui(UI.sistemaServerConnected, { name, prefix }) }
    )
    worker.poke()
  }
}

/**
 * Fase mcp-setup (M5.3): un'app collegata VIA COMPOSIO dalla card di un
 * connettore DIRETTO dello stesso marchio (composioRouteFor, e926502c). Quando
 * il gateway la vede ACTIVE e c'è un'offerta pendente per la curata diretta,
 * il bot lo sa — con i nomi degli strumenti di Composio (composio__&lt;slug&gt;__*),
 * non mcp__&lt;id&gt;__*. Una volta sola per offerta (meta.connected).
 */
export async function notifyComposioAppConnected(
  slug: string,
  name: string,
  emit: Emitter,
  worker: JobWorker
): Promise<void> {
  const { loadAppCatalog } = await import('../shared/app-catalog')
  // OA4: le card app dell'onboarding passano a «Collegata» (via Composio):
  // l'id della RIGA, o lo slug quando l'app è solo di Composio
  const anyRow = loadAppCatalog({ staticClientsReady: [] }).find((r) => r.composioSlug === slug)
  markOnboardingAppCards(new Set([anyRow?.id ?? slug]), emit)
  // la curata DIRETTA dello stesso marchio (la riga a doppia strada)
  const row = loadAppCatalog({ staticClientsReady: [] }).find((r) => r.composioSlug === slug && r.directId)
  if (!row?.directId) return
  for (const agent of store.listAgents()) {
    const offers = store.getEntries(agent.id).filter(
      (e) =>
        e.kind === 'send-message' &&
        (e.meta?.message as SendMessagePayload | undefined)?.type === 'connector' &&
        ((e.meta?.message as { connectorId?: string }).connectorId === row.directId) &&
        !e.meta?.connected
    )
    if (!offers.length) continue
    for (const e of offers) store.updateEntryMeta(e.id, { ...e.meta, connected: true })
    enqueueUserMessage(
      db(),
      agent.id,
      // fase chat-limiti (CL6): la strada indicata FUNZIONA davvero —
      // find_tools col nome o slug dell'app trova i suoi strumenti (le app
      // collegate entrano nel testo cercabile del gruppo del connettore)
      `[sistema] The user connected ${name} (via Composio): its ${slug} tools are now available (find them with find_tools({query: "${slug}"})).`,
      undefined,
      emit,
      undefined,
      'CONNECTOR_CONNECTED',
      { ui: ui(UI.sistemaComposioAppConnected, { name, slug }) }
    )
    worker.poke()
  }
}
