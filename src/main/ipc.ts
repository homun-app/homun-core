// IPC main ↔ renderer: la UI è un client sottile del daemon — i canali RPC
// vengono inoltrati così come sono (stessi nomi e argomenti posizionali di
// fase 1), gli eventi push del daemon arrivano sul canale 'sandbot:event'.
// Restano locali solo le API che dipendono da finestre e dialoghi: pick-image,
// test notifiche, "Avvia all'accesso", il rinnovo da Homun 2 e l'aggiornamento.
import { ipcMain, BrowserWindow, Notification, dialog, app, shell } from 'electron'
// A3 (fase approvazioni-chiare): il testo del badge del Dock (puro)
import { dockBadgeOf } from './dock-badge'
import { readFile } from 'node:fs/promises'
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { refreshTray } from './tray'
import { mainStrings, setMainLanguage, publishActiveLanguage } from './i18n'
import type { UiLanguage } from '../shared/ui-language'
import * as db from './store/db'
import {
  isLaunchAgentInstalled, setLaunchAgent, loginItemMechanism,
  LAUNCH_AGENT_LABEL, AGENT_SERVICE_NAME
} from './launchagent'
import { findLegacyHomun2Dir, legacyNoticeMarkerPath } from './legacy-homun2'
import { daemonSpawnContext } from './daemon-context'
import { DAEMON_FLAG } from './mode'
import type { DaemonClient } from './daemon-client'
import { setUpdateChannel, checkNow, hasUpdateConfig } from './updater'
// W2 (fase avvio-finestra): lo stato del caricamento mentre il daemon si avvia
import type { BootStatusInfo } from './boot-status'
// E2 (fase mcp-env): le vie dei file di Cursor/Claude/ZCode (il tipo basta:
// i file si legano SOLO dentro i due gestori del clic)
import type { ImportSource } from './mcp/import-sources'
// RV1 (fase beta.2): lo spostamento in Applicazioni (stato, controllo, riproposta)
import { appNeedsMove, proposeMoveToApplications, updateCheckResultWhenMoveNeeded } from './app-location'
import { UPDATE_CHANNEL_SETTING, parseUpdateChannel } from '../shared/update-channel'
import { assertDroppedMacPath } from './dropped-file'

