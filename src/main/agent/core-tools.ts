// Fase token (T1/T2): il NUCLEO piccolo (sempre nel prompt del turno) e i
// GRUPPI (come i namespace di OpenAI: il dettaglio arriva quando l'area si
// attiva, l'indice dei gruppi sta nella descrizione di find_tools). Prima
// (fase velocità S3) c'erano un elenco CORE di 32 tool e 19 differiti dietro
// use_tool: ora il nucleo del turno normale sono parlare/pc/web/memory/skill
// e TUTTO il resto vive in gruppi attivabili con find_tools({group}|{query}).
// Tutto PURO: nomi, partizioni stabili e testi.
import type { ToolDef } from './llm'

/**
 * Fase token (T1): gli strumenti SEMPRE nel prompt del turno normale. Il
 * computer di base (un QUALSIASI primo passo), il web in lettura, la facciata
 * memory (update_memory + recall_memory) e la ricerca. Verso il modello la
 * coppia update_memory/recall_memory appare come la facciata `memory`
 * (facades.ts): qui restano i nomi INTERNI. `pass` e `post_to_group` esistono
 * per costruzione nei turni di gruppo; `wake_parent` (figlio) lo aggiunge
 * l'assemblaggio del turno. Fase token · scoperta (R7.2): anche la facciata
 * `document` (write/read/edit_document) sta nel nucleo.
 */
export const CORE_TOOL_NAMES: ReadonlySet<string> = new Set([
  // parlare con l'utente (message_user fuori dai gruppi, send_to_user nei gruppi)
  'send_to_user',
  'message_user',
  'ask_user',
  // il computer
  'run-command',
  'read-file',
  'write-file',
  'list-directory',
  // il web in lettura
  'web_search',
  'web_fetch',
  // fase chat-limiti (CL3): le foto di una pagina letta, mostrate in chat
  'show_images',
  // la facciata memory (update_memory + recall_memory)
  'update_memory',
  'recall_memory',
  // fase token · scoperta (R7.2): la facciata document (write/read/edit) —
  // i documenti sono un'uscita frequente quanto un messaggio
  'write_document',
  'read_document',
  'edit_document',
  // le skill installate
  'skill',
  // B2 (fase beta.4): il proprio profilo (update_self) — disponibile a ogni
  // bot in ogni turno, come parlare e ricordare
  'update_self',
  // fase token · nucleo (R8.2): la delega è comportamento di base del bot
  // NORMALE (come Task/Agent in Claude Code, sempre caricato); nei turni di
  // gruppo la regola del turno lo esclude (GROUP_EXCLUDED_TOOLS) e nel figlio
  // la whitelist lo nega da sempre
  'spawn_subagent',
  // per costruzione nei turni di gruppo
  'pass',
  'post_to_group'
])

/**
 * Una voce dell'indice/gruppo: id, descrizione (≤ 90 caratteri), tool (nomi
 * INTERNI). Fase token · pari (R9.2): la guida (T4) non sta più qui — era
 * vuota per tutti i gruppi e nessuna guida arrivava al modello; la fonte è
 * groupGuides (prompts.ts), letta da assembleTurnTools.
 */
export interface ToolGroup {
  id: string
  description: string
  tools: ReadonlyArray<string>
}

/**
 * Fase token (T2): i GRUPPI, in ordine STABILE (l'ordine con cui i gruppi
 * attivati entrano in coda all'elenco del turno). I nomi sono INTERNI: verso
 * il modello la famiglia coperta da una facciata appare con il nome della
 * facciata (browser, document, task, memory) — la sostituzione la fa
 * l'assemblaggio del turno. `mcp:<server>` non sta qui: si costruisce dai
 * tool MCP del bot quando sono differiti (come oggi, ma per server).
 */
