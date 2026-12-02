// fase cartelle-mac (CM5): il modello PURO della card di permesso «Posso
// cercare in <cartella>?» — la card (components/FolderAskCard) lo rende punto
// per punto. Le tre scelte passano dalle RPC di sempre:
//   · «Solo questa volta» → resolveApproval allow/turn: vale per il turno,
//     niente nel DB;
//   · «Collega a questo bot» → l'RPC di CM1 (agent-folders:add, sola lettura:
//     il confine rifiuta in parole se la cartella nel frattempo è diventata
//     privata) e POI resolveApproval allow/link; se il collegamento fallisce
//     la card resta in attesa e mostra l'errore in parole;
//   · «No» → resolveApproval deny: il modello riceve il rifiuto.
import { msg } from '@lingui/core/macro'
import type { MessageDescriptor } from '@lingui/core'
import { ipcErrorMessage } from './ipc-error'
import type { SendMessagePayload } from '../../../shared/types'

export type FolderAskChoice = 'once' | 'link' | 'no'
export type FolderAskMessage = Extract<SendMessagePayload, { type: 'folder-ask' }>

export interface FolderAskApi {
  addAgentFolder(agentId: string, path: string): Promise<unknown>
  resolveApproval(agentId: string, approvalId: string, decision: 'allow' | 'deny', mode: string, via?: 'chat' | 'center' | 'notification'): Promise<void>
}

/** L'ordine delle chiamate di UNA scelta. Gli errori dell'RPC arrivano puliti (senza il prefisso di Electron). */
export async function folderAskDecide(choice: FolderAskChoice, ctx: { agentId: string; approvalId: string; path: string }, api: FolderAskApi): Promise<void> {
  try {
    if (choice === 'link') await api.addAgentFolder(ctx.agentId, ctx.path)
    if (choice === 'no') {
      await api.resolveApproval(ctx.agentId, ctx.approvalId, 'deny', 'once', 'chat')
      return
    }
    await api.resolveApproval(ctx.agentId, ctx.approvalId, 'allow', choice === 'link' ? 'link' : 'turn', 'chat')
  } catch (e) {
    throw new Error(ipcErrorMessage(e))
  }
}

/** Il nome della cartella IN PAROLE: le tre note tradotte (Documenti, Scrivania, Download), le altre col loro nome. */
export function folderAskLabel(m: Pick<FolderAskMessage, 'wellKnown' | 'name'>, t: (d: MessageDescriptor) => string): string {
  switch (m.wellKnown) {
    case 'documents': return t(msg`Documenti`)
    case 'desktop': return t(msg`Scrivania`)
    case 'downloads': return t(msg`Download`)
    default: return m.name
  }
}
