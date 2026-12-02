// Pannello destro (fase 16b, S4 → fase pagine G3): il pannello del BOT a Due
// schede — Attività · Libreria (catture 12 e 13). In cima la mascotte grande
// SOSPESA e il nome: cliccandoli si apre il foglio «Impostazioni del bot» con
// le sezioni di oggi (Profilo, Routine come elenco completo, Avanzate) —
// Profilo e Avanzate non spariscono. Attività, dall'alto: i Suggerimenti
// proattivi (G4, da regole e mai dal modello), il Computer del bot (card con
// anteprima e stato, clic = la scheda di oggi a 560 px), le prossime 3
// routine e gli Ultimi lavori di oggi. Libreria: quello che QUESTO bot (e i
// suoi sottoagenti) ha prodotto, con le pillole Tutti / Pagine / Media,
// raggruppato per giorno e «Mostra altro». Le larghezze restano quelle della
// 16b-correzioni-2 (pannello 340, Computer 560, layoutFor); con una SQUADRA
// aperta il pannello mostra «Membri» come prima.
//
// Fase design (DS4): il pannello è una COLONNA del sistema, con lo schema di
// PageShell (components/ui/page-shell) dentro un <aside>:
//   - la radice è un contenitore (@container): il margine laterale dipende
//     dall'AREA del pannello (24 px sotto i 900: qui lo è sempre), non dalla
//     finestra;
//   - ciò che sta FERMO sopra lo scorrimento (mascotte, nome, modello,
//     schede) porta px-1.5 e dentro una PageColumn;
//   - il corpo che scorre è un figlio diretto della radice, LARGO QUANTO IL
//     PANNELLO: la barra sta sul suo bordo destro. Lo scorrimento riserva il
//     gutter della barra su tutti e due i lati (scrollbar-gutter: stable
//     both-edges: la barra di scroll-thin occupa 6 px) e il margine sta
//     DENTRO, nella PageColumn — 6 + 24 px per lato, gli stessi della testa
//     ferma (px-1.5 + margine): così le colonne sono allineate.
// La scheda Computer non ha lo scorrimento di colonna: il suo pannello è un
// figlio diretto della radice e riempie lo spazio che resta (le sue aree che
// scorrono sono larghe quanto il pannello, col margine dentro: ComputerPanel).
// I pezzi del sistema: UnderlineTabs per le schede, FlatList/FlatRow per le
// righe, Section per i titoli di gruppo, Button per le azioni.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useLingui, Trans } from '@lingui/react/macro'
import { msg } from '@lingui/core/macro'
import type { MessageDescriptor } from '@lingui/core'
import { formatDate, phraseIn } from '../lib/i18n'
import { X, Plus, Link2, Repeat, PencilLine, Monitor } from 'lucide-react'
import { api, useStore, useResolvedModel } from '../store'
import { Bot } from '../bot/Bot'
import { useBotInfo } from '../bot/use-bot'
// fase pagine (G4): i suggerimenti, da regole e non dal modello
import { botSuggestions, type BotSuggestion } from '../lib/bot-suggestions'
// CC3 (fase computer-card): lo stato della card «Computer» dai TRE fatti (PURa)
import { computerCardState } from '../lib/computer-card'
// fase catalogo app: l'elenco unico per la regola «Collega <App>»
import { loadAppCatalog } from '../../../shared/app-catalog'
import type { GroupInfo, LibraryItemInfo, RoutineInfo, ThinkingSetting, Agent, AgentAvatar, ScreenStatus } from '../../../shared/types'
import { ChangeAvatarDialog } from './BotDialogs'
// fase 16b correzioni 2 (Q1): il risultato di layoutFor
import type { LayoutResult } from '../layout'
// fase 19b (T1) → fase 16b (S4): il pannello «Computer» vive QUI come scheda
import { ComputerPanel } from './ComputerPanel'
import { ComputerPrepRow } from './ComputerPrepRow'
// fase cartelle-mac (CM1): la sezione «Cartelle» del foglio «Impostazioni del bot»
import { BotFolders } from './BotFolders'
import { ScreenThumb } from './ScreenThumb'
// Q1 (fase squadra): la schermata Autonomia della squadra (tavola 3 del disegno)
import { TeamAutonomySheet, autonomyShortLabel, autonomyBlurb } from './TeamAutonomySheet'
// Q5 (fase squadra): la vista del team (tavola 1) — stati, contatori, prodotto
import { activityPhrase } from '../lib/activity'
import { ModelSelect } from './ui/ModelSelect'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from './ui/dropdown-menu'
import { Dialog, DialogContent, DialogTitle } from './ui/dialog'
// fase design (DS2): i pezzi del sistema
import { Button } from './ui/button'
import { PageColumn } from './ui/page-shell'
import { Section } from './ui/section'
import { FlatList, FlatRow } from './ui/flat-list'
import { UnderlineTabs } from './ui/underline-tabs'
import { cn } from '../lib/utils'
import { Text } from './ui/text'

/**
 * Lo scorrimento di colonna del pannello (il corpo di Attività e Libreria, e
 * dei Membri): figlio diretto della radice, largo quanto il pannello. Le
 * stesse classi del corpo di PageShell — il perché sta nel commento in cima.
 */
const PANEL_SCROLL = 'scroll-thin min-h-0 flex-1 overflow-y-auto overflow-x-hidden [scrollbar-gutter:stable_both-edges]'

/** Il campo di testo (textarea, input, select) dei fogli e dei Membri: 36 px, il raggio dei campi, l'anello solo da tastiera. */
const FIELD = 'w-full rounded-control bg-muted px-3 py-2 text-body outline-none focus-visible:ring-2 focus-visible:ring-ring'

/** L'etichetta ✕ del pannello, sulla riga comune (fase 16b correzioni 2, Q3). */
function PanelClose({ onClose }: { onClose(): void }) {
  const { i18n } = useLingui()
  return (
    <Button
      variant="ghost"
      size="sm"
      icon
      className="no-drag"
      aria-label={i18n.t(msg`Chiudi il pannello`)}
      title={i18n.t(msg`Chiudi il pannello`)}
      onClick={onClose}
    >
      <X className="size-4" />
    </Button>
  )
}

/** La fascia alta del pannello: trascinamento della finestra + la ✕ (Q3). Fase design (DS3): alta 52 come la testata di OGNI colonna (h-col-head), la ✕ in un bottone da 32.
 * R2 (b20-ritocchi): il velo — nel pannello dei MEMBRI il corpo scorre dalla
 * cima e passa sotto la fascia; il fondo del pannello è CARD, non la colonna
 * principale: lo dichiara a .col-head-velo con la sua variabile. */
function PanelTopBand({ onClose }: { onClose(): void }) {
  return (
    <div
      data-col-head="pannello"
      className="col-head-velo drag-region absolute inset-x-0 top-0 z-10 flex h-col-head"
      style={{ '--col-head-velo-bg': 'var(--card)' } as React.CSSProperties}
    >
      {/* w-full: la fascia è un flex in RIGA e una figlia è larga quanto il suo
          contenuto — senza, justify-end non ha spazio e la ✕ resta a SINISTRA
          invece che sul bordo destro del pannello (lo guarda
          __tests__/right-panel-design.test.ts) */}
      <div className="flex h-full w-full items-center justify-end px-4">
        <PanelClose onClose={onClose} />
      </div>
    </div>
  )
}

const TASK_LABEL: Record<string, MessageDescriptor> = {
  working: msg`in corso`,
  needs_input: msg`attende te`,
  done: msg`completato`,
  failed: msg`non riuscito`,
  cancelled: msg`annullato`
}

/** Le due schede del pannello (G3); Computer si apre dalla card di Attività. */
type PanelTab = 'activity' | 'library' | 'computer'

const TAB_LABEL: Record<'activity' | 'library', MessageDescriptor> = {
  activity: msg`Attività`,
  library: msg`Libreria`
}

/**
 * Fase design (DS4): una riga a filo che è un VERO <button>. FlatRow sa
 * essere cliccabile da sé, ma come <div role="button">; le righe della
 * Libreria e dei lavori restano <button> perché la sonda di fase pagine le
 * cerca così (un «button» col titolo del documento). Il bottone è il
 * contenitore neutro — largo quanto la lista, senza padding: il respiro lo
 * porta la riga dentro, i filetti li mette FlatList fra un bottone e l'altro.
 * `block` e non inline-block: in linea lascerebbe sotto di sé lo spazio della
 * discesa del carattere, fra una riga e l'altra.
 */
function RowButton({ onClick, children }: { onClick(): void; children: React.ReactNode }) {
  return (
    <button type="button" className="block w-full cursor-pointer text-left transition hover:bg-muted/50" onClick={onClick}>
      {children}
    </button>
  )
}

/** Riga chiave/valore senza bordi, come il mockup (S4). */
function KvRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2 text-body">
      <Text as="span" size="inherit" tone="muted" shrink={false} className="shrink-0">{label}</Text>
      <span className="min-w-0 truncate text-right text-foreground">{children}</span>
    </div>
  )
}

