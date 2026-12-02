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
const fileWrite = (over: Record<string, unknown>): TranscriptEntry => ({
  id: 1, agentId: 'bot-chat', kind: 'approval', role: 'system', content: 'scrivi_file: ~/Fatture/nota.md (21 byte)', createdAt: 1,
  meta: {
    approvalId: 'fw-1', tool: 'scrivi_file', status: 'pending',
    input: { percorso: '~/Fatture/nota.md', contenuto: '# Titolo\n\nPrima riga.' },
    fileWrite: { path: '/Users/test/Fatture/nota.md', shortPath: '~/Fatture/nota.md', folder: '~/Fatture', size: 21, preview: ['# Titolo', '', 'Prima riga.'], replacing: false, ...over }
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
    expect(t).toContain('vuole scrivere un file sul Mac collegato')
    expect(t).toContain('~/Fatture/nota.md')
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
    const tree = render([fileWrite({ replacing: true })])
    const t = textOf(byTestid(tree, 'card-approvazione')[0]!)
    expect(t).toContain('Sostituisce il file esistente')
    expect(t).toContain('Cestino')
    expect(t).not.toContain('File nuovo')
  })

  it('dopo la decisione la card resta leggibile in sola lettura (senza bottoni)', () => {
    const decisa = fileWrite({})
    decisa.meta = { ...decisa.meta, status: 'allowed', resolutionMode: 'once' }
    const tree = render([decisa])
    expect(byTestid(tree, 'card-approvazione')).toHaveLength(0)
    expect(textOf(tree)).toContain('Consentito una volta')
  })
})
