// Logica pura dei permessi, separata da store/db (che importa Electron)
// per essere testabile in nodo puro con vitest.
import { join, resolve, sep } from 'node:path'
import type { PermissionMode, PermissionRule, UiText } from '../../shared/types'
import type { ShellAnalysis, ShellCommand } from './shell-ast'
// fase 17c (C2): l'UiText accanto a ogni motivo — la card di run-command
// mostra i motivi nella lingua dell'interfaccia
import { ui } from '../ui-language'
import { UI } from '../../shared/ui-messages'

/** Chiave target per tool non-shell: file → path normalizzato, azioni → nome azione. */
// Per run-command questa chiave NON si usa più per il match: il gate passa da
// analyzeCommand/runCommandVerdict (vedi sotto). Resta come etichetta display.
export function targetKey(tool: string, input: Record<string, unknown>): string {
  if (tool === 'read-file' || tool === 'write-file' || tool === 'list-directory') {
    return String(input.path ?? '')
  }
  if (tool === 'use-app') {
    // fase use-app (U3): la chiave è l'APP che riceve l'azione, non più
    // l'azione — «sempre a Safari» non deve valere per Mail. screenshot
    // resta 'screenshot' (senza card, come oggi: la regola predefinita
    // pattern "screenshot" continua a coprirla); open_url è per HOST.
    const action = String(input.action ?? '')
    if (action === 'screenshot') return 'screenshot'
    if (action === 'open_url') {
      try {
        return `url:${new URL(String(input.url ?? '')).host}`
      } catch {
        return 'url:'
      }
    }
    return `app:${String(input.app ?? '').trim()}`
  }
  // fase 4: grant/regole per skill e routine, non per tool intero
  if (tool === 'update_skill') {
    return `skill ${String(input.name ?? '')}`
  }
  if (tool === 'update_state') {
    return input.target === 'routine' ? `routine ${String(input.id ?? '')}` : 'memory'
  }
  // S3 (fase squadra-sicurezza-2): il grant di missione di update_group e
  // update_agent ha un bersaglio PRECISO — la squadra aggiornata (group:<gid>)
  // e il bot aggiornato (agent:<id>) — mai «*», che col grant squad:<gid>|*
  // copriva l'aggiornamento di qualunque squadra e di qualunque bot. Senza
  // l'argomento valido resta «*» (chiave senza confine: nessun grant la copre)
  if (tool === 'update_group') {
    const gid = Number(input.groupId)
    return Number.isInteger(gid) && gid > 0 ? `group:${gid}` : '*'
  }
  if (tool === 'update_agent') {
    const id = String(input.agentId ?? '')
    return id ? `agent:${id}` : '*'
  }
  return '*'
}

// ---- fase use-app (U3): permessi per app, scadenze, Invii che chiedono sempre ----

/** Una grant vale ancora? (expires_at assente = per sempre; passata = scaduta). */
export function grantActive(g: { expiresAt?: number | null }, now: number = Date.now()): boolean {
  return g.expiresAt == null || g.expiresAt > now
}

/**
 * I target grant di use-app delle versioni di prima (scope per AZIONE): la
 * migrazione li toglie, perché davano il permesso di digitare in qualunque app.
 */
export const LEGACY_USE_APP_GRANT_TARGETS = new Set(['type', 'key', 'click', 'double_click', 'right_click', 'open_app'])

/** Le app di posta e chat: un Invio lì dentro può spedire qualcosa. */
const SEND_KEY_APPS = new Set([
  'mail', 'posta', 'mailmate', 'spark', 'airmail', 'thunderbird', 'outlook',
  'messages', 'messaggi', 'imessage', 'whatsapp', 'telegram', 'signal', 'slack',
  'discord', 'messenger', 'teams', 'skype', 'zoom', 'line'
])

/** true se l'app è una di posta/chat in cui un Invio spedirebbe. */
export function isSendKeyApp(app: string): boolean {
  const key = app.trim().replace(/\.app$/i, '').toLowerCase()
  return SEND_KEY_APPS.has(key)
}

