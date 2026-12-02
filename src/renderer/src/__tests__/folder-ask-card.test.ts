// fase cartelle-mac (CM5): la card di permesso «Posso cercare in Documenti?» —
// composta SOLO col catalogo (ChatCard, Text, Button), i testi in italiano
// (Lingui), la cartella IN PAROLE. Le tre scelte: «Solo questa volta» vale
// per il turno (mode 'turn', niente nel DB), «Collega a questo bot» passa
// dall'RPC di CM1 (agent-folders:add, sola lettura) e poi risolve con 'link',
// «No» rifiuta. Il modello puro decide, la card rende: qui si prova il
// modello con un'api finta e la card resa in node.
import './render-helper-install'
import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { i18n } from '@lingui/core'
import { renderHtml, setStoreStateForRender, parseHtml, textOf, findAll, type HtmlNode } from './render-helper'
import { itCatalogEntries, enCatalogEntries } from './po-helper'
import { violazioniDi } from '../../../__tests__/guardie/tetto-regole'
import type { TranscriptEntry } from '../../../shared/types'

vi.mock('../components/ui/dialog', () => ({}) as never)
vi.mock('../components/ComputerPanel', () => ({ ComputerPanel: () => null }))
vi.mock('../components/PageView', () => ({ PageView: () => null }))
vi.mock('../components/MemoryPanel', () => ({ MemoryPanel: () => null }))

i18n.load('it', itCatalogEntries())
i18n.load('en', enCatalogEntries())
i18n.activate('it')

const { FolderAskCard } = await import('../components/FolderAskCard')
const { folderAskDecide } = await import('../lib/folder-ask')

const entryOf = (over: Record<string, unknown> = {}): TranscriptEntry => ({
  id: 1, agentId: 'bot-chat', kind: 'send-message', role: 'assistant', content: 'Posso cercare in Documenti?', createdAt: 1,
  meta: {
    approvalId: 'fa-1', status: 'pending',
    message: { type: 'folder-ask', purpose: 'cerca', path: '/Users/test/Documents', name: 'Documents', shortPath: '~/Documents', wellKnown: 'documents', tool: 'cerca_file' },
    ...over
  }
})
const render = (entry: TranscriptEntry): HtmlNode => parseHtml(renderHtml(createElement(FolderAskCard, { entry })))
const byTestid = (root: HtmlNode, id: string): HtmlNode[] => findAll(root, (n) => n.attrs['data-testid'] === id)

describe('CM5: la card di permesso, composita col catalogo', () => {
  it('in attesa: «Posso cercare in Documenti?» (la cartella in parole), il percorso sotto, tre scelte', () => {
    const tree = render(entryOf())
    const card = byTestid(tree, 'card-cartella-permesso')[0]!
    expect(textOf(card)).toContain('Posso cercare in')
    expect(textOf(card)).toContain('Documenti')
    expect(textOf(card)).toContain('~/Documents')
    expect(textOf(card)).toContain('Solo questa volta')
    expect(byTestid(tree, 'folder-ask-once')).toHaveLength(1)
    expect(byTestid(tree, 'folder-ask-link')).toHaveLength(1)
    expect(byTestid(tree, 'folder-ask-no')).toHaveLength(1)
    expect(textOf(byTestid(tree, 'folder-ask-link')[0]!)).toContain('Collega a questo bot')
    expect(textOf(byTestid(tree, 'folder-ask-no')[0]!)).toBe('No')
  })

  it('per la lettura la frase cambia: «Posso leggere i file in …»; una cartella qualunque mostra il suo nome', () => {
    const e = entryOf()
    e.meta = { ...e.meta, message: { ...(e.meta!.message as object), purpose: 'leggi', wellKnown: null, name: 'idra', shortPath: '~/Projects/competitoor/idra' } }
    const t = textOf(byTestid(render(e), 'card-cartella-permesso')[0]!)
    expect(t).toContain('Posso leggere i file in')
    expect(t).toContain('idra')
    expect(t).not.toContain('Documenti')
  })

  it('dopo la scelta la riga dice l\'esito: per il turno, collegata, rifiutata', () => {
    const once = render(entryOf({ status: 'allowed', resolutionMode: 'turn' }))
    expect(textOf(once)).toContain('Consentito per il turno')
    expect(textOf(once)).toContain('Documenti')
    const link = render(entryOf({ status: 'allowed', resolutionMode: 'link' }))
    expect(textOf(link)).toContain('Cartella collegata')
    const no = render(entryOf({ status: 'denied', resolutionMode: 'once' }))
    expect(textOf(no)).toContain('Rifiutato')
    expect(byTestid(no, 'folder-ask-once')).toHaveLength(0)
  })

  it('solo catalogo: in FolderAskCard.tsx il tetto è zero (nessuna classe scritta a mano)', () => {
    const src = readFileSync(fileURLToPath(new URL('../components/FolderAskCard.tsx', import.meta.url)), 'utf8')
    expect(violazioniDi(src)).toBe(0)
    expect(src).toMatch(/from '\.\/ui\/chat-card'/)
    expect(src).toMatch(/from '\.\/ui\/button'/)
  })
})

describe('CM5: le tre scelte (modello puro con un\'api finta)', () => {
  const api = () => {
    const calls: Array<[string, unknown[]]> = []
    const record = (name: string) => (...args: unknown[]) => { calls.push([name, args]); return Promise.resolve({ ok: true }) }
    return { calls, a: { addAgentFolder: record('addAgentFolder'), resolveApproval: record('resolveApproval') } as unknown as Parameters<typeof folderAskDecide>[2] }
  }
  const ctx = { agentId: 'bot', approvalId: 'fa-1', path: '/Users/test/Documents' }

  it('«Solo questa volta» risolve allow/turn: nessuna cartella nel DB', async () => {
    const { calls, a } = api()
    await folderAskDecide('once', ctx, a)
    expect(calls.map((c) => c[0])).toEqual(['resolveApproval'])
    expect(calls[0]![1]).toEqual(['bot', 'fa-1', 'allow', 'turn', 'chat'])
  })

  it('«Collega a questo bot» passa dall\'RPC di CM1 (sola lettura) e POI risolve allow/link; se il collegamento fallisce, la card resta e l\'errore arriva in parole', async () => {
    const { calls, a } = api()
    await folderAskDecide('link', ctx, a)
    expect(calls.map((c) => c[0])).toEqual(['addAgentFolder', 'resolveApproval'])
    expect(calls[0]![1]).toEqual(['bot', '/Users/test/Documents'])
    expect(calls[1]![1]).toEqual(['bot', 'fa-1', 'allow', 'link', 'chat'])
    const ko = api()
    ko.a.addAgentFolder = ((...args: unknown[]) => { ko.calls.push(['addAgentFolder', args]); return Promise.reject(new Error('Error invoking remote method \'x\': UiError: La cartella è in un\'area privata.')) }) as never
    await expect(folderAskDecide('link', ctx, ko.a)).rejects.toThrow('La cartella è in un\'area privata.')
    expect(ko.calls.map((c) => c[0])).toEqual(['addAgentFolder']) // niente resolve: la card resta in attesa
  })

  it('«No» risolve deny: il modello riceve il rifiuto', async () => {
    const { calls, a } = api()
    await folderAskDecide('no', ctx, a)
    expect(calls[0]![1]).toEqual(['bot', 'fa-1', 'deny', 'once', 'chat'])
  })
})
