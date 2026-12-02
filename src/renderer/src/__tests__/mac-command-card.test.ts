// fase cartelle-mac (CM6): la card di comando_mac — il comando in chiaro e i
// motivi; di livello 2 (ciò che non è sola lettura: scrive, mdfind, …) SOLO
// Consenti e Rifiuta: niente «Altre scelte», niente concessione, niente regola
// (chiede ogni volta); di livello 1 (sola lettura, primo uso) le scelte di
// run-command (per questo turno, sempre). Il modello puro è approval-app.ts.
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
const card = (over: Record<string, unknown>): TranscriptEntry => ({
  id: 1, agentId: 'bot-chat', kind: 'approval', role: 'system', content: 'comando_mac: echo non è nell’elenco dei comandi di sola lettura sul Mac', createdAt: 1,
  meta: {
    approvalId: 'mc-1', tool: 'comando_mac', status: 'pending', input: { command: 'echo x > file.txt' }, keys: [],
    ui: { id: 'approval.macNotReadOnly', values: { key: 'echo' } },
    ...over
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
const buttons = (card: HtmlNode): string[] => findAll(card, (n) => n.tag === 'button').map((n) => textOf(n))

describe('CM6: la card di comando_mac', () => {
  it('livello 2 (echo x > file): il comando e il motivo in chiaro; SOLO Consenti e Rifiuta — niente «Altre scelte», niente regola', () => {
    const tree = render([card({ macCommandAlwaysAsk: true })])
    const c = byTestid(tree, 'card-approvazione')[0]!
    const t = textOf(c)
    expect(t).toContain('vuole eseguire un comando sul Mac')
    expect(t).toContain('echo x > file.txt')
    expect(t).toContain('non è nell’elenco dei comandi di sola lettura sul Mac')
    expect(byTestid(c, 'approval-allow')).toHaveLength(1)
    expect(buttons(c).filter((b) => b === 'Rifiuta')).toHaveLength(1)
    expect(buttons(c).some((b) => b.includes('Altre scelte'))).toBe(false)
  })

  it('livello 1 (sola lettura, primo uso): le scelte di run-command — per questo turno e sempre', () => {
    const tree = render([card({ keys: ['ls'], ui: { id: 'approval.rcRequires', values: { key: 'ls' } } })])
    const c = byTestid(tree, 'card-approvazione')[0]!
    expect(byTestid(c, 'approval-altre-scelte')).toHaveLength(1)
    expect(textOf(c)).toContain('ls richiede approvazione')
  })

  it('il modello puro: livello 2 non offre scelte (e spenge sempre e turno); la concessione di comando_mac è un «comando»', async () => {
    const { approvalChoicesOf, approvalOptionFlags, grantKindOf } = await import('../lib/approval-app')
    expect(approvalChoicesOf('comando_mac', { macCommandAlwaysAsk: true, input: { command: 'echo x > file' } })).toEqual([])
    expect(approvalOptionFlags('comando_mac', { macCommandAlwaysAsk: true })).toEqual({ noAlways: true, noTurn: true })
    expect(approvalChoicesOf('comando_mac', { keys: ['ls'] }).map((c) => c.kind)).toEqual(['turn', 'always'])
    expect(grantKindOf('comando_mac')).toBe('comando')
  })
})