export const TOOL_GROUPS: ReadonlyArray<ToolGroup> = [
  {
    id: 'browser',
    description: 'Open and drive web pages: snapshot text with refs, click, type, takeover for logins.',
    tools: [
      'browser_open', 'browser_snapshot', 'browser_click', 'browser_type', 'browser_select',
      'browser_press_key', 'browser_back', 'browser_wait', 'browser_tabs', 'browser_screenshot',
      'browser_close', 'request_takeover', 'computer_observe', 'computer_act'
    ]
  },
  {
    // R7.2: write/read/edit_document (la facciata document) sono nel NUCLEO;
    // qui restano charts e libreria
    id: 'documents',
    description: 'Charts and the library of files the user keeps (document itself is a base tool).',
    tools: ['visualize', 'save_to_library', 'list_library', 'export_from_library']
  },
  {
    id: 'tasks',
    description: 'Long work: task threads, routine state, background shells.',
    tools: ['create_task', 'update_task', 'update_state', 'await_shell']
  },
  {
    id: 'credentials',
    description: 'The vault: list saved logins, fill them into pages, save new ones securely.',
    tools: ['list-credentials', 'fill_credential', 'request_secure_input']
  },
  {
    id: 'outside',
    description: 'Outbound drafts (email, messages), the user contacts, saving new contacts.',
    tools: ['draft_external', 'find_contacts', 'save_contact']
  },
  {
    // fase token · nucleo (R8.2): spawn_subagent sta nel NUCLEO del bot
    // normale; il gruppo resta per seguire i figli già lanciati (e si attiva
    // da solo quando ce n'è almeno uno aperto o arriva SUBAGENTS_DONE)
    id: 'subagents',
    description: 'Check, message or stop the subagents you started (spawn is a base tool).',
    tools: ['check_subagent', 'message_subagent', 'stop_subagent']
  },
  {
    id: 'bots',
    description: 'The other bots and groups: list, create, update, delete, message them.',
    tools: ['list_agents', 'create_agent', 'update_agent', 'delete_agent', 'create_group', 'update_group', 'send_to_agent']
  },
  {
    id: 'connectors',
    description: 'Search apps and services, propose connectors, add MCP servers and plugins.',
    tools: ['search_connectors', 'offer_connector', 'add_mcp_server', 'install_plugin', 'offer_mcp_window', 'offer_enable_plugin']
  },
  {
    id: 'apps',
    description: 'use-app: drive apps on the user own Mac with their account.',
    tools: ['use-app']
  },
  {
    // fase cartelle-mac (CM2–CM4, CM6): i file del Mac dell'utente, nelle cartelle
    // collegate al bot (CM1) — fuori dal box: cerca_file e leggi_file sono
    // letture, scrivi_file chiede sempre la sua card, comando_mac gira sul Mac
    // dentro la sua sandbox (approvazione a due livelli)
    id: 'mac',
    description: 'Files on the user Mac: search, read, write linked folders; shell commands.',
    tools: ['cerca_file', 'leggi_file', 'scrivi_file', 'comando_mac']
  },
  {
    id: 'admin',
    description: 'Skills, permission rules, file exchange with the user Mac (the box).',
    tools: ['update_skill', 'propose_rule_change', 'copy_to_box', 'copy_from_box']
  },
  {
    // fase memoria-engramma (M5): il richiamo delle conversazioni — dietro
    // find_tools, mai nel nucleo (budget della fase token)
    id: 'history',
    description: 'Search and re-read past conversations: what the user and the bots said.',
    tools: ['search_history', 'read_history']
  }
]

/** Il gruppo builtin (TOOL_GROUPS) che contiene un nome interno, o null. */
export function builtinGroupOf(internalName: string): ToolGroup | null {
  return TOOL_GROUPS.find((g) => g.tools.includes(internalName)) ?? null
}

/**
 * La divisione nucleo/gruppi di un elenco di tool (puro, ordine stabile):
 * l'input sono gli integrati del turno DOPO le regole del turno (whitelist
 * dei figli, toolsForTurnSource). Core = i nomi del nucleo (T1); tutto il
 * resto appartiene a un gruppo di TOOL_GROUPS.
 */
export function partitionTools(tools: ToolDef[]): { core: ToolDef[]; grouped: ToolDef[] } {
  const core: ToolDef[] = []
  const grouped: ToolDef[] = []
  for (const t of tools) {
    if (CORE_TOOL_NAMES.has(t.name)) core.push(t)
    else grouped.push(t)
  }
  return { core, grouped }
}

/** L'esecutore degli integrati differiti: use_tool si «srotola» nel loop.
 *  Fase token (T2): NON si offre più nei turni nuovi; se il modello lo chiama
 *  ancora (storie vecchie) il loop lo srotola come oggi e attiva il gruppo. */
export const useToolDef: ToolDef = {
  name: 'use_tool',
  description:
    'Runs one of the built-in tools listed by find_tools: pass its exact name and its arguments object. The tool runs exactly as if called directly, with the same permissions and confirmation cards. It cannot call itself or find_tools.',
  parameters: {
    type: 'object',
    properties: {
      name: { type: 'string', description: 'The built-in tool name exactly as returned by find_tools (e.g. "create_agent")' },
      arguments: { type: 'object', description: 'The arguments of that tool, as an object', additionalProperties: true }
    },
    required: ['name', 'arguments']
  }
}