/** Canali inoltrati 1:1 al daemon (nomi = metodi RPC). */
export const DAEMON_RPC_CHANNELS = [
  'agents:list', 'agents:create', 'agents:update', 'agents:delete', 'agents:set-main',
  // K2 (fase team-bot): archiviazione ed eliminazione morbide (menu «⋯»)
  'agents:archive', 'agents:unarchive', 'agents:restore',
  'agents:entries', 'chat:send', 'chat:interrupt',
  // fase 19a: lo schermo del bot (vista dal vivo e presa di controllo)
  'screen:open', 'screen:release', 'screen:status',
  // fase 19b: terminale, file e attività del computer del bot. files:export e
  // files:import NON ci sono: li chiama SOLO il main dopo il dialog del Mac
  // (il renderer non vede né sceglie mai un path del Mac se non da quelli o
  // dal trascinamento, che passa da files:import-dropped)
  'terminal:open',
  'files:list', 'files:read',
  'activity:list', 'activity:output',
  'widget:respond', 'draft:send', 'draft:discard', 'draft:update',
  'quickask',
  'routines:list', 'routines:create', 'routines:update', 'routines:delete', 'routines:suggest',
  // fase cartelle-mac (CM1): le cartelle del Mac collegate al bot
  'agent-folders:list', 'agent-folders:add', 'agent-folders:remove', 'agent-folders:set-mode',
  'routines:create-trigger', 'routines:update-trigger',
  'presence:signal', 'presence:viewing', 'presence:window-focus', 'outbox:opened',
  // fase 8 (§3bis L7): task thread
  'tasks:list', 'tasks:cancel',
  'subagents:list', 'subagents:stop',
  // fase 10: gruppi di bot (sidebar, vista gruppo, scrittura come utente)
  'groups:list', 'groups:messages', 'groups:send-user',
  // fase 16b (S1.3): squadre create e modificate dalla UI
  'groups:create', 'groups:update', 'groups:delete', 'groups:pending-approvals', 'groups:approval-cards', 'groups:overview',
  // K2 (fase team-bot): archiviazione ed eliminazione morbide dei team
  'groups:archive', 'groups:unarchive', 'groups:restore',
  'memory:list', 'memory:delete',
  // fase memoria-engramma (M6): la sezione Memoria sul motore
  'memory:overview', 'memory:search', 'memory:note', 'memory:save', 'memory:confirm', 'memory:discard',
  'memory:restore', 'memory:purge', 'memory:model-pull',
  // fase skill (S2/S4/S6): la finestra «Skill» — libreria unica, editor,
  // versioni, abilitazione per bot, import e aggiornamento da GitHub;
  // K2 (ritocchi): skills:invocable per l'elenco `/` del compositore
  'skills:library', 'skills:invocable', 'skills:get', 'skills:save', 'skills:delete', 'skills:set-enabled-for', 'skills:set-enabled',
  'skills:read-file', 'skills:versions', 'skills:restore-version', 'skills:export',
  'skills:github-preview', 'skills:github-add',
  'skills:github-update-preview', 'skills:github-update-apply',
  // fase skill · catalogo (K2/K3): il catalogo curato del repo e l'aggiunta
  // di una voce (staging al commit fissato, senza card in chat)
  'skills:catalog', 'skills:catalog-preview', 'skills:catalog-install',
  'mcp:list', 'mcp:save', 'mcp:delete', 'mcp:test', 'mcp:replace-secret', 'mcp:tools', 'mcp:secret-names', 'plugins:usage',
  'connectors:list', 'connectors:connect', 'connectors:disconnect',
  'connectors:set-tools', 'connectors:set-instructions', 'connectors:save-static',
  // fase 13: connettori su larga scala (registro, plugin, gateway)
  'connectors:installed', 'connectors:resolve-mcp-server', 'connectors:save-server-values',
  'connectors:set-enabled-for', 'connectors:uninstall-server', 'connectors:reconnect-server', 'connectors:add-gateway',
  'connectors:server-setup', 'connectors:server-connect',
  'connectors:gateway-presets', 'connectors:set-client-metadata-url',
  'plugins:resolve', 'plugins:uninstall', 'plugins:enable',
  'marketplace:list', 'marketplace:add', 'marketplace:remove',
  'vault:list', 'vault:store', 'vault:delete',
  // fase 14: vault esteso (login, contatti, concessioni fill) e modulo sicuro
  'vault:items', 'vault:save-login', 'vault:save-contact', 'vault:delete-item', 'vault:get-contact',
  'fills:grants', 'fills:revoke', 'secureinput:submit',
  // fase 14: la libreria (documenti, grafici, file; esportazione anche da UI)
  // B4 (fase b20-bug): library:archive — archivia/ripristina una voce
  'library:list', 'library:get', 'library:delete', 'library:rename', 'library:pin', 'library:archive', 'library:export', 'library:stats', 'library:restore-version', 'library:render-chart',
  'approvals:resolve', 'approvals:resolve-latest', 'approvals:pending-all', 'approvals:log',
  // D2 (fase deleghe): lo stato dei job delle deleghe accodate e l'Annulla
  'delegations:status', 'delegations:cancel',
  // B2 (fase b20-bug): il «Riprova» dell'avviso di risposta vuota
  'turn:retry',
  // fase 8: regole di auto-review proposte dal bot (salvataggio SOLO al click)
  'autoreview:rule-decision',
  'providers:list', 'providers:save', 'providers:delete', 'providers:discover', 'providers:test', 'models:list',
  // fase 16c correzioni (R1): le tre RPC nuove della 16c mancavano qui — in
  // Electron rispondevano «No handler registered» (la prova della chiave, la
  // ricerca nel registro MCP e l'Attività globale sempre vuota). Il test di
  // coerenza ipc-rpc-coherence.test.ts le tiene d'occhio: ogni canale del
  // preload dev'essere inoltrato o gestito dal main, e ogni canale inoltrato
  // dev'avere un handler nel daemon.
  'providers:probe', 'activity:global', 'connectors:search-registry',
  // fase locale (L3/L4): il modello integrato — stato, download, annullamento,
  // rimozione (tutto nel daemon)
  'local-model:status', 'local-model:install', 'local-model:cancel', 'local-model:restart',
  'local-model:remove', 'local-model:ensure-main',
  // fase app (A2–A4): Composio con la chiave dell'utente — stato, chiave,
  // prova, disattivazione, collega e scollega (tutto nel daemon; il catalogo
  // per la UI è ora il file curato nel repo, fase catalogo app P7)
  'composio:status', 'composio:set-key', 'composio:test', 'composio:disable', 'composio:set-connector-enabled',
  'composio:connect', 'composio:disconnect',
  // fase Composio OAuth (C5): le app dentro il server Composio collegato col login
  'composio-gateway:status', 'composio-gateway:refresh', 'composio-gateway:connect',
  'composio-gateway:remove', 'composio-gateway:cancel', 'composio-gateway:card-connect',
  // CA1 (fase composio-account): rinominare e togliere un SINGOLO account
  'composio-gateway:rename-account', 'composio-gateway:remove-account',
  // fase catalogo app (P4): «Connetti» in un passo (la riga sceglie la strada)
  'apps:connect', 'apps:cancel-connect',
  // fase 18b (K3): le capacità di UN modello, senza l'elenco completo
  'models:capabilities',
  // fase 18b (H6): uso e costi aggregati (pagina "Uso e costi")
  'usage:summary',
  // fase 11: chiave per la ricerca web del provider Ollama (vault sigillato)
  'providers:set-web-search-key', 'providers:web-search-key-set',
  // fase 15: stato dei provider di ricerca (sola lettura, per le Impostazioni)
  'websearch:status',
  'permissions:get', 'permissions:set', 'settings:get', 'settings:set',
  // M4 (fase 0.3.1001): standing grant in elenco/revoca + «sempre le letture di <server>»
  'grants:list', 'grants:revoke', 'permissions:grant-server-reads',
  // fase rilascio (A7): lo stato di docker per la UI (installato? avviato?)
  'box:docker-status', 'box:docker-retry',
  // fase box-container (BX3): lo spazio su disco del computer dei bot
  'box:disk-space', 'box:image-remove', 'box:box-files-remove', 'box:space-prune',
  // CC2 (fase computer-card): lo stato del box per la card «Computer»
  'box:runtime',
  'memory:model-remove',
  // fase box-container (BX4): il motore nelle Impostazioni
  'box:engine-status', 'box:engine-set', 'box:engine-start', 'box:engine-kernel-install',
  // OB1 (fase onboarding-b): la preparazione del computer del bot
  'box:setup-state', 'box:setup-plan', 'box:setup-start', 'box:setup-cancel', 'box:setup-retry', 'box:setup-open-installer',
  // MB3 (fase modalita-box): la scelta dell'utente — dove girano i comandi del bot
  'box:mode-set',
  // OB5: togliere lo strumento di Apple
  'box:engine-uninstall',
  // fase 7: template dei bot (catalogo + creazione col kickstart)
  'templates:list', 'agents:create-from-template',
  // OA1 (fase onboarding-a): lo stato del primo avvio (la finestra carica finché non risponde);
  // OA2: la guida avanza e si riapre da qui
  'onboarding:state', 'onboarding:advance', 'onboarding:reopen', 'onboarding:focus-dismiss'
] as const

