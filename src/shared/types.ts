// Tipi condivisi tra main, preload e renderer (rispecchiano il modello del Grok Bot originale)

import type { SkillCatalogEntry } from './skill-catalog'
import type { UpdateChannel } from './update-channel'
import type { ChatGalleryImage } from './chat-images'
export type { ChatGalleryImage }
// OBD2 (fase onboarding-b-dettagli): le righe del piano della preparazione
import type { BoxSetupRowId } from './box-setup-plan'
export type { BoxSetupRowId }
// OBD3 (fase onboarding-b-dettagli): il progresso strutturato del build
import type { BuildProgress } from '../main/sandbox/build-progress'
export type { BuildProgress }
// B3 (fase b20-bug): il contratto del «Connetti» in un passo (tempi e esiti)
import type { AppConnectFailReason, AppConnectFailureInfo, AppConnectPhase } from './app-connect'
export type { AppConnectFailReason, AppConnectFailureInfo, AppConnectPhase }
export type { SkillCatalogEntry } from './skill-catalog'

export type AgentStatus = 'offline' | 'idle' | 'thinking' | 'running' | 'paused-for-approval'

// ---- fase 16: aspetto della mascotte (le 5 famiglie scelte, 7 colori) ----

/** Le 5 famiglie di mascotte portate dal design Lovable (le 4 d'archivio no). */
export type BotFamily = 'h-creature' | 'h-robo' | 'h-device' | 'jelly' | 'pixel'

/** I colori della mascotte come TOKEN ('c3' → var(--bot-c3)): mai nomi CSS nel db. */
export type BotColor = 'c1' | 'c2' | 'c3' | 'c4' | 'c5' | 'c6' | 'c7'

/** L'aspetto di un bot (JSON nella colonna agents.avatar; NULL = predefinito). */
export interface AgentAvatar {
  family: BotFamily
  color: BotColor
}

/** fase cartelle-mac (CM1): il permesso del bot su una cartella del Mac collegata */
export type AgentFolderMode = 'read' | 'write'

/**
 * fase cartelle-mac (CM1): una cartella del Mac collegata al bot. `path` è il
 * percorso REALE e canonico (symlink risolti); `name` e `shortPath` (con ~ per
 * la casa) sono per l'interfaccia.
 */
export interface AgentFolderInfo {
  path: string
  name: string
  shortPath: string
  mode: AgentFolderMode
  addedAt: number
}

export interface Agent {
  id: string
  name: string
  description: string
  providerId: string | null
  model: string | null
  status: AgentStatus
  unread: number
  createdAt: number
  /** fase 10: id dell'agente CREATORE (null = creato dall'utente/onboarding) */
  createdBy?: string | null
  /** fase 10: sezione della sidebar in cui raggruppare il bot (testo libero) */
  section?: string | null
  /** fase 12: il padre, se questa riga è un SOTTOAGENTE (bot figlio nascosto) */
  parentId?: string | null
  /** fase 16: aspetto scelto dall'utente (NULL = predefinito da hash dell'id) */
  avatar?: AgentAvatar | null
  /**
   * B2 (fase beta.4): il nome scritto nel dialogo «Nuovo» alla creazione —
   * update_self può cambiare il nome solo finché è ancora questo
   * (NULL = il bot non nasce dal dialogo).
   */
  birthName?: string | null
  /**
   * Fase 18b (H3): livello di ragionamento del bot. 'default' (o assente) =
   * il comportamento della 18a ESATTO; l'adattatore clampa sul modello vero.
   */
  thinking?: ThinkingSetting | null
  /**
   * K2 (fase team-bot): quando il bot è stato ARCHIVIATO (null = attivo).
   * Archiviare non cancella niente: routine in pausa, turni fermi, e
   * «Ripristina» lo riporta com'era.
   */
  archivedAt?: number | null
  /**
   * K2 (fase team-bot): quando il bot è stato ELIMINATO (null = non eliminato).
   * L'eliminazione è morbida: resta recuperabile per 30 giorni in
   * «Archiviati › Eliminati», poi la pulizia lo cancella davvero.
   */
  deletedAt?: number | null
}

export type EntryKind =
  | 'message'        // messaggio user o assistant (formato pre-fase 3)
  | 'thinking'       // testo libero generato dal modello: NON arriva all'utente, nascosto di default (toggle "mostra ragionamento")
  | 'send-message'   // messaggio del bot all'utente (message.type: text | widget | draft) — nasce SOLO da tool
  | 'tool-call'      // chiamata tool richiesta dal modello
  | 'tool-result'    // esito del tool
  | 'notice'         // nota di sistema (permesso negato, ecc.)
  | 'approval'       // card di approvazione
  | 'event'          // evento (cambio stato, interrupt, fine turno con meta.turnEnd)
  | 'summary'        // fase 4: riepilogo dei turni più vecchi (compaction), visibile solo col toggle ragionamento

/** Esito di fine turno (come GrokBotTaskListTurnEnd + awaiting_user dell'originale). */
export type TurnEnd = 'FINISHED' | 'STOPPED' | 'SUPERSEDED' | 'AWAITING_USER'

// ---- payload dei messaggi del bot (entry kind 'send-message', in meta.message) ----

export interface WidgetOption {
  label: string
  value: string
  description?: string
  style?: 'primary' | 'default'
}

/** Il tool di invio associato a una bozza: eseguito SOLO al click dell'utente. */
export interface DraftVia {
  tool: string
  args: Record<string, unknown>
}

/**
 * Review fase 3 (D1): quali argomenti di via.args alimentano i campi visibili
 * to/subject/body della card (es. { to: 'to', subject: 'subject', body: 'text' }).
 * Unica fonte di verità: via.args, ciò che verrà davvero inviato.
 */
export interface DraftFieldMap {
  to?: string
  subject?: string
  body?: string
}

/** Review fase 3 (D1): argomento di via.args non mappato sui campi visibili, mostrato in "Altri parametri". */
export interface DraftExtraArg {
  key: string
  value: string
}

/**
 * Fase 0.3.1001 (M1): perché una bozza è senza via — riga visibile nella
 * card, così l'utente lo scopre subito e non al clic su Invia.
 */
export type DraftSendHint = 'no-tool' | 'pick' | 'missing-required'

export type SendMessagePayload =
  | { type: 'text'; text: string; urgent?: boolean }
  | {
      type: 'widget'
      prompt: string
      helpText?: string
      options: WidgetOption[]
      multiSelect?: boolean
      allowCustom?: boolean
      dismissOnMoveOn?: boolean
    }
  | {
      type: 'draft'
      channel: 'email' | 'slack' | 'other'
      to: string
      subject?: string
      body: string
      via?: DraftVia
      /** D1: mappa campo visibile → argomento di via.args (calcolata alla creazione) */
      fieldMap?: DraftFieldMap
      /** D1: argomenti di via.args non coperti dalla fieldMap — sempre visibili in card ("Altri parametri") */
      extraArgs?: DraftExtraArg[]
      /** D1: true se nessun argomento è mappato sul corpo: modifica del testo disabilitata, argomenti grezzi */
      bodyLocked?: true
      /** M1: la bozza non ha una via e questo è il motivo (riga visibile in card) */
      sendHint?: DraftSendHint
    }
  | {
      /** fase 5: offerta di connessione (funnel §3ter T2-T3) — il bottone "Connetti" è dell'utente */
      type: 'connector'
      connectorId: string
      name: string
      reason?: string
    }
  | {
      /** fase 8 (§3bis L7): apertura di un task thread — card nella chat principale */
      type: 'task'
      taskId: number
      title: string
    }
  | {
      /** fase 8 (§3bis L5): regola di auto-review proposta dall'agente — si salva SOLO al click dell'utente */
      type: 'rule'
      kind: 'allow' | 'block'
      text: string
      why?: string
    }
  | {
      /**
       * Fase 13 (punto 2): proposta di aggiungere un server MCP del registro
       * (o un URL). Tutto in codice tranne `reason`; l'installazione parte
       * SOLO dal click su Aggiungi (mai "sempre").
       */
      type: 'mcp-server'
      /** registry:<nome> oppure url:https://… */
      id: string
      name: string
      /** fase mcp-setup (M2): il nome tecnico del registro (piccolo e grigio nel dettaglio) */
      technicalName?: string
      publisher?: string
      /** fase mcp-setup (M2): icona data: del registro, se c'è (nessuna fetch nuova) */
      logo?: string
      /** fase mcp-setup (M4): l'id del server creato dall'installazione (lo stato si legge da lui) */
      serverId?: string
      /** label di fiducia per il modello (inglese); la UI traduce da trustKind */
      trust: string
      trustKind: 'verified-domain' | 'github-account' | 'unverified'
      /** il dettaglio del kind (dominio verificato o utente GitHub) */
      trustDetail?: string
      siteUrl?: string
      /**
       * N3 (fase mcp-egress-sicurezza): il runtime box-npm è ARGV — command +
       * args separati (npx --yes <pacchetto>@<versione>), MAI una stringa da
       * far interpretare a una shell.
       */
      runtime: { kind: 'remote'; host: string } | { kind: 'box-npm'; command: string; args: string[] }
      /** E4 (fase mcp-env): gli host che il server npm potrà raggiungere dal box */
      allowHosts?: string[]
      /** E4 (fase mcp-env): i metadati del pacchetto npm per la conferma */
      npmMeta?: { version: string; author: string | null; maintainers?: string[]; publishedAt: string | null; weeklyDownloads: number }
      needs:
        | { kind: 'oauth' }
        | { kind: 'key'; header: string }
        | { kind: 'env'; vars: Array<{ name: string; required: boolean; description?: string }> }
      /**
       * fase mcp-setup (M1/M3): il modulo che la card diventa dopo «Aggiungi»
       * (variabili dell'URL e accesso). Solo i server del registro col remote.
       */
      setup?: {
        urlVariables: Array<{
          name: string
          description?: string
          placeholder?: string
          isRequired: boolean
          isSecret: boolean
          default?: string
        }>
        auth: 'oauth' | 'headers'
        /** fase mcp-setup ritocchi (R6): il template dell'URL — il ruolo di ogni variabile (etichetta e validazione) nasce dalla POSIZIONE, non dal nome */
        urlTemplate?: string
        /** l'header col token facoltativo/obbligatorio (template + variabile segreta) */
        tokenHeader?: {
          name: string
          valueTemplate: string
          description?: string
          variable: string
          variableDescription?: string
        }
      }
      /** fiducia ≠ dominio verificato: l'avviso che il server è di terzi */
      thirdPartyWarning?: true
      /** proposta nata in un turno contaminato: avviso in cima alla card */
      untrusted?: true
      /**
       * modalità host: il server stdio non si installa, bottone disattivato.
       * Fase 17c: CODICE (es. 'host-mode') — la UI lo traduce
       */
      disabledReason?: string
      reason?: string
    }
  | {
      /**
       * M3 (fase beta12-correzioni): il bot indica la finestra «Server MCP»
       * quando un connettore non c'è né nel catalogo né in Composio. La card
       * NON collega niente da sola: un solo bottone «Apri Server MCP» che
       * apre la finestra — l'aggiunta resta un gesto dell'utente.
       */
      type: 'mcp-window'
      /** il servizio che manca, come lo nomina il bot (es. "Mattermost") */
      service?: string
      reason?: string
    }
  | {
      /**
       * V6 (fase stato-vivo): la scheda per accendere un plugin PRESENTE ma
       * SPENTO (tool offer_enable_plugin) — logo, nome, riga grigia PL1 e la
       * frase del bot (ripulita come X2), coi bottoni Attiva / Non ora. Non
       * accende niente da sola: il click fa quello che fa l'interruttore V5
       * e, se il test riesce, accoda il turno PLUGIN_ENABLED_RESUME.
       */
      type: 'enable-plugin'
      /** l'id del server/plugin come lo nomina la riga «switched off» */
      pluginId: string
      /** il nome per la scheda (il id non si mostra) */
      name: string
      reason?: string
    }
  | {
      /**
       * Fase 13 (punto 4): proposta di installare un plugin di un marketplace
       * (formato Claude Code). L'installazione parte SOLO dal click su
       * Installa; hook/bin/monitor/LSP non si importano MAI (elenco "ignored").
       */
      type: 'plugin'
      /** plugin:<nome>@<marketplace> */
      id: string
      name: string
      marketplace: string
      trust: string
      /** fase 17c (C5): true = marketplace ufficiale — la UI traduce la fiducia da qui */
      official?: boolean
      repoUrl?: string
      /** i primi 12 caratteri dello sha effettivo */
      sha12: string
      skills: string[]
      /** fase 17c (C5): codice del runtime del server (la UI traduce); runtimeDetail = host o comando */
      servers: Array<{ name: string; runtimeKind: 'unsupported' | 'remote' | 'box'; runtimeDetail: string; runtimeLabel?: string }>
      settings: Array<{ key: string; description?: string; sensitive?: boolean }>
      /** componenti presenti ma NON importate (non girano in SandBot) */
      ignored: string[]
      untrusted?: true
      reason?: string
    }
  | {
      /** fase 12 (punto 2): card del sottoagente lanciato — l'unica riga del figlio nella chat del padre */
      type: 'subagent'
      subagentId: string
      title: string
    }
  | {
      /**
       * Fase chat-limiti (CL3): galleria di immagini lette dal web e mostrate
       * in chat. Il file è in <dataDir>/chat-images col nome dall'hash: il
       * renderer lo carica da homun:// (shared/chat-images), MAI dall'URL
       * remoto del sito (privacy: il sito non deve vedere l'IP dell'utente).
       */
      type: 'images'
      images: ChatGalleryImage[]
      caption?: string
    }
  | {
      /** fase 14 (punto 2): card del documento salvato in libreria, col bottone Apri */
      type: 'document'
      id: string
      title: string
      version: number
    }
  | {
      /** fase 14 (punto 3): card del grafico salvato in libreria */
      type: 'chart'
      id: string
      title: string
    }
  | {
      /**
       * Fase 14 (punto 7d): card del fill di un login — "Compilo il login
       * «label» su origin?". Consenti = per questo turno; Sempre per questo
       * sito = concessione (loginId, origin) revocabile; Nega.
       */
      type: 'fill'
      /** id del login nel vault */
      id: string
      label: string
      origin: string
      /** quali campi verranno compilati (username/password/totp) */
      fields: string[]
    }
  | {
      /**
       * Fase 14 (punto 7e): modulo sicuro — l'utente compila un dato sensibile
       * che NON passa dalla chat (campi di tipo password, salvati via RPC nel
       * vault). Il modello riceve solo l'esito.
       */
      type: 'secure-input'
      kind: 'login' | 'secret'
      /** login: etichetta; secret: nome proposto (modificabile) */
      label?: string
      name?: string
      /** login: origine precompilata e modificabile */
      origin?: string
      reason: string
      /** P5 (fase 14 correzioni): richiesta nata in un turno contaminato — la UI avvisa di controllare l'origine */
      untrusted?: true
    }
  | {
      /** fase 14 (punto 7f): card di conferma del contatto che il bot vuole salvare */
      type: 'contact'
      name: string
      emails: string[]
      phones: string[]
      address?: string
      notes?: string
      /** proposta nata in un turno contaminato: avviso in card */
      untrusted?: true
    }
  | {
      /**
       * Fase 19a (V5): il bot chiede all'utente di prendere il controllo del
       * SUO schermo (login, 2FA, CAPTCHA, pagamento). Il turno finisce in
       * attesa; il bottone «Apri lo schermo» apre il pannello già in controllo
       * e «Ho finito» (screen:release) riapre il turno del bot.
       */
      type: 'takeover-request'
      /** il motivo breve scritto dal bot (dato, mostrato com'è) */
      reason: string
    }
  | {
      /**
       * fase cartelle-mac (CM5): la card di permesso «Posso cercare in
       * <cartella>?» — nasce quando cerca_file o leggi_file non hanno
       * cartelle (o il percorso sta fuori da tutte). Il turno aspetta;
       * «Solo questa volta» (allow/turn), «Collega a questo bot» (l'RPC di
       * CM1, poi allow/link), «No» (deny). `wellKnown` dice se è una delle
       * tre cartelle note, che la card nomina tradotte.
       */
      type: 'folder-ask'
      purpose: 'cerca' | 'leggi'
      /** il percorso REALE della cartella proposta */
      path: string
      name: string
      shortPath: string
      wellKnown: 'documents' | 'desktop' | 'downloads' | null
      tool: string
    }

