// Fase 16b (S6): la bozza da inviare, pulita. Icona del canale, destinatario,
// oggetto e corpo su fondo chiaro; Invia primario, Modifica, Scarta. Dopo la
// decisione: UNA riga («Inviata a x@y.it · 11:02» o «Scartata», col suo
// segno), riapribile in sola lettura. La logica NON cambia: l'invio vero
// resta al click, passando dal gate; gli argomenti non mappati restano
// visibili (D1).
// Fase design (DS4): ai token di DS1 (in DraftCard le misure di testo, i
// blocchi su fondo card e i bottoni del sistema).
// K4a (fase conversione-chat): la card è LOGICA sopra ChatCard, il guscio di
// ogni card in chat — la testata (l'icona del canale · il canale · l'account
// come riga grigia · lo stato contro il bordo destro), il corpo (i blocchi a
// 8 px: Text, CardBlock, Code, TechDetails, Textarea) e la riga delle azioni
// in fondo. Stessi dati, testi, azioni e testid: cambia solo da dove viene
// l'aspetto.
import { useState } from 'react'
import { useLingui, Trans } from '@lingui/react/macro'
import { msg } from '@lingui/core/macro'
import { Mail, MessageSquare, Send as SendIcon } from 'lucide-react'
import { useStore } from '../store'
import { i18n } from '../lib/i18n'
import type { TranscriptEntry, SendMessageMeta, SendMessagePayload } from '../../../shared/types'
// K7 (ritocchi): la riga «<app> tramite Composio» quando la via è il blocco
import { composioViaInfo } from '../../../shared/composio-names'
// CA3: l'account della card si risolve negli account del gateway (alias + email)
import { accountLabelOf } from '../lib/apps-view'
import { DecidedRow } from './DecidedRow'
import { Button } from './ui/button'
import { ChatCard, CardBlock } from './ui/chat-card'
import { Code } from './ui/code'
import { TechDetails } from './ui/tech-details'
import { Text } from './ui/text'
import { Textarea } from './ui/textarea'

type Draft = Extract<SendMessagePayload, { type: 'draft' }>

const CHANNEL_ICON = { email: Mail, slack: MessageSquare, other: SendIcon } as const
const CHANNEL_LABEL = { email: 'Email', slack: 'Slack', other: '' } as const