/**
 * U3: i comandi riconosciuti come tasti di invio (Return/enter, o un type che
 * finisce con a-capo) in un'app di posta o chat chiedono SEMPRE — grant e
 * regole always_allow non li coprono. Ritorna il motivo, o null.
 * R1 (ritocchi): un a-capo DENTRO il testo è un invio — in Slack, WhatsApp o
 * Telegram «ciao\nmondo» spedirebbe «ciao» al PRIMO a-capo: qualunque \n o
 * \r, in qualunque posizione, conta come invio nelle app di posta e chat.
 */
export function useAppAlwaysAsk(input: Record<string, unknown>): string | null {
  const action = String(input.action ?? '')
  const app = String(input.app ?? '').trim()
  if (!app || !isSendKeyApp(app)) return null
  if (action === 'key') {
    const main = String(input.key ?? '').split('+').pop()?.trim().toLowerCase() ?? ''
    if (main === 'return' || main === 'enter') return `would press Return in ${app}`
  }
  if (action === 'type') {
    const text = String(input.text ?? '')
    if (/[\n\r]/.test(text)) return `would press Return in ${app}`
  }
  return null
}

/**
 * R4 (ritocchi): il confronto fra grant e target di use-app ignora maiuscole
 * e `.app` — `app:Safari` deve valere per `app:safari` e per `app:Safari.app`
 * (due chiavi diverse erano due permessi distinti, e due card). Vale per
 * `app:` e per `url:` (l'host); la chiave SALVATA resta come l'ha scritta il
 * modello, perché serve per mostrarla.
 */
export function useAppTargetsMatch(grantTarget: string, target: string): boolean {
  const norm = (t: string): string => {
    if (t.startsWith('app:')) return 'app:' + t.slice(4).trim().replace(/\.app$/i, '').toLowerCase()
    if (t.startsWith('url:')) return 'url:' + t.slice(4).trim().toLowerCase()
    return t
  }
  return norm(grantTarget) === norm(target)
}

// ---- gate run-command (§5.1): chiavi esatte "name" o "name sub" ----

/** Chiave di permesso di un comando: "name", oppure "name sub" per i tool a sottocomandi. */
export function commandKey(c: { name: string; sub?: string }): string {
  return c.sub ? `${c.name} ${c.sub}` : c.name
}

/** La regola di un tool copre questo tool? ('*', prefisso 'xxx-*', nome esatto) */
export function ruleToolMatches(ruleTool: string, tool: string): boolean {
  if (ruleTool === '*') return true
  if (ruleTool.endsWith('*')) return tool.startsWith(ruleTool.slice(0, -1))
  return ruleTool === tool
}

/**
 * Pattern di una regola run-command contro una chiave di comando:
 * - '*'            → tutto
 * - 'name'         → il comando name, incluse le sue chiavi "name sub"
 * - 'name *'       → qualunque sottocomando di name (il spazio rende il match
 *                    per parola intera: "rm *" non copre "rmdir")
 * - 'name sub'     → solo quella chiave esatta
 * Mai matching per prefisso di stringa grezzo: "rm" non copre "rmdir".
 */
export function commandRuleMatches(pattern: string, key: string): boolean {
  if (pattern === '*') return true
  if (pattern.endsWith(' *')) {
    const name = pattern.slice(0, -2)
    return key === name || key.startsWith(name + ' ')
  }
  return key === pattern || key.split(' ')[0] === pattern
}

/** Regola più specifica che si applica alla chiave (stessa policy di scoring del resto dei tool). */
function bestRuleMode(key: string, rules: readonly PermissionRule[], tool: string): PermissionMode | null {
  const score = (r: PermissionRule) =>
    (r.tool !== '*' ? (r.tool.endsWith('*') ? 1 : 3) : 0) + (r.pattern !== '*' ? 1 : 0)
  let best: PermissionRule | null = null
  for (const r of rules) {
    if (!ruleToolMatches(r.tool, tool)) continue
    if (!commandRuleMatches(r.pattern, key)) continue
    if (!best || score(r) > score(best)) best = r
  }
  return best?.mode ?? null
}

