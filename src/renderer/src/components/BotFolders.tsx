// fase cartelle-mac (CM1): la sezione «Cartelle» del foglio «Impostazioni del
// bot» — le cartelle del Mac collegate al bot, con nome, percorso abbreviato
// e il permesso («Solo lettura» / «Lettura e scrittura») che si cambia lì;
// «Collega una cartella» apre la finestra di sistema (dialog:pick-folder del
// main, solo cartelle); «togli» è un bottone solo icona, con aria-label.
// Composta SOLO con il catalogo ui/ (Section, FlatList, FlatRow, Icon, Select,
// Button, Text): il tetto non sale. I rifiuti del confine (casa intera,
// radice, zone segrete) arrivano come testo dal daemon, nel catalogo UI.
import { useEffect, useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { msg } from '@lingui/core/macro'
import { Folder, FolderPlus, X } from 'lucide-react'
import { api, useStore } from '../store'
import type { AgentFolderInfo, AgentFolderMode } from '../../../shared/types'
import { Button } from './ui/button'
import { FlatList, FlatRow } from './ui/flat-list'
import { Icon } from './ui/icon'
import { Select } from './ui/select'
import { Section } from './ui/section'
import { Text } from './ui/text'

export interface BotFoldersProps {
  /** null = sta caricando */
  folders: AgentFolderInfo[] | null
  /** il rifiuto del daemon in parole (o null) */
  error?: string | null
  onLink(): void
  onRemove(path: string): void
  onMode(path: string, mode: AgentFolderMode): void
}

/** La sezione, PURA: i dati e le mosse entrano dalle prop. */
export function BotFoldersSection({ folders, error, onLink, onRemove, onMode }: BotFoldersProps) {
  const { i18n } = useLingui()
  return (
    <Section
      title={<Trans>Cartelle</Trans>}
      testId="bot-sheet-folders"
      action={(
        <Button variant="ghost" size="sm" onClick={onLink} data-testid="bot-folder-add">
          <Icon icon={FolderPlus} /> <Trans>Collega una cartella</Trans>
        </Button>
      )}
    >
      {folders === null ? (
        <Text size="small" tone="muted" shrink={false}><Trans>caricamento…</Trans></Text>
      ) : folders.length === 0 ? (
        <Text size="small" tone="muted" shrink={false} testId="bot-folders-empty">
          <Trans>Nessuna cartella: il bot non cerca né legge i file del Mac.</Trans>
        </Text>
      ) : (
        <FlatList testId="bot-folders">
          {folders.map((f) => (
            <FlatRow
              key={f.path}
              testId="bot-folder"
              leading={<Icon icon={Folder} />}
              title={f.name}
              subtitle={f.shortPath}
              trailing={(
                <>
                  <Select
                    aria-label={i18n.t(msg`Il permesso su ${f.name}`)}
                    value={f.mode}
                    onChange={(e) => onMode(f.path, e.target.value as AgentFolderMode)}
                    className="w-auto"
                    data-testid="bot-folder-mode"
                  >
                    <option value="read"><Trans>Solo lettura</Trans></option>
                    <option value="write"><Trans>Lettura e scrittura</Trans></option>
                  </Select>
                  <Button
                    variant="ghost"
                    size="sm"
                    icon
                    aria-label={i18n.t(msg`Togli ${f.name}`)}
                    onClick={() => onRemove(f.path)}
                    data-testid="bot-folder-remove"
                  >
                    <Icon icon={X} />
                  </Button>
                </>
              )}
            />
          ))}
        </FlatList>
      )}
      {error ? (
        <Text size="small" tone="destructive" shrink={false} testId="bot-folder-error">{error}</Text>
      ) : null}
    </Section>
  )
}

/** La sezione COLLEGATA al bot attivo: legge e scrive con le RPC del daemon. */
export function BotFolders() {
  const activeId = useStore((s) => s.activeId)
  const [folders, setFolders] = useState<AgentFolderInfo[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    setFolders(null)
    setError(null)
    if (!activeId) {
      setFolders([])
      return
    }
    api.listAgentFolders(activeId)
      .then((f) => { if (alive) setFolders(f) })
      .catch(() => { if (alive) setFolders([]) })
    return () => { alive = false }
  }, [activeId])
  if (!activeId) return null
  /** Una mossa del daemon: il rifiuto (se c'è) si mostra, poi si rilegge. */
  const run = async (call: Promise<unknown>): Promise<void> => {
    try {
      await call
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
    setFolders(await api.listAgentFolders(activeId).catch(() => []))
  }
  const link = async (): Promise<void> => {
    // il percorso lo sceglie l'utente nella finestra di sistema; null = annullato
    const picked = await api.pickFolder().catch(() => null)
    if (picked) await run(api.addAgentFolder(activeId, picked))
  }
  return (
    <BotFoldersSection
      folders={folders}
      error={error}
      onLink={() => void link()}
      onRemove={(path) => void run(api.removeAgentFolder(activeId, path))}
      onMode={(path, mode) => void run(api.setAgentFolderMode(activeId, path, mode))}
    />
  )
}