export function registerIpc(
  client: DaemonClient,
  getWindows: () => BrowserWindow[],
  pip?: {
    open(agentId: string): Promise<void>
    close(): void
    focusMain(agentId: string): void
    state(): { open: boolean; agentId: string | null; alwaysOnTop: boolean }
  },
  // W2 (fase avvio-finestra): lo stato del caricamento (riga del BootSplash e «Riprova»)
  boot?: {
    status(): BootStatusInfo
    retry(): Promise<{ ok: true; restarted: boolean }>
  },
  // P1 (fase primo-avvio): il registro delle finestre — il primo paint del
  // renderer va al registro della finestra che l'ha mandato
  lifecycle?: {
    firstPaint(win: BrowserWindow, framed: boolean): void
  }
): void {
  // ---- inoltro RPC al daemon ----
  for (const ch of DAEMON_RPC_CHANNELS) {
    ipcMain.handle(ch, (_e, ...args: unknown[]) => client.call(ch, args))
  }

  // ---- API locali (finestre/dialoghi/sistema) ----

  // ---- SV4 (fase schermo-vivo): la finestra PiP (canali LOCALI del main) ----
  ipcMain.handle('pip:open', (_e, agentId: string) => {
    void pip?.open(String(agentId ?? ''))
    return { ok: true }
  })
  ipcMain.handle('pip:close', () => {
    pip?.close()
    return { ok: true }
  })
  ipcMain.handle('pip:focus-main', (_e, agentId: string) => {
    pip?.focusMain(String(agentId ?? ''))
    return { ok: true }
  })
  // SV6 (fase schermo-vivo): lo stato della PiP — la sonda legge alwaysOnTop
  // DAL MAIN (è lui che ha creato la finestra)
  ipcMain.handle('pip:state', () =>
    pip?.state() ?? { open: false, agentId: null, alwaysOnTop: false, mainVisible: true })
  // W2 (fase avvio-finestra): il caricamento dice cosa sta succedendo (e
  // «Riprova» rifà la connessione, riavviando il daemon se non c'è)
  ipcMain.handle('boot:status', () => boot?.status() ?? { connected: client.connected, restartingForUpdate: false })
  ipcMain.handle('boot:retry', () => boot?.retry() ?? Promise.resolve({ ok: true, restarted: false }))
  // P1 (fase primo-avvio): il PRIMO segnale dal renderer — React ha montato e
  // il frame è passato. Arriva alla finestra che l'ha mandato (event.sender):
  // il suo registro scrive renderer-ready, una volta per finestra
  ipcMain.handle('app:first-paint', (e, framed: unknown) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    if (win) lifecycle?.firstPaint(win, framed !== false)
    return { ok: true }
  })
  // W3 (fase avvio-finestra): il gancio di prova delle sonde — il clic sul
  // Dock non si può simulare altrimenti. SOLO con SANDBOT_TEST_USER_DATA
  // (fuori dalle prove l'handler rifiuta), emette l'activate VERO
  ipcMain.handle('test:emit-activate', () => {
    if (!process.env.SANDBOT_TEST_USER_DATA) throw new Error('test:emit-activate is probe-only (needs SANDBOT_TEST_USER_DATA)')
    app.emit('activate')
    return { ok: true }
  })
  // U6 (fase mcp-ui): il gancio di prova di ⌘Q — l'app quit() VERA, come la
  // voce del menu. SOLO con SANDBOT_TEST_USER_DATA (come test:emit-activate)
  ipcMain.handle('test:emit-quit', () => {
    if (!process.env.SANDBOT_TEST_USER_DATA) throw new Error('test:emit-quit is probe-only (needs SANDBOT_TEST_USER_DATA)')
    const ok = { ok: true }
    app.quit()
    return ok
  })
  // E2 (fase mcp-env): «Importa da Cursor, Claude o ZCode» — i tre file si
  // leggono SOLO qui, SOLO al clic dell'utente (mai all'avvio, mai dal bot).
  // La scansione mostra nome e tipo MAI i valori; la conferma crea i server
  // scelti (i segreti cifrati via mcp:save) e i doppioni non si sovrascrivono
  // U7 (fase mcp-ui): il TESTO del file (JSON per sette app, TOML per Codex —
  // il parse sta in import-sources); SOLO al clic, mai altrove
  const readImportText = async (path: string): Promise<string | null> => {
    try {
      return await readFile(path, 'utf8')
    } catch {
      return null // assente: si salta in silenzio
    }
  }
  ipcMain.handle('mcp-import:scan', async () => {
    const { scanImportedSources } = await import('./mcp/import-sources')
    return scanImportedSources({ readText: readImportText })
  })
  ipcMain.handle('mcp-import:apply', async (_e, picks: unknown) => {
    const { importSourcePaths, buildImportedServer, parseSourceFile } = await import('./mcp/import-sources')
    const paths = importSourcePaths()
    const bySource = new Map(paths.map((p) => [p.source, p.path]))
    const existing = new Set(((await client.call('mcp:list', [])) as Array<{ name: string }>).map((s) => s.name))
    // il parse di ogni file, UNA volta sola
    const parsedOf = new Map<ImportSource, ReturnType<typeof parseSourceFile>>()
    for (const { source, path } of paths) {
      parsedOf.set(source, parseSourceFile(source, await readImportText(path)))
    }
    const out: Array<{ name: string; outcome: 'created' | 'duplicate' | 'missing' }> = []
    for (const pick of Array.isArray(picks) ? (picks as Array<{ source?: string; name?: string }>) : []) {
      const name = String(pick?.name ?? '')
      const source = pick?.source as ImportSource | undefined
      const parsed = source ? parsedOf.get(source) : undefined
      if (!name || !source || !bySource.has(source) || !parsed) {
        out.push({ name, outcome: 'missing' })
        continue
      }
      if (existing.has(name)) {
        out.push({ name, outcome: 'duplicate' }) // già presente: non si sovrascrive
        continue
      }
      const built = buildImportedServer(source, name, parsed)
      if (!built) {
        out.push({ name, outcome: 'missing' }) // voce scomparsa o SALTATA (formato non capito)
        continue
      }
      await client.call('mcp:save', [built.cfg, built.secret])
      existing.add(name)
      out.push({ name, outcome: 'created' })
    }
    return out
  })
  // PL6 (fase plugin): «Importa skill» da altre app — i file delle altre app
  // si legano SOLO qui, al CLIC del bottone (come l'import MCP); l'APPLY sta
  // nel daemon (scrive la libreria), la HOME passa esplicita
  ipcMain.handle('skills-import:scan', async (_e, extraDirs?: Array<{ source: string; dir: string }>) => {
    const { scanSkillsImport } = await import('./agent/skill-import')
    const { homedir } = await import('node:os')
    return scanSkillsImport(homedir(), (extraDirs ?? []).map((d) => ({ source: d.source as never, dir: d.dir })))
  })
  ipcMain.handle('skills-import:pick-folder', async () => {
    const r = await dialog.showOpenDialog({ properties: ['openDirectory', 'treatPackageAsDirectory'] })
    return r.canceled || !r.filePaths[0] ? null : r.filePaths[0]
  })
  ipcMain.handle('skills-import:apply', async (_e, payload: { picks: Array<{ sources: string[]; name: string }>; mode: 'copy' | 'link'; extraDirs?: Array<{ source: string; dir: string }> }) => {
    const { homedir } = await import('node:os')
    return client.call('skills-import:apply', [{ ...payload, home: homedir() }])
  })
  // fase skill (S4): «Mostra nel Finder» — apre la cartella della skill nella
  // libreria (shell è di Electron, sta qui e non nel daemon RPC)
  ipcMain.handle('skills:show-in-finder', (_e, name: string) => {
    const dir = join(db.dataDir(), 'skills', String(name))
    if (!existsSync(dir)) throw new Error('skill not found')
    void shell.openPath(dir)
    return true
  })

  ipcMain.handle('dialog:pick-image', async () => {
    const r = await dialog.showOpenDialog({
      properties: ['openFile'],
      filters: [{ name: mainStrings().dialogs.images, extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }]
    })
    if (r.canceled || !r.filePaths[0]) return null
    const buf = await readFile(r.filePaths[0])
    if (buf.length > 5_000_000) throw new Error(mainStrings().dialogs.imageTooLarge)
    return buf.toString('base64')
  })

  // fase cartelle-mac (CM1): la finestra di sistema per collegare al bot una
  // cartella del Mac (solo cartelle). Il percorso lo sceglie SEMPRE l'utente
  // qui: il renderer lo riceve e lo passa ad agent-folders:add, che lo mette
  // al confine. null = annullato
  ipcMain.handle('dialog:pick-folder', async () => {
    const r = await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] })
    if (r.canceled || !r.filePaths[0]) return null
    return r.filePaths[0]
  })

  // ---- fase 19b (T3.2): le finestre del Mac della vista File ----
  // Il macPath lo sceglie SEMPRE l'utente nel dialog: il renderer non vede
  // né sceglie mai un path del Mac se non da questi dialog o dal
  // trascinamento (che passa da files:import-dropped col path del drop).

  /** files:download — finestra «Salva», poi files:export del daemon. null = annullato. */
  ipcMain.handle('files:download', async (_e, agentId: string, path: string) => {
    const win = getWindows()[0]
    const name = String(path).split('/').pop() || 'file'
    const r = await dialog.showSaveDialog(win!, {
      title: mainStrings().dialogs.saveFile,
      defaultPath: name
    })
    if (r.canceled || !r.filePath) return null
    return client.call('files:export', [agentId, path, r.filePath])
  })

  /** files:upload — finestra «Apri» (anche più file), poi files:import per ciascuno. */
  ipcMain.handle('files:upload', async (_e, agentId: string, dirPath: string) => {
    const win = getWindows()[0]
    const r = await dialog.showOpenDialog(win!, {
      title: mainStrings().dialogs.openFiles,
      properties: ['openFile', 'multiSelections']
    })
    if (r.canceled || !r.filePaths.length) return []
    const out: Array<{ name: string; ok: boolean; skipped?: boolean; bytes?: number }> = []
    for (const macPath of r.filePaths) {
      const name = macPath.split('/').pop() ?? macPath
      let res = (await client.call('files:import', [agentId, dirPath, macPath])) as
        | { ok: true; name: string; bytes: number }
        | { ok: false; reason: string; name: string }
      if (res.ok === false && res.reason === 'exists') {
        // «Sostituire?» — il dialog nativo del main, così il path del Mac non
        // torna mai indietro al renderer
        const ask = await dialog.showMessageBox(win!, {
          type: 'question',
          title: mainStrings().dialogs.replaceTitle,
          message: mainStrings().dialogs.replaceMessage.replace('{name}', name),
          buttons: [mainStrings().dialogs.replaceYes, mainStrings().dialogs.replaceNo],
          defaultId: 1,
          cancelId: 1
        })
        if (ask.response !== 0) {
          out.push({ name, ok: false, skipped: true })
          continue
        }
        res = (await client.call('files:import', [agentId, dirPath, macPath, true])) as typeof res
      }
      out.push(res.ok ? { name: res.name, ok: true, bytes: res.bytes } : { name, ok: false })
    }
    return out
  })

  /** files:import-dropped — il file TRASCINATO dal Finder (path dal drop, preload). */
  ipcMain.handle('files:import-dropped', async (_e, agentId: string, dirPath: string, macPath: string, overwrite?: boolean) => {
    // correzioni U1: il path lo calcola il preload dal File del drop; qui il
    // controllo in più — assoluto, senza byte nulli, file regolare e NON un symlink
    await assertDroppedMacPath(macPath)
    return client.call('files:import', [agentId, dirPath, macPath, overwrite === true ? true : undefined])
  })

  // diagnostica notifiche (F4)
  ipcMain.handle('notify:test', () => {
    const s = mainStrings().notifyTest
    const n = new Notification({ title: s.title, body: s.body })
    n.show()
    return { shown: true }
  })

  // fase 17a (L5): l'utente ha cambiato la lingua — il tray si ricostruisce.
  // fase 17b (A2): la lingua risolta si pubblica come 'ui.activeLanguage'
  // (settings:set, fire-and-forget: se il daemon non risponde nessun errore)
  ipcMain.handle('ui:language-changed', (_e, lang: UiLanguage) => {
    setMainLanguage(lang)
    void publishActiveLanguage(lang, (method, params) => client.call(method, params))
    refreshTray()
  })

  // ---- "Avvia all'accesso" (fase rilascio A3) ----
  // Nell'app impacchettata: SMAppService (app.setLoginItemSettings con type
  // agentService) — il plist sta nel bundle, l'utente lo governa in Impostazioni
  // di Sistema › Elementi login. In sviluppo: il plist scritto a mano.
  // Se lo stato è «richiede approvazione», la UI lo dice e offre di aprire
  // le Impostazioni giuste.
  const mechanism = loginItemMechanism(daemonSpawnContext().isPackaged)
  const loginItemSettingsArgs = { type: 'agentService' as const, serviceName: AGENT_SERVICE_NAME }
  ipcMain.handle('launch-at-login:get', () => {
    if (mechanism === 'agentService') {
      const s = app.getLoginItemSettings(loginItemSettingsArgs)
      return { enabled: s.openAtLogin, requiresApproval: s.status === 'requires-approval', mechanism }
    }
    return { enabled: isLaunchAgentInstalled(), requiresApproval: false, mechanism }
  })
  ipcMain.handle('launch-at-login:set', (_e, enabled: boolean) => {
    if (mechanism === 'agentService') {
      app.setLoginItemSettings({ openAtLogin: enabled, ...loginItemSettingsArgs })
      return
    }
    const ctx = daemonSpawnContext()
    return setLaunchAgent(enabled, {
      label: LAUNCH_AGENT_LABEL,
      program: process.execPath,
      args: [...(ctx.isPackaged ? [] : [ctx.appPath]), DAEMON_FLAG],
      env: {},
      logPath: join(db.dataDir(), 'daemon.log')
    })
  })
  // fase use-app (U4): il bottone della notice di Accessibilità mancante apre
  // la pagina giusta delle Impostazioni di sistema (niente URL arbitrari)
  ipcMain.handle('open-accessibility-settings', () => {
    void shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility')
    return { opened: true }
  })
  ipcMain.handle('open-login-items-settings', () => {
    // «Apri Elementi login» (A3): apre la pagina giusta delle Impostazioni
    void shell.openExternal('x-apple.systempreferences:com.apple.LoginItems-Settings.extension')
    return { opened: true }
  })

  // ---- fase rilascio (A8): l'aggiornamento (le RPC stanno in updater.ts) ----
  // K6 (fase rilascio — correzioni): canUpdate dice alla UI se QUESTA build
  // riceve aggiornamenti (le --dir non hanno app-update.yml).
  // RP3 (fase rilascio di prova): il canale (setting updates.channel) viaggia
  // con lo stato, si applica a ogni controllo e cambia SUBITO dall'interruttore
  // delle Impostazioni — nessun riavvio richiesto
  const readUpdateChannel = () =>
    client
      .call('settings:get', [UPDATE_CHANNEL_SETTING, 'stable'])
      .then((v) => parseUpdateChannel(v), () => 'stable' as const)
  ipcMain.handle('updater:status', async () => ({
    current: app.getVersion(),
    canUpdate: app.isPackaged && hasUpdateConfig(),
    channel: await readUpdateChannel(),
    // RV1: se l'app andava spostata e l'utente ha detto «Non ora», la UI lo
    // dice nella riga «Versione e aggiornamenti» col bottone che ripropone
    needsMove: appNeedsMove()
  }))
  ipcMain.handle('updater:check', () =>
    // RV1: con lo spostamento pendente il controllo non tocca il feed e non
    // fallisce in silenzio: risponde esplicitamente needsMove
    appNeedsMove()
      ? Promise.resolve(updateCheckResultWhenMoveNeeded(app.getVersion()))
      : checkNow(readUpdateChannel)
  )
  ipcMain.handle('app:move-to-applications', () => proposeMoveToApplications())
  ipcMain.handle('updater:set-channel', (_e, value: unknown) =>
    // RQ2: il setting si salva SEMPRE; l'istanza di electron-updater non
    // nasce dove l'updater non esiste (build --dir, SANDBOT_TEST_*: A8, K6)
    setUpdateChannel(parseUpdateChannel(value), (channel) =>
      client.call('settings:set', [UPDATE_CHANNEL_SETTING, channel])
    )
  )

  // ---- fase rilascio (A8): il passaggio da Homun 2 e il Finder ----
  ipcMain.handle('app:legacy-homun2', () => {
    // NON si legge niente dentro le cartelle di Homun 2: si controlla solo
    // che esistano, una volta (marker nell'userData)
    // verifica 2026-11-04: nelle prove su cartella dati temporanea la riga
    // compariva a OGNI avvio (marker sempre assente) — in modalità di prova
    // solo se chiesta esplicitamente (SANDBOT_TEST_LEGACY_NOTICE=1)
    if (process.env.SANDBOT_TEST_USER_DATA && process.env.SANDBOT_TEST_LEGACY_NOTICE !== '1') return null
    const marker = legacyNoticeMarkerPath(app.getPath('userData'))
    if (existsSync(marker)) return null
    const dir = findLegacyHomun2Dir(app.getPath('appData'))
    if (!dir) return null
    // «compare UNA VOLTA» (A8): il marker si scrive quando la riga si mostra,
    // non solo alla ✕ — al prossimo avvio non torna anche se non l'ha chiusa
    try { writeFileSync(marker, String(Date.now()) + '\n', { mode: 0o600 }) } catch { /* resta per la ✕ */ }
    return { dir }
  })
  ipcMain.handle('app:legacy-homun2-dismiss', () => {
    writeFileSync(legacyNoticeMarkerPath(app.getPath('userData')), String(Date.now()) + '\n', { mode: 0o600 })
    return { ok: true }
  })
  // A3 (fase approvazioni-chiare): il numero delle richieste in attesa
  // sull'icona del Dock — 0 lo toglie. Solo su macOS (app.dock esiste lì)
  ipcMain.handle('app:dock-badge', (_e, count: number) => {
    app.dock?.setBadge(dockBadgeOf(Number(count)))
    return { ok: true }
  })
  ipcMain.handle('app:reveal-in-finder', (_e, dir: string) => {
    // solo la cartella indicata dalla riga del rinnovo (main-decisa)
    const legacy = findLegacyHomun2Dir(app.getPath('appData'))
    if (dir !== legacy) return { ok: false }
    shell.showItemInFolder(dir)
    return { ok: true }
  })

  // ---- eventi push del daemon → renderer (+ tray e notifiche) ----
  client.onEvent((e) => {
    for (const w of getWindows()) w.webContents.send('sandbot:event', e)
    if (e.type === 'agents') refreshTray()
  })

  // ---- host API: il daemon chiama la UI quando è aperta ----
  // fase 6: titolo/corpo già decisi dalle regole di soppressione del daemon
  // (agent-done / agent-needs-input); qui resta solo la notifica nativa.
  // fase 16b (S1.2): openGroupId dice che il click apre la SQUADRA
  // (riepilogo del coordinatore), non la chat del bot
  // AH2 (fase aiutanti): openAgentId dice che il click apre la CHAT del PADRE
  // (notifica di un figlio fermo su una card; il pannello del figlio resta chiuso)
  client.registerHost('host.notify', ([title, body, openGroupId, openAgentId, openApprovalsFor]) => {
    const windows = getWindows()
    const n = new Notification({
      title: String(title ?? 'Homun'),
      body: String(body ?? '').slice(0, 120)
    })
    n.on('click', () => {
      const w = windows[0]
      w?.show()
      w?.focus()
      if (typeof openGroupId === 'number') {
        w?.webContents.send('sandbot:event', { type: 'open-group', groupId: openGroupId })
      }
      if (typeof openAgentId === 'string' && openAgentId) {
        w?.webContents.send('sandbot:event', { type: 'open-agent', agentId: openAgentId })
      }
      // A4 (fase centro-autorizzazioni): il click sulla notifica di una
      // richiesta apre il centro «Da approvare» SU quella richiesta
      if (typeof openApprovalsFor === 'string' && openApprovalsFor) {
        w?.webContents.send('sandbot:event', { type: 'open-approvals', approvalId: openApprovalsFor === 'all' ? null : openApprovalsFor })
      }
    })
    n.show()
    return { shown: true }
  })

  // fase 14 (punto 5): il PDF dell'esportazione lo genera la UI — Electron
  // printToPDF su una finestra NASCOSTA con l'HTML autonomo del documento
  // (nessuna risorsa esterna); il buffer torna al daemon in base64
  client.registerHost('host.printToPDF', async ([html]) => {
    const win = new BrowserWindow({ show: false, webPreferences: { offscreen: true } })
    try {
      await win.loadURL('data:text/html;charset=utf-8;base64,' + Buffer.from(String(html ?? ''), 'utf8').toString('base64'))
      const pdf = await win.webContents.printToPDF({ printBackground: true })
      return pdf.toString('base64')
    } finally {
      win.destroy()
    }
  })
}

