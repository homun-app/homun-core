// PL7 (fase plugin, 21/11): i moduli delle vecchie finestre si riusano dentro
// la pagina Plugin. Decisione di Fabio (4/12, fase prove-rilascio 2e): il
// difetto «Completa» si corregge prima della stabile — «le azioni fanno quello
// che dicono» (PP4). Nella pagina Plugin un server MCP «da completare» NON si
// completava: «Completa» apriva «Account e bot» senza campi, perché il modulo
// di configurazione era montato solo dalla card in chat (C0 aveva cancellato
// il foglio che lo ospitava).
//
// L'Account di un SERVER nella scheda «Account e bot» — dove porta «Completa»:
//  - «da completare» (needsAuth) → IL modulo della card (ServerSetupModule,
//    fase mcp-setup M3: uno solo, non se ne disegna un secondo);
//  - finché lo spec non arriva, «caricamento…»; se non arriva, o non serve
//    più, i figli: la riga Account di oggi (PP2) — mai peggio di com'era;
//  - collegato (onConnected) → la scheda dice l'esito (onConnected di chi la
//    monta) e qui si chiede il dato nuovo (onChanged): lo stato in testa è
//    quello di oggi, senza ricaricare la scheda.
// Lo spec è lo stesso della card: connectors:server-setup (serverSetupSpec nel
// main) — le descrizioni dalla voce del registro, i segreti mai.
import { useEffect, useState, type ReactNode } from 'react'
import { Trans } from '@lingui/react/macro'
import { api } from '../../store'
import type { McpServerConnectResult, McpServerInfo, McpServerSetupSpec } from '../../../../shared/types'
import { pluginStateOfServer } from '../../lib/plugins-view'
import { ServerSetupModule } from '../ServerSetup'
import { Text } from '../ui/text'

export function ServerSetupAccount({ server, initialSpec, onChanged, onConnected, children }: {
  server: McpServerInfo
  /** per i test senza effect: lo spec già caricato (PluginCardInitial.setupSpec) */
  initialSpec?: McpServerSetupSpec | null
  /** dopo il collegamento riuscito: la pagina ricarica i server (lo stato in testa diventa quello di oggi) */
  onChanged(): void
  /** il collegamento dal modulo è riuscito: la scheda dice l'esito */
  onConnected(r: McpServerConnectResult): void
  /** la riga «Account» di oggi (PP2), che la scheda passa già fatta */
  children: ReactNode
}): ReactNode {
  const daCompletare = pluginStateOfServer(server) === 'setup'
  // undefined = non ancora arrivato; null = non arrivato (o server non trovato)
  const [spec, setSpec] = useState<McpServerSetupSpec | null | undefined>(initialSpec)
  useEffect(() => {
    if (!daCompletare || initialSpec !== undefined) return
    let alive = true
    void api.connectorsServerSetup(server.id)
      .then((s) => { if (alive) setSpec(s) })
      .catch(() => { if (alive) setSpec(null) })
    return () => { alive = false }
  }, [daCompletare, server.id, initialSpec])
  if (!daCompletare) return children
  if (spec === undefined) return <Text size="small" tone="muted" shrink={false}><Trans>caricamento…</Trans></Text>
  if (spec === null || !spec.needsSetup) return children
  return <ServerSetupModule spec={spec} testid="plugin-card-setup" onConnected={(r) => { onConnected(r); onChanged() }} />
}
