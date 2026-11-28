// K4a (fase conversione-chat): DraftCard (la bozza da inviare) sopra ChatCard,
// il guscio di ogni card in chat.
// Il comportamento NON cambia: stessi dati, testi, azioni e testid — queste
// prove le tengono ferme PRIMA e DOPO la conversione — e la card è il guscio
// (la superficie, la colonna a 8 px, la riga delle azioni in fondo): quelle
// sono rosse sulla card scritta a mano e verdi sulla convertita.
// Render VERO con react-dom/server, come gli altri test delle card.
import './render-helper-install'
import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderHtml, parseHtml, textOf, findAll, type HtmlNode } from './render-helper'
import type { TranscriptEntry } from '../../../shared/types'

const { DraftCard } = await import('../components/DraftCard')

/** La riga del transcript di una card «send-message», come la salva il daemon. */
const entry = (id: number, message: Record<string, unknown>, extra: Record<string, unknown> = {}): TranscriptEntry =>
  ({ id, agentId: 'a-1', kind: 'send-message', role: 'assistant', content: '', createdAt: 1, meta: { message, ...extra } }) as never

const EMAIL = {
  type: 'draft', channel: 'email', to: 'anna.rossi@studio.test', subject: 'Preventivo marzo',
  body: 'Buongiorno Anna,\nallego il preventivo per la cucina.\n\nFabio', via: { tool: 'mcp__ufficio__send_email', args: {} }
}
const albero = (tipo: unknown, e: TranscriptEntry): HtmlNode => parseHtml(renderHtml(createElement(tipo as never, { entry: e } as never)))
const bozza = (message: Record<string, unknown>, extra: Record<string, unknown> = {}): HtmlNode => albero(DraftCard, entry(5, message, extra))

const cls = (n: HtmlNode): string[] => (n.attrs.class ?? '').split(/\s+/).filter(Boolean)
const conId = (root: HtmlNode, id: string): HtmlNode | undefined => findAll(root, (n) => n.attrs['data-testid'] === id)[0]
const bottoni = (root: HtmlNode): HtmlNode[] => findAll(root, (n) => n.tag === 'button')
const nomiBottoni = (root: HtmlNode): string[] => bottoni(root).map(textOf)
const bottone = (root: HtmlNode, nome: string): HtmlNode | undefined => bottoni(root).find((b) => textOf(b) === nome)
/** Il posto di un nodo nell'ordine del documento (−1 se manca). */
const posto = (root: HtmlNode, pred: (n: HtmlNode) => boolean): number => findAll(root, () => true).findIndex(pred)
const precede = (root: HtmlNode, a: (n: HtmlNode) => boolean, b: (n: HtmlNode) => boolean): boolean => posto(root, a) < posto(root, b)
/** Le classi del guscio di ChatCard, come le dà il catalogo alla radice di ogni card. */
const GUSCIO = ['max-w-[85%]', 'rounded-surface', 'p-4', 'flex', 'flex-col', 'gap-2']