export interface RunCommandDecision {
  kind: 'allow' | 'ask' | 'deny'
  via?: 'rule' | 'grant'
  reasons: string[]
  /** Fase 17c (C2): l'UiText di ogni motivo, in parallelo a reasons (per la card). */
  uis: UiText[]
  /** Tutte le chiavi estratte dal comando (per approval card e standing grants). */
  keys: string[]
  /** Nomi dei segreti {{secret:NOME}} usati dal comando (per la approval card). */
  secretRefs: string[]
}

// ---- never-auto: comandi che eseguono altri comandi ----

/**
 * Comandi MAI approvabili automaticamente (né da grant né da regole
 * always_allow; una regola `blocked` continua a valere → deny). Sono shell,
 * wrapper e interpreti che eseguono come codice ciò che ricevono come
 * argomento: la chiave del permesso (il nome del comando) non dice nulla
 * su cosa verrà eseguito davvero.
 */
export const NEVER_AUTO = new Set([
  // shell e builtin che eseguono stringhe/file come codice
  'sh', 'bash', 'zsh', 'dash', 'ksh', 'fish', 'eval', 'exec', 'source', '.',
  // wrapper che lanciano un altro comando o ne alterano ambiente/privilegi
  'env', 'sudo', 'doas', 'su', 'xargs', 'nohup', 'nice', 'timeout', 'time',
  'watch', 'command', 'builtin', 'parallel', 'ssh', 'script', 'chroot',
  'stdbuf', 'unbuffer', 'tee',
  // builtin che alterano lo stato della shell corrente
  'export', 'alias', 'declare', 'typeset', 'set', 'unset', 'trap',
  // interpreti di scripting
  'python', 'python2', 'python3', 'node', 'deno', 'bun', 'perl', 'ruby', 'php',
  'osascript', 'awk', 'gawk', 'lua'
])

/**
 * Basename del nome del comando ("/usr/bin/env" → "env"): il gate never-auto
 * e i casi condizionali find/git confrontano il basename, altrimenti un path
 * assoluto nasconde il comando reale (`/usr/bin/env rm -rf ~` non è "env").
 */
function commandBasename(name: string): string {
  const i = name.lastIndexOf('/')
  return i === -1 ? name : name.slice(i + 1)
}

/** Opzioni di find che eseguono comandi, cancellano o scrivono file: con una di queste find è never-auto. */
const FIND_EXEC_FLAGS = new Set(['-exec', '-execdir', '-ok', '-okdir', '-delete', '-fprint', '-fprint0', '-fprintf', '-fls'])

/** true se il comando non può MAI essere approvato automaticamente. */
export function isNeverAuto(c: Pick<ShellCommand, 'name' | 'argv'>): boolean {
  const name = commandBasename(c.name)
  if (NEVER_AUTO.has(name)) return true
  const args = c.argv.slice(1)
  if (name === 'find' && args.some((a) => FIND_EXEC_FLAGS.has(a))) return true
  // git -c (config arbitraria, es. core.pager) e --exec-path (binario git alternativo)
  if (name === 'git' && (args.includes('-c') || args.some((a) => a === '--exec-path' || a.startsWith('--exec-path=')))) return true
  return false
}

/** Redirect verso queste destinazioni è innocuo (discard o fd standard). */
export const HARMLESS_REDIRECT_TARGETS = new Set(['/dev/null', '/dev/stdout', '/dev/stderr'])

// ---- fase 5: annotazioni MCP → permessi ----

/** Annotazioni MCP standard che interessano il gate (readOnly/destructive/openWorld). */
export interface McpAnnotationsLike {
  readOnlyHint?: boolean
  destructiveHint?: boolean
  idempotentHint?: boolean
  openWorldHint?: boolean
}