/**
 * meta di una entry 'send-message':
 * - call: la tool-call che l'ha prodotta (per ricostruire la storia del modello)
 * - message: il payload (text | widget | draft)
 * - respondedValue / widgetDismissed: stato del widget dopo l'azione dell'utente
 * - status: per le bozze, 'pending' → 'sent' | 'discarded' | 'error'
 * - fallback: true se il testo è il recupero di un turno senza send_to_user
 */
export interface SendMessageMeta {
  call?: { id: string; name: string; arguments: string }
  message: SendMessagePayload
  respondedValue?: string | string[]
  widgetDismissed?: boolean
  status?: 'pending' | 'sent' | 'discarded' | 'error'
  fallback?: boolean
  /** fase 6: true finché il messaggio è trattenuto nell'outbox (consegna alla finestra) */
  held?: boolean
  /**
   * Fase 7 (correzione A2): delega send_to_agent — entry visibile nella chat
   * del MITTENTE come "A <nome bot>", con destinatario e hop del messaggio.
   */
  toAgentId?: string
  toAgentName?: string
  hop?: number
  agentSend?: boolean
  /**
   * Fase 8 (§3bis L5): l'azione è stata approvata/inviata dall'auto-review
   * con una regola dell'utente (approvazioni e bozze auto-inviate).
   */
  autoApproved?: boolean
  ruleMatched?: string
  /**
   * RW (fase revisore sulla richiesta): SECONDO COSA l'auto-review ha
   * approvato — 'request' (giudizio sulla richiesta del proprietario: in
   * chat si vede il reason del revisore) o 'rule' (regola citata, in
   * ruleMatched). Le entry vecchie senza il campo sono a regola.
   */
  autoBasis?: 'rule' | 'request'
  /**
   * R2 (fase app — ritocchi): l'esito dell'invio di una bozza (output dello
   * strumento, troncato a 2 KB e ripulito) — si vede nei «Dettagli» della
   * card, mai come notice né JSON grezzo in chat.
   */
  sendResult?: string
  reason?: string
  /** fase 8: esito della regola proposta dall'agente (aggiunta o scartata dall'utente) */
  ruleStatus?: 'added' | 'dismissed'
  /** fase 8 (§3bis L7): l'entry appartiene al sotto-transcript di questo task */
  taskId?: number
  /**
   * Fase 19a (V5): stato della card takeover-request — 'pending' alla
   * richiesta, 'done' quando l'utente ha finito, 'expired' dopo 30 minuti.
   */
  takeover?: 'pending' | 'done' | 'expired'
  /**
   * Fase Composio OAuth (C5): la chiave del link di collegamento di una card
   * «Collega <app> tramite Composio» — il clic dell'utente la apre nel
   * browser e il daemon aspetta il login (WAIT_FOR_CONNECTIONS).
   */
  gatewayKey?: string
  /**
   * Fase risposta (R1): la entry È la risposta finale del turno (il testo
   * della chiamata senza strumenti, promosso da thinking a send-message).
   */
  final?: boolean
  /**
   * Fase risposta (R9): il result ESATTO che il modello ha visto per la
   * consegna di questa entry (message_user: tetto dei 500 caratteri
   * dichiarato) — la storia lo ricostruisce identico.
   */
  resultText?: string
}

export interface TranscriptEntry {
  id: number
  agentId: string
  kind: EntryKind
  role: 'user' | 'assistant' | 'system'
  content: string
  meta: Record<string, unknown> | null
  createdAt: number
}

/**
 * B2 (fase b20-bug): il «Riprova» di un avviso di risposta vuota — il job da
 * riaccodare per ripetere ESATTAMENTO il turno finito vuoto (lo stesso testo
 * e la stessa origine). Lo scrive il loop nel meta.retry dell'avviso; lo legge
 * l'RPC turn:retry.
 */
export interface TurnRetry {
  kind: 'user-message' | 'task-run'
  payload: Record<string, unknown>
}

/** B2: l'esito del «Riprova» (notRetryable = l'entry non è un avviso di risposta vuota; alreadyQueued = già in coda o in corso; notEnqueued = rifiutato dalla coda). */
export interface TurnRetryResult {
  ok: boolean
  jobId?: number
  error?: 'notRetryable' | 'alreadyQueued' | 'notEnqueued'
}

/**
 * Fase 17c (C1): un testo della UI salvato o prodotto dal daemon/main, come
 * codice stabile + valori (lo stato dell'arte di Slack/Discord e ICU: chi
 * mostra il testo lo traduce col catalogo, così la storia cambia lingua con
 * l'utente). I valori sono SOLO stringhe e numeri; un valore che è a sua
 * volta testo da tradurre si scrive come `select` su un codice o come id
 * separato. I testi esterni (errori di provider, output di tool) entrano
 * come valori, invariati.
 */
export interface UiText {
  id: string
  values?: Record<string, string | number>
}

/**
 * Fase 17c (C5): un campo bilingue dei dati statici (catalogo connettori,
 * template). La forma stringa resta valida (dati preesistenti e nomi propri
 * che non si traducono): pickLang la sceglie.
 */
export type Localized = string | { it: string; en: string }

// ---- Provider / modelli personalizzati ----
export type ProviderKind =
  | 'ollama'
  | 'lmstudio'
  | 'homun-local'
  | 'openai-compatible'
  | 'openai'
  | 'anthropic'
  | 'mistral'
  | 'openrouter'
  | 'zai'
  | 'xai'
  | 'deepseek'
  | 'groq'
  | 'custom'

export interface ProviderConfig {
  id: string
  name: string
  kind: ProviderKind
  baseUrl: string
  apiKey: string
  enabled: boolean
  discovered?: boolean
}

/**
 * Fase 16c (C1): envelope cifrato della chiave API di un provider — a riposo
 * nel setting 'providers' c'è SOLO questo, mai il chiaro.
 */
export interface SealedKey {
  sandVault: 1
  data: string
}

/**
 * Fase 16c (C1): un provider come lo vede il RENDERER: `apiKey` sempre vuota,
 * `hasKey` dice se c'è una chiave e `keyHint` ne mostra gli ultimi 4 caratteri
 * («…a1b2»). Nessuna RPC restituisce mai la chiave intera.
 */
export type ProviderPublic = Omit<ProviderConfig, 'apiKey'> & {
  apiKey: ''
  hasKey: boolean
  keyHint?: string
}

/**
 * Fase 16c (C1): il salvataggio di un provider — `apiKey` vuota o assente
 * CONSERVA la chiave esistente; una chiave nuova la sostituisce; `clearKey`
 * la toglie.
 */
export type ProviderSaveInput = Omit<ProviderConfig, 'apiKey'> & {
  apiKey?: string
  clearKey?: boolean
}

/** Fase 16c (C3.4): l'esito di providers:probe — error è un CODICE leggibile, mai la chiave. */
export interface ProviderProbeResult {
  ok: boolean
  /** gli id dei modelli visti (solo quando ok) */
  models?: string[]
  /** 'invalid-key' | 'unreachable' | 'error' (solo quando !ok) */
  error?: string
}

/** Fase 16c (C3.3): il modello principale («il cervello dei bot»). Setting models.main. */
/**
 * Fase locale (L4): lo stato del modello integrato che la scheda Impostazioni
 * polla (niente eventi push): non-installato / download (byte) / pronto /
 * in esecuzione, con i dati del modello, l'idoneità della macchina e lo
 * stato del processo affiancato.
 * Fase locale correzioni (LC2): il .part senza download attivo è paused
 * (Riprendi col Range / Ricomincia cancellando il .part); error è l'ultimo
 * tentativo fallito, col messaggio nella lingua dell'utente.
 */
export interface LocalModelStatusRpc {
  state: 'not-installed' | 'downloading' | 'paused' | 'error' | 'ready' | 'running'
  progress?: { bytes: number; total: number }
  /** solo con state 'error': il messaggio dell'ultimo tentativo fallito */
  error?: string
  model: {
    id: string
    label: string
    sizeGb: number
    license: string
    source: string
    ramUseGb: number
    minRamGb: number
  }
  eligibility: { status: 'ok' | 'discouraged' | 'unsupported' | 'no-space'; neededGb?: number; freeGb?: number }
  server: { running: boolean; port: number | null; startedAt: number | null; lastError: string | null }
}

export interface MainModel {
  providerId: string
  model: string
  thinking?: ThinkingSetting | null
}

/**
 * Fase 18b (H3): il livello di ragionamento. 'default' = il comportamento
 * della 18a (nessuna opzione reasoning); 'off' è un livello valido di pi-ai.
 * In thinkingLevels di un modello NON compare mai 'default': è sempre disponibile.
 */
export type ThinkingSetting = 'default' | 'off' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'

/**
 * Fase 18b (H5.1): una voce dell'elenco modelli — catalogo pi-ai, elenco vivo
 * del provider o entrambi. I campi sono OBBLIGATORI (null = sconosciuto).
 */
export interface ModelInfo {
  id: string
  label?: string
  /** da dove arriva la voce: catalogo pi-ai, elenco vivo del provider, entrambi */
  source: 'catalog' | 'live' | 'both'
  /** finestra di contesto in token (undefined = sconosciuta) */
  contextWindow?: number
  /** il modello ci vede (immagini)? null = sconosciuto */
  vision: boolean | null
  /** il modello usa i tool? null = sconosciuto */
  tools: boolean | null
  /** livelli di ragionamento controllabili ([] = non controllabile da noi) */
  thinkingLevels: ThinkingSetting[]
  /** prezzo in dollari per milione di token (null = sconosciuto/locale) */
  cost: { input: number; output: number; cacheRead: number; cacheWrite: number } | null
  costSource: 'catalog' | 'custom' | null
  /** provider tutto locale (ollama, lmstudio…): costo nullo per definizione */
  local: boolean
}

/**
 * Fase 18b (H1.3): prezzo personalizzato di un modello, in DOLLARI PER
 * MILIONE DI TOKEN — la stessa unità del catalogo pi-ai (ModelCostRates:
 * "Input cost in USD per million tokens").
 */
export interface ModelPrice {
  input: number
  output: number
  cacheRead?: number
  cacheWrite?: number
}

/** Setting providers.modelPrices: Record<providerId, Record<modelId, prezzo>>. */
export type ModelPriceMap = Record<string, Record<string, ModelPrice>>

/**
 * Fase 18b (H1.2 → K3): le capacità di UN modello, come le vede il daemon.
 * Vive in shared perché la RPC models:capabilities la restituisce alla UI
 * (il tipo dell'adattatore pi-ai re-esporta questo). Senza prezzo
 * personalizzato: `cost`/`costSource` parlano solo del catalogo.
 */
export interface ModelCapabilities {
  contextWindow: number
  /** il modello ci vede? null = sconosciuta (sintetico senza cache Ollama) */
  vision: boolean | null
  reasoning: boolean
  /** il modello usa i tool? null = sconosciuto */
  tools: boolean | null
  /** livelli di ragionamento controllabili ([] = non controllabile da noi) */
  thinkingLevels: ThinkingSetting[]
  /** prezzo $/1M token (null = sconosciuto o locale) */
  cost: { input: number; output: number; cacheRead: number; cacheWrite: number } | null
  costSource: 'catalog' | 'custom' | null
  fromCatalog: boolean
}

/** Fase 18b (H2.1): un anello della catena delle riserve. */
export interface FallbackRoute {
  providerId: string
  model: string
}

/** Fase 18b (H6.1): una riga aggregata di usage:summary. */
export interface ModelUsageRow {
  calls: number
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  /** null solo se TUTTE le righe del gruppo hanno costo null */
  costUsd: number | null
  /** true se ALCUNE righe del gruppo hanno costo e altre no */
  costPartial: boolean
  /** chiave del gruppo: valorizzata secondo groupBy (stringa vuota se non è la chiave) */
  providerId: string
  providerKind: string
  model: string
  source: string
  /** solo groupBy 'agent': null per le chiamate senza bot (etichetta «Sistema») */
  agentId: string | null
  agentName: string | null
}

// ---- Permessi (replica del modello originale always_allow | needs_approval | blocked) ----
export type PermissionMode = 'always_allow' | 'needs_approval' | 'blocked'

export interface PermissionRule {
  tool: string          // nome tool o '*'
  pattern: string       // prefisso comando/percorso o '*'
  mode: PermissionMode
}

export interface PermissionsConfig {
  default: PermissionMode
  rules: PermissionRule[]
}

// ---- Onboarding (fase onboarding-a) ----

/**
 * OA2: i passi della guida «Prepariamo Homun». «chat» è la coda: la guida è
 * chiusa e si entra nella chat del bot principale. computer e memory
 * arrivano con le fasi B e C: quando non disponibili, la sequenza li salta.
 */
export type OnboardingStepId = 'welcome' | 'model' | 'approvals' | 'computer' | 'memory' | 'chat'

/** OA2: lo stato persistito della guida (setting onboarding.state). */
export interface OnboardingState {
  step: OnboardingStepId
  done: OnboardingStepId[]
  skipped: OnboardingStepId[]
  startedAt: number
}

/** Le strade del passo modello (le stesse providerPathsOf del daemon). */
export type OnboardingProviderPath = 'cloud' | 'ollama' | 'local'

/** OA2: lo stato della guida per la finestra (RPC onboarding:state ed evento). */
export interface OnboardingStatus {
  needed: boolean
  /** null se la guida non è mai partita (per esempio chi usa già Homun) */
  state: OnboardingState | null
  /** i passi disponibili su questa macchina, in ordine (l'ultimo è «chat») */
  sequence: OnboardingStepId[]
  /** OA3: c'è già un provider attivo col modello principale? */
  modelReady: boolean
  /**
   * OB2 (fase onboarding-b): il computer del bot è pronto (motore Apple
   * pronto con immagine)? Chiude il passo computer da solo, come il modello.
   */
  computerReady?: boolean
  /**
   * OAC1 (fase guida): la guida è APERTA adesso? Lo dice lo STATO (esiste e
   * passo ≠ chat), non «needed»: chi ha già scritto può riaprire la guida da
   * Impostazioni e lo stato a metà si riprende al boot. La finestra la
   * mostra in base a questo campo, calcolato dal daemon (funzione pura).
   */
  guideOpen: boolean
  /**
   * OA3: le strade del passo modello per questa macchina (solo nella RPC
   * onboarding:state, che può attendere la scoperta dei servizi locali).
   */
  providerPaths?: OnboardingProviderPath[]
}

// ---- Approvazioni ----

/**
 * Fase impostazioni (I4): il modo delle approvazioni, la prima scelta della
 * pagina. 'ask' = la politica di oggi (card per ciò che cambia qualcosa);
 * 'auto' = l'auto-revisione di oggi (autoReview.enabled === true);
 * 'never' = ogni ask del gate parte, tranne le esclusioni fisse (vedi
 * neverAskDecision in auto-review.ts). Setting approvals.mode.
 */
export type ApprovalsMode = 'ask' | 'auto' | 'never'