describe('K4a: DraftCard — la bozza da inviare: stessi dati, testi, azioni e testid', () => {
  it('in attesa, un’email: canale, stato, destinatario, oggetto e corpo; Invia · Scarta · Modifica; il testid sulla card', () => {
    const t = bozza(EMAIL)
    const card = conId(t, 'draft-card')!
    expect(card).toBeTruthy()
    const testo = textOf(card)
    for (const pezzo of ['Email', 'bozza — si invia solo se confermi', 'A: anna.rossi@studio.test', 'Oggetto: Preventivo marzo', 'Buongiorno Anna,', 'allego il preventivo per la cucina.', 'Fabio']) {
      expect(testo, pezzo).toContain(pezzo)
    }
    expect(nomiBottoni(card)).toEqual(['Invia', 'Scarta', 'Modifica'])
    expect(bottone(card, 'Invia')!.attrs.disabled).toBeUndefined()
    expect(conId(card, 'draft-details')).toBeUndefined()
  })

  it('senza canale di invio: Invia è disattivato, e il perché sta SOTTO i bottoni, come sempre', () => {
    const t = bozza({ type: 'draft', channel: 'slack', to: '#amministrazione', body: 'Le fatture di novembre sono caricate.', sendHint: 'no-tool' })
    const card = conId(t, 'draft-card')!
    expect(bottone(card, 'Invia')!.attrs.disabled).toBe('')
    expect(textOf(card)).toMatch(/Nessuno strumento d.{1,2}invio per questo canale: copia il testo/)
    const nota = (n: HtmlNode) => n.text.includes('nessun canale di invio collegato')
    expect(textOf(card)).toContain('nessun canale di invio collegato')
    expect(precede(card, (n) => n === bottone(card, 'Invia'), nota)).toBe(true)
    expect(nomiBottoni(card)).toEqual(['Invia', 'Scarta', 'Modifica'])
  })

  it('la via di Composio e gli argomenti non mappati (D1): sempre visibili, prima del corpo', () => {
    const t = bozza(
      { type: 'draft', channel: 'email', to: 'fabio@azienda.test', subject: 'Nota spese', body: 'In nota le spese della settimana.', via: { tool: 'mcp__composio__COMPOSIO_MULTI_EXECUTE_TOOL', args: { tools: [{ tool_slug: 'GMAIL_SEND_EMAIL', account: 'lavoro' }] } }, extraArgs: [{ key: 'cc', value: 'amministrazione@studio.test' }] },
      {}
    )
    const card = conId(t, 'draft-card')!
    expect(textOf(card)).toContain('da lavoro')
    expect(textOf(card)).toContain('Gmail tramite Composio (lavoro)')
    expect(textOf(card)).toContain('Altri parametri (verranno inviati così):')
    expect(textOf(card)).toContain('cc:')
    expect(textOf(card)).toContain('amministrazione@studio.test')
    expect(precede(card, (n) => n.text.includes('Altri parametri'), (n) => n.text.includes('In nota le spese'))).toBe(true)
  })

  it('in errore: lo stato lo dice, i «Dettagli» CHIUSI portano lo strumento e l’esito, e le azioni restano', () => {
    const card = conId(bozza(EMAIL, { status: 'error', sendResult: 'Error: 401 Unauthorized' }), 'draft-card')!
    expect(textOf(card)).toContain('errore')
    const dettagli = conId(card, 'draft-details')!
    expect(dettagli.tag).toBe('details')
    expect(dettagli.attrs.open).toBeUndefined()
    expect(dettagli.children[0]!.tag).toBe('summary')
    expect(textOf(dettagli.children[0]!)).toBe('Dettagli')
    expect(textOf(dettagli)).toContain('mcp__ufficio__send_email')
    expect(textOf(dettagli)).toContain('Error: 401 Unauthorized')
    expect(nomiBottoni(card)).toEqual(['Invia', 'Scarta', 'Modifica'])
  })

  it('dopo la decisione UNA riga, riapribile in sola lettura: i bottoni non ci sono', () => {
    const inviata = bozza(EMAIL, { status: 'sent', sendResult: '{"id":"msg_1"}' })
    expect(textOf(bottoni(inviata)[0]!)).toContain('Inviata a anna.rossi@studio.test')
    expect(nomiBottoni(inviata)).toHaveLength(1)
    expect(textOf(inviata)).toContain('riapri in sola lettura')

    expect(textOf(bottoni(bozza(EMAIL, { status: 'discarded' }))[0]!)).toContain('Scartata')
    const regola = bozza(EMAIL, { status: 'sent', autoApproved: true, ruleMatched: 'invii a *.studio.test' })
    expect(textOf(bottoni(regola)[0]!)).toContain('Inviata automaticamente dalla regola: invii a *.studio.test')
    const richiesta = bozza(EMAIL, { status: 'sent', autoApproved: true, autoBasis: 'request', reason: 'era scritto nel compito' })
    expect(textOf(bottoni(richiesta)[0]!)).toContain('Inviata automaticamente: era scritto nel compito')
  })

  it('la card è il GUSCIO di ChatCard: superficie, respiro 16, la colonna dei blocchi a 8 px, fondo tenue', () => {
    const card = conId(bozza(EMAIL), 'draft-card')!
    for (const k of GUSCIO) expect(cls(card), k).toContain(k)
    expect(cls(card)).toContain('bg-muted')
  })

  it('il corpo della bozza è testo del catalogo (Text) dentro l’incavo (CardBlock): conserva gli a capo e scorre dentro se è lungo', () => {
    const card = conId(bozza(EMAIL), 'draft-card')!
    const corpo = findAll(card, (n) => n.text.includes('Buongiorno Anna,')).find((n) => n.tag === 'p')!
    expect(corpo, 'il corpo è un <p> di Text, non un <pre> scritto a mano').toBeTruthy()
    expect(cls(corpo)).toContain('whitespace-pre-wrap')
    const incavo = corpo.parent!
    for (const k of ['rounded-control', 'bg-card', 'p-3', 'max-h-64', 'overflow-auto']) expect(cls(incavo), k).toContain(k)
  })
})