/**
 * Fase 5: modo derivato dalle annotazioni MCP per i tool dei server connessi,
 * quando l'utente non ha regole specifiche (§3.6d "governance degli
 * strumenti"): readOnlyHint=true → always_allow; destructiveHint=true oppure
 * openWorldHint=true → ask; annotazioni assenti → null (vale la regola di
 * default, needs_approval). Le regole blocked dell'utente vincono sempre.
 *
 * Fase 6 (residuo 0a): l'auto-allow da readOnlyHint vale SOLO per i server
 * del catalogo ("Connetti app"): l'annotazione la dichiara il server stesso
 * e un server manuale non verificato potrebbe marcare "sola lettura" un tool
 * distruttivo. Per i server manuali readOnlyHint non dà allow (resta la
 * regola di default needs_approval, salvo regole/grant esplicite);
 * destructiveHint/openWorldHint → ask restano validi per tutti.
 */
export function mcpAnnotationMode(
  a: McpAnnotationsLike | undefined,
  catalogServer = false
): PermissionMode | null {
  if (!a) return null
  if (a.readOnlyHint === true) return catalogServer ? 'always_allow' : null
  if (a.destructiveHint === true || a.openWorldHint === true) return 'needs_approval'
  return null
}

/**
 * Fase 0.3.1001 (M4): la chiave della grant «Consenti sempre le letture di
 * <server>» — un grant per server, non per tool.
 */
export function mcpServerReadGrantKey(serverSlug: string): string {
  return `mcp__${serverSlug}__*`
}

/**
 * M4 (pura): una grant `mcp__<server>__*` con scope 'readOnly' copre QUESTO
 * tool? Vale solo se:
 * - la grant è di quel server (mcp__<altro>__* non copre);
 * - lo scope è esattamente 'readOnly';
 * - le annotazioni CORRENTI del tool dicono readOnlyHint true e
 *   destructiveHint non true — il controllo è a OGNI chiamata: se il server
 *   cambia l'annotazione, la grant non copre più quel tool.
 */
export function serverReadGrantCovers(
  grantTool: string,
  grantScope: string | null | undefined,
  tool: string,
  annotations: McpAnnotationsLike | undefined
): boolean {
  if (grantScope !== 'readOnly') return false
  const parts = tool.split('__')
  if (parts.length < 3 || parts[0] !== 'mcp') return false
  if (grantTool !== mcpServerReadGrantKey(parts[1]!)) return false
  return annotations?.readOnlyHint === true && annotations.destructiveHint !== true
}

/**
 * C5 (lettura file): il path sta dentro la cartella del bot? Funzione PURA:
 * il filesystem passa da parametro (realpath per neutralizzare ../ e i
 * symlink). Un path ancora inesistente resta al solo resolve (realpath della
 * directory + basename).
 */
export function isInsideBox(
  path: string,
  box: string,
  realpathSync: (p: string) => string
): boolean {
  // realpath del path; se non esiste ancora, risale al primo antenato esistente
  // e ricompone (necessario anche per neutralizzare symlink in mezzo al path,
  // es. /var → /private/var su macOS)
  const real = (p: string): string => {
    try {
      return realpathSync(p)
    } catch {
      const parts = p.split(sep)
      const leaf: string[] = []
      while (parts.length > 1) {
        leaf.unshift(parts.pop()!)
        const ancestor = parts.join(sep) || sep
        try {
          return join(realpathSync(ancestor), ...leaf)
        } catch {
          // continua a salire
        }
      }
      return p
    }
  }
  const resolved = real(resolve(box, path))
  const boxReal = real(box)
  return resolved === boxReal || resolved.startsWith(boxReal + sep)
}