export interface Approval {
  id: string
  agentId: string
  tool: string
  input: Record<string, unknown>
  status: 'pending' | 'allowed' | 'denied' | 'expired'
  createdAt: number
}

// ---- Eventi main → renderer ----
export type SandbotEvent =
  | { type: 'entries'; agentId: string; entries: TranscriptEntry[] }
  | { type: 'delta'; agentId: string; entryId: number; text: string; reasoning?: boolean }
  // fase risposta (R6): la risposta in diretta dei turni in chat privata — il
  // testo accumulato della chiamata in corso (text '' = fine della diretta:
  // consegnata come risposta o tornata riga di lavoro)
  | { type: 'live-reply'; agentId: string; entryId: number; text: string }
  | { type: 'status'; agentId: string; status: AgentStatus }
  | { type: 'agents' }
  // OA1 (fase onboarding-a): il daemon ha deciso lo stato dell'onboarding —
  // needed false significa «niente guida» (finestra normale), true «guida».
  // OA2: l'evento porta anche lo stato della guida e la sequenza dei passi
  | { type: 'onboarding' } & OnboardingStatus
  | { type: 'approval'; agentId: string; approval: Approval }
  | { type: 'open-agent'; agentId: string }
  /** SV4 (fase schermo-vivo): la finestra PiP è cambiata (id del bot o null) */
  | { type: 'pip'; agentId: string | null }
  /** SV4/U3: «Riporta in Homun» dalla PiP — primo piano, scheda Computer del bot */
  | { type: 'open-computer'; agentId: string }
  // residuo fase 4 (0b): il client del daemon si è RICONNESSO dopo una
  // disconnessione — la UI ricarica agenti ed entry (il transcript può essere
  // cambiato mentre eravamo sconnessi)
  | { type: 'reconnected' }
  // fase 5: lo stato di un connettore è cambiato (connesso, needs_auth, …) —
  // la vista "Connetti app" ricarica il catalogo
  | { type: 'connectors' }
  // fase 6 (§3bis L9): il turno è finito con un messaggio visibile (done) o
  // l'agente aspetta l'utente (needs-input: ask_user, approval, bozza) — la
  // decisione se notificare (soppressioni) sta nel daemon.
  // fase 16b (S1.2): openGroupId dice che il click apre la SQUADRA, non la
  // chat privata del bot (riepilogo del coordinatore pubblicato nel gruppo)
  | { type: 'agent-notify'; agentId: string; kind: 'done' | 'needs-input'; preview: string; at: number; openGroupId?: number; /** A4: la card che aspetta (notifica raggruppata del centro) */ approvalId?: string }
  // fase 16b (S1.2/S5): apri la squadra (notifica del riepilogo, deep link)
  | { type: 'open-group'; groupId: number }
  // A4 (fase centro-autorizzazioni): apri il centro «Da approvare», su una
  // richiesta precisa quando c'è (click sulla notifica raggruppata)
  | { type: 'open-approvals'; approvalId: string | null }
  // fase 8 (§3bis L7): lo stato di un task è cambiato — la card in chat e la
  // sidebar (task in corso) si aggiornano
  | { type: 'tasks' }
  // fase 8 (§3bis L7): stato live — quale tool sta girando nel turno dell'agente
  // V5 (prova vera): app = nome umano del server MCP, args = i SOLI NOMI
  // delle azioni degli strumenti meta di Composio (mai i valori)
  | { type: 'activity'; agentId: string; activity: { tool: string; target: string; app?: string; args?: string } | null }
  // GC6.1 (fase guida-correzioni): il modello principale o i provider sono
  // cambiati (guida, Impostazioni, modello integrato pronto) — lo store del
  // renderer ricarica provider e models.main senza ricaricare la finestra
  | { type: 'models' }
  // OB1 (fase onboarding-b): la preparazione del computer del bot è andata
  // avanti (fase, byte, errore): la guida e le Impostazioni aggiornano la
  // lista d'avanzamento SENZA ricaricare (la lezione di GC6.1)
  | { type: 'box-setup'; setup: BoxSetupState }
  // fase 10: i messaggi o i membri di un gruppo sono cambiati (sidebar + vista gruppo)
  | { type: 'groups' }
  // fase 12: lo stato di un sottoagente di questo padre è cambiato (card + pannello)
  | { type: 'subagents'; parentId: string }
  // fase 19a (V3.4): lo stato dello SCHERMO di un bot è cambiato (browser
  // aperto/chiuso, controllo attivo, richiesta di presa di controllo in attesa)
  | { type: 'screen'; agentId: string; status: ScreenStatus }
  // CC2 (fase computer-card): lo stato del BOX — il computer del bot — è
  // CAMBIATO (ensure riuscito, stop esplicito, lettura del daemon). La card
  // «Computer» lo mostra; l'evento parte SOLO al cambio
  | { type: 'box'; runtime: BoxRuntime }
  // fase 19b (T4.1): una nuova riga di computer_actions o un cambio di stato
  // di shell_jobs — il feed «Attività» e la vista File del PROPRIETARIO
  // ricaricano (niente payload pesante: la UI legge quello che serve)
  | { type: 'computer-activity'; ownerId: string }
  // fase memoria-engramma (M5/M6): l'avanzamento dei lavori lunghi della
  // memoria — l'indicizzazione iniziale delle conversazioni (story-backfill)
  // e il download del modello (model-pull, in byte). Niente contenuti.
  | { type: 'memory'; phase: 'story-backfill' | 'model-pull'; done: number; total: number; finished?: boolean; error?: string }

/** Lo stato dello schermo di un bot per la UI (fase 19a, RPC screen:status). */
export interface ScreenStatus {
  /** il browser principale del bot (col desktop) è attivo? */
  browser: 'running' | 'stopped'
  /** l'utente ha in questo momento il controllo dello schermo del bot */
  control: boolean
  /** richiesta di presa di controllo in attesa (scade dopo 30 minuti) */
  takeoverPending: { reason: string } | null
  /**
   * Fase pagine (G3): lo schermo è in uso (vista/controllo aperti o richiesta
   * in attesa) — il timer di inattività del browser è sospeso.
   */
  held?: boolean
}

/**
 * CC2 (fase computer-card): lo stato del BOX, il computer Linux del bot dove
 * girano comandi, file e browser. Lo tiene il daemon (box-runtime.ts) e lo
 * manda alla UI con l'evento `box` (solo al cambio) e la RPC `box:runtime`.
 */
export interface BoxRuntime {
  /**
   * running: il box gira · stopped: c'è ma non gira · missing: non c'è più ·
   * unknown: non ancora letto (o lettura caduta: non si indovina MAI).
   */
  state: 'running' | 'stopped' | 'missing' | 'unknown'
  /** quando è entrato in questo stato (ms dall'epoch). */
  since: number
}

// ---- fase 19b (T3/T4): i file e l'attività del computer del bot ----

/** Una voce dell'elenco della vista File. */
export interface FileEntry {
  name: string
  kind: 'dir' | 'file' | 'link'
  size: number
  /** mtime in ms dall'epoch */
  mtime: number
}

/** Il risultato di files:list (path relativi alla radice del box). */
export interface FilesListResult {
  path: string
  entries: FileEntry[]
  truncated: boolean
  /** col path vuoto: la home del bot del pannello (la UI apre lì) */
  home?: string
}

/** Il risultato di files:read: anteprima testo, immagine, binario o troppo grande. */
export type FilesReadResult =
  | { kind: 'text'; content: string }
  | { kind: 'image'; mime: string; base64: string }
  | { kind: 'binary'; size: number }
  | { kind: 'too-large'; size: number }

/** Il risultato di files:import (exists: la UI chiede «Sostituire?»). */
export type FilesImportResult =
  | { ok: true; name: string; bytes: number }
  | { ok: false; reason: 'exists'; name: string }

/** Una voce del feed «Attività» (fase 19b, T4.2). */
export interface ActivityItem {
  id: string
  source: 'shell' | 'action'
  agentId: string
  agentName: string
  actor: 'bot' | 'user'
  kind: 'shell' | 'write_file' | 'copy_in' | 'copy_out' | 'upload' | 'download'
  /** il comando o il path, troncato a 500 caratteri */
  text: string
  status: 'running' | 'done' | 'killed' | 'lost' | 'expired' | 'ok' | 'error'
  exitCode: number | null
  bytes: number | null
  startedAt: number
  finishedAt: number | null
}

/**
 * Fase pagine (G2/G6): la pagina della libreria che l'utente sta leggendo
 * quando manda un messaggio. Sta nel meta dell'entry utente (mai nel testo):
 * la storia del modello la traduce nella riga di contesto.
 * Ritocchi (P1): questo è il meta RISOLTO DAL DAEMON (titolo di libreria
 * ripulito); il renderer non lo costruisce più — manda solo ReadingPageRef.
 */
export interface ReadingPageMeta {
  id: string
  title: string
  version: number
}

/**
 * Fase pagine · ritocchi (P1): quello che manda il renderer per la pagina
 * aperta — SOLO l'identità. Il titolo non è testo fidato (lo scrive il bot):
 * lo risolve il daemon dalla voce della libreria, insieme alla versione.
 */
export interface ReadingPageRef {
  id: string
  version: number
}

/** Una riga di «Spazio su disco» (BX3): la dimensione e se l'azione è distruttiva. */
export interface DiskSpaceRow {
  id: 'box-image' | 'box-files' | 'reclaimable' | 'model' | 'memory-model'
  bytes: number | null
  destructive: boolean
}

/** Lo stato del motore del box (BX4), per la riga «Computer dei bot». */
export interface EngineStatusInfo {
  setting: 'auto' | 'apple-container' | 'docker'
  chosen: string | null
  appleState: 'unsupported' | 'not-installed' | 'stopped' | 'kernel-missing' | 'ready'
  dockerRunning: boolean
}

// ---- La preparazione del computer del bot (OB1, fase onboarding-b) ----

/** Le fasi della preparazione: una macchina a stati riprendibile. */
export type BoxSetupPhase =
  | 'idle'
  | 'checking-space'
  | 'downloading'
  | 'verifying'
  | 'awaiting-installer'
  | 'starting-service'
  | 'installing-kernel'
  | 'building-image'
  | 'ready'
  | 'error'
  | 'cancelled'

/** L'errore della preparazione: la fase di colpa, il codice, il messaggio in parole. */
export interface BoxSetupError {
  phase: BoxSetupPhase
  code: string
  message: string
}

/**
 * Lo stato della preparazione, persistito nel setting `box.setup` e portato
 * alla UI dall'evento `box-setup` (RPC box:setup-state).
 */
export interface BoxSetupState {
  phase: BoxSetupPhase
  /** i byte scaricati e il totale (fase downloading) */
  bytes: number | null
  total: number | null
  /**
   * OBD3 (fase onboarding-b-dettagli): il progresso del build dell'immagine,
   * STRUTTURATO (parseBuildProgress): attività e numeri, mai testo di comandi.
   */
  buildPhase: BuildProgress | null
  /** l'errore in parole (fase error) */
  error: BoxSetupError | null
  startedAt: number | null
  /** la stima di quanto spazio serve (per «circa N GB» calcolato, mai inventato) */
  neededBytes: number
  /**
   * OBD2 (fase onboarding-b-dettagli): le righe SALTATE (non fatte: non
   * servivano — lo strumento c'era già). Uno stato persistito vecchio senza
   * il campo si legge come [].
   */
  skipped: BoxSetupRowId[]
  /** OBD3: quando è cominciata la fase CORRENTE (per «da N min», scritto a ogni cambio di fase) */
  phaseStartedAt: number | null
}

/** La risposta di box:disk-space (BX3): righe, byte liberi e margine. */
export interface DiskSpaceInfo {
  engine: string
  rows: DiskSpaceRow[]
  freeBytes: number | null
  marginBytes: number
}