/** Profilo: descrizione, righe chiave/valore, Cambia aspetto, Ultimi lavori. */
function ProfileTab({ onAvatar }: { onAvatar(): void }) {
  const { i18n } = useLingui()
  const activeId = useStore((s) => s.activeId)
  const agents = useStore((s) => s.agents)
  const providers = useStore((s) => s.providers)
  const mainAgentId = useStore((s) => s.mainAgentId)
  const mainModel = useStore((s) => s.mainModel)
  const groups = useStore((s) => s.groups)
  const tasks = useStore((s) => s.tasks)
  const openTask = useStore((s) => s.openTask)
  const setMemoryOpen = useStore((s) => s.setMemoryOpen)
  const setSkillsFilterAgent = useStore((s) => s.setSkillsFilterAgent)
  // PL1 (fase plugin): la riga «Skill» apre la pagina Plugin sul segmento
  const openPlugin = useStore((s) => s.openPlugin)
  const [memories, setMemories] = useState<number | null>(null)
  const [skills, setSkills] = useState<number | null>(null)
  const agent = agents.find((a) => a.id === activeId)
  useEffect(() => {
    setMemories(null)
    setSkills(null)
    if (!activeId) return
    // fase memoria-engramma (M6): il conteggio dal motore (bot + condivise)
    void api.memoryOverview(activeId).then((o) => setMemories(o.counts.own + o.counts.shared)).catch(() => setMemories(0))
    // fase skill (S2): il conteggio viene dalla libreria unica (una chiamata)
    void api.skillsLibrary()
      .then((r) => setSkills(r.library.filter((sk) => sk.enabledFor.includes('*') || sk.enabledFor.includes(activeId)).length))
      .catch(() => setSkills(0))
  }, [activeId])
  // fase 16c correzioni (R4): il modello risolto passa dal selettore UNICO
  const resolved = useResolvedModel(agent?.id ?? null)
  if (!agent) return null
  const effectiveMain = mainAgentId ?? agents[0]?.id ?? null
  const coordinates = groups.filter((g) => g.coordinatorId === agent.id)
  const recent = tasks.filter((tk) => tk.agentId === agent.id).slice(-5).reverse()
  return (
    <div className="flex flex-col gap-4">
      <p className="text-body text-foreground/80">{agent.description || <Trans>Nessuna descrizione.</Trans>}</p>
      <div>
        <KvRow label={i18n.t(msg`Modello`)}>
          {resolved
            ? `${providers.find((p) => p.id === resolved.providerId)?.name ?? resolved.providerId} · ${resolved.model}`
            : <Text as="span" size="inherit" tone="muted" shrink={false}><Trans>da scegliere</Trans></Text>}
        </KvRow>
        <KvRow label={i18n.t(msg`Memoria`)}>
          <button className="transition hover:text-foreground" onClick={() => setMemoryOpen(true)}>
            <Trans>{memories === null ? '…' : `${memories} note`} ›</Trans>
          </button>
        </KvRow>
        {/* fase skill (S4): il pannello diventa un RIMANDO alla finestra
            «Skill» filtrata sul bot */}
        <KvRow label={i18n.t(msg`Skill`)}>
          <button
            className="transition hover:text-foreground"
            data-testid="rightpanel-skills"
            onClick={() => { setSkillsFilterAgent(activeId); openPlugin({ kind: 'segment', seg: 'skills', ...(activeId ? { agentId: activeId } : {}) }); setMemoryOpen(false) }}
          >
            <Trans>{skills === null ? '…' : `${skills}`} ›</Trans>
          </button>
        </KvRow>
        <KvRow label={i18n.t(msg`Ruolo`)}>
          {agent.id === effectiveMain
            ? <Trans>Principale</Trans>
            : coordinates.length > 0
              ? <Trans>Coordina «{coordinates[0]!.name}»</Trans>
              : <Text as="span" size="inherit" tone="muted" shrink={false}>—</Text>}
        </KvRow>
      </div>
      <div>
        <Button variant="secondary" onClick={onAvatar}>
          <Trans>Cambia aspetto</Trans>
        </Button>
      </div>
      <Section title={<Trans>Ultimi lavori</Trans>}>
        {recent.length === 0 ? (
          <Text size="small" tone="muted" shrink={false}><Trans>Nessun task.</Trans></Text>
        ) : (
          <FlatList>
            {recent.map((tk) => (
              <RowButton key={tk.id} onClick={() => openTask(tk.id)}>
                <FlatRow
                  title={tk.title}
                  trailing={<Text as="span" size="caption" tone="muted" shrink={false}>{i18n.t(TASK_LABEL[tk.status] ?? msg`${tk.status}`)}</Text>}
                />
              </RowButton>
            ))}
          </FlatList>
        )}
      </Section>
    </div>
  )
}

