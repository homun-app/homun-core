// K4a (fase conversione-chat): SubagentCard (l'aiutante al lavoro) sopra
// ChatCard, il guscio di ogni card in chat. Il comportamento NON cambia:
// stessi dati, testi, azioni e testid (le prove di aiutanti-card-viva e
// aiutante-aspetta-te restano com'erano) — qui si tengono ferme le stesse cose
// e si guarda il GUSCIO: il titolo è il compito, la riga grigia sotto dice
// «Aiutante», lo stato col suo segno sta contro il bordo destro, «Apri» e
// «Ferma» stanno nella riga delle azioni in fondo. Rosse sulla card scritta a
// mano, verdi sulla convertita.
// Render statico del componente VERO col store, come aiutanti-card-viva.
import './render-helper-install'
import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderHtml, setStoreStateForRender, parseHtml, findAll, textOf, dialogPassThroughMock, type HtmlNode } from './render-helper'
import type { TranscriptEntry } from '../../../shared/types'

vi.mock('../components/ui/dialog', () => dialogPassThroughMock())

const { SubagentCard } = await import('../components/SubagentCard')
const { useStore } = await import('../store')

const subEntry: TranscriptEntry = {
  id: 7,
  agentId: 'bot-padre',
  kind: 'send-message',
  role: 'assistant',
  content: '',
  meta: { message: { type: 'subagent', subagentId: 'sub-1', title: 'Riepiloga i preventivi 2026' } },
  createdAt: 900
} as never

/** la entry di approvazione PENDENTE del figlio (come subagents:list la porta) */
const childApproval: TranscriptEntry = {
  id: 42,
  agentId: 'sub-1',
  kind: 'approval',
  role: 'system',
  content: 'Devo elencare i file della cartella Preventivi',
  meta: { approvalId: 'appr-b1', tool: 'run-command', status: 'pending', input: { command: 'ls Preventivi' } },
  createdAt: 950
} as never

const subOf = (over: Record<string, unknown>) => ({
  id: 'sub-1',
  parentId: 'bot-padre',
  parentTaskId: null,
  batchId: 'b1',
  title: 'Riepiloga i preventivi 2026',
  status: 'running' as const,
  summary: null,
  reportPath: null,
  createdAt: 800,
  startedAt: 850,
  finishedAt: null,
  deadlineAt: 9e15,
  agentStatus: 'running' as const,
  steps: 3,
  pendingApprovals: [] as TranscriptEntry[],
  ...over
})

const render = (over: Record<string, unknown> = {}, extra: Record<string, unknown> = {}): HtmlNode => {
  setStoreStateForRender(useStore as never, { activeId: 'bot-padre', entries: [subEntry], subagents: [subOf(over)], ...extra })
  return parseHtml(renderHtml(createElement(SubagentCard, { entry: subEntry })))
}

const cls = (n: HtmlNode): string[] => (n.attrs.class ?? '').split(/\s+/).filter(Boolean)
const conId = (root: HtmlNode, id: string): HtmlNode | undefined => findAll(root, (n) => n.attrs['data-testid'] === id)[0]
const nomiBottoni = (root: HtmlNode): string[] => findAll(root, (n) => n.tag === 'button').map(textOf)
/** Le classi del guscio di ChatCard, come le dà il catalogo alla radice di ogni card. */
const GUSCIO = ['max-w-[85%]', 'rounded-surface', 'p-4', 'flex', 'flex-col', 'gap-2']