export interface SandbotApi {
  // agenti e transcript
  listAgents(): Promise<Agent[]>
  createAgent(name: string, description?: string): Promise<Agent>
  updateAgent(id: string, patch: Partial<Pick<Agent, 'name' | 'description' | 'providerId' | 'model' | 'avatar' | 'thinking' | 'section'>>): Promise<void>
  deleteAgent(id: string): Promise<void>
  /** K2 (fase team-bot): archivia il bot (turni fermi, routine in pausa, nessun dato perso) */
  archiveAgent(id: string): Promise<void>
  /** K2 (fase team-bot): riporta il bot archiviato nella barra (le routine restano in pausa) */
  unarchiveAgent(id: string): Promise<void>
  /** K2 (fase team-bot): ripristina un bot eliminato entro i 30 giorni */
  restoreAgent(id: string): Promise<void>
  /** fase 7: imposta il bot principale (mainAgentId, unico) */
  setMainAgent(id: string): Promise<void>
  /** fase 7: catalogo dei template di bot */
  listTemplates(): Promise<TemplateInfo[]>
  /** fase 7: crea un bot da template e avvia il kickstart (job TEMPLATE_IMPORT) */
  createAgentFromTemplate(templateId: string): Promise<Agent>
  getEntries(agentId: string, afterId?: number): Promise<TranscriptEntry[]>
  /**
   * Fase pagine (G2/G6): readingPage = la pagina che l'utente sta leggendo
   * mentre scrive (finisce nel meta del messaggio: al modello UNA riga di
   * contesto, in chat non si vede mai). Ritocchi (P1): solo l'identità —
   * titolo e versione li risolve il daemon sulla libreria.
   */
  sendMessage(agentId: string, text: string, images?: string[], readingPage?: ReadingPageRef): Promise<void>
  interrupt(agentId: string): Promise<void>
  // risposta a un widget ask_user (click su un'opzione o testo libero se allowCustom)
  widgetRespond(agentId: string, entryId: number, value: string | string[]): Promise<void>
  // azioni sulla bozza: Invia (esegue via.tool passando dal gate), Scarta, Modifica (persiste il body)
  draftSend(agentId: string, entryId: number, body?: string): Promise<void>
  draftDiscard(agentId: string, entryId: number): Promise<void>
  draftUpdate(agentId: string, entryId: number, body: string): Promise<void>
  // approvazioni
  /** fase 8: mode 'once' (una volta), 'always' (standing grant), 'turn' (fino a fine turno, in memoria) */
  /** mode: 'link' = la card di permesso di una cartella (CM5): la cartella la collega la card con l'RPC di CM1, qui si ricorda il modo */
  resolveApproval(agentId: string, approvalId: string, decision: 'allow' | 'deny', mode: 'once' | 'always' | 'turn' | 'minutes10' | 'mission' | 'site' | 'server-reads' | 'link', via?: 'chat' | 'center' | 'notification'): Promise<void>
  /** A2 (fase approvazioni-chiare): il registro — decisioni e chiamate passate da sole */
  approvalsLog(limit?: number): Promise<ApprovalLogRow[]>
  /** D2 (fase deleghe): lo stato dei job delle deleghe accodate (riga di stato in chat) */
  delegationsStatus(jobIds: number[]): Promise<Record<string, 'queued' | 'delivered' | 'gone'>>
  /** D2: l'Annulla della riga «in coda» */
  delegationsCancel(jobId: number): Promise<{ ok: boolean }>
  /** B2 (fase b20-bug): «Riprova» dell'avviso di risposta vuota (entryId = l'avviso): riaccoda lo stesso turno. */
  turnRetry(agentId: string, entryId: number): Promise<TurnRetryResult>
  // provider e modelli
  /** fase 16c (C1): MAI la chiave — apiKey sempre '', hasKey e keyHint al posto */
  listProviders(): Promise<ProviderPublic[]>
  /** fase 16c (C1): apiKey vuota conserva la chiave, nuova la sostituisce, clearKey la toglie */
  saveProvider(p: ProviderSaveInput): Promise<void>
  deleteProvider(id: string): Promise<void>
  discoverProviders(): Promise<ProviderPublic[]>
  testProvider(id: string): Promise<{ ok: boolean; error?: string; models?: ModelInfo[] }>
  /**
   * Fase 16c (C3.4): prova una configurazione NON salvata (stessa logica di
   * providers:test). La chiave viaggia SOLO in questa direzione: il daemon non
   * la salva, non la scrive nei log e non la rimanda indietro.
   * Correzioni (R2.3): `providerId` = prova di un provider GIÀ salvato senza
   * ridigitare la chiave — usa quella in memoria nel daemon (mai in risposta).
   */
  probeProvider(config: { kind: ProviderKind; baseUrl: string; apiKey?: string; providerId?: string }): Promise<ProviderProbeResult>
  listModels(providerId: string): Promise<ModelInfo[]>
  /**
   * Fase locale (L3/L4): il modello integrato — stato della scheda, download
   * (dopo il consenso esplicito della UI), annullamento e rimozione.
   * LC2: install può rifiutare (idoneità ricontrollata LATO DEMONE) e c'è
   * «Ricomincia»: cancella il .part e riparte da zero.
   */
  localModelStatus(): Promise<LocalModelStatusRpc>
  localModelInstall(): Promise<{ started: boolean; error?: string }>
  localModelCancel(): Promise<{ cancelled: boolean }>
  localModelRestart(): Promise<{ started: boolean; error?: string }>
  localModelRemove(): Promise<{ freedGb: number }>
  /**
   * OBV4 (fase onboarding-b-dal-vivo): la «Continua» del pannello Integrato
   * della guida col modello pronto — models.main si scrive se manca (id dal
   * catalogo) e il passo si chiude; torna il models.main di adesso.
   */
  localModelEnsureMain(): Promise<MainModel | null>
  /**
   * Fase 18b (K3): le capacità di UN modello, SENZA l'elenco completo e senza
   * prezzo personalizzato. Nessuna rete per i provider di catalogo; per
   * ollama al massimo UNA /api/show (1500 ms) se la cache è vuota.
   */
  modelCapabilities(providerId: string, model: string): Promise<ModelCapabilities>
  /**
   * Fase 18b (H6): uso e costi aggregati in una finestra [fromMs, toMs]
   * facoltativa, per modello (default), bot o origine.
   */
  usageSummary(fromMs?: number, toMs?: number, groupBy?: 'model' | 'agent' | 'source'): Promise<ModelUsageRow[]>
  /** fase 11: chiave per la ricerca web del provider Ollama — SOLO nel vault sigillato */
  setWebSearchKey(providerId: string, key: string | null): Promise<void>
  webSearchKeySet(providerId: string): Promise<boolean>
  /** fase 15: stato di sola lettura dei provider di ricerca (S5) */
  webSearchStatus(): Promise<WebSearchStatusRpc>
  // permessi
  getPermissions(): Promise<PermissionsConfig>
  setPermissions(cfg: PermissionsConfig): Promise<void>
  /** M4 (fase 0.3.1001): le standing grant salvate («Consenti sempre» delle card) */
  grantsList(): Promise<Array<{ id: number; tool: string; target: string; createdAt: number; scope?: 'readOnly' | null; expiresAt?: number | null; agentId?: string | null }>>
  /** M4: revoca una standing grant da Impostazioni → Approvazioni */
  grantRevoke(id: number): Promise<{ ok: boolean }>
  /** M4: «Consenti sempre le letture di <server>» (grant mcp__<server>__* scope readOnly) */
  grantServerReads(slug: string): Promise<{ ok: boolean }>
  // impostazioni generiche (fase 6: fuso orario, finestre di consegna, assenza, notifiche)
  settingsGet<T>(key: string, fallback: T): Promise<T>
  settingsSet(key: string, value: unknown): Promise<void>
  // OA1 (fase onboarding-a): lo stato del primo avvio — la finestra resta in
  // caricamento finché il daemon non ha risposto (niente chat vuota, niente
  // «Bot» che compare da sola prima che l'onboarding l'abbia deciso)
  onboardingState(): Promise<OnboardingStatus>
  /** OA2: chiude il passo CORRENTE della guida (esito done o skipped) */
  onboardingAdvance(step: OnboardingStepId, outcome: 'done' | 'skipped'): Promise<OnboardingStatus | false>
  /** OA2: riapre la guida su un passo saltato, o la rifà da capo ('restart') */
  onboardingReopen(target: OnboardingStepId | 'restart'): Promise<OnboardingStatus | false>
  /** OA4: chiude la card del focus senza scegliere */
  onboardingFocusDismiss(entryId: number): Promise<{ ok: boolean }>
  // quick-ask (domanda effimera)
  quickAsk(agentId: string, question: string): Promise<string>
  // allegati
  pickImage(): Promise<string | null>
  /** fase cartelle-mac (CM1): la finestra di sistema «solo cartelle» (null = annullato) */
  pickFolder(): Promise<string | null>
  // fase cartelle-mac (CM1): le cartelle del Mac collegate al bot (il percorso lo sceglie l'utente: pickFolder o il trascinamento)
  listAgentFolders(agentId: string): Promise<AgentFolderInfo[]>
  addAgentFolder(agentId: string, path: string): Promise<AgentFolderInfo>
  removeAgentFolder(agentId: string, path: string): Promise<{ ok: true }>
  setAgentFolderMode(agentId: string, path: string, mode: AgentFolderMode): Promise<AgentFolderInfo>
  // routine
  listRoutines(agentId?: string): Promise<RoutineInfo[]>
  createRoutine(agentId: string, title: string, prompt: string, schedule: string, model?: RoutineModelPatch): Promise<RoutineInfo>
  /** fase 6: creazione con trigger esteso (schedule every, email, calendar_event, webhook, connector_poll) */
  createRoutineTrigger(agentId: string, title: string, prompt: string, trigger: RoutineTrigger, timezone?: string, model?: RoutineModelPatch): Promise<RoutineInfo>
  /** fase 6: aggiorna trigger/ora/prompt (il trigger sostituisce la schedule); fase 18b (H7): anche il modello proprio */
  updateRoutineTrigger(id: number, patch: { title?: string; prompt?: string; enabled?: number; paused_for_away?: number; trigger?: RoutineTrigger | null; timezone?: string } & RoutineModelPatch): Promise<void>
  updateRoutine(id: number, patch: Partial<Pick<RoutineInfo, 'enabled' | 'schedule' | 'title' | 'prompt'>>): Promise<void>
  deleteRoutine(id: number): Promise<void>
  suggestRoutines(agentId: string): Promise<RoutineSuggestion[]>
  // fase 6: presenza (§3ter T2) — 'active' al massimo uno ogni 30s
  presenceSignal(kind: 'active' | 'typing'): Promise<void>
  presenceViewing(agentId: string | null): Promise<void>
  /** A4 (fase centro-autorizzazioni): il fuoco della finestra (focus/blur) */
  presenceWindowFocus(focused: boolean): Promise<void>
  // fase 6: consegna dell'outbox quando l'utente apre la chat dell'agente
  outboxOpened(agentId: string): Promise<void>
  // fase 8 (§3bis L7): task thread — elenco (tutti gli agenti se undefined) e interruzione
  listTasks(agentId?: string): Promise<TaskInfo[]>
  cancelTask(taskId: number): Promise<void>
  // fase 8 (§3bis L5): decisione dell'utente sulla regola proposta dall'agente
  autoreviewRuleDecision(agentId: string, entryId: number, action: 'add' | 'dismiss'): Promise<void>
  // fase 10: gruppi (sidebar "Gruppi", vista gruppo, scrittura come utente)
  listGroups(): Promise<GroupInfo[]>
  groupMessages(groupId: number): Promise<GroupMessageInfo[]>
  groupSendUser(groupId: number, text: string): Promise<void>
  /**
   * Fase 16b (S1.3): squadre create e modificate dalla UI. La creazione è
   * dell'UTENTE (created_by 'user', niente card di approvazione); le regole
   * del coordinatore sono quelle di S1.1.
   */
  groupCreate(name: string, memberIds: string[], coordinatorId: string, description?: string): Promise<GroupInfo>
  /** Fase 16b (S1.3): nome, descrizione, membri e coordinatore (regole di S1.1). */
  groupUpdate(groupId: number, patch: {
    name?: string
    description?: string
    addMemberIds?: string[]
    removeMemberIds?: string[]
    coordinatorId?: string
    /** Q1 (fase squadra): l'autonomia della squadra */
    autonomy?: GroupAutonomy
  }): Promise<GroupInfo>
  /**
   * K2 (fase team-bot): eliminazione MORBIA del team (recuperabile 30
   * giorni). Con alsoDeleteMembers true segna anche — e solo — i bot
   * CREATI per quel team (createdBy di un membro); gli altri restano.
   */
  groupDelete(groupId: number, alsoDeleteMembers?: boolean): Promise<void>
  /** K2 (fase team-bot): archivia il team (non sveglia i membri, non riceve deleghe) */
  groupArchive(groupId: number): Promise<void>
  /** K2 (fase team-bot): riporta il team archiviato nella barra */
  groupUnarchive(groupId: number): Promise<void>
  /** K2 (fase team-bot): ripristina un team eliminato entro i 30 giorni */
  groupRestore(groupId: number): Promise<void>
  /**
   * Q2 (fase squadra): le approvazioni in attesa di tutti i membri della
   * squadra e dei loro sottoagenti (la coda «Da approvare»).
   */
  /**
   * Q4 (fase squadra): le card di approvazione nate nei turni della squadra
   * (pending e decise), da fondere nella timeline.
   */
  /**
   * Q5 (fase squadra): la vista del team del pannello destro — lo stato di
   * ogni membro (lavora/aspetta te/fermo/finito/coordina), i contatori dei
   * turni della squadra, il ruolo e «Prodotto dalla squadra».
   */
  groupOverview(groupId: number): Promise<{
    members: Array<{
      agentId: string
      name: string
      state: 'lavora' | 'aspetta-te' | 'fermo' | 'finito' | 'coordina'
      role: string
      coordinator: boolean
      pagesRead: number
      filesWritten: number
      subagents: number
    }>
    produced: Array<{ kind: 'document' | 'file'; id?: string; title: string; path?: string; authorName: string; when: number }>
  }>
  groupApprovalCards(groupId: number): Promise<Array<{
    id: number
    agentId: string
    agentName: string
    approvalId: string
    tool: string
    phrase: string
    status: string
    pending: boolean
    fixed: boolean
    when: number
  }>>
  groupPendingApprovals(groupId: number): Promise<{
    pending: SquadPendingApprovalInfo[]
    /** Q2: «Fatto da soli, senza chiederti» (file, comandi, pagine, messaggi) */
    activity: Array<{ id: 'files' | 'commands' | 'pages' | 'bot-messages'; count: number; who: string[] }>
    /** Q2: «Lasciato passare dal revisore», con la concessione revocabile */
    reviewerPassed: Array<{ agentId: string; agentName: string; tool: string; reason: string | null; when: number; grantId: number | null }>
  }>
  /** A1 (fase centro-autorizzazioni): tutte le richieste pendenti, per il centro */
  approvalsPendingAll(): Promise<ApprovalsCenterRow[]>
  /** A3 (fase approvazioni-chiare): il numero sull'icona del Dock (0 lo toglie) */
  setDockBadge(count: number): Promise<void>
  // fase 12: sottoagenti del padre (card + pannello) e bottone Ferma
  listSubagents(parentId: string): Promise<SubagentInfo[]>
  stopSubagent(id: string): Promise<void>
  /**
   * Fase 19a (V3): lo schermo del bot. screen:open avvia il browser (lazy) e
   * torna l'URL WebSocket con una capability MONOUSO (scade in 30 s); con
   * mode 'control' su bot occupato risponde rpcScreenBotBusy. screen:release
   * chiude il controllo (e riapre il turno se c'era una richiesta in attesa).
   * SV1 (fase schermo-vivo): con `{ peek: true }` (solo view) l'apertura non
   * avvia MAI il browser — spento torna null, accesa torna l'url di oggi con
   * una connessione che NON sospende il timer di inattività.
   */
  screenOpen(agentId: string, mode: 'view' | 'control', opts?: { peek?: boolean; noLaunch?: boolean }): Promise<{ url: string } | null>
  screenRelease(agentId: string, note?: string): Promise<{ ok: boolean }>
  screenStatus(agentId: string): Promise<ScreenStatus>
  /**
   * SV4 (fase schermo-vivo): la finestra PiP. pipOpen stacca lo schermo di un
   * bot (una sola PiP per volta, l'altra si sostituisce); pipClose la chiude;
   * pipFocusMain porta in primo piano Homun sulla scheda Computer del bot.
   */
  pipOpen(agentId: string): Promise<{ ok: boolean }>
  pipClose(): Promise<{ ok: boolean }>
  pipFocusMain(agentId: string): Promise<{ ok: boolean }>
  /** SV6: lo stato della PiP letto dal main (alwaysOnTop incluso) */
  pipState(): Promise<{ open: boolean; agentId: string | null; alwaysOnTop: boolean; mainVisible: boolean }>
  /**
   * Fase 19b (T2): il terminale del bot (solo docker). terminal:open torna
   * l'URL WebSocket con una capability MONOUSO (30 s) per /term/<cap>; il
   * client incapsula l'input nei frame di shared/terminal-frames.
   */
  terminalOpen(agentId: string): Promise<{ url: string }>
  /** fase 19b (T3): l'elenco di una cartella del box (path relativo alla radice) */
  filesList(agentId: string, path: string): Promise<FilesListResult>
  /** fase 19b (T3): l'anteprima di un file (testo, immagine, binario, troppo grande) */
  filesRead(agentId: string, path: string): Promise<FilesReadResult>
  /**
   * Fase 19b (T3.2): il download sul Mac — il MAIN apre la finestra «Salva» e
   * poi chiama files:export del daemon col macPath scelto dall'utente. Il
   * renderer non vede né sceglie mai il path del Mac. null = annullato.
   */
  filesDownload(agentId: string, path: string): Promise<{ ok: boolean; name?: string; bytes?: number } | null>
  /**
   * Fase 19b (T3.2): l'upload dal Mac — il MAIN apre la finestra «Apri»
   * (anche più file) e chiama files:import per ciascuno; il «Sostituire?» di
   * un file che esiste già lo chiede il MAIN col dialog nativo.
   */
  filesUpload(agentId: string, dirPath: string): Promise<Array<{ name: string; ok: boolean; skipped?: boolean; bytes?: number }>>
  /**
   * Fase 19b (T3.2, correzioni U1): il file TRASCINATO dal Finder sul
   * pannello — si passa l'oggetto File del drop e il path del Mac lo calcola
   * SOLO il preload con webUtils.getPathForFile: la pagina non può passare
   * una stringa (un File costruito col codice dà '' e viene rifiutato) e il
   * path non torna mai al renderer; exists lo gestisce la UI con
   * «Sostituire?».
   */
  filesImportDropped(agentId: string, dirPath: string, file: File, overwrite?: boolean): Promise<FilesImportResult>
  /** fase 19b (T4): le ultime voci del feed Attività della famiglia del bot */
  activityList(agentId: string, limit?: number): Promise<{ owner: string; items: ActivityItem[] }>
  /** fase 19b (T4): la coda dell'output di UNA voce (shell) o l'errore (azione) */
  activityOutput(agentId: string, id: string): Promise<{ text: string }>
  /** fase 16c (C5): i dati del feed globale Attività (task, routine, attese) */
  activityGlobal(limit?: number): Promise<GlobalActivityData>
  /** fase 16c (C4): ricerca di sola lettura nel registro MCP (finestra Collega app) */
  connectorsSearchRegistry(query: string): Promise<AppsRegistryResult[]>
  // memoria (fase 4): sezione nella vista dell'agente, modifica ed eliminazione
  // fase memoria-engramma (M6): la sezione Memoria sul motore Engramma
  memoryOverview(agentId: string): Promise<MemoryOverview>
  memoryList(agentId: string, opts: { owner: 'bot' | 'user'; tier?: 'core' | 'log'; status?: 'active' | 'quarantined' | 'deleted'; limit?: number; offset?: number }): Promise<{ notes: MemoryNoteInfo[]; more: boolean }>
  memorySearch(agentId: string, query: string, opts?: { explain?: boolean }): Promise<MemorySearchHitInfo[]>
  memoryNote(agentId: string, id: string): Promise<MemoryNoteDetail>
  memorySave(agentId: string, input: { id?: string; body: string; tier: 'core' | 'log'; scope?: 'agent' | 'user' }): Promise<MemoryNoteInfo>
  memoryConfirm(agentId: string, id: string): Promise<void>
  memoryDiscard(agentId: string, id: string): Promise<void>
  memoryDelete(agentId: string, id: string): Promise<void>
  memoryRestore(agentId: string, id: string): Promise<void>
  memoryPurge(agentId: string, id: string): Promise<MemoryPurgeResult>
  memoryModelPull(): Promise<{ started: boolean }>
  // skill (fase 4): elenco con visualizzazione ed eliminazione
  /** fase skill: il SALVATAGGIO dalla finestra — validazione S1, versioni, rename */
  skillsSave(rec: {
    folder?: string
    name: string
    description: string
    body: string
    frontmatter?: Record<string, unknown>
    enabledFor?: string[]
  }): Promise<{ ok: true; name: string } | { ok: false; issues: Array<{ english: string; uiId: string; values?: Record<string, string | number> }> }>
  skillsLibrary(): Promise<{ library: SkillLibraryItem[]; plugins: PluginSkillGroup[] }>
  /** K2: l'elenco `/` del compositore (come invocableSkillsOf, senza i corpi) */
  skillsInvocable(agentId: string): Promise<Array<{ name: string; description: string; imported: boolean }>>
  skillsGet(name: string): Promise<string>
  skillsDelete(name: string): Promise<void>
  skillsSetEnabledFor(name: string, agentIds: string[]): Promise<void>
  /** V5 (fase stato-vivo): l'interruttore Attivo della voce (spenta = nel prompt di nessun bot) */
  skillsSetEnabled(name: string, enabled: boolean): Promise<void>
  skillsReadFile(folder: string, file: string): Promise<string | null>
  skillsVersions(name: string): Promise<SkillVersion[]>
  skillsRestoreVersion(name: string, file: string): Promise<void>
  skillsExport(name: string): Promise<{ ok: boolean; path: string }>
  skillsShowInFinder(name: string): Promise<boolean>
  skillsGithubPreview(url: string): Promise<{ id: string; preview: SkillGithubPreview }>
  skillsGithubAdd(id: string, choices: Array<{ path: string; name?: string }>, enabledFor: string[]): Promise<Array<{ name?: string; path: string; error?: { english: string; uiId: string; values?: Record<string, string | number> } }>>
  skillsGithubUpdatePreview(name: string): Promise<{ id: string; diff: SkillGithubUpdatePreview }>
  skillsGithubUpdateApply(id: string, name: string): Promise<boolean>
  // fase skill · catalogo (K2/K3): il catalogo curato che vive NEL REPO
  // (nessuna rete per l'elenco) e l'aggiunta dalla finestra, col commit
  // fissato della voce come ref
  skillsCatalog(): Promise<SkillCatalogEntry[]>
  skillsCatalogPreview(id: string): Promise<{ previewId: string; preview: SkillCatalogPreview }>
  skillsCatalogInstall(previewId: string, enabledFor: string[]): Promise<{ ok: true; name: string }>
  // MCP
  mcpList(): Promise<McpServerInfo[]>
  mcpSave(s: McpServerInfo, secret?: McpServerSecret): Promise<McpServerInfo[]>
  /**
   * E2 (fase mcp-env): «Importa da Cursor, Claude o ZCode» — la scansione
   * (nome, tipo, nomi delle variabili e QUALI sono segreti: mai valori) e la
   * conferma, che crea i server scelti. I file si leggono SOLO al clic.
   * U2 (fase mcp-ui): la riga porta anche il COMANDO (stdio) o l'URL (http)
   * e la VIA del file d'origine, per l'elenco raggruppato e curato.
   * U7 (fase mcp-ui): le app sono OTTO (Cursor, Claude Desktop, ZCode, Claude
   * Code, Codex, Windsurf, Gemini CLI, VS Code) e le voci col FORMATO non
   * capito tornano SALTATE col motivo (mai valori segreti).
   */
  mcpImportScan(): Promise<{
    rows: Array<{ source: string; name: string; transport: 'stdio' | 'http'; envNames: string[]; secretNames: string[]; commandLine?: string; url?: string; sourcePath: string }>
    skipped: Array<{ source: string; name: string; reason: 'env-in-command' | 'env-in-url' | 'header-var' | 'format' }>
  }>
  mcpImportApply(picks: Array<{ source: string; name: string }>): Promise<Array<{ name: string; outcome: 'created' | 'duplicate' | 'missing' }>>
  mcpDelete(id: string): Promise<void>
  mcpTest(id: string): Promise<{ ok: boolean; error?: string; tools?: string[] }>
  /**
   * PP2 (fase plugin-pulita): sostituisce il segreto di un server DOVE VIVE il
   * server (mcp:replace-secret): solo il segreto cifrato, il resto della
   * config non si tocca. Poi il test di connessione parte da solo: `test` è
   * il suo esito (null se non parte: server spento, o ancora senza valori).
   */
  mcpReplaceSecret(id: string, secret: McpServerSecret): Promise<{ ok: boolean; test: { ok: boolean; tools?: string[]; error?: string } | null }>
  /**
   * PP2 (fase plugin-pulita): i NOMI dei segreti salvati di ogni server che
   * ne ha almeno uno (mai i valori): dove c'è un token, come si chiamano le
   * intestazioni e le variabili segrete.
   */
  mcpSecretNames(): Promise<Array<{ id: string; bearer: boolean; headers: string[]; env: string[] }>>
  /** PL2 (fase plugin): gli strumenti di un server MCP per la scheda Autorizzazioni */
  mcpTools(id: string): Promise<Array<{ name: string; description: string; annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean; openWorldHint?: boolean } }>>
  /** PL3 (fase plugin): l'uso degli strumenti per la tabella «Collegati» (indice, non transcript) */
  pluginsUsage(): Promise<Array<{ tool: string; last: number; week: number }>>
  /** PL6 (fase plugin): «Importa skill» — la scansione delle altre app (solo al clic) */
  skillsImportScan(extraDirs?: Array<{ source: string; dir: string }>): Promise<{ rows: SkillImportRowRpc[] }>
  skillsImportPickFolder(): Promise<string | null>
  skillsImportApply(payload: { picks: Array<{ sources: string[]; name: string }>; mode: 'copy' | 'link'; extraDirs?: Array<{ source: string; dir: string }> }): Promise<Array<{ name: string; outcome: 'created' | 'linked' | 'duplicate' | 'invalid' | 'missing' }>>
  // fase 5: connettori del catalogo ("Connetti app")
  connectorsList(): Promise<ConnectorInfo[]>
  connectorsConnect(id: string): Promise<{ started: boolean; status: string; message?: string; conflict?: 'composio-key' }>
  connectorsDisconnect(id: string): Promise<void>
  connectorsSetTools(id: string, disabledTools: string[]): Promise<void>
  connectorsSetInstructions(id: string, instructions: string): Promise<void>
  connectorsSaveStaticClient(id: string, clientId: string, clientSecret: string): Promise<void>
  // fase 13: registro, plugin, marketplace, gateway (installazione SOLO dal click)
  connectorsInstalled(): Promise<{ servers: McpServerInfo[]; plugins: unknown[] }>
  /** K3 (fase conversione-chat): `code` è il codice del motivo (installErrorCodeOf) quando l'installazione non riesce: la card lo traduce, l'errore va nei dettagli tecnici */
  connectorsResolveMcpServer(agentId: string, entryId: number, decision: 'add' | 'no'): Promise<{ ok: boolean; installed?: boolean; message?: string; error?: string; code?: string }>
  connectorsSaveServerValues(serverId: string, kind: SecretKind, values: Record<string, string>): Promise<{ ok: boolean }>
  /** fase app (A5): kind 'composio' = toolkit Composio (per-bot, come i server) */
  connectorsSetEnabledFor(kind: 'server' | 'plugin' | 'composio', id: string, agentIds: string[]): Promise<{ ok: boolean }>
  connectorsUninstallServer(id: string): Promise<{ ok: boolean }>
  /** fase 13 (correzione L1): rifà l'OAuth di un server del registro/plugin la cui sessione è scaduta */
  connectorsReconnectServer(id: string): Promise<{ ok: boolean; message?: string; error?: string }>
  /** fase mcp-setup (M3): lo spec del modulo di configurazione di un server (variabili, accesso, token salvato) */
  connectorsServerSetup(id: string): Promise<McpServerSetupSpec | null>
  /** fase mcp-setup (M3): il clic su «Accedi con <Nome>»/«Collega» del modulo (i segreti NON tornano mai) */
  connectorsServerConnect(id: string, input: { vars?: Record<string, string>; token?: string }): Promise<McpServerConnectResult>
  connectorsAddGateway(input: { name: string; url: string; auth: 'oauth' | 'bearer' | 'headers'; preset?: string; headerName?: string; token?: string; headers?: Record<string, string> }): Promise<McpServerInfo>
  connectorsGatewayPresets(): Promise<{ presets: Array<{ id: string; name: string; auth: string; headerName?: string; help: string }>; warning: string }>
  connectorsSetClientMetadataUrl(url: string): Promise<{ ok: boolean }>
  pluginsResolve(agentId: string, entryId: number, decision: 'install' | 'no'): Promise<{ ok: boolean; installed?: boolean; message?: string; error?: string; code?: string }>
  /** V6 (fase stato-vivo): il click su Attiva/Non ora della scheda offer_enable_plugin */
  pluginsEnableCard(agentId: string, entryId: number, decision: 'enable' | 'not-now'): Promise<{ ok: true; status: 'activated' | 'failed' | 'declined'; toolsCount?: number }>
  pluginsUninstall(name: string, marketplace: string): Promise<{ ok: boolean }>
  // fase app (A2): attivazione di Composio con la chiave dell'utente
  composioStatus(): Promise<ComposioStatusInfo>
  composioSetKey(key: string): Promise<{ ok: boolean }>
  /** V5 (fase stato-vivo): l'interruttore Attivo del toolkit (l'account resta collegato) */
  composioSetConnectorEnabled(slug: string, enabled: boolean): Promise<{ ok: boolean }>
  composioTest(): Promise<{ ok: boolean; reason?: 'invalid-key' | 'unreachable' | 'consumer-key' | 'gateway-active'; error?: string }>
  composioDisable(): Promise<{ ok: boolean }>
  // fase app (A4): collega (browser o subito) e scollega un toolkit
  // (il catalogo per la UI è il file curato nel repo: fase catalogo app P7)
  composioConnect(slug: string): Promise<{ started: boolean; developerConfig?: boolean; error?: string }>
  composioDisconnect(slug: string): Promise<{ ok: boolean }>
  // fase Composio OAuth (C5): le app dentro il server Composio collegato col login
  composioGatewayStatus(): Promise<ComposioGatewayStatusInfo>
  composioGatewayRefresh(): Promise<ComposioGatewayStatusInfo>
  // V8 (prova vera): already = c'era GIÀ un account attivo, nessun add
  composioGatewayConnect(slug: string, name?: string, opts?: { another?: boolean; alias?: string }): Promise<{ ok: boolean; already?: boolean; error?: string; accountCount?: number }>
  composioGatewayRemove(slug: string): Promise<{ ok: boolean; error?: string }>
  composioGatewayRenameAccount(slug: string, accountId: string, alias?: string): Promise<{ ok: boolean; error?: string }>
  composioGatewayRemoveAccount(slug: string, accountId: string): Promise<{ ok: boolean; error?: string }>
  composioGatewayCancel(): Promise<{ ok: boolean }>
  /** il clic su «Collega» della card in chat: apre il link e aspetta il login */
  composioGatewayCardConnect(key: string): Promise<{ ok: boolean; error?: string }>
  /**
   * fase catalogo app (P4): «Connetti» in un passo. La riga decide la strada:
   * diretta, login di Composio (phase 'login', poi il daemon prosegue da solo
   * con l'app scelta) o collegamento dell'app (phase 'app'). Con la chiave di
   * progetto attiva risponde conflict (le due strade non stanno insieme).
   */
  appsConnect(appId: string): Promise<AppsConnectResult>
  /** Annulla sempre disponibile durante l'attesa del «Connetti» in un passo */
  appsCancelConnect(appId: string): Promise<{ ok: boolean }>
  marketplaceList(): Promise<Array<{ name: string; source: string; kind: 'github' | 'git'; official: boolean }>>
  marketplaceAdd(source: string): Promise<{ name: string; source: string }>
  marketplaceRemove(source: string): Promise<{ ok: boolean }>
  // vault
  vaultList(): Promise<string[]>
  vaultStore(name: string, value: string): Promise<void>
  vaultDelete(name: string): Promise<void>
  // fase 14 (punto 7b): vault esteso — login, contatti, concessioni
  vaultItems(): Promise<VaultItemInfoUi[]>
  vaultSaveLogin(input: { id?: string; label: string; origins: string[]; username: string; password: string; totp?: string }): Promise<{ id: string }>
  vaultSaveContact(input: { id?: string; name: string; emails?: string[]; phones?: string[]; address?: string; notes?: string }): Promise<{ id: string }>
  vaultDeleteItem(kind: 'secret' | 'login' | 'contact', key: string): Promise<boolean>
  vaultGetContact(id: string): Promise<{ id: string; name: string; emails: string[]; phones: string[]; address?: string; notes?: string } | null>
  fillGrants(): Promise<FillGrantInfo[]>
  fillGrantRevoke(id: number): Promise<{ ok: boolean }>
  /** fase 14 (punto 7e): l'utente ha compilato il modulo sicuro */
  secureInputSubmit(agentId: string, approvalId: string, values: Record<string, string>): Promise<{ ok: boolean }>
  // fase 14 (punti 1-5): la libreria
  /**
   * B4 (fase b20-bug): il terzo argomento è il filtro «Archiviati» — senza
   * (o false) SOLO le voci in vista; `true` SOLO le archiviate; `'all'` tutte
   * (la pagina aperta cerca la sua voce anche tra le archiviate).
   */
  libraryList(query?: string, kind?: string, archived?: boolean | 'all'): Promise<LibraryItemInfo[]>
  libraryGet(id: string, version?: number): Promise<LibraryContentInfo>
  libraryDelete(id: string): Promise<{ ok: boolean }>
  libraryRename(id: string, title: string): Promise<{ ok: boolean }>
  libraryPin(id: string, pinned: boolean): Promise<{ ok: boolean }>
  /** B4 (fase b20-bug): archivia (`archived` true) o ripristina (false) una voce; non cancella niente */
  libraryArchive(id: string, archived: boolean): Promise<{ ok: boolean }>
  libraryExport(id: string, format: string): Promise<{ ok: boolean; path: string; output: string }>
  /** fase pagine (G2): il SVG di una spec Vega-Lite (difese di charts.ts, lato daemon) */
  renderChartSpec(spec: string): Promise<{ svg: string }>
  libraryRestoreVersion(id: string, version: number): Promise<{ ok: boolean; version: number }>
  libraryStats(): Promise<{ bytes: number; warn: boolean; warnBytes: number }>
  // daemon all'accesso — fase rilascio (A3): nell'app impacchettata è
  // SMAppService; requiresApproval dice che macOS aspetta il via dell'utente
  // in Impostazioni › Elementi login (il bottone le apre)
  getLaunchAtLogin(): Promise<{ enabled: boolean; requiresApproval: boolean; mechanism: 'agentService' | 'plist' }>
  setLaunchAtLogin(enabled: boolean): Promise<void>
  openLoginItemsSettings(): Promise<{ opened: boolean }>
  /** fase use-app (U4): apre Privacy → Accessibilità dalle Impostazioni di sistema */
  openAccessibilitySettings(): Promise<{ opened: boolean }>
  // fase rilascio (A7): stato di docker per la UI (installato? avviato?)
  boxDockerStatus(): Promise<{ installed: boolean; running: boolean; path: string; testPrefixInvalid: boolean }>
  boxDockerRetry(): Promise<{ installed: boolean; running: boolean; path: string; testPrefixInvalid: boolean }>
  // fase box-container (BX3): «Spazio su disco» nelle Impostazioni
  boxDiskSpace(): Promise<DiskSpaceInfo>
  boxImageRemove(): Promise<{ ok: boolean; error?: string }>
  boxBoxFilesRemove(): Promise<{ ok: boolean; error?: string }>
  /** U4: freedBytes = spazio libero del disco DOPO meno PRIMA (null se non misurabile). */
  boxSpacePrune(): Promise<{ ok: boolean; error?: string; freedBytes?: number | null }>
  /** CC2 (fase computer-card): lo stato del box (la RPC rilegge e risponde). */
  boxRuntime(): Promise<BoxRuntime>
  memoryModelRemove(): Promise<{ freedBytes: number }>
  // fase box-container (BX4): il motore del computer dei bot
  boxEngineStatus(): Promise<EngineStatusInfo>
  boxEngineSet(engine: string): Promise<EngineStatusInfo>
  boxEngineStart(): Promise<{ ok: boolean; error?: string }>
  boxEngineKernelInstall(): Promise<{ ok: boolean; error?: string }>
  // OB1 (fase onboarding-b): la preparazione del computer del bot
  boxSetupState(): Promise<BoxSetupState | null>
  /** OBD2: il piano — i passi che la preparazione farà (il consenso elenca solo quelli) */
  boxSetupPlan(): Promise<{ steps: BoxSetupRowId[] }>
  boxSetupStart(): Promise<BoxSetupState | null>
  /** MB3 (fase modalita-box): la scelta dell'utente — scrive sandbox.mode E sandbox.modeSet */
  boxModeSet(mode: 'box' | 'host'): Promise<{ mode: string; modeSet: boolean }>
  boxSetupCancel(): Promise<BoxSetupState | null>
  boxSetupRetry(): Promise<BoxSetupState | null>
  boxSetupOpenInstaller(): Promise<BoxSetupState | null>
  /** OB5: «Disinstalla lo strumento di Apple» (guardia sullo script, osascript col comando FISSO) */
  boxEngineUninstall(): Promise<{ ok: boolean; error?: string }>
  // fase rilascio (A8): l'aggiornamento (main process).
  // RP3 (fase rilascio di prova): lo stato porta il canale ('stable'|'beta')
  // e l'interruttore delle Impostazioni lo cambia (effetto immediato)
  updaterStatus(): Promise<{ current: string; canUpdate: boolean; channel: UpdateChannel; needsMove: boolean }>
  updaterCheck(): Promise<{ current: string; available: boolean; version: string | null; error?: string; needsMove?: boolean }>
  setUpdaterChannel(channel: UpdateChannel): Promise<unknown>
  /**
   * RV1 (fase beta.2): ripropone lo spostamento in Applicazioni (lo stesso
   * flusso dell'avvio: dialoghi nativi, daemon fermato prima di sostituire).
   * 'moved' = Electron ha già riavviato l'app dalla nuova posizione.
   */
  moveToApplications(): Promise<{ outcome: 'moved' | 'declined' | 'not-moved' | 'daemon-not-stopped' | 'still-running' }>
  // fase rilascio (A8): la riga del rinnovo da Homun 2 (una volta)
  legacyHomun2(): Promise<{ dir: string } | null>
  legacyHomun2Dismiss(): Promise<{ ok: boolean }>
  revealInFinder(dir: string): Promise<{ ok: boolean }>
  /**
   * W2 (fase avvio-finestra): lo stato del caricamento mentre il daemon si
   * avvia — restartingForUpdate true solo durante il riavvio per
   * aggiornamento («Aggiorno il motore alla versione nuova…»).
   */
  bootStatus(): Promise<{ connected: boolean; restartingForUpdate: boolean }>
  /** W2: il bottone «Riprova» — rifà la connessione (e avvia il daemon se non c'è). */
  bootRetry(): Promise<{ ok: boolean; restarted: boolean }>
  /**
   * P1 (fase primo-avvio): dice al main che React ha montato. `framed` true
   * quando è passato il primo frame dopo il mount; false quando la pagina era
   * nascosta (finestra coperta o mai mostrata) e il segnale è partito lo stesso.
   */
  firstPaint(framed: boolean): Promise<{ ok: true }>
  /** W3: SOLO sonde (SANDBOT_TEST_USER_DATA) — emette l'activate vero, come il clic sul Dock. */
  testEmitActivate(): Promise<{ ok: boolean }>
  /** U6 (fase mcp-ui): il ⌘Q di prova delle sonde (app.quit() VERA) */
  testEmitQuit(): Promise<{ ok: boolean }>
  // fase 17a: il renderer avvisa che la lingua dell'interfaccia è cambiata
  // (il main ricostruisce tray e notifiche nella lingua attiva)
  uiLanguageChanged(lang: 'it' | 'en'): Promise<void>
  // evento push
  onEvent(cb: (e: SandbotEvent) => void): () => void
}