/** Routine del bot: nome, quando gira, prossima esecuzione, pausa/riprendi, +. */
function RoutinesTab() {
  const { i18n } = useLingui()
  const activeId = useStore((s) => s.activeId)
  const setSettingsOpen = useStore((s) => s.setSettingsOpen)
  const setSettingsTab = useStore((s) => s.setSettingsTab)
  const [routines, setRoutines] = useState<RoutineInfo[] | null>(null)
  const load = (): void => {
    if (activeId) api.listRoutines(activeId).then(setRoutines).catch(() => setRoutines([]))
  }
  useEffect(() => {
    setRoutines(null)
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId])
  if (routines === null) return <Text size="small" tone="muted" shrink={false}><Trans>caricamento…</Trans></Text>
  return (
    <div className="flex flex-col gap-4">
      <Button
        variant="ghost"
        className="w-full border border-dashed border-border"
        onClick={() => { setSettingsTab('routine'); setSettingsOpen(true) }}
      >
        <Plus className="size-4" /> <Trans>Nuova routine</Trans>
      </Button>
      {routines.length === 0 ? (
        <Text size="small" tone="muted" shrink={false}><Trans>Nessuna routine.</Trans></Text>
      ) : (
        <FlatList>
          {routines.map((r) => (
            <FlatRow
              key={r.id}
              title={r.title}
              subtitle={r.enabled
                ? (r.next_run
                    ? <Trans>prossima {formatDate(r.next_run, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</Trans>
                    : <Trans>attiva</Trans>)
                : <Trans>in pausa</Trans>}
              trailing={(
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => { void api.updateRoutine(r.id, { enabled: r.enabled ? 0 : 1 }).then(load).catch(() => undefined) }}
                >
                  {r.enabled ? <Trans>metti in pausa</Trans> : <Trans>riprendi</Trans>}
                </Button>
              )}
            />
          ))}
        </FlatList>
      )}
    </div>
  )
}

/**
 * RV4 (fase beta.2): il selettore del modello del bot — UN solo posto (il
 * ModelSelect di fase impostazioni I6, con la patch di providerId/model e
 * thinking): lo usa «Avanzate» del foglio «Impostazioni del bot» e il foglio
 * piccolo del pannello destro. Nessun secondo selettore, nessuna logica di
 * patch duplicata.
 */
function BotModelSelect({ agentId, defaultOpen }: { agentId: string; defaultOpen?: boolean }) {
  const { t } = useLingui()
  const agents = useStore((s) => s.agents)
  const agent = agents.find((a) => a.id === agentId)
  // fase 16c correzioni (R4): il modello risolto dal selettore UNICO;
  // followsMain vale anche per il provider proprio sparito (R3.6)
  const resolved = useResolvedModel(agentId)
  if (!agent) return null
  const followsMain = resolved?.followsMain === true
  const patch = (p: Partial<Agent>): void => {
    void api.updateAgent(agent.id, p).catch((e) => console.error('updateAgent:', e instanceof Error ? e.message : e))
  }
  return (
    <ModelSelect
      value={followsMain || !agent.providerId || !agent.model
        ? null
        : { providerId: agent.providerId, model: agent.model }}
      onChange={(r) => patch(r ? { providerId: r.providerId, model: r.model } : { providerId: null, model: null })}
      allowFollowMain
      thinking={agent.thinking ?? 'default'}
      onThinking={(level) => patch({ thinking: level })}
      // «Come gli altri»: i livelli del ragionamento vengono dal modello
      // principale risolto (il ⋯ resta offerto anche seguendo)
      followModel={followsMain && resolved ? { providerId: resolved.providerId, model: resolved.model } : null}
      aria-label={t`Modello del bot`}
      defaultOpen={defaultOpen}
    />
  )
}

/**
 * RV4 (fase beta.2): la riga compatta del modello nel pannello destro, sotto
 * il nome e sopra le schede — il modello è una proprietà del bot e il
 * pannello è il suo profilo. Usa il modello RISOLTO (useResolvedModel):
 * «Modello: <provider> · <modello> ›», «Come gli altri · <principale> ›» o
 * «Nessun modello» in colore d'avviso.
 */
function BotModelRow({ agentId }: { agentId: string }) {
  const { t } = useLingui()
  const agents = useStore((s) => s.agents)
  const providers = useStore((s) => s.providers)
  const mainModel = useStore((s) => s.mainModel)
  const openBotModel = useStore((s) => s.openBotModel)
  const agent = agents.find((a) => a.id === agentId)
  const resolved = useResolvedModel(agentId)
  if (!agent) return null
  const providerName = resolved ? (providers.find((p) => p.id === resolved.providerId)?.name ?? resolved.providerId) : null
  const label = resolved
    ? resolved.followsMain
      ? (mainModel?.model ? t`Come gli altri · ${mainModel.model}` : t`Come gli altri`)
      : `${providerName} · ${resolved.model}`
    : t`Nessun modello`
  // fase design (DS4): il bottone del sistema, «testo» (ghost) e tondo — è
  // un'azione del profilo, non un'azione principale; il colore d'avviso del
  // caso «Nessun modello» è l'ultima classe e vince sul grigio del ghost
  return (
    <Button
      variant="ghost"
      size="sm"
      shape="pill"
      className={cn('mt-2 max-w-full', !resolved && 'text-waiting')}
      data-testid="bot-model-row"
      title={t`Cambia il modello di questo bot`}
      onClick={() => openBotModel()}
    >
      <span className="shrink-0">{t`Modello:`}</span>
      <span className="truncate">{label} ›</span>
    </Button>
  )
}

/** Avanzate: ciò che oggi sta nelle Impostazioni › Bot, niente di inventato. */
function AdvancedTab() {
  const { t, i18n } = useLingui()
  const activeId = useStore((s) => s.activeId)
  const agents = useStore((s) => s.agents)
  const providers = useStore((s) => s.providers)
  const mainModel = useStore((s) => s.mainModel)
  const mainAgentId = useStore((s) => s.mainAgentId)
  const setMainAgent = useStore((s) => s.setMainAgent)
  const agent = agents.find((a) => a.id === activeId)
  const [notifOff, setNotifOff] = useState<boolean | null>(null)
  const [section, setSection] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  useEffect(() => {
    setConfirmDelete(false)
    setSection(agent?.section ?? '')
    setNotifOff(null)
    void api.settingsGet<string[]>('notifications.disabledAgents', []).then((v) => setNotifOff(v.includes(activeId ?? ''))).catch(() => setNotifOff(false))
  }, [activeId, agent?.section])
  // fase 16c correzioni (R4): il modello risolto passa dal selettore UNICO
  // (RV4: BotModelSelect, condiviso col foglio piccolo del pannello destro)
  if (!agent) return null
  const effectiveMain = mainAgentId ?? agents[0]?.id ?? null
  const patch = (p: Partial<Agent>): void => {
    void api.updateAgent(agent.id, p).catch((e) => console.error('updateAgent:', e instanceof Error ? e.message : e))
  }
  const toggleNotif = (off: boolean): void => {
    setNotifOff(off)
    void api.settingsGet<string[]>('notifications.disabledAgents', [])
      .then((all) => {
        const next = off ? [...new Set([...all, agent.id])] : all.filter((x) => x !== agent.id)
        return api.settingsSet('notifications.disabledAgents', next)
      })
      .catch(() => undefined)
  }
  return (
    <div className="flex flex-col gap-4">
      <Section title={<Trans>Notifiche</Trans>}>
        {/* la riga è quella a filo del sistema (clic, Invio e spazio: FlatRow);
            l'interruttore resta a mano finché ui/switch non passa ai token */}
        <FlatRow
          clickable
          onClick={() => toggleNotif(!notifOff)}
          title={<Trans>Quando finisce o mi aspetta</Trans>}
          trailing={(
            <span className={cn('relative h-6 w-10 rounded-full transition', notifOff ? 'bg-muted' : 'bg-primary')} aria-hidden="true">
              <span className={cn('absolute top-0.5 size-5 rounded-full bg-card transition-all', notifOff ? 'left-0.5' : 'right-0.5')} />
            </span>
          )}
        />
      </Section>

      <Section title={<Trans>Modello e ragionamento</Trans>}>
        {/* fase impostazioni (I6): UN solo ModelSelect al posto di select dei
            provider + ModelPicker; «Come gli altri · <modello principale>» è la
            prima voce (salva null/null, come sempre) e il ragionamento sta nel
            «⋯» della riga (I1.4). RV4: il selettore vive in BotModelSelect,
            condiviso col foglio piccolo del pannello destro */}
        <BotModelSelect agentId={agent.id} />
      </Section>

      <Section title={<Trans>Istruzioni</Trans>}>
        <textarea
          data-testid="bot-instructions"
          className={cn(FIELD, 'min-h-24')}
          placeholder={t`Descrizione / ruolo del bot (va nel system prompt)`}
          defaultValue={agent.description}
          onBlur={(e) => { if (e.target.value !== agent.description) patch({ description: e.target.value }) }}
        />
      </Section>

      <Section title={<Trans>Sezione</Trans>}>
        <input
          className={FIELD}
          placeholder={t`Progetto (titolo nella barra)`}
          value={section}
          onChange={(e) => setSection(e.target.value)}
          onBlur={() => { if (section !== (agent.section ?? '')) patch({ section }) }}
        />
      </Section>

      <div className="flex flex-col gap-2">
        {agent.id !== effectiveMain && (
          <Button variant="secondary" className="w-full" onClick={() => void setMainAgent(agent.id)}>
            <Trans>Rendi principale</Trans>
          </Button>
        )}
        {/* K2 (fase team-bot): il PRINCIPALE non si archivia né si elimina —
            qui come nel menu della barra, gli stessi percorsi */}
        {agent.id !== effectiveMain && (
          <Button
            variant="secondary"
            className="w-full"
            data-testid="bot-archive"
            onClick={() => void useStore.getState().archiveAgent(agent.id)}
          >
            <Trans>Archivia bot</Trans>
          </Button>
        )}
        {agent.id !== effectiveMain && (confirmDelete ? (
          <div className="flex flex-col gap-2">
            <Text size="small" tone="destructive" shrink={false}><Trans>Elimina {agent.name}? Si cancellano la sua chat, la memoria e le routine. I documenti nella Libreria restano.</Trans></Text>
            <div className="flex gap-2">
              <Button
                variant="destructive"
                className="flex-1"
                data-testid="bot-delete-confirm"
                onClick={() => void useStore.getState().deleteAgentWithUndo(agent.id)}
              >
                <Trans>Elimina bot</Trans>
              </Button>
              <Button variant="secondary" className="flex-1" onClick={() => setConfirmDelete(false)}>
                <Trans>Annulla</Trans>
              </Button>
            </div>
          </div>
        ) : (
          <Button variant="ghost" className="w-full text-muted-foreground hover:text-destructive" onClick={() => setConfirmDelete(true)}>
            <Trans>Elimina bot</Trans>
          </Button>
        ))}
      </div>
    </div>
  )
}

// ---- fase pagine (G4): i suggerimenti ----

/** Il setting dove vivono i suggerimenti ignorati: { [agentId]: [id…] }. */
const DISMISS_SETTING = 'suggestions.dismissed'

const SUGGESTION_ICON: Record<BotSuggestion['icon'], typeof Link2> = {
  link: Link2,
  repeat: Repeat,
  edit: PencilLine
}

/**
 * I suggerimenti proattivi di Attività: le regole di botSuggestions sullo
 * stato già disponibile (mai il modello, mai testo di terzi). Ogni riga ha la
 * sua ✕: il suggerimento non torna per quel bot (setting suggestions.dismissed).
 */
function SuggestionsBlock({ agentId }: { agentId: string }) {
  const { i18n } = useLingui()
  const entries = useStore((s) => s.entries)
  const agents = useStore((s) => s.agents)
  const connectors = useStore((s) => s.connectors)
  const composio = useStore((s) => s.composio)
  const composioGateway = useStore((s) => s.composioGateway)
  // PL1 (fase plugin): il suggerimento «Collega <App>» apre la pagina
  // Plugin DIRETTAMENTE sul dettaglio di quell'app
  const openPlugin = useStore((s) => s.openPlugin)
  const setComposerPrefill = useStore((s) => s.setComposerPrefill)
  const openBotSheet = useStore((s) => s.openBotSheet)
  const setRightPanel = useStore((s) => s.setRightPanel)
  // P3 (fase pagine · ritocchi): la lingua dell'UTENTE per il testo
  // precompilato della routine (può differire da quella dell'interfaccia)
  const activeLanguage = useStore((s) => s.activeLanguage)
  const [userLang, setUserLang] = useState<'it' | 'en' | null>(null)
  const [dismissed, setDismissed] = useState<string[]>([])
  const [installed, setInstalled] = useState<Array<{ id: string; enabledFor?: string[] | null; needsAuth?: unknown; needsReauth?: boolean }> | null>(null)

  useEffect(() => {
    let alive = true
    setDismissed([])
    setInstalled(null)
    setUserLang(null)
    void api.settingsGet<Record<string, string[]>>(DISMISS_SETTING, {})
      .then((v) => { if (alive) setDismissed(v[agentId] ?? []) })
      .catch(() => undefined)
    // P3: l'ultima lingua rilevata da un messaggio umano (currentUserLanguage
    // del daemon); null → vale la lingua dell'interfaccia
    void api.settingsGet<string | null>('agent.userLanguage', null)
      .then((v) => { if (alive) setUserLang(v === 'it' || v === 'en' ? v : null) })
      .catch(() => undefined)
    void api.connectorsInstalled()
      .then((r) => { if (alive) setInstalled((r as { servers: Array<{ id: string; enabledFor?: string[] | null; needsAuth?: unknown; needsReauth?: boolean }> }).servers) })
      .catch(() => undefined)
    return () => { alive = false }
  }, [agentId])

  // le app del catalogo con il loro stato per QUESTO bot (la stessa regola
  // della finestra App: collegata diretta o dentro l'account Composio)
  const apps = useMemo(() => {
    const staticReady = new Set(connectors.filter((c) => c.clientRegistration === 'static' && c.hasStaticCredentials).map((c) => c.id))
    const catalog = loadAppCatalog({ staticClientsReady: staticReady })
    const directState = new Map(connectors.map((c) => [c.id, c.state.status]))
    const gateway = new Map((composioGateway?.connected ?? []).map((a) => [a.slug, a]))
    const key = new Map((composio?.connected ?? []).map((a) => [a.slug, a]))
    const serverById = new Map((installed ?? []).map((s) => [s.id, s]))
    return catalog.map((app) => {
      let connectedForBot = false
      const server = app.directId ? serverById.get(app.directId) : undefined
      if (server) {
        const enabled = server.enabledFor == null || server.enabledFor.includes('*') || server.enabledFor.includes(agentId)
        connectedForBot = enabled && !server.needsAuth && !server.needsReauth
      } else if (app.directId && directState.get(app.directId) === 'connected') {
        // collegata senza righe per-bot: vale per tutti i bot
        connectedForBot = true
      }
      const slug = app.composioSlug
      if (!connectedForBot && slug) {
        const g = gateway.get(slug)
        const k = key.get(slug)
        connectedForBot = g?.status === 'ACTIVE' || k?.status === 'ACTIVE'
      }
      return { id: app.id, name: app.name, connectedForBot }
    })
  }, [connectors, composio, composioGateway, installed, agentId])

  const suggestions = useMemo(() => botSuggestions({
    messages: entries
      .filter((e) => e.kind === 'message' && e.role === 'user')
      .map((e) => ({
        text: e.content,
        at: e.createdAt,
        initiator: e.meta?.initiator as string | undefined,
        fromAgentId: e.meta?.fromAgentId as string | undefined
      })),
    apps,
    agentDescription: agents.find((a) => a.id === agentId)?.description ?? '',
    turns: entries.filter((e) => e.kind === 'message' && e.role === 'user' && !e.meta?.initiator && !e.meta?.fromAgentId).length,
    dismissed
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [entries, apps, agents, agentId, dismissed])

  const dismiss = (id: string): void => {
    setDismissed((d) => [...d, id])
    void api.settingsGet<Record<string, string[]>>(DISMISS_SETTING, {})
      .then((all) => api.settingsSet(DISMISS_SETTING, { ...all, [agentId]: [...new Set([...(all[agentId] ?? []), id])] }))
      .catch(() => undefined)
  }
  /**
   * P3: il testo precompilato della routine segue la lingua dell'UTENTE (o,
   * in mancanza, quella dell'interfaccia): «Fai di questo una routine: …» /
   * «Make this a routine: …». Quando la lingua coincide con quella attiva
   * basta il msg macro; quando DIFFERISCE si legge la frase dal catalogo di
   * quella lingua (i18n.t traduce sempre nella lingua attiva) — il msgid è
   * quello del macro, così i due testi non possono divergere.
   */
  const makeRoutinePrefill = async (request: string): Promise<void> => {
    const lang = userLang ?? activeLanguage
    const phrase = msg`Fai di questo una routine: ${request}`
    const text = lang === activeLanguage
      ? i18n.t(phrase)
      : await phraseIn(lang, phrase.id!, { request })
    setComposerPrefill(text)
    setRightPanel(false)
  }
  const run = (s: BotSuggestion): void => {
    if (s.action.kind === 'connect-app') openPlugin({ kind: 'app', appId: s.action.appId })
    else if (s.action.kind === 'create-routine') void makeRoutinePrefill(s.action.request)
    else openBotSheet('description')
  }
  if (suggestions.length === 0) return null
  /** P3: il testo della riga lo costruisce la UI da action.kind (+ il nome
   * dell'app del catalogo), nella lingua dell'interfaccia — il modello puro
   * non porta più etichette fisse. */
  const labelOf = (s: BotSuggestion): string => {
    if (s.action.kind === 'connect-app') {
      // il nome come ESPRESSIONE del template: il segnaposto resta {0} (il
      // msgid condiviso con la UI di oggi) invece di uno nominato che il
      // catalogo non ha
      const { appId } = s.action
      return i18n.t(msg`Collega ${apps.find((a) => a.id === appId)?.name ?? ''}`)
    }
    return s.action.kind === 'create-routine'
      ? i18n.t(msg`Crea una routine`)
      : i18n.t(msg`Descrivi cosa fa questo bot`)
  }
  return (
    <div data-testid="bot-suggestions" className="flex flex-col gap-1.5">
      {suggestions.map((s) => {
        const Icon = SUGGESTION_ICON[s.icon] ?? Link2
        return (
          <div key={s.id} className="flex items-center gap-2 rounded-surface bg-muted/60 p-1.5 pl-3" data-testid="bot-suggestion">
            <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            {/* l'etichetta è l'azione (ghost); cede lei se non c'è posto: il
                bottone del sistema non si restringe da sé (shrink-0, senza a
                capo), qui deve troncare come la riga di prima */}
            <Button variant="ghost" size="sm" className="min-w-0 flex-1 shrink justify-start px-1" onClick={() => run(s)}>
              <span className="truncate">{labelOf(s)}</span>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              icon
              aria-label={i18n.t(msg`Ignora il suggerimento`)}
              title={i18n.t(msg`Ignora il suggerimento`)}
              data-testid="bot-suggestion-dismiss"
              onClick={() => dismiss(s.id)}
            >
              <X className="size-4" />
            </Button>
          </div>
        )
      })}
    </div>
  )
}

// ---- fase pagine (G3): la scheda Attività ----

/** Il giorno locale di un timestamp (per i gruppi della Libreria del bot). */
function dayKeyOf(at: number): number {
  const d = new Date(at)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

/** La card del Computer: anteprima piccola dello schermo e stato; clic = la scheda di oggi (560 px). */
function ComputerCard({ agentId }: { agentId: string }) {
  const { i18n } = useLingui()
  const openBotTab = useStore((s) => s.openBotTab)
  const screenStatus = useStore((s) => s.screenStatus[agentId])
  // CC3 (fase computer-card): i TRE fatti — lo stato del box (evento box /
  // RPC box:runtime), l'attività del bot e il browser. La logica sta nella
  // funzione PURA computerCardState: qui si mostra soltanto
  const boxRuntime = useStore((s) => s.boxRuntime)
  const activity = useStore((s) => s.activity[agentId] ?? null)
  const boxSetup = useStore((s) => s.boxSetup)
  const boxInUse = useStore((s) => s.boxInUse)
  const [browser, setBrowser] = useState<ScreenStatus['browser']>('stopped')
  useEffect(() => {
    let alive = true
    // CCK1 (fase computer-card-correzioni): la RISPOSTA della RPC box:runtime
    // ENTRA nello store (readBoxRuntime, la STESSA azione dell'evento `box`):
    // l'evento parte SOLO al cambio, la finestra aperta col box GIÀ acceso
    // non lo riceverebbe mai e la card resterebbe «Spento». Così anche la
    // modalità della card (readBoxInUse). screen:status copre l'apertura
    // della finestra, l'evento screen i cambi. Anche il box-setup si RILEGGE:
    // l'evento della preparazione può partire mentre la finestra è chiusa
    // (resumeAtBoot del daemon) e andrebbe perso
    void api.screenStatus(agentId).then((s) => { if (alive) setBrowser(s.browser) }).catch(() => undefined)
    void useStore.getState().readBoxRuntime()
    void useStore.getState().readBoxInUse()
    void api.boxSetupState().then((s) => { if (alive && s) useStore.setState({ boxSetup: s }) }).catch(() => undefined)
    return () => { alive = false }
  }, [agentId])
  const view = computerCardState({
    boxRuntime,
    activity,
    browser: screenStatus?.browser ?? browser,
    boxSetupPhase: boxSetup?.phase ?? null,
    boxInUse
  })
  return (
    <div
      role="button"
      tabIndex={0}
      // fase design (DS4): la card ha il raggio delle superfici e l'anello del
      // sistema, SOLO da tastiera (quello del Button: qui non si può usare il
      // pezzo — la card deve restare un div col ruolo, ci sono dentro l'anteprima
      // e il suo bottone «Stacca»)
      className="group w-full cursor-pointer overflow-hidden rounded-surface bg-muted/60 text-left transition outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      data-testid="bot-computer-card"
      onClick={() => openBotTab('computer')}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          openBotTab('computer')
        }
      }}
    >
      {/* SV2 (fase schermo-vivo): l'anteprima DAL VIVO dello schermo del bot
          (sola lettura, NESSUN input) quando il browser è acceso; spento resta
          il riquadro di oggi. Il clic qui attorno apre la scheda Computer */}
      <ScreenThumb
        agentId={agentId}
        browserRunning={(screenStatus?.browser ?? browser) === 'running'}
        onDetach={() => { void api.pipOpen(agentId).catch(() => undefined) }}
      />
      {/* la riga del titolo: icona · nome · stato (12 px fra icona e testo, come le righe del sistema) */}
      <span className="flex items-center gap-row-gap px-3 py-2">
        <Monitor className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <Text as="span" weight="medium" truncate className="flex-1"><Trans>Computer</Trans></Text>
        <Text as="span" size="caption" tone="muted" shrink={false} className="flex shrink-0 items-center gap-1.5" data-testid="bot-computer-status">
          <span className={`size-2 rounded-full ${view.dot}`} aria-hidden="true" />
          {i18n.t(view.label)}
        </Text>
      </span>
      {/* la riga sotto: la frase dell'attività del computer (mai il testo di un
          comando) oppure «Browser aperto»; niente quando non c'è niente */}
      {view.line !== null && (
        <span className="block truncate px-3 pb-3 text-small text-muted-foreground" data-testid="bot-computer-line">
          {i18n.t(view.line)}
        </span>
      )}
    </div>
  )
}

/** Attività (G3), dall'alto: Suggerimenti, Computer, le prossime 3 routine, i lavori di oggi. */
function ActivityTab({ agentId }: { agentId: string }) {
  const { i18n } = useLingui()
  const tasks = useStore((s) => s.tasks)
  const openTask = useStore((s) => s.openTask)
  const openBotSheet = useStore((s) => s.openBotSheet)
  const [routines, setRoutines] = useState<RoutineInfo[] | null>(null)
  useEffect(() => {
    let alive = true
    setRoutines(null)
    void api.listRoutines(agentId)
      .then((r) => { if (alive) setRoutines(r) })
      .catch(() => { if (alive) setRoutines([]) })
    return () => { alive = false }
  }, [agentId])
  const next3 = (routines ?? [])
    .filter((r) => r.enabled && r.next_run)
    .sort((a, b) => (a.next_run ?? 0) - (b.next_run ?? 0))
    .slice(0, 3)
  const today = dayKeyOf(Date.now())
  const todayTasks = tasks.filter((t) => t.agentId === agentId && dayKeyOf(t.createdAt) === today).slice(-5).reverse()
  return (
    <div className="flex flex-col gap-4">
      <SuggestionsBlock agentId={agentId} />
      {/* la card e la riga della preparazione sono un blocco solo: la riga sta
          ATTACCATO alla card (OB4: «sotto Computer»), 4 px, non a 16 come il resto */}
      <div className="flex flex-col gap-1">
        <ComputerCard agentId={agentId} />
        {/* OB4: la preparazione del computer che prosegue fuori dalla guida */}
        <ComputerPrepRow />
      </div>
      <Section
        title={<Trans>Routine</Trans>}
        action={(
          // -mr-3: il bottone «testo» sporge del suo respiro laterale, così la
          // scritta finisce sul bordo destro della colonna come le righe sotto
          <Button variant="ghost" size="sm" className="-mr-3" onClick={() => openBotSheet('routines')}>
            <Trans>Tutte</Trans> ›
          </Button>
        )}
      >
        {routines === null ? (
          <Text size="small" tone="muted" shrink={false}><Trans>caricamento…</Trans></Text>
        ) : next3.length === 0 ? (
          <Text size="small" tone="muted" shrink={false}><Trans>Nessuna routine in programma.</Trans></Text>
        ) : (
          <FlatList>
            {next3.map((r) => (
              <FlatRow
                key={r.id}
                title={r.title}
                subtitle={<Trans>prossima {formatDate(r.next_run!, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</Trans>}
              />
            ))}
          </FlatList>
        )}
      </Section>
      <Section title={<Trans>Ultimi lavori</Trans>}>
        {todayTasks.length === 0 ? (
          <Text size="small" tone="muted" shrink={false}><Trans>Oggi ancora niente.</Trans></Text>
        ) : (
          <FlatList>
            {todayTasks.map((tk) => (
              <RowButton key={tk.id} onClick={() => openTask(tk.id)}>
                <FlatRow
                  title={tk.title}
                  trailing={<Text as="span" size="caption" tone="muted" shrink={false}>{i18n.t(TASK_LABEL[tk.status] ?? msg`${tk.status}`)}</Text>}
                />
              </RowButton>
            ))}
          </FlatList>
        )}
      </Section>
    </div>
  )
}

// ---- fase pagine (G3): la scheda Libreria del bot ----

/** Il filtro a pillola della Libreria del bot. */
type BotLibraryFilter = 'all' | 'pages' | 'media'

const FILTER_LABEL: Record<BotLibraryFilter, MessageDescriptor> = {
  all: msg`Tutti`,
  pages: msg`Pagine`,
  media: msg`Media`
}

/** Le due etichette fisse dei gruppi per giorno (poi la data formattata). */
const DAY_TODAY = msg`Oggi`
const DAY_YESTERDAY = msg`Ieri`

/** Le voci per giorno: «Oggi», «Ieri», poi la data. */
function dayGroups(items: LibraryItemInfo[]): Array<{ key: string; label: MessageDescriptor | string; items: LibraryItemInfo[] }> {
  const byDay = new Map<number, LibraryItemInfo[]>()
  for (const i of items) {
    const k = dayKeyOf(i.updatedAt)
    byDay.set(k, [...(byDay.get(k) ?? []), i])
  }
  const today = dayKeyOf(Date.now())
  const yesterday = dayKeyOf(Date.now() - 86_400_000)
  return [...byDay.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([k, its]) => ({
      key: String(k),
      label: k === today ? DAY_TODAY : k === yesterday ? DAY_YESTERDAY : formatDate(k),
      items: its.sort((a, b) => b.updatedAt - a.updatedAt)
    }))
}

/** La Libreria del bot: i suoi elementi (e dei suoi sottoagenti), per giorno. */
function BotLibraryTab({ agentId }: { agentId: string }) {
  const { i18n } = useLingui()
  const agents = useStore((s) => s.agents)
  const openPage = useStore((s) => s.openPage)
  const openLibrary = useStore((s) => s.openLibrary)
  const [items, setItems] = useState<LibraryItemInfo[] | null>(null)
  const [filter, setFilter] = useState<BotLibraryFilter>('all')
  const [more, setMore] = useState<Record<string, number>>({})
  useEffect(() => {
    let alive = true
    setItems(null)
    setMore({})
    void api.libraryList(undefined, undefined)
      .then((all) => { if (alive) setItems(all) })
      .catch(() => { if (alive) setItems([]) })
    return () => { alive = false }
  }, [agentId])
  // i sottoagenti di questo bot firmano con il loro id: le loro voci stanno qui
  const authors = useMemo(() => new Set([agentId, ...agents.filter((a) => a.parentId === agentId).map((a) => a.id)]), [agents, agentId])
  const shown = useMemo(() => {
    const mine = (items ?? []).filter((i) => authors.has(i.authorAgentId))
    // Grafici dentro Tutti; Pagine = documenti; Media = file (immagini comprese)
    if (filter === 'pages') return mine.filter((i) => i.kind === 'document')
    if (filter === 'media') return mine.filter((i) => i.kind === 'file')
    return mine
  }, [items, authors, filter])
  const groups = useMemo(() => dayGroups(shown), [shown])
  const kindOf = (i: LibraryItemInfo): string =>
    i.kind === 'document' ? i18n.t(msg`Pagina`) : i.kind === 'chart' ? i18n.t(msg`Grafico`) : i18n.t(msg`File`)
  return (
    <div data-testid="bot-library" className="flex flex-col gap-4">
      {/* il filtro è un interruttore a segmenti (non le schede a sottolineatura
          della testa, subito sopra: due righe di schede uguali si leggerebbero
          come una sola): la voce scelta è «secondary», le altre «ghost». Le
          tre voci restano i figli diretti del contenitore: la sonda di fase
          pagine le prende in ordine (button:nth-child) */}
      <div className="flex gap-1" data-testid="bot-library-filters">
        {(Object.keys(FILTER_LABEL) as BotLibraryFilter[]).map((f) => (
          <Button
            key={f}
            variant={filter === f ? 'secondary' : 'ghost'}
            size="sm"
            shape="pill"
            onClick={() => { setFilter(f); setMore({}) }}
          >
            {i18n.t(FILTER_LABEL[f])}
          </Button>
        ))}
      </div>
      {items === null ? (
        <Text size="small" tone="muted" shrink={false}><Trans>caricamento…</Trans></Text>
      ) : shown.length === 0 ? (
        <Text size="small" tone="muted" shrink={false}>
          <Trans>Le pagine, i grafici e i file di questo bot finiscono qui.</Trans>
        </Text>
      ) : (
        <div className="flex flex-col gap-4">
          {groups.map((g) => {
            const limit = 5 + (more[g.key] ?? 0)
            const rows = g.items.slice(0, limit)
            return (
              // il ritmo di Section (titolo grigio, 12 px, contenuto) scritto a
              // mano: il giorno resta un <p>, perché la sonda di fase pagine lo
              // cerca così («Oggi»), e il titolo di Section è un <h2>
              <div key={g.key} className="flex flex-col gap-section-head">
                <Text size="caption" tone="muted" weight="medium" shrink={false}>{typeof g.label === 'string' ? g.label : i18n.t(g.label)}</Text>
                <FlatList>
                  {rows.map((i) => (
                    <RowButton key={i.id} onClick={() => (i.kind === 'document' ? openPage(i.id, 'chat') : openLibrary(i.id))}>
                      <FlatRow
                        title={i.kind === 'document' ? <>{i.title}<span className="ml-1.5 text-caption font-normal text-muted-foreground">v{i.currentVersion}</span></> : i.title}
                        trailing={<Text as="span" size="caption" tone="muted" shrink={false}>{kindOf(i)}</Text>}
                      />
                    </RowButton>
                  ))}
                  {g.items.length > limit && (
                    // flex w-fit: da solo in un contenitore a blocchi un
                    // inline-flex lascerebbe sotto di sé lo spazio della
                    // discesa del carattere; -ml-3 allinea la scritta alle righe
                    <Button
                      variant="ghost"
                      size="sm"
                      className="mt-1 -ml-3 flex w-fit"
                      onClick={() => setMore((m) => ({ ...m, [g.key]: (m[g.key] ?? 0) + 5 }))}
                    >
                      <Trans>Mostra altro</Trans>
                    </Button>
                  )}
                </FlatList>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

// ---- fase pagine (G3): il foglio «Impostazioni del bot» ----

/**
 * Il foglio con le sezioni di oggi — Profilo, Routine (elenco completo) e
 * Avanzate — che si apre cliccando il nome o la mascotte. focus: 'routines'
 * scorre alla sezione, 'description' mette a fuoco le Istruzioni (G4).
 */
function BotSettingsSheet({ agentId, avatar, onClose }: { agentId: string; avatar: AgentAvatar; onClose(): void }) {
  const { i18n } = useLingui()
  const agents = useStore((s) => s.agents)
  const focus = useStore((s) => s.botSheetFocus)
  const [avatarOpen, setAvatarOpen] = useState(false)
  const contentRef = useRef<HTMLDivElement>(null)
  const name = agents.find((a) => a.id === agentId)?.name ?? ''
  useEffect(() => {
    if (!focus) return
    const t = setTimeout(() => {
      if (focus === 'routines') contentRef.current?.querySelector('[data-testid="bot-sheet-routines"]')?.scrollIntoView({ block: 'start' })
      else if (focus === 'folders') contentRef.current?.querySelector('[data-testid="bot-sheet-folders"]')?.scrollIntoView({ block: 'start' })
      else if (focus === 'description') {
        const el = contentRef.current?.querySelector<HTMLTextAreaElement>('[data-testid="bot-instructions"]')
        el?.focus()
        el?.scrollIntoView({ block: 'center' })
      }
    }, 150)
    return () => clearTimeout(t)
  }, [focus])
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent className="max-w-xl" data-testid="bot-sheet">
        <DialogTitle>{i18n.t(msg`Impostazioni del bot`)}</DialogTitle>
        <div ref={contentRef} className="max-h-[70vh] overflow-y-auto scroll-thin pr-1">
          {/* fase design (DS4): il nome è il titolo del foglio (text-title: i
              titoli dei pannelli e dei dialoghi; Bricolage resta solo al titolo
              di pagina) e le sezioni sono Section, a 16 px l'una dall'altra */}
          <div className="flex flex-col gap-4">
            <Text size="title" weight="semibold" shrink={false}>{name}</Text>
            <Section title={<Trans>Profilo</Trans>}>
              <ProfileTab onAvatar={() => setAvatarOpen(true)} />
            </Section>
            {/* fase cartelle-mac (CM1): le cartelle del Mac collegate al bot, col permesso */}
            <BotFolders />
            <Section title={<Trans>Routine</Trans>} testId="bot-sheet-routines" className="scroll-mt-4">
              <RoutinesTab />
            </Section>
            <Section title={<Trans>Avanzate</Trans>}>
              <AdvancedTab />
            </Section>
          </div>
        </div>
        {avatarOpen && <ChangeAvatarDialog agentId={agentId} current={avatar} onClose={() => setAvatarOpen(false)} />}
      </DialogContent>
    </Dialog>
  )
}

/**
 * RV4 (fase beta.2): il foglio piccolo del modello del bot — lo STESSO
 * selettore del foglio «Impostazioni del bot» (BotModelSelect), aperto
 * dall'area destra (la riga sotto il nome) e dal bottone «Scegli un
 * modello» delle notice in chat. L'altezza minima lascia spazio all'elenco
 * (il popover del ModelSelect, max-h-80 su top-11, sta nel foglio).
 */
function BotModelSheet({ agentId, onClose }: { agentId: string; onClose(): void }) {
  const { i18n } = useLingui()
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent className="max-w-md">
        <DialogTitle>{i18n.t(msg`Modello del bot`)}</DialogTitle>
        <div className="min-h-[24rem]">
          <BotModelSelect agentId={agentId} defaultOpen />
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** Il pannello del bot: mascotte sospesa (clic = Impostazioni), schede, contenuto. */
function BotPanel({ layout, onClose }: { layout: LayoutResult; onClose(): void }) {
  const { i18n } = useLingui()
  const activeId = useStore((s) => s.activeId)
  const info = useBotInfo(activeId)
  const computerPanel = useStore((s) => s.computerPanel)
  // fase 16b correzioni 2 (Q1): la scheda aperta vive nello store — è lei che
  // dice a layoutFor quanto dev'essere largo il pannello (Computer = wide)
  const setPanelTab = useStore((s) => s.setPanelTab)
  const [tab, setTab] = useState<PanelTab>(() => {
    const t = useStore.getState().panelTab
    return t === 'members' ? 'activity' : t
  })
  const tabRequest = useStore((s) => s.botPanelTabRequest)
  const clearTabRequest = useStore((s) => s.clearBotPanelTabRequest)
  const botSheetOpen = useStore((s) => s.botSheetOpen)
  const openBotSheet = useStore((s) => s.openBotSheet)
  const closeBotSheet = useStore((s) => s.closeBotSheet)
  // RV4 (fase beta.2): il foglio piccolo del modello (riga qui sotto + notice in chat)
  const botModelOpen = useStore((s) => s.botModelOpen)
  const closeBotModel = useStore((s) => s.closeBotModel)
  const asideRef = useRef<HTMLElement>(null)
  // G2 (fase 0.3.1001 grafica): aprendo, il focus va al primo controllo del
  // pannello (la ✕) — come già faceva l'overlay, anche quando è docked
  useEffect(() => {
    asideRef.current?.querySelector<HTMLElement>('button')?.focus()
  }, [])
  // «Guarda lo schermo» delle card e la TakeoverCard aprono il pannello sulla
  // scheda Computer (S4); le Impostazioni › Bot aprono il foglio (Routine)
  useEffect(() => {
    if (computerPanel.open) setTab('computer')
  }, [computerPanel.open])
  useEffect(() => {
    if (tabRequest) {
      setTab(tabRequest === 'computer' ? 'computer' : 'activity')
      clearTabRequest()
    }
  }, [tabRequest, clearTabRequest])
  useEffect(() => {
    setPanelTab(tab)
  }, [tab, setPanelTab])
  if (!info) return null
  const overlay = layout.panel === 'overlay'
  return (
    <aside
      ref={asideRef}
      data-testid="bot-panel"
      // @container: il margine laterale delle colonne dipende dalla larghezza
      // del PANNELLO (lo legge PageColumn), non della finestra
      className={cn(
        '@container flex flex-col',
        overlay
          ? // Q1: il pannello galleggia sopra la chat — ombra morbida, nessun bordo
            'absolute bottom-0 right-0 top-0 z-10 bg-card shadow-soft'
          : 'relative shrink-0 border-l border-border/50 bg-card transition-[width]'
      )}
      style={{ width: layout.panelWidth }}
    >
      <PanelTopBand onClose={onClose} />
      {/* la testa FERMA: px-1.5 (i 6 px del gutter che lo scorrimento riserva
          per lato) e dentro la colonna col margine — la stessa ascissa del
          contenuto che scorre sotto */}
      <div className="shrink-0 px-1.5">
        <PageColumn className="flex flex-col items-center pt-col-head">
          {/* la mascotte grande sospesa e il nome: UN bottone, apre le
              Impostazioni del bot (G3). L'anello è quello del sistema, solo da
              tastiera; il nome è il titolo del pannello (text-title) */}
          <button
            className="flex flex-col items-center rounded-surface outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            data-testid="bot-settings-trigger"
            aria-label={i18n.t(msg`Impostazioni del bot`)}
            title={i18n.t(msg`Impostazioni del bot`)}
            onClick={() => openBotSheet()}
          >
            <Bot family={info.avatar.family} color={info.avatar.color} state={info.state} size={110} dimmed={info.dimmed} label={info.agent.name} />
            <span aria-hidden="true" className="mt-1 h-2 w-16 rounded-full bg-foreground/10" />
            <Text as="h2" size="title" weight="semibold" shrink={false} className="mt-3">{info.agent.name}</Text>
          </button>
          {/* RV4 (fase beta.2): la riga del modello — sotto il nome, sopra le
              schede: il modello è una proprietà del bot e questo è il suo profilo */}
          <BotModelRow agentId={info.agent.id} />
          {/* fase pagine (G3): le due schede — Attività · Libreria. Fase design
              (DS4): il pezzo del sistema, testo con la sottolineatura su una
              riga sola. w-full: in una colonna items-center l'involucro sarebbe
              largo quanto le due etichette — così il suo filetto di base
              attraversa la colonna e divide la testa dal corpo che scorre — e
              justify-center-safe mette le schede al centro come la testa (se
              non ci stanno, dalla riga che scorre si raggiungono lo stesso).
              Il testid di ogni scheda sta sulla sua ETICHETTA, dentro il
              bottone: il pezzo non ha un testid per scheda, e il clic
              sull'etichetta arriva al bottone. Sulla scheda Computer nessuna
              delle due è scelta, come prima */}
          <UnderlineTabs<PanelTab>
            className="mt-3 w-full [&>[role=tablist]]:justify-center-safe"
            tabs={(Object.keys(TAB_LABEL) as Array<'activity' | 'library'>).map((id) => ({ id, label: <span data-testid={`bot-tab-${id}`}>{i18n.t(TAB_LABEL[id])}</span> }))}
            value={tab}
            onChange={setTab}
          />
        </PageColumn>
      </div>
      {tab === 'computer' && activeId ? (
        // la scheda Computer non ha lo scorrimento di colonna: il suo pannello
        // è un figlio diretto della radice e riempie lo spazio che resta
        <ComputerPanel agentId={activeId} onClose={() => setTab('activity')} embedded />
      ) : (
        <div className={PANEL_SCROLL} data-testid="bot-panel-scroll">
          <PageColumn width="reading" className="flex flex-col gap-4 pt-4 pb-6">
            {tab === 'activity' && activeId && <ActivityTab agentId={activeId} />}
            {tab === 'library' && activeId && <BotLibraryTab agentId={activeId} />}
          </PageColumn>
        </div>
      )}
      {botSheetOpen && activeId && <BotSettingsSheet agentId={activeId} avatar={info.avatar} onClose={closeBotSheet} />}
      {botModelOpen && activeId && <BotModelSheet agentId={activeId} onClose={closeBotModel} />}
    </aside>
  )
}

/** Q5 (fase squadra): la riga di un membro nella vista del team (hook a posto:
 * nome nel colore del bot, stato, ruolo, attività o contatori). */
function TeamMemberRow({ m, activity }: {
  m: { agentId: string; name: string; state: 'lavora' | 'aspetta-te' | 'fermo' | 'finito' | 'coordina'; role: string; pagesRead: number; filesWritten: number; subagents: number }
  activity: MessageDescriptor | null
}) {
  const { i18n } = useLingui()
  const info = useBotInfo(m.agentId)
  const av = info ? `var(--bot-${info.avatar.color})` : undefined
  const stateLabel =
    m.state === 'lavora' ? <Trans>lavora</Trans>
    : m.state === 'aspetta-te' ? <Trans>aspetta te</Trans>
    : m.state === 'finito' ? <Trans>finito</Trans>
    : m.state === 'coordina' ? <Trans>coordina</Trans>
    : <Trans>fermo</Trans>
  const counters = [
    `${m.pagesRead} ${i18n.t(msg`pagine lette`)}`,
    ...(m.filesWritten ? [`${m.filesWritten} ${i18n.t(msg`file`)}`] : []),
    ...(m.subagents ? [`${m.subagents} ${i18n.t(msg`sottoagenti`)}`] : [])
  ].join(' · ')
  return (
    <div className="rounded-surface bg-muted/50 px-3 py-2">
      <Text shrink={false} className="flex items-baseline gap-2">
        <Text as="span" size="inherit" weight="medium" shrink={false} style={av ? { color: av } : undefined}>{m.name}</Text>
        <span className={m.state === 'aspetta-te' ? 'text-caption font-medium text-waiting' : 'text-caption text-muted-foreground'}>{stateLabel}</span>
      </Text>
      {m.role && <Text size="small" tone="muted" shrink={false} className="mt-0.5">{m.role}</Text>}
      <Text size="caption" tone="muted" shrink={false} className="mt-0.5">
        {activity ? i18n.t(activity) : counters}
      </Text>
    </div>
  )
}

/** Il pannello della SQUADRA: Membri (S4). */
function MembersPanel({ layout, group, onClose }: { layout: LayoutResult; group: GroupInfo; onClose(): void }) {
  const { i18n } = useLingui()
  const agents = useStore((s) => s.agents)
  const groupUpdate = useStore((s) => s.groupUpdate)
  // K2 (fase team-bot): archivia/elimina dagli stessi percorsi del menu
  const groupArchive = useStore((s) => s.groupArchive)
  const groupDeleteWithUndo = useStore((s) => s.groupDeleteWithUndo)
  const [description, setDescription] = useState(group.description)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleteMembers, setDeleteMembers] = useState(false)
  const [busy, setBusy] = useState(false)
  // Q1 (fase squadra): la schermata 3 del disegno (autonomia della squadra)
  const [autonomyOpen, setAutonomyOpen] = useState(false)
  const asideRef = useRef<HTMLElement>(null)
  // Q5 (fase squadra): la vista del team e l'attività live dei membri
  const groupOverview = useStore((s) => s.groupOverview)
  const openPage = useStore((s) => s.openPage)
  const activityOf = (agentId: string): MessageDescriptor | null => {
    const a = useStore.getState().activity[agentId]
    return a ? activityPhrase(a, 'present', i18n.locale === 'en' ? 'en' : 'it') : null
  }
  // G2 (fase 0.3.1001 grafica): anche il pannello dei membri docked prende il
  // focus sul primo controllo all'apertura, come l'overlay
  useEffect(() => {
    asideRef.current?.querySelector<HTMLElement>('button')?.focus()
  }, [])
  useEffect(() => setDescription(group.description), [group.id, group.description])
  const memberAgent = (id: string): Agent | undefined => agents.find((a) => a.id === id)
  // K2 (fase team-bot): si aggiunge alla squadra solo un bot VIVO (gli
  // archiviati e gli eliminati non sono candidati)
  const notIn = agents.filter((a) => !a.parentId && !a.archivedAt && !a.deletedAt && !group.members.some((m) => m.agentId === a.id))
  const overlay = layout.panel === 'overlay'
  return (
    <aside
      ref={asideRef}
      // @container: come nel pannello del bot — il margine delle colonne
      // dipende dalla larghezza del pannello
      className={cn(
        '@container flex flex-col',
        overlay
          ? 'absolute bottom-0 right-0 top-0 z-10 bg-card shadow-soft'
          : 'relative shrink-0 border-l border-border/50 bg-card transition-[width]'
      )}
      style={{ width: layout.panelWidth }}
    >
      <PanelTopBand onClose={onClose} />
      {/* lo stesso corpo del pannello del bot (PANEL_SCROLL: largo quanto il
          pannello, margine dentro); il titolo scorre col contenuto, com'era */}
      <div className={PANEL_SCROLL}>
        <PageColumn width="reading" className="flex flex-col gap-4 pt-col-head pb-6">
          <Text as="h2" size="title" weight="semibold" shrink={false}>{group.name}</Text>
          {/* Q5 (fase squadra): la vista del team del disegno — stato, ruolo,
              attività di adesso e contatori per ogni membro */}
          <Section title={<Trans>Il team</Trans>} size="body">
            <div className="flex flex-col gap-2" data-testid="team-overview">
              {groupOverview.members.map((m) => (
                <TeamMemberRow key={m.agentId} m={m} activity={activityOf(m.agentId)} />
              ))}
            </div>
          </Section>
          {/* Q5: «Prodotto dalla squadra» — i documenti creati nei turni della squadra */}
          {groupOverview.produced.length > 0 && (
            <Section title={<Trans>Prodotto dal team</Trans>} size="body">
              <FlatList testId="team-produced">
                {groupOverview.produced.map((it, i) => (
                  <RowButton key={i} onClick={() => it.kind === 'document' && it.id && openPage(it.id, 'library')}>
                    <FlatRow title={it.title} trailing={<Text as="span" size="caption" tone="muted" shrink={false}>{it.authorName}</Text>} />
                  </RowButton>
                ))}
              </FlatList>
            </Section>
          )}
          <Section title={<Trans>Membri</Trans>}>
            <FlatList>
              {group.members.map((m) => {
                const a = memberAgent(m.agentId)
                const coord = m.agentId === group.coordinatorId
                return (
                  <FlatRow
                    key={m.agentId}
                    title={<>{m.name}{coord && <span className="ml-1.5 text-caption font-normal text-muted-foreground">· <Trans>coordinatore</Trans></span>}</>}
                    // -mr-3: la scritta di «Togli» finisce sul bordo destro della colonna
                    trailing={group.members.length > 1 && !coord ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="-mr-3 text-destructive hover:text-destructive"
                        onClick={() => { setBusy(true); void groupUpdate(group.id, { removeMemberIds: [m.agentId] }).finally(() => setBusy(false)) }}
                      >
                        <Trans>Togli</Trans>
                      </Button>
                    ) : undefined}
                  />
                )
              })}
            </FlatList>
          </Section>
          <Section title={<Trans>Chi risponde</Trans>}>
            <select
              className={FIELD}
              value={group.coordinatorId ?? ''}
              disabled={busy}
              aria-label={i18n.t(msg`Coordinatore`)}
              onChange={(e) => { setBusy(true); void groupUpdate(group.id, { coordinatorId: e.target.value }).finally(() => setBusy(false)) }}
            >
              {group.members.map((m) => (
                <option key={m.agentId} value={m.agentId}>{m.name}</option>
              ))}
            </select>
          </Section>
          {notIn.length > 0 && group.members.length < 6 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" className="w-full border border-dashed border-border">
                  <Plus className="size-4" /> <Trans>Aggiungi un bot</Trans>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                {notIn.map((a) => (
                  <DropdownMenuItem key={a.id} onClick={() => { setBusy(true); void groupUpdate(group.id, { addMemberIds: [a.id] }).finally(() => setBusy(false)) }}>
                    {a.name}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <Section title={<Trans>Descrizione</Trans>}>
            <textarea
              className={cn(FIELD, 'min-h-20')}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              onBlur={() => { if (description !== group.description) void groupUpdate(group.id, { description }) }}
            />
          </Section>
          {/* Q1 (fase squadra): il riquadro Autonomia del disegno (tavola 1) —
              apre la schermata 3 */}
          <button
            className="block w-full rounded-surface bg-muted/60 px-4 py-3 text-left transition hover:bg-muted"
            data-testid="team-autonomy-open"
            onClick={() => setAutonomyOpen(true)}
          >
            <Text as="span" weight="medium" shrink={false} className="block"><Trans>Autonomia: {autonomyShortLabel(group.autonomy, i18n)}</Trans></Text>
            <Text as="span" size="small" tone="muted" shrink={false} className="mt-0.5 block">{autonomyBlurb(group.autonomy, i18n)}</Text>
          </button>
          {autonomyOpen && <TeamAutonomySheet group={group} onClose={() => setAutonomyOpen(false)} />}
          {/* K2 (fase team-bot): Archivia ed Elimina passano dagli stessi
              percorsi del menu della barra (la casella per portare via anche
              i bot creati per il team, spenta di default) */}
          <Button variant="secondary" className="w-full" data-testid="team-archive" onClick={() => void groupArchive(group.id)}>
            <Trans>Archivia team</Trans>
          </Button>
          {confirmDelete ? (
            <div className="flex flex-col gap-2">
              <Text size="small" tone="destructive" shrink={false}><Trans>Eliminare il team «{group.name}»? Si cancellano la timeline del team e le sue impostazioni. I bot restano.</Trans></Text>
              <label className="flex cursor-pointer items-center gap-2 rounded-control bg-muted px-3 py-2 text-body">
                <input type="checkbox" data-testid="team-delete-members" checked={deleteMembers} onChange={(e) => setDeleteMembers(e.target.checked)} />
                <Trans>Elimina anche i bot creati per questo team</Trans>
              </label>
              <div className="flex gap-2">
                <Button
                  variant="destructive"
                  className="flex-1"
                  data-testid="team-delete-confirm"
                  onClick={() => void groupDeleteWithUndo(group.id, deleteMembers)}
                >
                  <Trans>Elimina team</Trans>
                </Button>
                <Button variant="secondary" className="flex-1" onClick={() => setConfirmDelete(false)}>
                  <Trans>Annulla</Trans>
                </Button>
              </div>
            </div>
          ) : (
            <Button variant="ghost" className="w-full text-muted-foreground hover:text-destructive" onClick={() => setConfirmDelete(true)}>
              <Trans>Elimina team</Trans>
            </Button>
          )}
        </PageColumn>
      </div>
    </aside>
  )
}

export function RightPanel({ layout }: { layout: LayoutResult }) {
  const rightPanel = useStore((s) => s.rightPanel)
  const setRightPanel = useStore((s) => s.setRightPanel)
  const setPanelTab = useStore((s) => s.setPanelTab)
  const closeBotSheet = useStore((s) => s.closeBotSheet)
  const openGroupId = useStore((s) => s.openGroupId)
  const groups = useStore((s) => s.groups)
  // fase 16b correzioni 2 (Q1): chiudere torna alla prima scheda, così
  // layoutFor non resta sul wide del Computer
  // G2 (fase 0.3.1001 grafica): il focus torna al bottone PanelRight della
  // fascia alta, che con la chiusura ricompare (✕, Esc e velo passano qui)
  const close = (): void => {
    setPanelTab('activity')
    closeBotSheet()
    setRightPanel(false)
    useStore.getState().requestPanelFocusRestore()
  }
  // il pannello in overlay si chiude anche con Esc (con la ✕ e col clic fuori
  // ci sono già); se un altro gestore ha già consumato l'Esc (menu,
  // autocompletamento @, pagina aperta) qui non si fa niente
  useEffect(() => {
    if (layout.panel !== 'overlay') return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !e.defaultPrevented) close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout.panel, setRightPanel, setPanelTab])
  if (!rightPanel) return null
  const group = groups.find((g) => g.id === openGroupId)
  const body = group ? (
    <MembersPanel layout={layout} group={group} onClose={close} />
  ) : (
    <BotPanel layout={layout} onClose={close} />
  )
  // M6 (fase 0.3.1001): l'overlay è un VERO foglio sovrapposto — velo visibile
  // sulla chat (niente testo leggibile coperto a metà), Esc e clic sul velo
  // chiudono, il focus resta dentro il pannello, aria-modal
  if (layout.panel === 'overlay') {
    return <OverlaySheet onClose={close}>{body}</OverlaySheet>
  }
  return body
}

/**
 * M6: il foglio sovrapposto del pannello. Velo che oscura la chat sottostante,
 * dialogo aria-modal, focus intrappolato dentro (Tab si ricicla) e primo
 * controllo messo a fuoco all'apertura.
 */
function OverlaySheet({ onClose, children }: { onClose(): void; children: React.ReactNode }) {
  const { i18n } = useLingui()
  const rootRef = useRef<HTMLDivElement>(null)
  // all'apertura il focus ENTRA nel foglio (il bottone ✕ del pannello)
  useEffect(() => {
    const first = rootRef.current?.querySelector<HTMLElement>('button')
    first?.focus()
  }, [])
  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key !== 'Tab' || !rootRef.current) return
    const focusables = Array.from(
      rootRef.current.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')
    ).filter((el) => !(el as HTMLButtonElement).disabled && el.offsetParent !== null)
    if (focusables.length === 0) return
    const first = focusables[0]!
    const last = focusables[focusables.length - 1]!
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault()
      first.focus()
    }
  }
  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={i18n.t(msg`Pannello del bot`)}
      className="absolute inset-0 z-40"
      onKeyDown={onKeyDown}
    >
      <div className="absolute inset-0 bg-foreground/25 backdrop-blur-[2px]" aria-hidden="true" onClick={onClose} />
      {children}
    </div>
  )
}
