// Store persistente: SQLite via node:sqlite (nativo, zero rebuild) — transcript event-sourced
// come l'originale (CommitTranscriptEntries).
//
// Fase 2: nessuna dipendenza da electron.app — il path dei dati arriva
// dall'esterno (arg --data del daemon, env SANDBOT_DATA_DIR, o setDataDir
// chiamato dal main Electron), così lo stesso store serve app e daemon.
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { JOBS_DDL } from './jobs'
// X1 (fase sicurezza-beta16): le pure dei bot rimossi (il modulo resta leggero
// e mockabile a parte: il loop lo usa dove lo store è mockato nei test)
import { agentRemoved, removedAgentRefusalOf } from './removed'
// fase 16c (C5): lo storico delle esecuzioni delle routine (Attività globale)
import { ROUTINE_RUNS_DDL } from './routine-runs'
import { GROUPS_DDL, migrateGroupCoordinators, migrateGroupAutonomy, ensureGroupCoordinator, groupsOfMember } from './groups'
// S1 (fase squadra-sicurezza): la durata del grant di missione (8 ore) per
// riconoscere alla migrazione i grant del formato vecchio
import { MISSION_GRANT_MS } from '../agent/squad-approvals'
import { SHELL_JOBS_DDL } from './shell-jobs'
import { COMPUTER_ACTIONS_DDL } from './computer-actions'
// PL3 (fase plugin): l'indice dell'uso degli strumenti (tabella «Collegati»)
import { TOOL_USE_DDL, recordToolUse, backfillToolUse } from './tool-use'
import { SUBAGENTS_DDL } from './subagents'
import { AGENT_FOLDERS_DDL, clearAgentFolders } from './agent-folders'
import { LIBRARY_DDL } from './library'
import type { Agent, AgentAvatar, TranscriptEntry, PermissionsConfig, RoutineTrigger, ModelUsageRow } from '../../shared/types'
// fase 17c (C3): l'UiText del rifiuto per la UI (foglie shared, nessun ciclo)
import { ui } from '../../shared/ui-text'
import { UI } from '../../shared/ui-messages'

let _dir: string | null = null

/** Sostituisce la directory dati (main Electron: userData/data). */
export function setDataDir(dir: string): void {
  _dir = dir
}

export function dataDir(): string {
  const dir = _dir ?? process.env.SANDBOT_DATA_DIR ?? join(homedir(), '.sandbot', 'data')
  mkdirSync(dir, { recursive: true })
  return dir
}