export interface RoutineInfo {
  id: number
  agent_id: string
  title: string
  prompt: string
  schedule: string
  enabled: number
  last_run: number | null
  created_at: number
  /** fase 4: provenance 'agent' = creata dal bot via update_state (nasce in pausa); fase 7: 'template' = importata dal kickstart */
  provenance?: 'user' | 'agent' | 'template'
  description?: string
  timezone?: string
  /** fase 6: trigger esteso (null = schedule cron classica nella colonna schedule) */
  trigger?: RoutineTrigger | null
  /** fase 6: la routine è in pausa perché l'utente è via (riattivabile solo al rientro) */
  paused_for_away?: number
  /** fase 6: prossimo run calcolato dal daemon (ms epoch; null se non schedulabile) */
  next_run?: number | null
  /** fase 6: URL del webhook (solo trigger webhook, per copiarlo dalla UI) */
  webhook_url?: string
  /**
   * Fase 18b (H7): modello PROPRIo della routine (null = quello del bot).
   * Vale solo per il turno della routine; le continuazioni di task usano il bot.
   */
  providerId?: string | null
  model?: string | null
  thinking?: ThinkingSetting | null
}

/**
 * Fase 18b (H7): il modello proprio di una routine, come arriva alla RPC.
 * providerId null (o assente) = modello del bot; con providerId il modello è
 * obbligatorio (la RPC valida) e thinking è facoltativo.
 */