/**
 * Verdetto permessi per un run-command, dato l'analisi shell.
 * - allow solo se OGNI comando estratto è coperto da grant esatta o regola always_allow
 * - parseError o sostituzioni $(...) / backtick → sempre ask
 * - una sola regola blocked → deny (vince su tutto il resto)
 * - MAI allow automatico per:
 *   · comandi con segreti {{secret:...}} (§5.6) → ask "usa le credenziali: ..."
 *   · comandi never-auto (shell/interpreti/wrapper, find -exec, git -c) → ask "esegue altri comandi"
 *   · redirect di output verso file (esclusi /dev/null, /dev/stdout, /dev/stderr
 *     e le duplicazioni di fd) → ask "scrive su file"
 *   · comandi preceduti da assegnazioni (FOO=x cmd) → ask "modifica l'ambiente del comando"
 * Le grant sono chiavi ESATTE ("git status" non copre "git push").
 */
export function runCommandVerdict(
  a: ShellAnalysis,
  grants: readonly string[],
  rules: readonly PermissionRule[],
  fallback: PermissionMode
): RunCommandDecision {
  const keys = [...new Set(a.commands.map(commandKey))]
  if (a.parseError) {
    return { kind: 'ask', reasons: ['command cannot be parsed reliably'], uis: [ui(UI.approvalRcUnparsable)], keys, secretRefs: a.secretRefs }
  }
  if (a.hasSubstitution) {
    return {
      kind: 'ask',
      reasons: ['contains a command substitution ($(...) or backtick)'],
      uis: [ui(UI.approvalRcSubstitution)],
      keys,
      secretRefs: a.secretRefs
    }
  }
  if (keys.length === 0) {
    return { kind: 'ask', reasons: ['no recognized command'], uis: [ui(UI.approvalRcNoCommand)], keys: [], secretRefs: a.secretRefs }
  }
  // blocked vince su tutto: mai chiedere quello che una regola vieta
  for (const key of keys) {
    if (bestRuleMode(key, rules, 'run-command') === 'blocked') {
      return { kind: 'deny', reasons: ['Command blocked by permissions configuration'], uis: [], keys, secretRefs: a.secretRefs }
    }
  }
  // §5.6: un comando che usa credenziali non viene MAI auto-approvato
  // (né grant né always_allow valgono): l'utente deve vederlo ogni volta
  if (a.secretRefs.length) {
    return {
      kind: 'ask',
      reasons: [`uses credentials: ${a.secretRefs.join(', ')}`],
      uis: [ui(UI.approvalRcCredentials, { names: a.secretRefs.join(', ') })],
      keys,
      secretRefs: a.secretRefs
    }
  }
  const reasons: string[] = []
  const uis: UiText[] = []
  let allCovered = true
  let anyGrant = false
  const neverAuto = new Set(a.commands.filter(isNeverAuto).map(commandKey))
  const envPrefixKeys = new Set(a.commands.filter((c) => c.hasEnvPrefix).map(commandKey))
  for (const key of keys) {
    if (neverAuto.has(key)) {
      allCovered = false
      reasons.push(`${key} runs other commands`)
      uis.push(ui(UI.approvalRcRunsCommands, { key }))
      continue
    }
    if (envPrefixKeys.has(key)) {
      allCovered = false
      reasons.push(`${key} changes the command's environment`)
      uis.push(ui(UI.approvalRcEnv, { key }))
      continue
    }
    if (grants.includes(key)) {
      anyGrant = true
      continue
    }
    const mode = bestRuleMode(key, rules, 'run-command') ?? fallback
    if (mode === 'needs_approval') {
      allCovered = false
      reasons.push(`${key} requires approval`)
      uis.push(ui(UI.approvalRcRequires, { key }))
    }
  }
  // redirect di output verso file non innocui: vale per l'intera riga,
  // oltre alle chiavi dei singoli comandi
  if (a.redirectTargets.some((t) => !HARMLESS_REDIRECT_TARGETS.has(t))) {
    allCovered = false
    reasons.unshift('writes to a file')
    uis.unshift(ui(UI.approvalRcRedirect))
  }
  if (allCovered) return { kind: 'allow', via: anyGrant ? 'grant' : 'rule', reasons: [], uis: [], keys, secretRefs: [] }
  return { kind: 'ask', reasons, uis, keys, secretRefs: [] }
}