export function DraftCard({ entry }: { entry: TranscriptEntry }) {
  const { t } = useLingui()
  const send = useStore((s) => s.draftSend)
  const gateway = useStore((s) => s.composioGateway)
  const discard = useStore((s) => s.draftDiscard)
  const update = useStore((s) => s.draftUpdate)
  const meta = (entry.meta ?? {}) as Partial<SendMessageMeta>
  const draft = meta.message as Draft | undefined
  const [editing, setEditing] = useState(false)
  const [body, setBody] = useState(draft?.body ?? '')

  if (!draft) return null
  const status = meta.status ?? 'pending'
  const closed = status === 'sent' || status === 'discarded'
  // fase 8: inviata dall'auto-review con una regola dell'utente
  const autoSent = status === 'sent' && meta.autoApproved === true
  const noChannel = !draft.via
  const bodyLocked = draft.bodyLocked === true
  const Icon = CHANNEL_ICON[draft.channel]
  // K7 (ritocchi): se l'invio passa da Composio (il blocco o un composio__),
  // la regola A7 vuole l'etichetta su OGNI superficie — anche sulla bozza
  const composioVia = composioViaInfo(draft.via)
  // CA3 (fase composio-account): il titolo della card dice QUALE account —
  // l'alias e l'email del gateway quando l'account (alias o id) si risolve
  const viaAccounts = composioVia?.slug ? (gateway?.connected.find((a) => a.slug === composioVia.slug)?.accounts ?? []) : []
  const accountLabel = composioVia?.account ? accountLabelOf(viaAccounts, composioVia.account) : ''

  const startEdit = (): void => {
    setBody(draft.body)
    setEditing(true)
  }

  // K4a: lo stato della bozza, contro il bordo destro del titolo
  const stato = status === 'pending' ? t`bozza — si invia solo se confermi` : status === 'sent' ? t`inviata` : status === 'error' ? t`errore` : t`scartata`
  // R2 (fase app — ritocchi): l'esito dell'invio e il nome tecnico dello
  // strumento vivono in un «Dettagli» CHIUSO — mai JSON grezzo in chat
  const dettagli = (status === 'sent' || status === 'error')
    ? [draft.via?.tool, typeof meta.sendResult === 'string' ? meta.sendResult : ''].filter(Boolean).join('\n')
    : null

  const azioni = (
    <>
      <Button disabled={noChannel} onClick={() => send(entry.id, editing ? body : undefined)}>
        <Trans>Invia</Trans>
      </Button>
      <Button variant="secondary" surface="card" onClick={() => discard(entry.id)}>
        <Trans>Scarta</Trans>
      </Button>
      {!editing && !bodyLocked && (
        <Button variant="secondary" surface="card" onClick={startEdit}>
          <Trans>Modifica</Trans>
        </Button>
      )}
    </>
  )

  const content = (
    <>
      {/* K7 (ritocchi): come la card d'approvazione, la riga dice da DOVE
          parte l'invio — app umana, e l'account quando c'è */}
      {composioVia && (
        <Text size="small" tone="muted">
          {composioVia.account
            ? t`${composioVia.app} tramite Composio (${composioVia.account})`
            : t`${composioVia.app} tramite Composio`}
        </Text>
      )}
      <Text size="small" tone="muted">
        <Trans>A: {draft.to || t`(nessun destinatario)`}</Trans>
        {draft.subject && (<><br /><Trans>Oggetto: {draft.subject}</Trans></>)}
      </Text>

      {/* D1: argomenti di via.args non coperti dai campi visibili: sempre visibili */}
      {draft.extraArgs?.length ? (
        <CardBlock className="flex flex-col gap-0.5">
          <Text size="small" tone="muted"><Trans>Altri parametri (verranno inviati così):</Trans></Text>
          {draft.extraArgs.map((p) => (
            <Text key={p.key} size="small">
              <Code inline tone="muted">{p.key}:</Code> <Code inline tone="card">{p.value}</Code>
            </Text>
          ))}
        </CardBlock>
      ) : null}

      {/* M1: la bozza non ha uno strumento d'invio — lo si vede SUBITO, non al clic */}
      {draft.sendHint && status === 'pending' && (
        <CardBlock>
          <Text size="small" tone="muted">
            {draft.sendHint === 'no-tool' || draft.sendHint === 'missing-required' ? (
              <Trans>Nessuno strumento d'invio per questo canale: copia il testo</Trans>
            ) : (
              <Trans>Più strumenti d'invio per questo canale: chiedi al bot di sceglierne uno</Trans>
            )}
          </Text>
        </CardBlock>
      )}

      {dettagli !== null && (
        <TechDetails testId="draft-details" etichetta={<Trans>Dettagli</Trans>} testo={dettagli} />
      )}

      {editing ? (
        <div className="flex flex-col gap-2">
          {/* in modifica l'incavo del corpo (fondo card) si fa modificabile: è lo stesso blocco */}
          <Textarea
            min="md"
            surface="card"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={Math.min(10, body.split('\n').length)}
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={() => { update(entry.id, body); setEditing(false) }}>
              <Trans>Salva</Trans>
            </Button>
            <Button variant="secondary" surface="card" onClick={() => setEditing(false)}>
              <Trans>Annulla</Trans>
            </Button>
          </div>
        </div>
      ) : bodyLocked ? null : (
        // il corpo della bozza: testo da leggere (Text), che scorre dentro se è lungo
        <CardBlock className="max-h-64 overflow-auto scroll-thin">
          <Text className="whitespace-pre-wrap">{draft.body}</Text>
        </CardBlock>
      )}
    </>
  )

  const card = (
    <ChatCard
      // CA3: «Email · da lavoro (fabio@azienda.it)» — l'account nella testata
      icona={Icon}
      titolo={CHANNEL_LABEL[draft.channel] || t`invio esterno`}
      sottotitolo={accountLabel ? t`da ${accountLabel}` : undefined}
      nota={<Text size="small" tone="muted">{stato}</Text>}
      azioni={!closed
        ? (noChannel
            // M1: il perché di un «Invia» disattivato, SOTTO i bottoni
            ? (
                <div className="flex w-full flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-2">{azioni}</div>
                  <Text size="small" tone="muted"><Trans>nessun canale di invio collegato</Trans></Text>
                </div>
              )
            : azioni)
        : undefined}
      testId="draft-card"
    >
      {content}
    </ChatCard>
  )

  // dopo la decisione: UNA riga (S6)
  if (closed) {
    return (
      <DecidedRow
        ok={status === 'sent'}
        label={
          autoSent
            // RW: con autoBasis 'request' il motivo è il reason del revisore;
            // 'rule' (e le entry vecchie senza campo) la regola citata
            ? meta.autoBasis === 'request'
              ? i18n.t(msg`Inviata automaticamente: ${String(meta.reason ?? '')}`)
              : i18n.t(msg`Inviata automaticamente dalla regola: ${String(meta.ruleMatched ?? '')}`)
            : status === 'sent'
              ? i18n.t(msg`Inviata a ${draft.to || '?'}`)
              : i18n.t(msg`Scartata`)
        }
        at={entry.createdAt}
      >
        {card}
      </DecidedRow>
    )
  }

  return card
}