export interface RoutineModelPatch {
  providerId?: string | null
  model?: string | null
  thinking?: ThinkingSetting | null
}

// ---- trigger delle routine (fase 6, §3bis L3) ----

/** Schedule "ogni X alle HH:MM", precisa ('at') o circa ('around', ±15 min deterministici). */
export interface EveryScheduleSpec {
  every: 'day' | 'weekday' | 'week' | 'month' | 'hour'
  /** 'HH:MM'; per every:'hour' conta solo il minuto */
  at?: string
  /** 0-6 (domenica 0) — per every:'week' */
  weekday?: number
  /** 1-31 — per every:'month' */
  monthDay?: number
  mode: 'at' | 'around'
}

export type ScheduleTrigger =
  | { type: 'schedule'; kind: 'cron'; cron: string }
  | ({ type: 'schedule'; kind: 'every' } & EveryScheduleSpec)

/**
 * Poll di un tool MCP in sola lettura di un connettore connesso: estrae gli
 * id (idField = percorso semplice tipo "messages[].id") e produce un evento
 * per ogni id NUOVO. preset email/calendar_event = le due automazioni con UI
 * dedicata (il tool lo sceglie il preset da toolsOfServer, niente nomi cablati).
 */
export interface ConnectorPollTrigger {
  type: 'connector_poll'
  connectorId: string
  tool: string
  args?: Record<string, unknown>
  intervalMin: number
  idField: string
  preset?: 'email' | 'calendar_event'
  /** solo preset calendar_event: il job parte N minuti prima dell'evento */
  offsetMinutes?: number
  /**
   * Fase 7 (residuo 0a): obbligatorio per i poll su server NON del catalogo
   * (aggiunti a mano): l'utente conferma in UI che il tool legge soltanto.
   * L'annotazione readOnlyHint di un server manuale non è verificata.
   */
  userConfirmedReadOnly?: boolean
}

/** Webhook: POST http://127.0.0.1:<porta daemon>/hooks/<routineId> con Bearer <token>. */
export interface WebhookTrigger {
  type: 'webhook'
  token: string
}

/** L'utente è tornato dopo un'assenza lunga (vedi presenza/look-around). */
export interface PresenceReturnTrigger {
  type: 'presence_return'
}

export type RoutineTrigger = ScheduleTrigger | ConnectorPollTrigger | WebhookTrigger | PresenceReturnTrigger

/** L'evento che ha fatto scattare un job routine-run (entra nel prompt come <evento>). */
export interface TriggerEventPayload {
  source: 'connector_poll' | 'webhook' | 'presence_return' | 'calendar_event'
  /**
   * Fase 17c correzioni (D1): il codice del tipo di evento, per il titolo
   * della bolla UI (open.triggerEvent). I job già in coda col payload vecchio
   * non ce l'hanno: l'apertura mostra il content com'è.
   */
  kind?: 'newEmail' | 'newItem' | 'calendarSoon' | 'webhook' | 'presenceReturn'
  /** Riga sintetica INGLESE per il modello ("New email: x", "Webhook received") */
  title: string
  /** Il titolo dell'elemento (o "id <id>"): dato esterno, resta com'è */
  item?: string
  /** Evidenza grezza (l'elemento nuovo, il corpo del webhook) */
  data?: unknown
  at?: number
}

// ---- memoria e skill (fase 4) ----

/**
 * Fase memoria-engramma (M6): una nota della memoria come la vede la sezione
 * Memoria — dal motore Engramma (cella bot-<id> = owner 'bot', cella
 * utente = owner 'user'). Le date sono RFC 3339 come le dà il motore.
 */
export interface MemoryNoteInfo {
  /** ULID completo */
  id: string
  /** le ultime 8 cifre: l'id che il bot vede in recall_memory */
  shortId: string
  owner: 'bot' | 'user'
  /** il bot e l'entry della conversazione da cui viene (source homun:chat/<bot>/<entry>) */
  agentId: string | null
  entryId: number | null
  body: string
  tier: 'core' | 'log'
  /** stated | inferred | external */
  confidence: string
  /** active | quarantined (in attesa di conferma) */
  status: string
  source: string
  validFrom: string | null
  validTo: string | null
  createdAt: string
  updatedAt: string
  version: number
}

/** Una versione dello storico di una nota (lo stato PRIMA dell'operazione registrata). */
export interface MemoryVersionInfo {
  version: number
  note: MemoryNoteInfo
}

/** Il dettaglio di una nota: la nota (assente per una lapide) e lo storico. */
export interface MemoryNoteDetail {
  state: 'active' | 'quarantined' | 'deleted'
  note: MemoryNoteInfo | null
  history: MemoryVersionInfo[]
}

/** La spiegazione di un richiamo (explain del motore, senza contenuti nuovi). */
export interface MemoryHitExplain {
  lists?: string[]
  matchedTerms?: string[]
  bm25Rank?: number
  semanticRank?: number
  graphRank?: number
  cosine?: number
  support?: string
  via?: string
  graph?: { weight: number; off?: string; gap?: number; agreement?: boolean }
  fusedScore?: number
}

/** Un risultato della ricerca della sezione Memoria (stesso motore del bot). */
export interface MemorySearchHitInfo {
  id: string
  shortId: string
  owner: 'bot' | 'user'
  body: string
  tier: 'core' | 'log'
  score: number
  support: string | null
  updatedAt: string
  explain?: MemoryHitExplain
}

/** Lo stato della memoria per l'interfaccia: motore, modello, conteggi. */
export interface MemoryOverview {
  /**
 * Lo stato del motore per l'interfaccia. `reason` è un CODICE del catalogo:
 * 'space' (fase memoria-engramma v0.6.19, E1) dice che non c'è lo spazio
 * per copiare le celle prima di aggiornarle, e `neededBytes` quanti byte mancano;
 * 'schema-too-new' (E3) che una cella è stata aggiornata da un Engramma più
 * recente del motore: la memoria non si tocca, l'utente aggiorna Homun.
 */
engine: { available: boolean; reason?: 'module' | 'open' | 'closed' | 'space' | 'schema-too-new'; error?: string; version?: string; neededBytes?: number }
  model: { present: boolean; id?: string; bytes?: number; pulling: boolean }
  counts: { own: number; shared: number; pending: number; deleted: number }
  /** l'indicizzazione iniziale delle conversazioni è fatta? */
  storyIndexed: boolean
}

/** L'esito di «Dimentica per sempre» (purge): scrubbed false = qualcosa trattiene ancora byte. */
export interface MemoryPurgeResult {
  forgotten: number
  scrubbed: boolean
  pending: string[]
  /** le viste non raggiunte (nessun contenuto di note) */
  views: Array<{ viewId: string | null; root: string; reason: string }>
}

// ---- fase skill: la libreria unica (S2) ----

/** Da dove arriva una skill della libreria. */
export type SkillSourceKind = 'user' | 'bot' | 'github' | 'migrated' | 'app'

/** L'origine di una skill importata da GitHub (S6). */
export interface SkillOrigin {
  repo: string
  commit: string
  path: string
  /** fase skill · catalogo (K3): l'id della voce del catalogo da cui viene */
  catalogId?: string
}

/** I metadati di Homun di una skill (NON stanno in SKILL.md: setting `skills.library`). */
export interface SkillLibraryEntry {
  /** id dei bot che la usano ('*' = tutti) */
  enabledFor: string[]
  /**
   * V5 (fase stato-vivo): l'interruttore Attivo della voce — DISTINTO dagli
   * enabledFor per bot: false = la skill non entra nel prompt di NESSUN bot.
   * Assente = accesa (le voci di prima della fase restano accese).
   */
  enabled?: boolean
  source: SkillSourceKind
  createdBy?: string
  origin?: SkillOrigin
  /** K4 (fase skill · catalogo): le note per Homun — il motore le mette in coda alla skill per il modello */
  homunNotes?: string
  /** K5: 'user' = solo con /nome (fuori dal prompt, rifiutata dal tool skill) */
  invocation?: 'user'
  /** PL6 (fase plugin): l'app da cui arriva l'import (Cursor, Codex, ZCode, Claude Code) */
  importedFromApp?: string
  /** PL6: la skill è un COLLEGAMENTO in sola lettura alla cartella originale */
  linkedPath?: string
  createdAt: number
  updatedAt: number
}

export type SkillLibrarySettings = Record<string, SkillLibraryEntry>