function open(): DatabaseSync {
  const db = new DatabaseSync(join(dataDir(), 'sandbot.db'))
  // fase 16b (S1.1): la connessione si registra SUBITO — le migrazioni in
  // fondo a open() chiamano funzioni di store che usano db() (per esempio
  // migrateGroupCoordinators): senza questo, quella chiamata riaprirebbe
  // open() su una SECONDA connessione, in ricorsione
  _db = db
  // fase 16c correzioni (R2.1): secure_delete su OGNI connessione — il DB tiene
  // dati sensibili (chiavi API prima della migrazione, segreti del vault) e
  // senza di lui SQLite lascia i byte cancellati nelle pagine e nel WAL
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    PRAGMA secure_delete = ON;
    CREATE TABLE IF NOT EXISTS agents (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      provider_id TEXT,
      model TEXT,
      status TEXT DEFAULT 'offline',
      unread INTEGER DEFAULT 0,
      created_at INTEGER,
      -- K2 (fase team-bot): archiviazione ed eliminazione morbide
      archived_at INTEGER,
      deleted_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      agent_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT DEFAULT '',
      meta TEXT,
      created_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_entries_agent ON entries(agent_id, id);
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS grants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tool TEXT NOT NULL,
      target TEXT NOT NULL,
      created_at INTEGER,
      scope TEXT,
      agent_id TEXT
    );
    CREATE TABLE IF NOT EXISTS approvals (
      id TEXT PRIMARY KEY,
      agent_id TEXT NOT NULL,
      tool TEXT NOT NULL,
      input TEXT NOT NULL,
      status TEXT DEFAULT 'pending',
      created_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS routines (
      agent_id TEXT NOT NULL,
      title TEXT NOT NULL,
      prompt TEXT NOT NULL,
      schedule TEXT NOT NULL,
      enabled INTEGER DEFAULT 1,
      last_run INTEGER,
      created_at INTEGER,
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      description TEXT DEFAULT '',
      timezone TEXT DEFAULT '',
      provenance TEXT DEFAULT 'user',
      trigger_json TEXT,
      paused_for_away INTEGER DEFAULT 0,
      last_poll INTEGER
    );
    CREATE TABLE IF NOT EXISTS outbox (
      entry_id INTEGER PRIMARY KEY,
      agent_id TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      agent_id TEXT NOT NULL,
      title TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'working',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      summary TEXT,
      untrusted INTEGER DEFAULT 0,
      automatic INTEGER DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS model_usage (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      at INTEGER NOT NULL,
      agent_id TEXT,
      provider_id TEXT NOT NULL,
      provider_kind TEXT NOT NULL,
      model TEXT NOT NULL,
      source TEXT NOT NULL,
      input INTEGER NOT NULL,
      output INTEGER NOT NULL,
      cache_read INTEGER NOT NULL DEFAULT 0,
      cache_write INTEGER NOT NULL DEFAULT 0,
      cost_usd REAL
    );
    CREATE INDEX IF NOT EXISTS idx_model_usage_at ON model_usage(at);
    ${JOBS_DDL}
    ${ROUTINE_RUNS_DDL}
    ${GROUPS_DDL}
    ${SHELL_JOBS_DDL}
    ${SUBAGENTS_DDL}
    ${LIBRARY_DDL}
    ${COMPUTER_ACTIONS_DDL}
    ${TOOL_USE_DDL}
    ${AGENT_FOLDERS_DDL}
  `)
  // fase 4: colonne nuove delle routine per i DB esistenti (CREATE TABLE IF
  // NOT EXISTS non le aggiunge); provenance distingue le routine dell'utente
  // da quelle create dall'agente via update_state.
  // fase 6: trigger_json (trigger esteso), paused_for_away (pausa per
  // assenza), last_poll (ultimo poll dei trigger connector_poll)
  const routineCols = db.prepare("SELECT name FROM pragma_table_info('routines')").all() as Array<{ name: string }>
  const present = new Set(routineCols.map((c) => c.name))
  for (const [col, ddl] of [
    ['description', "ALTER TABLE routines ADD COLUMN description TEXT DEFAULT ''"],
    ['timezone', "ALTER TABLE routines ADD COLUMN timezone TEXT DEFAULT ''"],
    ['provenance', "ALTER TABLE routines ADD COLUMN provenance TEXT DEFAULT 'user'"],
    ['trigger_json', 'ALTER TABLE routines ADD COLUMN trigger_json TEXT'],
    ['paused_for_away', 'ALTER TABLE routines ADD COLUMN paused_for_away INTEGER DEFAULT 0'],
    ['last_poll', 'ALTER TABLE routines ADD COLUMN last_poll INTEGER']
  ] as const) {
    if (!present.has(col)) db.exec(ddl)
  }
  // fase 8 (correzione B1): colonne dell'origine del turno che ha creato il
  // task — untrusted (altro bot o evento esterno) e automatic (routine): si
  // propagano a TUTTI i turni del task e al TASK_DONE
  const taskCols = db.prepare("SELECT name FROM pragma_table_info('tasks')").all() as Array<{ name: string }>
  const taskPresent = new Set(taskCols.map((c) => c.name))
  for (const [col, ddl] of [
    ['untrusted', 'ALTER TABLE tasks ADD COLUMN untrusted INTEGER DEFAULT 0'],
    ['automatic', 'ALTER TABLE tasks ADD COLUMN automatic INTEGER DEFAULT 0']
  ] as const) {
    if (!taskPresent.has(col)) db.exec(ddl)
  }
  // fase 10: colonne degli agents — created_by (chi ha creato il bot) e
  // section (raggruppamento della sidebar, testo libero)
  // fase 12: parent_id — un sottoagente è un BOT FIGLIO nascosto (punto 1)
  // fase 16: avatar — l'aspetto della mascotte scelto dall'utente (JSON, NULL = predefinito)
  const agentCols = db.prepare("SELECT name FROM pragma_table_info('agents')").all() as Array<{ name: string }>
  const agentPresent = new Set(agentCols.map((c) => c.name))
  for (const [col, ddl] of [
    ['created_by', "ALTER TABLE agents ADD COLUMN created_by TEXT"],
    ['section', "ALTER TABLE agents ADD COLUMN section TEXT DEFAULT ''"],
    ['parent_id', "ALTER TABLE agents ADD COLUMN parent_id TEXT"],
    ['avatar', "ALTER TABLE agents ADD COLUMN avatar TEXT"],
    // B2 (fase beta.4): il nome scritto nel dialogo «Nuovo» — update_self può
    // cambiare il nome solo finché è ancora questo
    ['birth_name', "ALTER TABLE agents ADD COLUMN birth_name TEXT"],
    // K2 (fase team-bot): archiviato / eliminato (morbido, recuperabile 30 giorni)
    ['archived_at', 'ALTER TABLE agents ADD COLUMN archived_at INTEGER'],
    ['deleted_at', 'ALTER TABLE agents ADD COLUMN deleted_at INTEGER']
  ] as const) {
    if (!agentPresent.has(col)) db.exec(ddl)
  }
  // fase 12 (correzione J2): la colonna del SIGILLO del lotto — il lotto si
  // sveglia solo quando anche il turno del padre che l'ha creato è finito
  const subCols = db.prepare("SELECT name FROM pragma_table_info('subagents')").all() as Array<{ name: string }>
  if (!subCols.some((c) => c.name === 'sealed')) db.exec('ALTER TABLE subagents ADD COLUMN sealed INTEGER DEFAULT 0')
  // fase 18b (H3): il livello di ragionamento del bot ('default' = la 18a)
  if (!agentPresent.has('thinking')) db.exec("ALTER TABLE agents ADD COLUMN thinking TEXT DEFAULT 'default'")
  // fase 18b (H7): il modello PROPRIo della routine (null = quello del bot)
  const routineModelCols = db.prepare("SELECT name FROM pragma_table_info('routines')").all() as Array<{ name: string }>
  const routineModelPresent = new Set(routineModelCols.map((c) => c.name))
  for (const [col, ddl] of [
    ['provider_id', 'ALTER TABLE routines ADD COLUMN provider_id TEXT'],
    ['model', 'ALTER TABLE routines ADD COLUMN model TEXT'],
    ['thinking', 'ALTER TABLE routines ADD COLUMN thinking TEXT']
  ] as const) {
    if (!routineModelPresent.has(col)) db.exec(ddl)
  }
  // fase 10 (correzione C5): il motivo di uno SKIPPED di gruppo (il giro
  // sospeso per limite d'uso del provider) vive accanto all'esito
  const turnCols = db.prepare("SELECT name FROM pragma_table_info('group_turns')").all() as Array<{ name: string }>
  if (!turnCols.some((c) => c.name === 'reason')) db.exec('ALTER TABLE group_turns ADD COLUMN reason TEXT')
  // fase 0.3.1001 (M4): lo scope delle grant (readOnly = solo le letture di
  // un server MCP, ricontrollate sulle annotazioni a ogni chiamata)
  const grantCols = db.prepare("SELECT name FROM pragma_table_info('grants')").all() as Array<{ name: string }>
  if (!grantCols.some((c) => c.name === 'scope')) db.exec('ALTER TABLE grants ADD COLUMN scope TEXT')
  // fase use-app (U3): expires_at — la scadenza dei permessi «per 10 minuti»;
  // e la rimozione dei grants di use-app per AZIONE (le nuove chiavi sono
  // app:<Nome> e url:<host>: i vecchi target davano il permesso di digitare
  // in qualunque app, Homun compreso)
  if (!grantCols.some((c) => c.name === 'expires_at')) db.exec('ALTER TABLE grants ADD COLUMN expires_at INTEGER')
  // U7 (fase prima-release): le concessioni valgono per IL BOT — agent_id
  // NULL = «tutti i bot» (le righe di oggi); i doppioni si fondono e l'indice
  // UNICO li rende impossibili in futuro
  if (!grantCols.some((c) => c.name === 'agent_id')) db.exec('ALTER TABLE grants ADD COLUMN agent_id TEXT')
  dedupeGrants()
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_grants_unique ON grants(tool, target, coalesce(scope,''), coalesce(agent_id,''))")
  migrateUseAppActionGrants()
  // S1 (fase squadra-sicurezza): i grant di missione col formato vecchio
  // (senza la squadra nel target) si revocano alla migrazione
  revokeLegacyMissionGrants()
  // fase use-app · ritocchi (R5): all'apertura i grant già scaduti si cancellano
  purgeExpiredGrants()
  // fase 16b (S1.2): il flag del riepilogo di chiusura del coordinatore
  const groupMsgCols = db.prepare("SELECT name FROM pragma_table_info('group_messages')").all() as Array<{ name: string }>
  if (!groupMsgCols.some((c) => c.name === 'summary')) db.exec('ALTER TABLE group_messages ADD COLUMN summary INTEGER DEFAULT 0')
  // A1 (fase centro-autorizzazioni): la tabella approvals torna a vivere come
  // INDICE delle richieste pendenti del centro — la riga punta alla ENTRY
  // della card (entry_id, chiave primaria: il costo del join è una lettura
  // per richiesta, non una passata sui transcript) e l'indice su status fa
  // sì che il costo dipenda dal numero delle richieste, non dalle chat
  const approvalCols = db.prepare("SELECT name FROM pragma_table_info('approvals')").all() as Array<{ name: string }>
  if (!approvalCols.some((c) => c.name === 'entry_id')) db.exec('ALTER TABLE approvals ADD COLUMN entry_id INTEGER')
  db.exec('CREATE INDEX IF NOT EXISTS idx_approvals_status ON approvals(status)')
  // A2 (fase approvazioni-chiare): il REGISTRO — la riga di una decisione
  // dice QUANDO (decided_at), COME (decision allow/deny/expired + mode) e DA
  // DOVE (decided_via chat/center/notification/expired). Le righe vecchie
  // restano coi campi vuoti: la UI dice «decisione precedente al registro».
  // L'indice su decided_at tiene la query del registro al costo del limite.
  for (const [col, ddl] of [
    ['decided_at', 'ALTER TABLE approvals ADD COLUMN decided_at INTEGER'],
    ['decision', 'ALTER TABLE approvals ADD COLUMN decision TEXT'],
    ['mode', 'ALTER TABLE approvals ADD COLUMN mode TEXT'],
    ['decided_via', 'ALTER TABLE approvals ADD COLUMN decided_via TEXT']
  ] as const) {
    if (!approvalCols.some((c) => c.name === col)) db.exec(ddl)
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_approvals_decided ON approvals(decided_at)')
  // A2: le chiamate passate da sole (grant o regola) si segnano nell'indice
  // dell'uso con allowed_by ('grant <id>' | 'rule <tool>'): niente tabelle
  // nuove, l'indice basta — e le letture innocue non lasciano traccia
  const toolUseCols = db.prepare("SELECT name FROM pragma_table_info('tool_use')").all() as Array<{ name: string }>
  if (!toolUseCols.some((c) => c.name === 'allowed_by')) db.exec('ALTER TABLE tool_use ADD COLUMN allowed_by TEXT')
  db.exec('CREATE INDEX IF NOT EXISTS idx_tool_use_allowed ON tool_use(allowed_by, at)')
  // K2 (fase team-bot): le colonne dell'archiviazione/eliminazione morbide
  // dei team, per i DB esistenti
  const groupCols = db.prepare("SELECT name FROM pragma_table_info('groups')").all() as Array<{ name: string }>
  if (!groupCols.some((c) => c.name === 'archived_at')) db.exec('ALTER TABLE groups ADD COLUMN archived_at INTEGER')
  if (!groupCols.some((c) => c.name === 'deleted_at')) db.exec('ALTER TABLE groups ADD COLUMN deleted_at INTEGER')
  // B4 (fase b20-bug): l'archivio della LIBRERIA — la colonna `archived` di
  // library_items per i DB esistenti (CREATE TABLE IF NOT EXISTS non la
  // aggiunge). Additiva come le altre: SOLO se manca, mai DROP o ricreazioni;
  // i record di prima restano col default 0 = NON archiviati
  const libraryCols = db.prepare("SELECT name FROM pragma_table_info('library_items')").all() as Array<{ name: string }>
  if (!libraryCols.some((c) => c.name === 'archived')) db.exec('ALTER TABLE library_items ADD COLUMN archived INTEGER DEFAULT 0')
  // Q1 (fase squadra): l'autonomia della squadra — le squadre esistenti (e i
  // valori NULL dei DB appena migrati) valgono 'box', il default della spec
  migrateGroupAutonomy(db)
  // PL3: il backfill dei tool-call GIÀ registrati (idempotente, una volta)
  try {
    backfillToolUse(db)
  } catch { /* entries assente in un db nuovo: non c'è niente da copiare */ }
  // fase 16b (S1.1, migrazione): ogni gruppo esistente ha un coordinatore
  // (created_by se è ancora membro, altrimenti il primo membro); idempotente
  migrateGroupCoordinators()
  return db
}

let _db: DatabaseSync | null = null
export function db(): DatabaseSync {
  if (!_db) _db = open()
  return _db
}

// ---- settings ----
export function getSetting<T>(key: string, fallback: T): T {
  const row = db().prepare('SELECT value FROM settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined
  return row ? (JSON.parse(row.value) as T) : fallback
}

export function setSetting(key: string, value: unknown): void {
  db()
    .prepare('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, JSON.stringify(value))
}

/** Rimuove un setting (fase 6: migrazione della chiave del vault elimina il vecchio). */
export function deleteSetting(key: string): void {
  db().prepare('DELETE FROM settings WHERE key = ?').run(key)
}

// ---- agents ----
interface AgentRow {
  id: string; name: string; description: string; provider_id: string | null
  model: string | null; status: string; unread: number; created_at: number
  created_by?: string | null; section?: string | null
  /** fase 12: il padre, se questa riga è un sottoagente (bot figlio nascosto) */
  parent_id?: string | null
  /** fase 16: l'aspetto della mascotte (JSON {"family":"…","color":"…"}, NULL = predefinito) */
  avatar?: string | null
  /** fase 18b (H3): livello di ragionamento ('default' = la 18a) */
  thinking?: string | null
  /** B2 (fase beta.4): il nome scritto nel dialogo «Nuovo» (il bot può cambiarselo solo finché resta questo) */
  birth_name?: string | null
  /** K2 (fase team-bot): archiviazione / eliminazione morbide (NULL = attivo) */
  archived_at?: number | null
  deleted_at?: number | null
}

/** fase 16: parse dell'avatar salvato — un JSON ROTTO diventa null (predefinito), mai un crash. */
function parseAvatar(json: string | null | undefined): Agent['avatar'] {
  if (!json) return null
  try {
    const v = JSON.parse(json) as { family?: unknown; color?: unknown }
    if (typeof v.family === 'string' && typeof v.color === 'string') {
      return { family: v.family as AgentAvatar['family'], color: v.color as AgentAvatar['color'] }
    }
    return null
  } catch {
    return null
  }
}

function rowToAgent(r: AgentRow): Agent {
  return {
    id: r.id, name: r.name, description: r.description, providerId: r.provider_id,
    model: r.model, status: r.status as Agent['status'], unread: r.unread, createdAt: r.created_at,
    createdBy: r.created_by ?? null, section: r.section ?? null,
    parentId: r.parent_id ?? null, avatar: parseAvatar(r.avatar),
    thinking: (r.thinking as Agent['thinking']) ?? 'default',
    birthName: r.birth_name ?? null,
    archivedAt: r.archived_at ?? null,
    deletedAt: r.deleted_at ?? null
  }
}

/**
 * Fase 12 (punto 1): il roster ESCLUDE i figli (WHERE parent_id IS NULL) —
 * così restano protetti senza modifiche la sidebar, list_agents, i gruppi,
 * mainAgentOf, la destinazione di send_to_agent, l'onboarding, il tray e gli
 * orfani del browser (che il boot completa con allSubagentIds). getAgent(id)
 * continua a trovarli.
 * X1 (fase sicurezza-beta16): il roster esclude ANCHE i rimossi
 * (archived_at/deleted_at): un bot archiviato o eliminato non è più un
 * destinatario, non compare nei tool né nelle note di sistema e non lavora.
 */
export function listAgents(): Agent[] {
  const rows = db().prepare(
    'SELECT * FROM agents WHERE parent_id IS NULL AND archived_at IS NULL AND deleted_at IS NULL ORDER BY created_at'
  ).all() as unknown as AgentRow[]
  return rows.map(rowToAgent)
}

/**
 * X1 (fase sicurezza-beta16): il roster COMPLETO, rimossi compresi — la strada
 * ESPLICITA per chi li deve vedere davvero: la sezione «Archiviati» della UI
 * (agents:list), la pulizia dei 30 giorni (expiredRemovedAgentIds lavora già
 * per conto suo) e il ripristino. Nessun altro uso.
 */
export function listAgentsIncludingRemoved(): Agent[] {
  const rows = db().prepare('SELECT * FROM agents WHERE parent_id IS NULL ORDER BY created_at').all() as unknown as AgentRow[]
  return rows.map(rowToAgent)
}

/**
 * Fase 19b (T4): la FAMIGLIA di un proprietario — lui e i suoi FIGLI (i figli
 * sono righe di agents con parent_id, escluse dal roster). Serve al feed
 * «Attività»: i comandi dei figli compaiono col nome di chi li ha fatti.
 */
export function familyAgents(ownerId: string): Array<{ id: string; name: string }> {
  return db()
    .prepare('SELECT id, name FROM agents WHERE id = ? OR parent_id = ?')
    .all(ownerId, ownerId) as Array<{ id: string; name: string }>
}

export function getAgent(id: string): Agent | null {
  const r = db().prepare('SELECT * FROM agents WHERE id = ?').get(id) as AgentRow | undefined
  return r ? rowToAgent(r) : null
}

/**
 * Opzioni di creazione (fase 10): creatore e sezione della sidebar.
 * Fase 12: parentId fa della riga un BOT FIGLIO (sottoagente nascosto), con
 * un id imposto dal chiamante (`sub_<8 hex>`).
 */
export interface CreateAgentOpts {
  createdBy?: string
  section?: string
  parentId?: string
  /** solo per i figli: l'id `sub_…` generato dal chiamante */
  id?: string
  /** B2 (fase beta.4): il nome scritto nel dialogo «Nuovo» (update_self lo cambia solo finché è ancora questo) */
  birthName?: string
}

export function createAgent(name: string, description = '', opts: CreateAgentOpts = {}): Agent {
  const id = opts.id ?? 'agent_' + crypto.randomUUID().slice(0, 8)
  const now = Date.now()
  db()
    .prepare('INSERT INTO agents(id, name, description, status, created_at, created_by, section, parent_id, birth_name) VALUES(?,?,?,?,?,?,?,?,?)')
    .run(id, name, description, 'idle', now, opts.createdBy ?? null, opts.section ?? '', opts.parentId ?? null, opts.birthName ?? null)
  return {
    id, name, description, providerId: null, model: null, status: 'idle', unread: 0, createdAt: now,
    createdBy: opts.createdBy ?? null, section: opts.section ?? '', parentId: opts.parentId ?? null,
    birthName: opts.birthName ?? null
  }
}

export function updateAgent(
  id: string,
  patch: Partial<Pick<Agent, 'name' | 'description' | 'providerId' | 'model' | 'status' | 'unread' | 'section' | 'avatar' | 'thinking'>>
): void {
  const a = getAgent(id)
  if (!a) return
  db()
    .prepare('UPDATE agents SET name=?, description=?, provider_id=?, model=?, status=?, unread=?, section=?, avatar=?, thinking=? WHERE id=?')
    .run(
      patch.name ?? a.name, patch.description ?? a.description,
      // fase 16c (C3.3): providerId/model NULL sono VALIDI («Come gli altri»):
      // si distinguono da "assente" — ?? non andrebbe bene
      patch.providerId !== undefined ? patch.providerId : a.providerId,
      patch.model !== undefined ? patch.model : a.model,
      patch.status ?? a.status, patch.unread ?? a.unread,
      patch.section ?? a.section ?? '',
      // fase 16: null torna al predefinito (colonna NULL)
      patch.avatar === undefined ? (a.avatar ? JSON.stringify(a.avatar) : null) : patch.avatar === null ? null : JSON.stringify(patch.avatar),
      // fase 18b (H3): 'default' o assente = la 18a (mai NULL: la colonna ha DEFAULT)
      patch.thinking ?? a.thinking ?? 'default',
      id
    )
}

// ---- K2 (fase team-bot): archiviazione ed eliminazione morbide ----

/** Segna il momento dell'archiviazione (null = di nuovo attivo). */
export function setAgentArchived(id: string, at: number | null): void {
  db().prepare('UPDATE agents SET archived_at = ? WHERE id = ?').run(at, id)
}

/** Segna il momento dell'eliminazione morbida (null = ripristinato). */
export function setAgentDeleted(id: string, at: number | null): void {
  db().prepare('UPDATE agents SET deleted_at = ? WHERE id = ?').run(at, id)
}

/**
 * K2: le routine del bot archiviato si METTONO IN PAUSA (enabled = 0) —
 * niente si perde e al Ripristina restano spente: decide l'utente se
 * riaccenderle. (È la pausa esplicita, NON paused_for_away: quella si
 * riaccende da sola quando l'utente torna.)
 */
export function pauseRoutinesOfAgent(agentId: string): void {
  db().prepare('UPDATE routines SET enabled = 0 WHERE agent_id = ?').run(agentId)
}

/**
 * K2: gli id dei bot eliminati che hanno superato i 30 giorni di recupero —
 * la pulizia li cancella DAVVERO. Il tempo passa da `now` (orologio finto
 * nei test).
 */
export function expiredRemovedAgentIds(now: number): string[] {
  return (
    db()
      .prepare('SELECT id FROM agents WHERE deleted_at IS NOT NULL AND deleted_at <= ?')
      .all(now - REMOVED_RETENTION_MS) as Array<{ id: string }>
  ).map((r) => r.id)
}

/** K2: la finestra di recupero dell'eliminazione (il cestino del Mac). */
export const REMOVED_RETENTION_MS = 30 * 24 * 3_600_000

/**
 * Fase 12 (punto 1): il loop registra qui il suo interrupt, così deleteAgent
 * può FERMARE i figli di un padre eliminato senza importare il loop (ciclo).
 * Nei test si registra una funzione finta.
 */
let agentStopper: ((agentId: string) => void) | null = null

export function setAgentStopperForDaemon(fn: ((agentId: string) => void) | null): void {
  agentStopper = fn
}

/**
 * Elimina un agente e tutto ciò che gli appartiene. Fase 16b (S1.1): torna i
 * gruppi che hanno dovuto eleggere un nuovo coordinatore (il chiamante scrive
 * la riga di sistema nel gruppo).
 */
export function deleteAgent(id: string): Array<{ groupId: number; coordinatorId: string }> {
  // fase 5 (residuo 0d): si rimuove solo un agente ESISTENTE (il path della
  // directory si costruisce dal suo id, mai da input libero)
  if (!getAgent(id)) return []
  // fase 16b (S1.1): i gruppi di cui era coordinatore eleggono il primo
  // membro rimasto — la lista torna al chiamante per le righe di sistema
  const coordinated = groupsOfMember(id).map((g) => g.id)
  const elections: Array<{ groupId: number; coordinatorId: string }> = []
  // fase 12 (punto 1): i FIGLI muoiono col padre — turno fermato, coda
  // svuotata, righe agents/entry/subagents eliminate. I file del box NON si
  // toccano mai: la home del figlio è quella del padre (il volume è suo)
  const childRows = db().prepare('SELECT id FROM subagents WHERE parent_id = ?').all(id) as Array<{ id: string }>
  for (const child of childRows) {
    agentStopper?.(child.id)
    db().prepare('DELETE FROM jobs WHERE agent_id = ?').run(child.id)
    db().prepare('DELETE FROM agents WHERE id=?').run(child.id)
    db().prepare('DELETE FROM entries WHERE agent_id=?').run(child.id)
    db().prepare('DELETE FROM subagents WHERE id=?').run(child.id)
  }
  // fase 7 (residuo 0c): pulizia di tutto ciò che resta dell'agente — le
  // routine (con i loro setting trigger.seen.<id>, altrimenti orfani nei
  // settings) e le righe outbox trattenute; le entry muoiono col DELETE sotto
  for (const r of db().prepare('SELECT id FROM routines WHERE agent_id = ?').all(id) as Array<{ id: number }>) {
    db().prepare('DELETE FROM settings WHERE key = ?').run(`trigger.seen.${r.id}`)
  }
  // fase memoria-engramma · correzioni 2 (R2): anche TUTTI i job del bot, in
  // OGNI stato — cancelAgentJobs (chiamata prima, da agents:delete e dal tool
  // delete_agent) porta via solo i queued/leased: i done/failed restavano per
  // sempre, e i user-message portano il TESTO del messaggio nel payload.
  // Il job memory-forget-agent non esiste ancora: i due chiamanti lo accodano
  // DOPO deleteAgent (api.ts agents:delete e tools.ts delete_agent), e così
  // sopravvive a questo DELETE
  db().prepare('DELETE FROM jobs WHERE agent_id = ?').run(id)
  db().prepare('DELETE FROM routines WHERE agent_id = ?').run(id)
  // fase cartelle-mac (CM1): le cartelle del Mac collegate al bot vanno via con lui
  clearAgentFolders(id)
  db().prepare('DELETE FROM outbox WHERE agent_id = ?').run(id)
  // fase 10: l'agente esce dai gruppi (i gruppi restano, senza di lui).
  // fase 16b (S1.1): chi perde il coordinatore ne elegge un altro (primo
  // membro rimasto)
  db().prepare('DELETE FROM group_members WHERE agent_id = ?').run(id)
  db().prepare('DELETE FROM group_cursors WHERE agent_id = ?').run(id)
  for (const gid of coordinated) {
    const r = ensureGroupCoordinator(gid)
    if (r.changed && r.coordinatorId) elections.push({ groupId: gid, coordinatorId: r.coordinatorId })
  }
  db().prepare('DELETE FROM agents WHERE id=?').run(id)
  db().prepare('DELETE FROM entries WHERE agent_id=?').run(id)
  // memoria e skill su disco non restano orfane
  try {
    rmSync(join(dataDir(), 'agents', id), { recursive: true, force: true })
  } catch {
    // directory assente o non eliminabile: le righe sono già via
  }
  return elections
}

/**
 * Fase 12 (punto 1): il padre di un id, se quella riga è un FIGLIO (null per
 * i bot normali o per id sconosciuti).
 */
export function subagentParentOf(id: string): Agent | null {
  const a = getAgent(id)
  return a?.parentId ? getAgent(a.parentId) : null
}

/**
 * Fase 12 (punto 1): il messaggio di rifiuto per un id di figlio passato a un
 * tool/RPC che vuole un BOT (update_agent, delete_agent, send_to_agent, gruppi,
 * routine). null se l'id non è un figlio.
 */
export function subagentRefusal(id: string): string | null {
  const parent = subagentParentOf(id)
  // fase 17c (C3): il rifiuto arriva sia al modello (result dei tool, inglese)
  // sia alla UI (routine sui sottoagenti): subagentRefusalUi dà l'UiText
  return parent ? `${id} is not a bot: it is a subagent of ${parent.name}` : null
}

/** Fase 17c (C3): l'UiText del rifiuto per la UI (stesso controllo di subagentRefusal). */
export function subagentRefusalUi(id: string): import('../../shared/types').UiText | null {
  const parent = subagentParentOf(id)
  if (!parent) return null
  return ui(UI.rpcNotABot, { id, parent: parent.name })
}

// ---- X1 (fase sicurezza-beta16): i bot rimossi stanno fermi ----

/**
 * X1: la guardia — true se la riga è un bot RIMOSSO (archived_at o deleted_at)
 * o il FIGLIO di un padre rimosso (i sottoagenti seguono il padre). false per
 * i vivi e per gli id sconosciuti (quelli non sono «rimossi»: spariti).
 */
export function agentIsRemoved(id: string): boolean {
  return agentRemoved(getAgent(id), getAgent)
}

/**
 * X1: il rifiuto per un id di bot RIMOSSO passato a un tool che vuole un bot
 * (send_to_agent, gruppi): «questo bot non è disponibile». null se il bot non
 * è rimosso (vivo, figlio o sconosciuto: quelli hanno i loro rifiuti).
 */
export function removedAgentRefusal(id: string): string | null {
  return removedAgentRefusalOf(getAgent(id))
}

// ---- transcript (event-sourced) ----
export interface AppendEntry {
  agentId: string
  kind: TranscriptEntry['kind']
  role: TranscriptEntry['role']
  content: string
  meta?: Record<string, unknown>
}

export function appendEntry(e: AppendEntry): TranscriptEntry {
  const now = Date.now()
  const r = db()
    .prepare('INSERT INTO entries(agent_id, kind, role, content, meta, created_at) VALUES(?,?,?,?,?,?)')
    .run(e.agentId, e.kind, e.role, e.content, e.meta ? JSON.stringify(e.meta) : null, now)
  const id = Number(r.lastInsertRowid)
  // PL3 (fase plugin): ogni tool-call finisce anche nell'INDICE dell'uso
  // (la tabella «Collegati» legge solo quello, mai i transcript); un errore
  // qui non deve perdere la voce del transcript
  if (e.kind === 'tool-call') {
    try {
      recordToolUse(db(), { entryId: id, tool: e.content, agentId: e.agentId, at: now })
    } catch { /* l'indice si riempirà col backfill */ }
  }
  return { id, agentId: e.agentId, kind: e.kind, role: e.role, content: e.content, meta: e.meta ?? null, createdAt: now }
}

export function getEntries(agentId: string, afterId = 0): TranscriptEntry[] {
  const rows = db()
    .prepare('SELECT * FROM entries WHERE agent_id = ? AND id > ? ORDER BY id')
    .all(agentId, afterId) as Array<{ id: number; agent_id: string; kind: string; role: string; content: string; meta: string | null; created_at: number }>
  return rows.map((r) => ({
    id: r.id, agentId: r.agent_id, kind: r.kind as TranscriptEntry['kind'], role: r.role as TranscriptEntry['role'],
    content: r.content, meta: r.meta ? JSON.parse(r.meta) : null, createdAt: r.created_at
  }))
}

export function updateEntryContent(id: number, content: string): void {
  db().prepare('UPDATE entries SET content = ? WHERE id = ?').run(content, id)
}

export function updateEntryMeta(id: number, meta: Record<string, unknown>): void {
  db().prepare('UPDATE entries SET meta = ? WHERE id = ?').run(JSON.stringify(meta), id)
}

/**
 * Fase risposta (R6): la entry dello stream (kind 'thinking') DIVENTA la
 * risposta (kind 'send-message') con lo STESSO id — la bolla della diretta
 * non salta e non raddoppia in chat. Il meta si aggiorna a parte con
 * updateEntryMeta (qui cambia solo la natura della riga).
 */
export function updateEntryKindRole(id: number, kind: TranscriptEntry['kind'], role: TranscriptEntry['role']): void {
  db().prepare('UPDATE entries SET kind = ?, role = ? WHERE id = ?').run(kind, role, id)
}

// ---- grants (standing grants come l'originale) ----
/**
 * Fase 0.3.1001 (M4): scope di una grant. Assente/null = grant piena (il
 * "Consenti sempre" di sempre); 'readOnly' = copre SOLO i tool con
 * readOnlyHint true e destructiveHint diverso da true, controllati a OGNI
 * chiamata sulle annotazioni correnti (grant `mcp__<server>__*`).
 */
export interface Grant {
  id: number
  tool: string
  target: string
  createdAt: number
  scope?: 'readOnly' | null
  /** fase use-app (U3): scadenza dei permessi a tempo («per 10 minuti»); null = per sempre */
  expiresAt?: number | null
  /** U7 (fase prima-release): il bot per cui vale la concessione; null = tutti i bot (le righe di oggi) */
  agentId?: string | null
}

/**
 * Fase use-app (U3): rimuove i grants di use-app salvati col target AZIONE
 * (type, key, click, double_click, right_click, open_app) dalle versioni di
 * prima: autorizzavano a digitare in qualunque app. Idempotente — quei target
 * non possono più esistere nel formato nuovo (app:<Nome>, url:<host>).
 */
export function migrateUseAppActionGrants(): { removed: number } {
  const rows = db().prepare('SELECT id FROM grants WHERE tool = ? AND target IN (?,?,?,?,?,?)')
    .all('use-app', 'type', 'key', 'click', 'double_click', 'right_click', 'open_app') as Array<{ id: number }>
  for (const r of rows) db().prepare('DELETE FROM grants WHERE id=?').run(r.id)
  return { removed: rows.length }
}

/**
 * S1 (fase squadra-sicurezza): revoca alla migrazione i grant di missione
 * creati col FORMATO VECCHIO da applyMissionGrant (fase squadra Q2), che non
 * portavano la squadra nel target e valevano in qualunque turno del bot:
 * `site:<host>` (anche a host vuoto) per i tool del browser e `*` per i tool
 * di squadra. Si riconoscono CON CERTEZZA perché nessun altro percorso crea
 * quelle righe: «Consenti sempre» non ha scadenza, «Consenti per 10 minuti»
 * (solo use-app) dura 10 minuti esatti e le grant dei comandi hanno chiavi
 * esatte — un expires_at ESATTAMENTE 8 ore (MISSION_GRANT_MS) dopo created_at
 * è solo di applyMissionGrant. La fusione di una missione SU una grant
 * «per sempre» pre-esistente resta a scadenza NULL (addGrant): quella riga è
 * indistinguibile dalla concessione dell'utente e non si tocca. Idempotente:
 * nel formato nuovo (squad:<gid>|…) questi target non esistono più.
 *
 * S3 (fase squadra-sicurezza-2): revoca anche i grant col formato DELLA FASE
 * SCORSA per i tool il cui bersaglio ora è PRECISO — `squad:<gid>|*` per
 * update_group/update_agent/create_agent/create_group — riconoscibili CON
 * CERTEZZA dal prefisso `squad:` e dal tool (solo applyMissionGrant crea
 * target con prefisso squad:, e da questa fase quei tool non hanno più target
 * `|*`: update_group/update_agent portano group:/agent: e create_* non hanno
 * più nessun grant). Idempotente: le righe nuove (squad:<gid>|group:<gid>,
 * squad:<gid>|agent:<id>) non finiscono con `|*` e restano.
 */
export function revokeLegacyMissionGrants(): { removed: number } {
  const squadTools = ['send_to_agent', 'create_agent', 'create_group', 'update_group', 'update_agent', 'delete_agent']
  const rows = [
    ...db().prepare("SELECT id FROM grants WHERE tool LIKE 'browser\\_%' ESCAPE '\\' AND target LIKE 'site:%'").all() as Array<{ id: number }>,
    ...db().prepare('SELECT id FROM grants WHERE tool IN (?,?,?,?,?,?) AND target = ? AND expires_at IS NOT NULL AND expires_at - created_at = ?')
      .all(...squadTools, '*', MISSION_GRANT_MS) as Array<{ id: number }>,
    ...db().prepare("SELECT id FROM grants WHERE tool IN (?,?,?,?) AND target LIKE 'squad:%|*'")
      .all('update_group', 'update_agent', 'create_agent', 'create_group') as Array<{ id: number }>
  ]
  for (const r of rows) db().prepare('DELETE FROM grants WHERE id=?').run(r.id)
  return { removed: rows.length }
}

/**
 * Fase use-app · ritocchi (R5): i grant con scadenza PASSATA si CANCELLANO
 * (non solo si saltano): la pagina Approvazioni non mostra più permessi
 * «Scade: 02:11» già passati. Si chiude all'apertura del DB e a ogni lettura.
 */
export function purgeExpiredGrants(): void {
  db().prepare('DELETE FROM grants WHERE expires_at IS NOT NULL AND expires_at <= ?').run(Date.now())
}

export function listGrants(): Grant[] {
  purgeExpiredGrants()
  return db().prepare('SELECT id, tool, target, created_at AS createdAt, scope, expires_at AS expiresAt, agent_id AS agentId FROM grants').all() as unknown as Grant[]
}

/**
 * U7 (fase prima-release): i doppioni di (tool, target, scope, agent_id) si
 * fondono — resta la più VECCHIA, con la scadenza più LONTANO tra le sue
 * gemelle. Il database dell'utente aveva 15 righe per 8 concessioni.
 * K1 (correzioni): NULL = PER SEMPRE — la fusione di due righe uguali è NULL
 * se UNA delle due è NULL, altrimenti la scadenza più lontana.
 */
export function dedupeGrants(): { removed: number } {
  const rows = db().prepare('SELECT id, tool, target, created_at AS createdAt, scope, expires_at AS expiresAt, agent_id AS agentId FROM grants ORDER BY created_at, id').all() as unknown as Array<Grant & { id: number }>
  const keep = new Map<string, Grant & { id: number }>()
  let removed = 0
  for (const r of rows) {
    const key = `${r.tool}\u0000${r.target}\u0000${r.scope ?? ''}\u0000${r.agentId ?? ''}`
    const cur = keep.get(key)
    if (!cur) {
      keep.set(key, r)
      continue
    }
    // resta cur (la più vecchia: l'ordine la mette prima); K1: NULL = per
    // sempre — se UNA delle due è NULL la fusione è NULL, altrimenti vince
    // la scadenza più lontana
    if (r.expiresAt == null) {
      if (cur.expiresAt != null) {
        db().prepare('UPDATE grants SET expires_at = NULL WHERE id = ?').run(cur.id)
        cur.expiresAt = null
      }
    } else if (cur.expiresAt == null) {
      // cur è già «per sempre»: resta NULL
    } else if (r.expiresAt > cur.expiresAt) {
      db().prepare('UPDATE grants SET expires_at = ? WHERE id = ?').run(r.expiresAt, cur.id)
      cur.expiresAt = r.expiresAt
    }
    db().prepare('DELETE FROM grants WHERE id = ?').run(r.id)
    removed++
  }
  return { removed }
}

/**
 * U7: addGrant è IDEMPOTENTE (INSERT … ON CONFLICT DO UPDATE sull'indice
 * unico): ripetere «Consenti sempre» non crea doppioni; per le concessioni
 * A TEMPO la scadenza si ALLUNGA (vince la più lontana), per le altre non
 * cambia niente (created_at resta quello della prima).
 * K1 (correzioni): NULL = PER SEMPRE — se la riga che arriva o quella che
 * c'è è NULL la fusione è NULL (il «Consenti sempre» non può diventare a
 * tempo, né restarlo, per l'arrivo di una scadenza); altrimenti la più
 * lontana.
 */
export function addGrant(tool: string, target: string, scope?: 'readOnly', expiresAt?: number, agentId?: string | null): void {
  db().prepare(`INSERT INTO grants(tool, target, created_at, scope, expires_at, agent_id) VALUES(?,?,?,?,?,?)
    ON CONFLICT(tool, target, coalesce(scope,''), coalesce(agent_id,'')) DO UPDATE SET
      expires_at = CASE WHEN excluded.expires_at IS NULL OR grants.expires_at IS NULL THEN NULL
                        WHEN excluded.expires_at > grants.expires_at THEN excluded.expires_at
                        ELSE grants.expires_at END`)
    .run(tool, target, Date.now(), scope ?? null, expiresAt ?? null, agentId ?? null)
}

export function removeGrant(id: number): void {
  db().prepare('DELETE FROM grants WHERE id=?').run(id)
}

// ---- permissions ----
export function getPermissions(): PermissionsConfig {
  return getSetting<PermissionsConfig>('permissions', {
    default: 'needs_approval',
    rules: [
      // fase 3: i tool di comunicazione sono sempre consentiti (il gate non
      // serve: sono l'unico modo che il modello ha di parlare con l'utente e
      // non hanno effetti fuori dal transcript).
      // fase impostazioni (I4.5): anche message_user (i progressi della fase
      // risposta) — send_to_user resta (serve ai turni di GRUPPO)
      { tool: 'send_to_user', pattern: '*', mode: 'always_allow' },
      { tool: 'message_user', pattern: '*', mode: 'always_allow' },
      { tool: 'ask_user', pattern: '*', mode: 'always_allow' },
      { tool: 'draft_external', pattern: '*', mode: 'always_allow' },
      { tool: 'read-file', pattern: '*', mode: 'always_allow' },
      { tool: 'list-directory', pattern: '*', mode: 'always_allow' },
      { tool: 'write-file', pattern: '*', mode: 'needs_approval' },
      { tool: 'run-command', pattern: '*', mode: 'needs_approval' },
      { tool: 'use-app', pattern: 'screenshot', mode: 'always_allow' },
      { tool: 'use-app', pattern: '*', mode: 'needs_approval' },
      { tool: 'list-credentials', pattern: '*', mode: 'always_allow' },
      // fase 4: memoria e lettura skill toccano solo i file dell'agente (il
      // gate in permissions.check le consente comunque, anche con config
      // utente personalizzata); update_skill cambia il comportamento futuro
      // dell'agente → ask; update_state decide per azione (update-state.ts)
      { tool: 'update_memory', pattern: '*', mode: 'always_allow' },
      { tool: 'recall_memory', pattern: '*', mode: 'always_allow' },
      { tool: 'skill', pattern: '*', mode: 'always_allow' },
      { tool: 'update_skill', pattern: '*', mode: 'needs_approval' },
      // fase 5: il funnel dei connettori (search/offer) non ha effetti fuori
      // dal transcript; offer_connector è intercettato dal loop prima del gate
      { tool: 'search_connectors', pattern: '*', mode: 'always_allow' },
      { tool: 'offer_connector', pattern: '*', mode: 'always_allow' },
      // fase 7: i messaggi tra bot sono interni all'utente (send_to_agent è
      // intercettato dal loop; list_agents è una lettura del roster)
      { tool: 'send_to_agent', pattern: '*', mode: 'always_allow' },
      { tool: 'list_agents', pattern: '*', mode: 'always_allow' },
      // fase 8: la proposta di regola di auto-review crea SOLO una card (la
      // regola si salva al click dell'utente); è intercettata dal loop.
      // I task girano nella stessa coda dell'agente e update_task chiude con
      // un job TASK_DONE interno: nessun effetto fuori dal sistema
      { tool: 'propose_rule_change', pattern: '*', mode: 'always_allow' },
      { tool: 'create_task', pattern: '*', mode: 'always_allow' },
      { tool: 'update_task', pattern: '*', mode: 'always_allow' },
      // fase 12: i sottoagenti sono interni all'utente (il figlio è un agente
      // suo; spawn/check/message/stop e wake_parent sono intercettati dal loop
      // e non hanno effetti fuori dal sistema)
      { tool: 'spawn_subagent', pattern: '*', mode: 'always_allow' },
      { tool: 'check_subagent', pattern: '*', mode: 'always_allow' },
      { tool: 'message_subagent', pattern: '*', mode: 'always_allow' },
      { tool: 'stop_subagent', pattern: '*', mode: 'always_allow' },
      { tool: 'wake_parent', pattern: '*', mode: 'always_allow' },
      // fase 10: creare bot e gruppi nei turni dell'UTENTE parte senza card
      // (il loop forza la card nei turni automatici/di altri bot/di gruppo/
      // untrusted: permessi per origine, punto 1); aggiornare ed eliminare
      // bot chiede SEMPRE (update_agent dei PROPRI bot lo bypassa pre-gate,
      // delete_agent mai); i messaggi di gruppo sono interni all'utente
      { tool: 'create_agent', pattern: '*', mode: 'always_allow' },
      { tool: 'create_group', pattern: '*', mode: 'always_allow' },
      { tool: 'update_agent', pattern: '*', mode: 'needs_approval' },
      { tool: 'delete_agent', pattern: '*', mode: 'needs_approval' },
      { tool: 'update_group', pattern: '*', mode: 'needs_approval' },
      { tool: 'post_to_group', pattern: '*', mode: 'always_allow' },
      { tool: 'pass', pattern: '*', mode: 'always_allow' },
      // fase 11: i tool web sono letture (l'output è sempre dato non fidato:
      // blocco evidenza + contaminazione del turno); await_shell legge lo
      // stato dei COMANDI GIÀ approvati col gate di run-command; lo scambio
      // di file col Mac chiede SEMPRE (policy dedicata nel loop)
      { tool: 'web_search', pattern: '*', mode: 'always_allow' },
      { tool: 'web_fetch', pattern: '*', mode: 'always_allow' },
      { tool: 'await_shell', pattern: '*', mode: 'always_allow' },
      { tool: 'copy_to_box', pattern: '*', mode: 'needs_approval' },
      { tool: 'copy_from_box', pattern: '*', mode: 'needs_approval' },
      { tool: 'mcp__*', pattern: '*', mode: 'needs_approval' },
      // fase 14: la LIBRERIA è interna all'utente (documenti, grafici, file):
      // scrittura e lettura passano sempre; l'EXPORT chiede SEMPRE la card
      // (intercettato dal loop prima del gate, come lo scambio di file);
      // fill_credential ha la SUA card (mai auto-review); i contatti sono
      // visibili (find_contacts) ma salvarli chiede la card dell'utente
      { tool: 'write_document', pattern: '*', mode: 'always_allow' },
      { tool: 'edit_document', pattern: '*', mode: 'always_allow' },
      { tool: 'read_document', pattern: '*', mode: 'always_allow' },
      { tool: 'visualize', pattern: '*', mode: 'always_allow' },
      { tool: 'save_to_library', pattern: '*', mode: 'always_allow' },
      { tool: 'list_library', pattern: '*', mode: 'always_allow' },
      { tool: 'export_from_library', pattern: '*', mode: 'needs_approval' },
      { tool: 'fill_credential', pattern: '*', mode: 'needs_approval' },
      { tool: 'request_secure_input', pattern: '*', mode: 'always_allow' },
      { tool: 'find_contacts', pattern: '*', mode: 'always_allow' },
      { tool: 'save_contact', pattern: '*', mode: 'always_allow' }
    ]
  })
}

export function setPermissions(cfg: PermissionsConfig): void {
  setSetting('permissions', cfg)
}

// ---- providers ----
export function listProviders(): import('../../shared/types').ProviderConfig[] {
  return getSetting<import('../../shared/types').ProviderConfig[]>('providers', [])
}

export function saveProviders(ps: import('../../shared/types').ProviderConfig[]): void {
  setSetting('providers', ps)
}

// ---- routines (attività ricorrenti, come le "Routines" dell'originale) ----
// fase 6: trigger esteso in trigger_json (schedule every, connector_poll,
// webhook, presence_return); la colonna schedule resta il cron delle routine
// pre-fase 6 e dei trigger cron.

export interface Routine {
  id: number; agent_id: string; title: string; prompt: string
  schedule: string; enabled: number; last_run: number | null; created_at: number
  /** fase 4: descrizione e fuso orario (update_state), chi ha creato la routine */
  description?: string; timezone?: string; provenance?: 'user' | 'agent' | 'template'
  /** fase 6: trigger esteso (null = cron della colonna schedule) */
  trigger?: RoutineTrigger | null
  /** fase 6: 1 = in pausa perché l'utente è via (riattivata solo al rientro) */
  paused_for_away?: number
  /** fase 6: ultimo poll eseguito (trigger connector_poll) */
  last_poll?: number | null
  /** fase 18b (H7): modello PROPRIo (null = quello del bot) */
  providerId?: string | null
  model?: string | null
  thinking?: import('../../shared/types').ThinkingSetting | null
}

interface RoutineRow {
  id: number; agent_id: string; title: string; prompt: string; schedule: string
  enabled: number; last_run: number | null; created_at: number
  description?: string | null; timezone?: string | null; provenance?: string | null
  trigger_json?: string | null; paused_for_away?: number | null; last_poll?: number | null
  provider_id?: string | null; model?: string | null; thinking?: string | null
}

function rowToRoutine(r: RoutineRow): Routine {
  return {
    id: r.id, agent_id: r.agent_id, title: r.title, prompt: r.prompt, schedule: r.schedule,
    enabled: r.enabled, last_run: r.last_run, created_at: r.created_at,
    description: r.description ?? '', timezone: r.timezone ?? '',
    provenance: (r.provenance as Routine['provenance']) ?? 'user',
    trigger: r.trigger_json ? (JSON.parse(r.trigger_json) as RoutineTrigger) : null,
    paused_for_away: r.paused_for_away ?? 0,
    last_poll: r.last_poll ?? null,
    providerId: r.provider_id ?? null,
    model: r.model ?? null,
    thinking: (r.thinking as Routine['thinking']) ?? null
  }
}

export function listRoutines(agentId?: string): Routine[] {
  const q = agentId ? 'SELECT * FROM routines WHERE agent_id = ? ORDER BY id' : 'SELECT * FROM routines ORDER BY id'
  const rows = (agentId ? db().prepare(q).all(agentId) : db().prepare(q).all()) as unknown as RoutineRow[]
  return rows.map(rowToRoutine)
}

export function getRoutine(id: number): Routine | null {
  const r = db().prepare('SELECT * FROM routines WHERE id = ?').get(id) as RoutineRow | undefined
  return r ? rowToRoutine(r) : null
}

/** Campi opzionali alla creazione: le routine dell'agente (update_state) nascono in pausa con provenance 'agent' o 'template'. */
export interface CreateRoutineOpts {
  enabled?: number
  provenance?: 'user' | 'agent' | 'template'
  description?: string
  timezone?: string
  trigger?: RoutineTrigger
  /** fase 18b (H7): modello proprio (la RPC valida prima di arrivare qui) */
  providerId?: string | null
  model?: string | null
  thinking?: import('../../shared/types').ThinkingSetting | null
}

export function createRoutine(agentId: string, title: string, prompt: string, schedule: string, opts: CreateRoutineOpts = {}): Routine {
  const now = Date.now()
  const r = db()
    .prepare('INSERT INTO routines(agent_id, title, prompt, schedule, enabled, created_at, description, timezone, provenance, trigger_json, provider_id, model, thinking) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(
      agentId, title, prompt, schedule, opts.enabled ?? 1, now, opts.description ?? '', opts.timezone ?? '',
      opts.provenance ?? 'user', opts.trigger ? JSON.stringify(opts.trigger) : null,
      opts.providerId ?? null, opts.model ?? null, opts.thinking ?? null
    )
  return {
    id: Number(r.lastInsertRowid), agent_id: agentId, title, prompt, schedule,
    enabled: opts.enabled ?? 1, last_run: null, created_at: now,
    description: opts.description ?? '', timezone: opts.timezone ?? '', provenance: opts.provenance ?? 'user',
    trigger: opts.trigger ?? null, paused_for_away: 0, last_poll: null,
    providerId: opts.providerId ?? null, model: opts.model ?? null, thinking: opts.thinking ?? null
  }
}

export function updateRoutine(
  id: number,
  patch: Partial<Pick<Routine, 'enabled' | 'schedule' | 'title' | 'prompt' | 'description' | 'timezone' | 'provenance' | 'trigger' | 'paused_for_away' | 'providerId' | 'model' | 'thinking'>>
): void {
  const row = db().prepare('SELECT * FROM routines WHERE id = ?').get(id) as RoutineRow | undefined
  if (!row) return
  const cur = rowToRoutine(row)
  db()
    .prepare('UPDATE routines SET enabled=?, schedule=?, title=?, prompt=?, description=?, timezone=?, provenance=?, trigger_json=?, paused_for_away=?, provider_id=?, model=?, thinking=? WHERE id=?')
    .run(
      patch.enabled ?? cur.enabled, patch.schedule ?? cur.schedule, patch.title ?? cur.title,
      patch.prompt ?? cur.prompt, patch.description ?? cur.description ?? '', patch.timezone ?? cur.timezone ?? '',
      patch.provenance ?? cur.provenance ?? 'user',
      patch.trigger !== undefined ? (patch.trigger ? JSON.stringify(patch.trigger) : null) : (cur.trigger ? JSON.stringify(cur.trigger) : null),
      patch.paused_for_away ?? cur.paused_for_away ?? 0,
      patch.providerId !== undefined ? patch.providerId : cur.providerId ?? null,
      patch.model !== undefined ? patch.model : cur.model ?? null,
      patch.thinking !== undefined ? patch.thinking : cur.thinking ?? null,
      id
    )
}

export function touchRoutineRun(id: number): void {
  db().prepare('UPDATE routines SET last_run = ? WHERE id = ?').run(Date.now(), id)
}

/** Registra l'ultimo poll di un trigger connector_poll (il claim del poll). */
export function touchRoutinePoll(id: number, at: number): void {
  db().prepare('UPDATE routines SET last_poll = ? WHERE id = ?').run(at, id)
}

export function deleteRoutine(id: number): void {
  db().prepare('DELETE FROM routines WHERE id=?').run(id)
}

// ---- outbox (fase 6, finestre di consegna) ----

export interface OutboxRow {
  entry_id: number
  agent_id: string
  created_at: number
}

/** Trattiene l'entry di un messaggio send_to_user (consegnato alla prossima finestra). */
export function holdOutboxEntry(entryId: number, agentId: string, createdAt: number): void {
  db().prepare('INSERT OR REPLACE INTO outbox(entry_id, agent_id, created_at) VALUES(?,?,?)').run(entryId, agentId, createdAt)
}

/** Le entry trattenute di un agente, in ordine. */
export function heldOutboxForAgent(agentId: string): OutboxRow[] {
  return db().prepare('SELECT * FROM outbox WHERE agent_id = ? ORDER BY entry_id').all(agentId) as unknown as OutboxRow[]
}

/** Tutte le entry trattenute, raggruppate per agente (consegna a finestra). */
export function allHeldOutbox(): OutboxRow[] {
  return db().prepare('SELECT * FROM outbox ORDER BY agent_id, entry_id').all() as unknown as OutboxRow[]
}

/** Segna consegnata (rimuove dalla outbox). */
export function releaseOutboxEntry(entryId: number): void {
  db().prepare('DELETE FROM outbox WHERE entry_id = ?').run(entryId)
}

// ---- task thread (fase 8, §3bis L7) ----

export type TaskStatus = 'working' | 'needs_input' | 'done' | 'failed' | 'cancelled'

export interface Task {
  id: number
  agent_id: string
  title: string
  status: TaskStatus
  created_at: number
  updated_at: number
  summary: string | null
  /** fase 8 (B1): nato da un turno non fidato (altro bot o evento esterno) */
  untrusted?: number
  /** fase 8 (B1): nato da un turno automatico (routine/trigger): outbox e tetto urgent anche nei suoi turni */
  automatic?: number
}

interface TaskRow {
  id: number; agent_id: string; title: string; status: string
  created_at: number; updated_at: number; summary: string | null
  untrusted?: number | null
  automatic?: number | null
}

function rowToTask(r: TaskRow): Task {
  return {
    id: r.id, agent_id: r.agent_id, title: r.title,
    status: r.status as TaskStatus,
    created_at: r.created_at, updated_at: r.updated_at, summary: r.summary,
    untrusted: r.untrusted ?? 0,
    automatic: r.automatic ?? 0
  }
}

/** Origine del turno che crea il task (fase 8, correzione B1): si propaga a tutti i turni del task. */
export interface CreateTaskOpts {
  untrusted?: boolean
  automatic?: boolean
}

export function createTask(agentId: string, title: string, opts: CreateTaskOpts = {}): Task {
  const now = Date.now()
  const r = db()
    .prepare("INSERT INTO tasks(agent_id, title, status, created_at, updated_at, untrusted, automatic) VALUES(?,?, 'working', ?, ?, ?, ?)")
    .run(agentId, title, now, now, opts.untrusted ? 1 : 0, opts.automatic ? 1 : 0)
  return {
    id: Number(r.lastInsertRowid), agent_id: agentId, title, status: 'working', created_at: now, updated_at: now, summary: null,
    untrusted: opts.untrusted ? 1 : 0, automatic: opts.automatic ? 1 : 0
  }
}

export function getTask(id: number): Task | null {
  const r = db().prepare('SELECT * FROM tasks WHERE id = ?').get(id) as TaskRow | undefined
  return r ? rowToTask(r) : null
}

export function listTasks(agentId?: string): Task[] {
  const q = agentId ? 'SELECT * FROM tasks WHERE agent_id = ? ORDER BY id DESC' : 'SELECT * FROM tasks ORDER BY id DESC'
  const rows = (agentId ? db().prepare(q).all(agentId) : db().prepare(q).all()) as unknown as TaskRow[]
  return rows.map(rowToTask)
}

/**
 * Fase 8 (correzione B2): task APERTI (working o needs_input) di un agente —
 * crea_task rifiuta oltre il tetto (5): senza limite un modello crea catene
 * di task annidati che girano all'infinito.
 */
export const MAX_OPEN_TASKS = 5

export function openTasksOf(agentId: string): number {
  const r = db()
    .prepare("SELECT COUNT(*) AS n FROM tasks WHERE agent_id = ? AND status IN ('working', 'needs_input')")
    .get(agentId) as { n: number }
  return r.n
}

/** Aggiorna stato/summary (touch di updated_at); stato finale solo transizioni valide. */
export function updateTask(id: number, patch: Partial<Pick<Task, 'status' | 'summary'>>): Task | null {
  const cur = getTask(id)
  if (!cur) return null
  // i task chiusi non riaprono: done/failed/cancelled sono finali
  const nextStatus = patch.status ?? cur.status
  const closed = cur.status === 'done' || cur.status === 'failed' || cur.status === 'cancelled'
  const status = closed ? cur.status : nextStatus
  db()
    .prepare('UPDATE tasks SET status = ?, summary = ?, updated_at = ? WHERE id = ?')
    .run(status, patch.summary ?? cur.summary, Date.now(), id)
  return getTask(id)
}

// ---- fase 18a (E4): uso registrato dei modelli (i dati della pagina Uso e
// costi della 18b) — SOLO numeri: mai testo dei messaggi, mai chiavi ----

export interface ModelUsageRecord {
  at?: number
  agentId: string | null
  providerId: string
  providerKind: string
  model: string
  source: string
  input: number
  output: number
  cacheRead?: number
  cacheWrite?: number
  costUsd: number | null
}

/**
 * Una riga di uso per una chiamata completata (l'usage del chunk finale).
 * La chiama ogni chiamante di llmStream con la sua `source`; senza usage la
 * chiamata non si registra (fuori contratto: si è perso il chunk finale).
 */
export function recordModelUsage(rec: ModelUsageRecord): void {
  db()
    .prepare(
      `INSERT INTO model_usage(at, agent_id, provider_id, provider_kind, model, source, input, output, cache_read, cache_write, cost_usd)
       VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      rec.at ?? Date.now(), rec.agentId, rec.providerId, rec.providerKind, rec.model, rec.source,
      rec.input, rec.output, rec.cacheRead ?? 0, rec.cacheWrite ?? 0, rec.costUsd
    )
}

/** La chiave di raggruppamento di usage:summary (fase 18b, H6.1). */
export type UsageGroupBy = 'model' | 'agent' | 'source'

/**
 * L'aggregato in una finestra [fromMs, toMs] (facoltativi), per
 * provider_kind + model (default), bot o origine. costUsd è null solo se
 * TUTTE le righe del gruppo sono null; costPartial segnala i gruppi con
 * costo MISTO (alcune righe note, altre no — costo sottostimato, H0).
 */
export function modelUsageSummary(fromMs?: number, toMs?: number, groupBy: UsageGroupBy = 'model'): ModelUsageRow[] {
  const where = [
    ...(fromMs !== undefined ? ['mu.at >= ?'] : []),
    ...(toMs !== undefined ? ['mu.at <= ?'] : [])
  ]
  const params = [
    ...(fromMs !== undefined ? [fromMs] : []),
    ...(toMs !== undefined ? [toMs] : [])
  ]
  // fase 18b (H6.1): il gruppo per modello diventa provider_id + kind + model
  // (il prezzo personalizzato vive per providerId); per bot c'è il nome
  // (LEFT JOIN: le chiamate senza bot → null, etichetta «Sistema» nella UI)
  const dims =
    groupBy === 'agent' ? 'mu.agent_id' :
    groupBy === 'source' ? 'mu.source' :
    'mu.provider_id, mu.provider_kind, mu.model'
  const rows = db()
    .prepare(
      `SELECT mu.provider_id AS providerId, mu.provider_kind AS providerKind, mu.model AS model, mu.source AS source,
              mu.agent_id AS agentId, a.name AS agentName,
              COUNT(*) AS calls,
              SUM(mu.input) AS input, SUM(mu.output) AS output,
              SUM(mu.cache_read) AS cacheRead, SUM(mu.cache_write) AS cacheWrite,
              SUM(mu.cost_usd) AS knownCost, COUNT(mu.cost_usd) AS costRows
       FROM model_usage mu LEFT JOIN agents a ON a.id = mu.agent_id
       ${where.length ? ' WHERE ' + where.join(' AND ') : ''}
       GROUP BY ${dims}
       ORDER BY calls DESC`
    )
    .all(...params) as Array<{
      providerId: string | null; providerKind: string; model: string; source: string
      agentId: string | null; agentName: string | null
      calls: number; input: number; output: number; cacheRead: number; cacheWrite: number
      knownCost: number | null; costRows: number
    }>
  return rows.map((r) => ({
    calls: r.calls,
    input: r.input,
    output: r.output,
    cacheRead: r.cacheRead,
    cacheWrite: r.cacheWrite,
    // costo noto solo se ALMENO una riga lo aveva; le righe null non pesano
    costUsd: r.costRows > 0 ? (r.knownCost ?? 0) : null,
    // H0: righe MISTE (alcune con costo, altre no) → il totale è parziale
    costPartial: r.costRows > 0 && r.costRows < r.calls,
    providerId: groupBy === 'model' ? (r.providerId ?? '') : '',
    providerKind: groupBy === 'model' ? r.providerKind : '',
    model: groupBy === 'model' ? r.model : '',
    source: groupBy === 'source' ? r.source : '',
    agentId: groupBy === 'agent' ? r.agentId : null,
    agentName: groupBy === 'agent' ? r.agentName : null
  }))
}
