// fase cartelle-mac (CM5): la CARD DI PERMESSO «Posso cercare in Documenti?».
// Nasce nel loop quando cerca_file o leggi_file non hanno cartelle (o il
// percorso sta fuori da tutte): il turno aspetta, la card propone la cartella
// in parole (mai una zona segreta, la casa o la radice: lo decide il daemon)
// e l'utente sceglie — «Solo questa volta» (per il turno), «Collega a questo
// bot» (l'RPC di CM1, sola lettura), «No». Dopo la scelta resta una riga che
// dice l'esito, con la card in sola lettura. Composta SOLO col catalogo
// (ChatCard, Text, Button): nessun tag scritto a mano, il tetto non sale.
import { useState } from 'react'
import { useLingui, Trans } from '@lingui/react/macro'
import { msg } from '@lingui/core/macro'
import { FolderOpen } from 'lucide-react'
import { api } from '../store'
import { ipcErrorMessage } from '../lib/ipc-error'
import { folderAskDecide, folderAskLabel } from '../lib/folder-ask'
import type { TranscriptEntry, SendMessagePayload } from '../../../shared/types'
import { DecidedRow } from './DecidedRow'
import { ChatCard } from './ui/chat-card'
import { Button } from './ui/button'
import { Text } from './ui/text'

export function FolderAskCard({ entry }: { entry: TranscriptEntry }) {
  const { t } = useLingui()
  const meta = (entry.meta ?? {}) as Record<string, unknown>
  const message = meta.message as Extract<SendMessagePayload, { type: 'folder-ask' }> | undefined
  const status = (meta.status as string | undefined) ?? 'pending'
  const approvalId = typeof meta.approvalId === 'string' ? meta.approvalId : undefined
  const mode = typeof meta.resolutionMode === 'string' ? meta.resolutionMode : undefined
  const [error, setError] = useState<string | null>(null)
  if (!message || message.type !== 'folder-ask') return null
  const folder = folderAskLabel(message, (d) => t(d))
  const pending = status === 'pending' && approvalId !== undefined
  const decide = (choice: 'once' | 'link' | 'no'): void => {
    if (!approvalId) return
    setError(null)
    void folderAskDecide(choice, { agentId: entry.agentId, approvalId, path: message.path }, api).catch((e: unknown) => setError(ipcErrorMessage(e)))
  }
  const card = (
    <ChatCard
      tone="waiting"
      icona={FolderOpen}
      titoloGrande
      titolo={message.purpose === 'leggi'
        ? <Trans>Posso leggere i file in <b>{folder}</b>?</Trans>
        : <Trans>Posso cercare in <b>{folder}</b>?</Trans>}
      sottotitolo={message.shortPath}
      azioni={pending
        ? (
            <>
              <Button data-testid="folder-ask-once" onClick={() => decide('once')}>
                <Trans>Solo questa volta</Trans>
              </Button>
              <Button variant="secondary" surface="card" data-testid="folder-ask-link" onClick={() => decide('link')}>
                <Trans>Collega a questo bot</Trans>
              </Button>
              <Button variant="destructive" data-testid="folder-ask-no" onClick={() => decide('no')}>
                <Trans>No</Trans>
              </Button>
            </>
          )
        : undefined}
      testId="card-cartella-permesso"
    >
      <Text size="small" tone="muted" shrink={false}>
        <Trans>Questa cartella non è collegata al bot. «Solo questa volta» vale fino alla fine del turno; «Collega a questo bot» la aggiunge in sola lettura.</Trans>
      </Text>
      {error !== null && (
        <Text size="small" tone="destructive" shrink={false} testId="folder-ask-error">{error}</Text>
      )}
    </ChatCard>
  )
  if (pending) return card
  const label = status === 'allowed'
    ? (mode === 'link' ? t(msg`Cartella collegata`) : t(msg`Consentito per il turno`))
    : status === 'denied'
      ? t(msg`Rifiutato`)
      : status === 'expired'
        ? t(msg`Scaduta: il bot non aspetta più`)
        : t(msg`Chiusa`)
  return (
    <DecidedRow ok={status === 'allowed'} label={label} summary={folder} at={entry.createdAt}>
      {card}
    </DecidedRow>
  )
}
