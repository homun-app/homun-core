// Fase 16b (S6): la domanda del bot, pulita. Ogni opzione porta la sua
// lettera (A/B/C) in un quadratino; «Scrivi tu…» è tratteggiato. Dopo la
// risposta la card diventa UNA riga («Hai scelto: B · Preparare le fatture»),
// riapribile in sola lettura. La logica non cambia: stessa RPC widget:respond.
// K4a (fase conversione-chat): la card è LOGICA sopra ChatCard, il guscio di
// ogni card in chat — la domanda è il titolo grande, «Chiudi» (il focus)
// contro il bordo destro, le scelte sono ChoiceRow, la risposta libera è
// Input dashed con il secondario sulla card, «Conferma» sta nella riga delle
// azioni in fondo. Stessi dati, testi, azioni e testid: cambia solo da dove
// viene l'aspetto.
import { useState } from 'react'
import { useLingui, Trans } from '@lingui/react/macro'
import { msg } from '@lingui/core/macro'
import { useStore, api } from '../store'
import { i18n } from '../lib/i18n'
import { widgetDecidedLabel } from '../lib/widget-decision'
import type { TranscriptEntry, SendMessageMeta, SendMessagePayload } from '../../../shared/types'
import { DecidedRow } from './DecidedRow'
import { Button } from './ui/button'
import { ChatCard } from './ui/chat-card'
import { ChoiceRow } from './ui/choice-row'
import { Input } from './ui/input'
import { Text } from './ui/text'

type Widget = Extract<SendMessagePayload, { type: 'widget' }>

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'] as const

export function WidgetCard({ entry }: { entry: TranscriptEntry }) {
  const { t } = useLingui()
  const respond = useStore((s) => s.widgetRespond)
  // OA4 (fase onboarding-a): la card del focus si può CHIUDERE senza scegliere
  const focus = ((entry.meta ?? {}) as Record<string, unknown>).onboardingFocus === true
  const meta = (entry.meta ?? {}) as Partial<SendMessageMeta>
  const widget = meta.message as Widget | undefined
  const [selected, setSelected] = useState<string[]>([])
  const [custom, setCustom] = useState('')
  const [confirming, setConfirming] = useState(false)

  if (!widget) return null
  const responded = meta.respondedValue !== undefined
  const dismissed = !!meta.widgetDismissed

  const send = (value: string | string[]): void => {
    setConfirming(true)
    respond(entry.id, value)
  }

  const toggle = (value: string): void => {
    setSelected((sel) => (sel.includes(value) ? sel.filter((v) => v !== value) : [...sel, value]))
  }

  const letterOf = (value: string): string => LETTERS[widget.options.findIndex((o) => o.value === value)] ?? '·'

  const body = (
    <ChatCard
      // DS4: la domanda è il titolo grande della card
      titoloGrande
      titolo={widget.prompt}
      nota={focus && !responded && !dismissed
        ? (
            // OA4: il focus si può CHIUDERE senza scegliere — un bottone
            // secondario, su fondo card perché la card è già muted
            <Button variant="secondary" size="sm" surface="card" data-testid="focus-dismiss" onClick={() => { void api.onboardingFocusDismiss(entry.id) }}>
              <Trans>Chiudi</Trans>
            </Button>
          )
        : undefined}
      azioni={widget.multiSelect && selected.length > 0 && !confirming
        ? (
            <Button onClick={() => send(selected)}>
              <Trans>Conferma ({selected.length})</Trans>
            </Button>
          )
        : undefined}
    >
      {widget.helpText && <Text size="small" tone="muted">{widget.helpText}</Text>}
      {widget.options.map((o) => {
        const chosen = selected.includes(o.value)
        // la risposta raccomandata dal bot è piena solo nelle domande a risposta sola
        const primaria = o.style === 'primary' && !widget.multiSelect
        return (
          // una riga-scelta (ChoiceRow): alta quanto un controllo, raggio di
          // controllo, su fondo card; nelle domande a più risposte la scelta
          // fatta si vede dal filetto fermo
          <ChoiceRow
            key={o.value}
            lettera={letterOf(o.value)}
            data-testid={`widget-option-${o.value}`}
            disabled={confirming}
            title={o.description}
            primaria={primaria}
            scelta={widget.multiSelect ? chosen : undefined}
            onClick={() => (widget.multiSelect ? toggle(o.value) : send(o.value))}
          >
            {o.label}
          </ChoiceRow>
        )
      })}
      {widget.allowCustom && !dismissed && (
        <div className="flex gap-2">
          {/* «Scrivi tu…» è tratteggiato: un campo che non è una delle scelte */}
          <Input
            dashed
            data-testid="widget-custom-input"
            placeholder={t`Scrivi tu…`}
            value={custom}
            disabled={confirming}
            onChange={(e) => setCustom(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && custom.trim()) send(custom.trim())
            }}
          />
          <Button variant="secondary" surface="card" disabled={confirming || !custom.trim()} onClick={() => send(custom.trim())}>
            <Trans>Invia</Trans>
          </Button>
        </div>
      )}
    </ChatCard>
  )

  // dopo: UNA riga («Hai scelto: B · Preparare le fatture»), riapribile (S6)
  // B3 (fase beta.4): la risposta LIBERA dice «Hai scritto: Alle 8» — niente
  // lettera né «·» vuoti; con un'opzione resta «Hai scelto: B · …»
  if (responded) {
    const values = meta.respondedValue as string | string[]
    return (
      <DecidedRow ok label={i18n.t(widgetDecidedLabel(values, widget.options))} at={entry.createdAt}>
        {body}
      </DecidedRow>
    )
  }
  if (dismissed) {
    return (
      <DecidedRow ok={false} label={i18n.t(msg`domanda scavalcata, hai proseguito senza rispondere`)} at={entry.createdAt}>
        {body}
      </DecidedRow>
    )
  }

  return body
}