/** Una voce dell'elenco della finestra «Skill» (senza il corpo). */
export interface SkillLibraryItem {
  name: string
  folder: string
  description: string
  enabledFor: string[]
  /** V5 (fase stato-vivo): l'interruttore Attivo della voce (assente = accesa) */
  enabled?: boolean
  source: SkillSourceKind
  createdBy?: string
  origin?: SkillOrigin
  createdAt: number
  updatedAt: number
  files: string[]
  valid: boolean
  /** K4: importata da GitHub e poi modificata dall'utente — resta di terzi */
  importedModified?: boolean
  /** K4 (fase skill · catalogo): le note per Homun, in sola lettura nella finestra */
  homunNotes?: string
  /** K5: la voce di libreria dice «solo con /» */
  invocation?: 'user'
  /** K5: si usa solo con /nome (disable-model-invocation nel frontmatter o invocation 'user') */
  userOnly?: boolean
  /** PL6 (fase plugin): l'app da cui arriva l'import */
  importedFromApp?: string
  /** PL6: collegamento in sola lettura alla cartella originale */
  linkedPath?: string
  issues: Array<{ english: string; uiId: string; values?: Record<string, string | number> }>
}

/** PL6 (fase plugin): una skill trovata nelle altre app (Cursor, Codex, ZCode, Claude Code). */
export interface SkillImportRowRpc {
  name: string
  description: string
  sources: string[]
  paths: Record<string, string>
  valid: boolean
  issues: Array<{ english: string; uiId: string }>
  files: string[]
  existing: boolean
}

/** L'anteprima di una skill trovata in un repository GitHub (S6.3). */
export interface SkillGithubPreviewItem {
  /** il nome nel frontmatter (validato S1) */
  name: string
  description: string
  /** percorso della cartella della skill nel repository */
  path: string
  fileCount: number
  license?: string
  valid: boolean
  issues: Array<{ english: string; uiId: string; values?: Record<string, string | number> }>
}

export interface SkillGithubPreview {
  repo: string
  commit: string
  skills: SkillGithubPreviewItem[]
}

/** La differenza fra la skill installata e quella del repository (S6.5). */
export interface SkillGithubUpdatePreview {
  repo: string
  oldCommit: string
  newCommit: string
  added: string[]
  removed: string[]
  changed: string[]
  skill: SkillGithubPreviewItem
}

/** Una versione precedente di SKILL.md (S5). */
export interface SkillVersion {
  file: string
  ts: number
  origin: string
  by?: string
}

// ---- fase skill · catalogo (K3): l'anteprima di una voce del catalogo curato ----

/**
 * L'anteprima di una voce del catalogo, scaricata al COMMIT FISSATO: i file
 * che entreranno (esclusioni applicate), la fonte, la licenza e le note per
 * Homun. Lo staging resta nel daemon (id opaco), come l'import da GitHub.
 */
export interface SkillCatalogPreview {
  /** l'id della voce (= il nome della cartella) */
  id: string
  /** il name e la description dello SKILL.md scaricato */
  name: string
  description: string
  repo: string
  commit: string
  path: string
  license: string
  /** i file che entreranno, relativi alla cartella della skill (SKILL.md e LICENSE* sempre) */
  files: string[]
  homunNotes: string
  invocation?: 'user'
  /** la skill scaricata rispetta il formato (altrimenti «Aggiungi» è spento col motivo) */
  valid: boolean
  issues: Array<{ english: string; uiId: string; values?: Record<string, string | number> }>
}

/** Le skill dei plugin per la finestra «Skill» (sola lettura). */
export interface PluginSkillGroup {
  plugin: string
  /** i bot per cui il plugin è abilitato ('*' = tutti) */
  enabledFor: string[]
  skills: Array<{ name: string; description: string }>
}

export interface RoutineSuggestion {
  title: string
  schedule: string
  description: string
}

// ---- task thread (fase 8, §3bis L7) ----

/** Un task thread: lavoro lungo in un contesto separato (sotto-transcript con meta.taskId). */
export interface TaskInfo {
  id: number
  agentId: string
  title: string
  status: 'working' | 'needs_input' | 'done' | 'failed' | 'cancelled'
  createdAt: number
  updatedAt: number
  summary: string | null
}

// ---- sottoagenti (fase 12, §L7/T5) ----

/** Un sottoagente del padre così come lo vede la UI (tabella subagents + stato live dell'agente figlio). */
export interface SubagentInfo {
  id: string
  parentId: string
  /** se lanciato da dentro un task, i risultati tornano al task */
  parentTaskId: number | null
  /** il lotto: i figli dello stesso turno del padre si svegliano insieme */
  batchId: string
  title: string
  /** fase chat-limiti (CL5): 'stopped-loop' = fermato dal controllo anti-loop (parziale) */
  status: 'queued' | 'running' | 'done' | 'failed' | 'stopped' | 'stopped-loop' | 'expired'
  summary: string | null
  reportPath: string | null
  createdAt: number
  startedAt: number | null
  finishedAt: number | null
  deadlineAt: number
  /** stato live dell'agente figlio (paused-for-approval = "in attesa di conferma") */
  agentStatus: AgentStatus | null
  /** AH3 (fase aiutanti): i passi fatti (chiamate di strumento nel suo transcript) */
  steps: number
  /**
   * AH2 (fase aiutanti): le approvazioni PENDING del figlio APERTO, lette dal
   * SUO transcript (la STESSA approvazione, nessuna copia nel DB) — la chat
   * del padre le mostra sotto la card «Aiutante». Vuoto per i figli terminali.
   */
  pendingApprovals: TranscriptEntry[]
}

// ---- gruppi (fase 10, T7) ----

/**
 * Chi ha scritto un messaggio di gruppo: l'utente, un bot o una riga di
 * sistema. Q4 (fase squadra): 'relay' è lo scambio 1-a-1 tra bot mostrato
 * nella timeline (SOLA visualizzazione), 'artifact' le card che si aprono
 * (documenti e file della cartella condivisa) — non svegliano mai nessuno.
 */
export type GroupAuthorKind = 'user' | 'agent' | 'system' | 'relay' | 'artifact'

/**
 * Q1 (fase squadra): l'autonomia della squadra — 'ask' chiede tutto, 'box'
 * libera nel computer isolato (default), 'box_review' aggiunge il revisore
 * per le azioni del browser. I turni SENZA squadra seguono le impostazioni
 * globali come oggi.
 */
export type GroupAutonomy = 'ask' | 'box' | 'box_review'

/**
 * Un gruppo di bot con l'utente (fase 10): stanza di chat con fino a 6 bot;
 * l'utente ne è sempre membro. Il coordinatore (obbligatorio dalla 16b, S1.1)
 * è uno dei bot.
 */
export interface GroupInfo {
  id: number
  name: string
  /** scopo e regole del gruppo (la "description" della room di Grok) */
  description: string
  createdBy: string
  coordinatorId: string | null
  /** i membri BOT (l'utente è sempre membro e non compare qui) */
  members: Array<{ agentId: string; name: string; coordinator: boolean }>
  createdAt: number
  /** fase 16b (S2): l'attività recente per l'ordinamento della barra (null se vuota) */
  lastMessageAt: number | null
  /** Q1 (fase squadra): l'autonomia della squadra */
  autonomy: GroupAutonomy
  /** K2 (fase team-bot): quando il team è stato archiviato (null = attivo) */
  archivedAt?: number | null
  /** K2 (fase team-bot): quando il team è stato eliminato (null = non eliminato; recuperabile 30 giorni) */
  deletedAt?: number | null
}

/**
 * Q2 (fase squadra): una card pendente della coda «Da approvare» della
 * squadra — la frase è quella della card di oggi, il perché dice perché
 * chiede (contaminato, revisore in dubbio, insieme fisso).
 */
export interface SquadPendingApprovalInfo {
  agentId: string
  agentName: string
  approvalId: string
  tool: string
  phrase: string
  category: 'dati-tuoi' | 'pagamento' | 'invio' | 'sito-interattivo' | 'mac' | 'squadra' | 'altro'
  why: 'contaminato' | 'revisore' | 'fisso' | null
  when: number
  fromSubagent: boolean
}

/**
 * A1 (fase centro-autorizzazioni): una richiesta pendente del centro «Da
 * approvare» — chi chiede (il padre, se è un sottoagente), la squadra quando
 * c'è, la categoria e il perché della card di oggi. Il centro è una VISTA:
 * decidere passa da approvals:resolve come in chat.
 */
export interface ApprovalsCenterRow {
  /** chi ha fatto nascere la richiesta (il FIGLIO se è un sottoagente) */
  agentId: string
  agentName: string
  /** il sottoagente: il bot mostrato è il padre, «tramite un sottoagente» */
  parentId: string | null
  parentName: string | null
  fromSubagent: boolean
  /** il bot del gruppo: il padre per i sottoagenti, l'agente stesso altrimenti */
  botId: string
  botName: string
  /** la squadra: dal marcatore della card se c'è, altrimenti dalla squadra
   *  del padre se è unica; altrimenti null (bot singolo) */
  squad: { id: number; name: string } | null
  approvalId: string
  /** l'entry della card (per le bozze: Invia/Modifica/Rifiuta con l'agente giusto) */
  entryId: number
  tool: string
  /** la frase leggibile della card di oggi (il content dell'entry) */
  phrase: string
  category: SquadPendingApprovalInfo['category']
  why: SquadPendingApprovalInfo['why']
  when: number
  /** bozza d'invio esterno in attesa (i bottoni sono quelli della bozza) */
  isDraft: boolean
  /** l'anteprima GIÀ presente nella card — destinatario e oggetto per gli
   *  invii, URL e campi per i moduli — solo se c'è nel meta */
  preview: { to?: string; subject?: string; url?: string; origin?: string } | null
  /** A1 (fase approvazioni-chiare): il meta della card (già letto
   *  dall'indice), per le STESSE scelte della chat (approvalChoicesOf) */
  meta?: Record<string, unknown> | null
}

/**
 * A2 (fase approvazioni-chiare): una riga del REGISTRO delle approvazioni —
 * una decisione presa dall'utente (kind 'decision') o una chiamata passata
 * da sola per una grant o una regola (kind 'auto', con allowedBy).
 */
export interface ApprovalLogRow {
  kind: 'decision' | 'auto'
  /** univoco per la riga (l'id della richiesta, o auto-<entry>) */
  key: string
  approvalId: string | null
  agentId: string
  botName: string
  /** la frase della richiesta (il content dell'entry); le auto: lo strumento */
  phrase: string
  tool: string
  /** allow | deny | expired per le decisioni; 'auto' per le passate da sole; null = riga vecchia */
  decision: 'allow' | 'deny' | 'expired' | 'auto' | null
  mode: 'once' | 'turn' | 'always' | 'site' | 'server-reads' | 'mission' | 'minutes10' | null
  /** chat | center | notification | expired; null per le righe vecchie */
  via: string | null
  /** grant <id> | rule <tool> — solo le passate da sole */
  allowedBy: string | null
  at: number
  /** riga di PRIMA del registro: la UI dice «decisione precedente al registro» */
  legacy: boolean
}

/** Un messaggio di gruppo come lo vede la UI. */
export interface GroupMessageInfo {
  id: number
  groupId: number
  /** 'relay'/'artifact' sono righe di sola visualizzazione: il testo è un payload JSON */
  authorKind: GroupAuthorKind
  authorId: string | null
  authorName: string
  text: string
  replyTo: number | null
  createdAt: number
  /** fase 16b (S1.2): è il riepilogo di chiusura del coordinatore */
  summary: boolean
}

// ---- auto-review delle approvazioni (fase 8, §3bis L5) ----

/**
 * Regole di auto-review in linguaggio naturale (due liste, come l'originale):
 * "Continua da solo quando l'azione rispetta queste regole" /
 * "Fermati e chiedimi sempre quando…". Un modello piccolo giudica le azioni
 * che il gate deterministico segna "ask"; può SOLO trasformare ask in allow.
 */
export interface AutoReviewSettings {
  enabled: boolean
  allowRules: string[]
  blockRules: string[]
  providerId: string | null
  model: string | null
}

export const DEFAULT_AUTO_REVIEW: AutoReviewSettings = {
  enabled: false,
  allowRules: [],
  blockRules: [],
  providerId: null,
  model: null
}

/**
 * Fase impostazioni (I4): autoReview.enabled è DERIVATO dal modo
 * (approvals.mode === 'auto'): la UI scrive entrambi, il motore continua a
 * leggere cfg.enabled come sempre. Senza approvals.mode (dati di ieri) il
 * modo si ricava da enabled — compatibilità in lettura.
 */
export function approvalsModeOf(autoReview: AutoReviewSettings, mode: ApprovalsMode | undefined): ApprovalsMode {
  if (mode === 'ask' || mode === 'auto' || mode === 'never') return mode
  return autoReview.enabled ? 'auto' : 'ask'
}

// ---- libreria (fase 14, punti 1-5) ----

/** Una voce della libreria come la vede la UI. */
export interface LibraryItemInfo {
  id: string
  kind: 'document' | 'chart' | 'file'
  title: string
  authorAgentId: string
  createdAt: number
  updatedAt: number
  pinned: boolean
  tainted: boolean
  currentVersion: number
  chartKind?: 'vega-lite' | 'mermaid' | null
  fileName?: string | null
  fileSize?: number | null
  fileMime?: string | null
  hasTotp?: boolean
  /**
   * B4 (fase b20-bug): archiviata dall'utente — fuori dalla vista normale,
   * dentro il filtro «Archiviati». Assente (record o chiamante vecchio) =
   * non archiviata.
   */
  archived?: boolean
}

/** Il contenuto di una voce (documento: markdown della versione; grafico: sorgente; file: base64 per le immagini). */
export interface LibraryContentInfo {
  kind: 'document' | 'chart' | 'file'
  /** document: il markdown; chart: spec/diagramma; file: null (si usa fileData) */
  content: string | null
  /** chart vega-lite: l'SVG generato dal daemon */
  svg: string | null
  /** file: contenuto base64 quando è un'immagine png/jpg/svg (altrimenti null) */
  fileBase64: string | null
  fileMime: string | null
  versions: number[]
  authorName: string
}

/** Una voce del vault come la vede la UI (mai i valori). */
export interface VaultItemInfoUi {
  kind: 'secret' | 'login' | 'contact'
  /** U8: la CHIAVE con cui la UI elimina/modifica (secret: nome; login/contact: id) */
  key: string
  label: string
  origins?: string[]
  hasTotp?: boolean
  createdAt: number
  /** campi in più che il daemon manda da sempre (diagnosi): l'id del vault, il nome grezzo */
  id?: string
  name?: string
}

/** Una concessione "Sempre per questo sito" di fill_credential, revocabile. */
export interface FillGrantInfo {
  id: number
  loginId: string
  label: string
  origin: string
  createdAt: number
}

// ---- template dei bot (fase 7, §3ter T4 + Appendice A) ----

/**
 * Un template di bot: routine (solo trigger schedule), connettori consigliati,
 * memorie (regole operative atomiche e datate) e skill. Il JSON vive in
 * src/main/templates/<id>.json, validato da validateTemplate all'avvio.
 */
export interface BotTemplate {
  id: string
  /** fase 17c (C5): campi bilingui — la galleria usa la lingua dell'interfaccia, l'installazione quella dell'utente */
  name: Localized
  description: Localized
  avatar: string
  roles: Localized[]
  routines: Array<{
    name: Localized
    slug: string
    description: Localized
    content: Localized
    trigger: RoutineTrigger
    /** domande da fare all'utente a fine kickstart (fuso orario, soglie, …) */
    askUserFor: string[]
  }>
  connectors: Array<{ connectorId: string; why: string }>
  memories: Array<{ content: string; created_at: string }>
  skills: Array<{ name: string; description: string; content: string }>
}

/** Un template come lo vede la UI. */
export type TemplateInfo = BotTemplate