describe('K4a: SubagentCard — stessi dati, testi, azioni e testid', () => {
  it('al lavoro: il compito, «Aiutante», il tempo e i passi, lo stato col suo segno, Apri e Ferma', () => {
    const t = render()
    const card = conId(t, 'card-aiutante')!
    expect(card).toBeTruthy()
    const testo = textOf(card)
    for (const pezzo of ['Aiutante', 'Riepiloga i preventivi 2026', '3 passi', 'trascorsi']) expect(testo, pezzo).toContain(pezzo)
    expect(textOf(conId(card, 'card-aiutante-stato')!)).toBe('al lavoro')
    expect(conId(card, 'card-aiutante-segno')).toBeTruthy()
    expect(conId(card, 'aiutante-tempo')).toBeTruthy()
    expect(conId(card, 'aiutante-attivita')).toBeUndefined()
    expect(nomiBottoni(card)).toEqual(['Apri', 'Ferma'])
    expect(conId(card, 'card-aiutante-aspetta-te')).toBeUndefined()
    expect(conId(t, 'aiutante-card-figlio')).toBeUndefined()
  })

  it('finito, fallito, in coda: lo stato cambia parola e COLORE, i bottoni no (solo Apri); la sintesi sta nella riga del tempo', () => {
    const statoDi = (over: Record<string, unknown>): HtmlNode => conId(render(over), 'card-aiutante-stato')!
    const casi: Array<[Record<string, unknown>, string, string]> = [
      [{}, 'al lavoro', 'text-primary'],
      [{ agentStatus: 'paused-for-approval' }, 'aspetta te', 'text-waiting'],
      [{ status: 'done', summary: 'Preparati 12 preventivi.', agentStatus: 'idle' }, 'finito', 'text-chart-2'],
      [{ status: 'failed', agentStatus: 'idle' }, 'fallito', 'text-destructive'],
      [{ status: 'queued', startedAt: null, agentStatus: 'offline', steps: 0 }, 'in coda', 'text-muted-foreground'],
      [{ status: 'stopped-loop', agentStatus: 'idle' }, 'interrotto', 'text-destructive']
    ]
    for (const [over, parola, colore] of casi) {
      const stato = statoDi(over)
      expect(textOf(stato), JSON.stringify(over)).toBe(parola)
      for (const k of [colore, 'text-caption', 'font-medium']) expect(cls(stato), `${parola}: ${k}`).toContain(k)
    }
    const finito = conId(render({ status: 'done', summary: 'Preparati 12 preventivi.', agentStatus: 'idle' }), 'card-aiutante')!
    expect(nomiBottoni(finito)).toEqual(['Apri'])
    expect(textOf(conId(finito, 'aiutante-tempo')!)).toContain('— Preparati 12 preventivi.')
  })

  it('aspetta te: il riquadro in evidenza con la FRASE della richiesta e «Decidi», poi la card del figlio', () => {
    const t = render({ agentStatus: 'paused-for-approval', pendingApprovals: [childApproval] })
    const riquadro = conId(t, 'card-aiutante-aspetta-te')!
    expect(riquadro).toBeTruthy()
    for (const k of ['rounded-control', 'bg-waiting/10', 'p-3']) expect(cls(riquadro), k).toContain(k)
    expect(textOf(riquadro)).toContain('aspetta te')
    expect(textOf(riquadro)).toContain('Devo elencare i file della cartella Preventivi')
    expect(textOf(conId(riquadro, 'aiutante-decidi')!)).toBe('Decidi')
    expect(textOf(conId(t, 'aiutante-card-figlio')!)).toContain('L’aiutante «Riepiloga i preventivi 2026» chiede:')
  })
})

describe('K4a: SubagentCard è il GUSCIO di ChatCard', () => {
  it('la superficie, il respiro 16, la colonna dei blocchi a 8 px, fondo tenue', () => {
    const card = conId(render(), 'card-aiutante')!
    for (const k of GUSCIO) expect(cls(card), k).toContain(k)
    expect(cls(card)).toContain('bg-muted')
  })

  it('la testata: il compito è il TITOLO, «Aiutante» la riga grigia sotto, lo stato col segno contro il bordo destro — nella stessa riga', () => {
    const card = conId(render(), 'card-aiutante')!
    const testa = card.children[0]!
    for (const k of ['flex', 'items-center', 'gap-2']) expect(cls(testa), k).toContain(k)
    const titolo = findAll(testa, (n) => n.tag === 'p' && textOf(n) === 'Riepiloga i preventivi 2026')[0]!
    for (const k of ['text-body', 'font-medium']) expect(cls(titolo), k).toContain(k)
    // il titolo si CLICCA (apre il pannello del figlio)
    expect(cls(titolo.children[0]!)).toContain('cursor-pointer')
    const grigia = findAll(testa, (n) => n.tag === 'p' && n.text === 'Aiutante')[0]!
    for (const k of ['text-small', 'text-muted-foreground', 'truncate']) expect(cls(grigia), k).toContain(k)
    const stato = conId(testa, 'card-aiutante-stato')!
    expect(stato).toBeTruthy()
    expect(cls(stato.parent!.parent!)[0]).toBe('shrink-0')
  })

  it('le azioni (Apri, Ferma) stanno nella riga delle azioni del guscio, in fondo, dopo il corpo', () => {
    const card = conId(render(), 'card-aiutante')!
    const apri = findAll(card, (n) => n.tag === 'button' && textOf(n) === 'Apri')[0]!
    const ferma = findAll(card, (n) => n.tag === 'button' && textOf(n) === 'Ferma')[0]!
    const riga = apri.parent!
    expect(riga).toBe(ferma.parent!)
    for (const k of ['mt-2', 'flex', 'flex-wrap', 'gap-2']) expect(cls(riga), k).toContain(k)
    expect(riga.parent).toBe(card)
    expect(card.children[card.children.length - 1]).toBe(riga)
  })
})
