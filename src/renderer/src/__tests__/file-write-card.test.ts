// fase cartelle-mac (CM4): la card di scrivi_file — quel che l'utente vede
// prima di decidere: il percorso, la dimensione, le prime righe e «file nuovo»
// oppure «sostituisce il file esistente» (col vecchio che va nel Cestino).
// Solo Consenti e Rifiuta: niente «Altre scelte», niente regola (come
// copy_to_box). Composta SOLO col catalogo ui/: il tetto del file non sale.
import './render-helper-install'
import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderHtml, setStoreStateForRender, parseHtml, textOf, findAll, type HtmlNode } from './render-helper'
import type { TranscriptEntry } from '../../../shared/types'

vi.mock('../components/ui/dialog', () => ({}) as never)
vi.mock('../components/ui/dropdown-menu', () => {
  const pass = (tag: string) => ({ children, ...rest }: { children?: unknown } & Record<string, unknown>) => createElement('div', { 'data-mock': tag, ...rest }, children as never)
  return { DropdownMenu: pass('dropdown'), DropdownMenuTrigger: pass('dropdown-trigger'), DropdownMenuContent: pass('dropdown-content'), DropdownMenuItem: pass('dropdown-item') }
})
vi.mock('../components/ComputerPanel', () => ({ ComputerPanel: () => null }))
vi.mock('../components/PageView', () => ({ PageView: () => null }))
vi.mock('../components/MemoryPanel', () => ({ MemoryPanel: () => null }))

const { Chat } = await import('../components/Chat')
const { useStore } = await import('../store')

const agent = { id: 'bot-chat', name: 'Bot', description: '', providerId: null, model: null, status: 'offline', unread: 0, createdAt: 1 }
/** L'entry com'è nel database (loop.ts): il testo è card.fileWrite (card.fileWrite), il corpo sta in meta.fileWrite */
const fileWrite = (over: Record<string, unknown>, esito: 'new' | 'replace' = 'new'): TranscriptEntry => ({
  id: 1, agentId: 'bot-chat', kind: 'approval', role: 'system', createdAt: 1,
  content: esito === 'replace' ? 'scrivi_file: ~/Fatture/nota.md (21 byte) — sostituisce il file esistente, che va nel Cestino' : 'scrivi_file: ~/Fatture/nota.md (21 byte) — file nuovo',
  meta: {
    approvalId: 'fw-1', tool: 'scrivi_file', status: 'pending',
    input: { percorso: '~/Fatture/nota.md', contenuto: '# Titolo\n\nPrima riga.' },
    ui: { id: 'card.fileWrite', values: { path: '~/Fatture/nota.md', size: 21, esito } },
    fileWrite: { path: '/Users/test/Fatture/nota.md', shortPath: '~/Fatture/nota.md', folder: '~/Fatture', size: 21, preview: ['# Titolo', '', 'Prima riga.'], replacing: esito === 'replace', ...over }
  }
})
const render = (entries: TranscriptEntry[]): HtmlNode => {
  setStoreStateForRender(useStore, {
    rightPanel: false, openGroupId: null, activeId: 'bot-chat', agents: [agent], providers: [], mainModel: null, entries, tasks: [],
    botModelOpen: false, settingsOpen: false, settingsTab: null, approvalsAll: [], approvalsSnoozed: {}, approvalsOpen: false, approvalsBannerCollapsed: false,
    approvalsBotCount: {}, groupPendingCount: {}
  })
  return parseHtml(renderHtml(createElement(Chat, {})))
}
const byTestid = (root: HtmlNode, id: string): HtmlNode[] => findAll(root, (n) => n.attrs['data-testid'] === id)

describe('CM4: la card di scrivi_file', () => {
  it('file nuovo: il percorso, la dimensione, le prime righe e «File nuovo» — e SOLO Consenti e Rifiuta (niente «Altre scelte»)', () => {
    const tree = render([fileWrite({})])
    const card = byTestid(tree, 'card-approvazione')[0]!
    const t = textOf(card)
    // non esiste un «Mac collegato»: è il Mac dell'utente
    expect(t).toContain('vuole scrivere un file sul tuo Mac')
    expect(t).not.toContain('Mac collegato')
    expect(t).toContain('~/Fatture/nota.md')
    // la riga tecnica dell'entry (nome interno, percorso e dimensione ripetuti, il trattino appeso) NON sta nella card
    expect(t).not.toContain('scrivi_file')
    expect(t).not.toMatch(/—/)
    expect(t).toContain('File nuovo')
    expect(t).toContain('21 byte')
    expect(t).toContain('# Titolo')
    expect(t).toContain('Prima riga.')
    expect(t).not.toContain('Sostituisce')
    expect(byTestid(card, 'approval-allow')).toHaveLength(1)
    expect(findAll(card, (n) => n.tag === 'button' && textOf(n) === 'Rifiuta')).toHaveLength(1)
    expect(findAll(card, (n) => n.tag === 'button' && textOf(n).includes('Altre scelte'))).toHaveLength(0)
    expect(findAll(card, (n) => n.tag === 'button' && textOf(n).includes('regola'))).toHaveLength(0)
    // il contenuto NON si mostra due volte (niente argomenti grezzi fuori dal blocco)
    expect(t.match(/# Titolo/g)).toHaveLength(1)
  })

  it('sostituzione: «Sostituisce il file esistente» e il vecchio che va nel Cestino', () => {
    const tree = render([fileWrite({}, 'replace')])
    const t = textOf(byTestid(tree, 'card-approvazione')[0]!)
    expect(t).toContain('Sostituisce il file esistente')
    expect(t).toContain('Cestino')
    expect(t).not.toContain('File nuovo')
    expect(t).not.toContain('scrivi_file')
    expect(t).not.toMatch(/—/)
  })

  it('le ALTRE card tengono la riga del motivo (il testo dell’entry): solo quella di scrivi_file lo toglie', () => {
    const other: TranscriptEntry = {
      id: 2, agentId: 'bot-chat', kind: 'approval', role: 'system', content: 'Il motivo di questa richiesta', createdAt: 1,
      meta: { approvalId: 'o-1', tool: 'send_to_agent', status: 'pending', input: { to: 'Altro', text: 'ciao' } }
    }
    const t = textOf(byTestid(render([other]), 'card-approvazione')[0]!)
    expect(t).toContain('Il motivo di questa richiesta')
  })

  it('dopo la decisione la card resta leggibile in sola lettura (senza bottoni)', () => {
    const decisa = fileWrite({})
    decisa.meta = { ...decisa.meta, status: 'allowed', resolutionMode: 'once' }
    const tree = render([decisa])
    expect(byTestid(tree, 'card-approvazione')).toHaveLength(0)
    expect(textOf(tree)).toContain('Consentito una volta')
  })
})