/**
 * Fase 13 (correzione L1): UN solo nome per ogni tipo di segreto. La chiave
 * logica (quella che UI e RPC si passano) mappa alla chiave dello store cifrato:
 * prima la scheda Installati scriveva 'headers' e il resolver leggeva
 * 'staticHeaders', e la chiave non arrivava mai al server.
 */
export const SECRET_KIND = {
  headers: 'staticHeaders',
  env: 'env',
  userConfig: 'userConfig',
  bearer: 'bearer'
} as const
export type SecretKind = keyof typeof SECRET_KIND

export interface McpServerInfo {
  id: string
  name: string
  transport: 'stdio' | 'http'
  command?: string
  args?: string[]
  url?: string
  enabled: boolean
  /**
   * V4 (fase stato-vivo): CHI ha spento il server — 'user' (l'utente, non si
   * tocca MAI), 'add-failed' (aggiunta fallita, disableFailedServer),
   * 'never-connected' (migrazione P7). Assente = acceso, o spento dalle
   * versioni di prima della fase (la riparazione V4 lo riaccende se risponde).
   */
  disabledReason?: 'user' | 'add-failed' | 'never-connected'
  /** P7: la PRIMA connessione riuscita del server http — la prova che funziona */
  firstOkAt?: number
  /** fase 5: autenticazione http — i valori segreti vivono cifrati, non qui */
  auth?: { kind: 'oauth' | 'bearer' | 'headers' }
  /** fase 5: id del connettore del catalogo che ha creato questo server */
  catalogId?: string
  /** fase 13 (punto 5): per quali bot è abilitato (['*'] = tutti) */
  enabledFor?: string[]
  /** fase 13: da dove arriva il server (registro, plugin, gateway, npm) */
  source?:
    | { kind: 'registry'; name: string; version?: string }
    | { kind: 'plugin'; plugin: string; marketplace: string; sha: string }
    | { kind: 'gateway'; preset?: string }
    /** E4 (fase mcp-env): pacchetto npm proposto dal bot, versione FISSATA */
    | { kind: 'npm'; package: string; version: string; allowHosts?: string[] }
  /** fase 13: server stdio che gira nel box (docker exec) */
  box?: { workdir: string; command: string; args?: string[]; envKeys?: string[] }
  /**
   * E4 (fase mcp-env): l'USCITA DI RETE del server nel box — SOLO gli host
   * dichiarati (più registry.npmjs.org finché non è installato), dal proxy
   * per-server. installedAt si segna al primo avvio riuscito.
   */
  egress?: { allowHosts: string[]; installedAt?: number }
  /**
   * fase 13 (correzione L1): la DICHIARAZIONE del server di plugin (template
   * pubblici del repository, placeholder NON sostituiti — mai valori dell'utente):
   * url, headers ed env si ricalcolano alla connessione con i valori dello store.
   */
  pluginSpec?: { url?: string; headers?: Record<string, string>; env?: Record<string, string> }
  /**
   * E1 (fase mcp-env): le VARIABILI del server stdio manuale — solo la
   * DICHIARAZIONE (nome + segreto sì/no); i valori SEGRETI vivono solo nello
   * store cifrato (mai qui, mai nei settings in chiaro)
   */
  envSpec?: Array<{ name: string; secret: boolean }>
  /** E1: i valori NON segreti delle variabili dichiarate in envSpec */
  envValues?: Record<string, string>
  /**
   * fase mcp-setup (M1): template `{var}` dell'URL del registro + valori NON
   * segreti; i segreti vivono solo nello store cifrato
   */
  urlTemplate?: string
  vars?: Record<string, string>
  headerTemplates?: Array<{ name: string; valueTemplate: string; isRequired?: boolean; isSecret?: boolean; description?: string; variables?: Array<{ name: string; description?: string; isSecret?: boolean }> }>
  /** fase 13: installato ma in attesa di valori; fase mcp-setup: 'setup' = il modulo della card/foglio */
  needsAuth?: { kind: 'key' | 'env' | 'settings' | 'setup'; keys: string[] }
  /** fase 13: fiducia della scheda Installati */
  trustLabel?: string
  /** fase 17c (C5): il kind della fiducia — la UI lo traduce */
  trustKind?: 'verified-domain' | 'github-account' | 'unverified'
  /** fase mcp-setup (M6.1) / V1: lo stato dell'ultima prova (connectors.state) e il suo errore in parole — come li manda connectors:installed */
  stateStatus?: string
  stateError?: string
  /** fase 13 (correzione L1): OAuth scaduto/da rifare → bottone "Riconnetti" nella scheda Installati */
  needsReauth?: boolean
  /**
   * fase 13 (correzione 2, M2): il server OAuth non ha MAI avuto token
   * (appena installato da un plugin) — lo stesso bottone dice "Connetti"
   * invece di "Riconnetti" (che resta per la sessione scaduta).
   */
  neverAuthorized?: boolean
  /**
   * fase mcp-setup ritocchi (R1): il prefisso STABILE degli strumenti
   * (mcp__&lt;toolSlug&gt;__), deciso all'installazione e mai più cambiato — il
   * nome mostrato può cambiare (titolo del registro) senza cambiare i tool.
   */
  toolSlug?: string
}

// ---- fase mcp-setup (M3): il modulo di configurazione di un server ----

/** Un campo del modulo: variabile dell'URL (http) o d'ambiente (stdio). */
export interface McpServerSetupField {
  name: string
  description?: string
  placeholder?: string
  isRequired: boolean
  isSecret: boolean
  /** il valore NON segreto già salvato nella config (i segreti non tornano MAI) */
  value?: string
  /** una variabile segreta già salvata si mostra «•••• salvato · cambia» */
  saved?: boolean
}

/** Il campo del token: l'header col template e la sua variabile segreta. */
export interface McpServerSetupTokenHeader {
  name: string
  valueTemplate: string
  description?: string
  variable: string
  variableDescription?: string
  /** c'è già un valore risolto nello store cifrato */
  saved: boolean
}

/** Lo spec del modulo di un server installato (per la card M4 e il foglio M6). */
export interface McpServerSetupSpec {
  serverId: string
  name: string
  transport: 'http' | 'stdio'
  /** variabili dell'URL (http) o d'ambiente (stdio, M6.3) */
  variables: McpServerSetupField[]
  auth: 'oauth' | 'headers' | 'env'
  tokenHeader?: McpServerSetupTokenHeader
  /** fase mcp-setup ritocchi (R6): il template `{var}` dell'URL — il ruolo di ogni variabile nasce dalla POSIZIONE */
  urlTemplate?: string
  /** true quando manca qualcosa: il modulo si apre, il server non è partito */
  needsSetup: boolean
  /** fase mcp-setup (M6.1): lo stato dell'ultima prova (connectors.state) */
  stateStatus?: string
}

/** L'esito del collegamento dal modulo: codice per la UI, dettaglio tecnico. */
export interface McpServerConnectResult {
  ok: boolean
  /** i nomi completi degli strumenti quando il collegamento riesce */
  tools?: string[]
  error?: string
  /** il codice dell'errore UMANO (la UI lo traduce) */
  reason?: 'invalid-value' | 'unreachable' | 'unauthorized' | 'not-mcp' | 'oauth' | 'needs-window'
  /** campo → errore di validazione (M1.4) */
  fieldErrors?: Record<string, string>
}

/**
 * Segreto di un server MCP manuale (fase 5): bearer token o header statici.
 * Viaggia una sola volta dal renderer al daemon e viene conservato CIFRATO
 * (mai nei settings in chiaro).
 */
export interface McpServerSecret {
  bearerToken?: string
  headers?: Record<string, string>
  /** E1 (fase mcp-env): i valori SEGRETI delle variabili del server stdio manuale (cifrati nello store, kind 'env') */
  env?: Record<string, string>
}

// ---- connettori del catalogo (fase 5: "Connetti app") ----

export type ConnectorStatusInfo = 'not_connected' | 'connected' | 'needs_auth' | 'error'

export interface ConnectorToolInfoShared {
  name: string
  description: string
  annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean; openWorldHint?: boolean }
}

/** Un connettore del catalogo come lo vede la UI (catalogo + stato + tool). */
export interface ConnectorInfo {
  id: string
  name: string
  logo: string
  mcpUrl: string
  clientRegistration: 'dynamic' | 'static'
  scopes?: string[]
  docsUrl: string
  notes: string
  /** fase 16c (C4): la categoria per i filtri della finestra Collega app */
  category?: ConnectorCategory
  /** fase 16c (C4): mezza riga localizzata sotto il nome (per esempio «Pagine e database») */
  tagline?: Localized
  /** fase Composio OAuth (C1/C6): la voce è un «gateway» di app (dentro si collegano altre app) */
  gateway?: boolean
  state: {
    status: ConnectorStatusInfo
    error?: string
    disabledTools: string[]
    instructions: string
  }
  tools: ConnectorToolInfoShared[]
  hasStaticCredentials?: boolean
}

// ---- fase app: Composio con la chiave dell'utente (A2–A5) ----

/** La definizione di uno strumento come la costruisce il daemon (stessa forma dei ToolDef del loop). */
export interface ToolDefLike {
  name: string
  description: string
  parameters: Record<string, unknown>
}

/** A3: le curate vincono — id della curata → slug del toolkit Composio (tabella in codice). */
export const CURATED_COMPOSIO_SLUGS: Record<string, string> = {
  gmail: 'gmail',
  gcalendar: 'googlecalendar',
  gdrive: 'googledrive',
  notion: 'notion',
  linear: 'linear',
  stripe: 'stripe',
  sentry: 'sentry',
  cloudflare: 'cloudflare'
}

/** Un toolkit Composio collegato (A4): ACTIVE o «da ricollegare». */
export interface ComposioConnectedApp {
  slug: string
  name: string
  status: 'ACTIVE' | 'RECONNECT'
  accountId: string | null
  toolsCount: number
  /** per quali bot è abilitato il toolkit (['*'] = tutti, predefinito) */
  enabledFor: string[]
  /** R4 (ritocchi): le azioni del toolkit per la tabella del dettaglio (nome nella lingua della UI) */
  tools: Array<{ slug: string; name: string }>
}

/** A2: lo stato di Composio per la UI (mai la chiave: solo hasKey e le ultime 4). */
export interface ComposioStatusInfo {
  active: boolean
  hasKey: boolean
  keyHint: string | null
  /** il collegamento in attesa del login nel browser (Annulla = composioDisconnect) */
  pending: { slug: string; name: string; since: number } | null
  connected: ComposioConnectedApp[]
  /** V5 (fase stato-vivo): i toolkit SPENTI dall'interruttore Attivo (l'account resta collegato) */
  disabled?: string[]
}

// fase catalogo app (P7): le righe del catalogo Composio per la UI stavano
// qui (A3) — ora l'elenco è il file CURATO nel repo (shared/app-catalog) e
// non serve una RPC che lo scarichi; il bot continua a usare il metodo
// catalog() del manager (tipo ComposioCatalogRowRpc lì dove serve).

// ---- fase Composio OAuth (C5): le app collegate DENTRO il server Composio ----

/** Un account collegato di un'app del gateway (CA1). */
export interface ComposioGatewayAccountInfo {
  accountId: string | null
  alias?: string
  email?: string
  status: 'ACTIVE' | 'RECONNECT' | 'FAILED'
  isDefault?: boolean
}

/** Un'app collegata tramite il server Composio (login C1, non la chiave di progetto). */
export interface ComposioGatewayAppInfo {
  slug: string
  name: string
  status: 'ACTIVE' | 'RECONNECT' | 'FAILED'
  accountId: string | null
  /** V8 (prova vera): l'email dell'account quando `list` la dà (user_info.email) */
  email?: string
  /** CA1 (fase composio-account): TUTTI gli account dell'app, per la finestra App */
  accounts?: ComposioGatewayAccountInfo[]
}

/** Lo stato del gateway Composio per la UI (mai link, mai token). */
export interface ComposioGatewayStatusInfo {
  /** il server Composio è collegato con il login */
  active: boolean
  connected: ComposioGatewayAppInfo[]
  /** il collegamento in attesa del login nel browser (Annulla = cancel) */
  pending: { slug: string; name: string; since: number; failed?: boolean } | null
  /**
   * B3 (fase b20-bug): l'esito negativo dell'ultima prova di «Connetti» in un
   * passo (null = nessuno). Sta qui perché la riga rilegge questo stato
   * mentre un flusso è in corso: i flussi che continuano in background (il
   * login di Composio, il connettore diretto) dicono da qui come sono finiti.
   * Un vecchio daemon non lo manda (undefined): vale come nessuno.
   */
  appConnect?: AppConnectFailureInfo | null
}

/**
 * B3 (fase b20-bug): la risposta di apps:connect — OGNI esito è leggibile.
 * `started` true: il collegamento è avviato (la pagina di login è aperta nel
 * browser di sistema) e la riga aspetta. `started` false: non è partito, e
 * c'è il motivo — `conflict` (la chiave di progetto è attiva), `reason`
 * 'unknown-app', oppure `reason` e `error` (il motivo in parole, già nella
 * lingua dell'interfaccia; `detail` è il dettaglio tecnico ripulito, se c'è).
 */
export interface AppsConnectResult {
  started: boolean
  phase?: AppConnectPhase
  conflict?: 'composio-key'
  reason?: 'unknown-app' | AppConnectFailReason
  error?: string
  detail?: string
  /** il clic ha sostituito l'intenzione di quest'altra riga (login di Composio già in corso) */
  replaces?: string
}

// ---- fase 15 (S5): stato dei provider di ricerca web (RPC websearch:status) ----

/** Lo stato di un provider: disponibile, in raffreddamento fino a (epoch ms) o con ultimo errore. */
export interface WebSearchProviderStatusRpc {
  name: 'you' | 'exa' | 'tavily' | 'ollama'
  label: string
  cooldownUntil?: number
  lastError?: { kind: string; status?: number; at: number }
}

export interface WebSearchStatusRpc {
  /** il setting webSearch.keyless (interruttore delle Impostazioni) */
  keyless: boolean
  /** true se c'è un provider con chiave configurato (Ollama) */
  keyedConfigured: boolean
  providers: WebSearchProviderStatusRpc[]
}

// ---- fase 16c: attività globale (C5) e ricerca del registro (C4) ----

/** Fase 16c (C5): il motivo di un fallimento, in CODICE — la UI lo traduce, mai il testo grezzo del provider. */
export type ActivityFailReason = 'credit' | 'not-responding' | 'rate-limit' | 'cancelled' | 'other'

/** Fase 16c (C5): i dati grezzi di activity:global (l'ordine e i filtri li fa la funzione pura del renderer). */
export interface GlobalActivityData {
  tasks: Array<{
    id: number
    agentId: string
    title: string
    status: 'working' | 'needs_input' | 'done' | 'failed' | 'cancelled'
    automatic: 0 | 1
    createdAt: number
    updatedAt: number
    summary: string | null
  }>
  runs: Array<{
    id: number
    routineId: number
    agentId: string
    title: string
    startedAt: number
    endedAt: number | null
    outcome: 'ok' | 'failed' | 'cancelled'
    reason: ActivityFailReason | null
  }>
  /** i bot che aspettano te (approvazione o card in sospeso): i loro id */
  waiting: string[]
}

/** Fase 16c (C4): una riga «dal registro» della ricerca in Collega app. */
export interface AppsRegistryResult {
  id: string
  name: string
  trustKind: 'verified-domain' | 'github-account' | 'unverified'
  description: string
  /** come gira: remote-oauth | remote-key | box-npm | not-installable */
  runtime: string
}

/** Fase 16c (C4): la categoria di un connettore del catalogo (i filtri della finestra Collega app). */
export type ConnectorCategory = 'mail-calendar' | 'documents' | 'development' | 'communication'
