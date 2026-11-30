// K4a (fase conversione-chat): WidgetCard (la domanda con le scelte) sopra
// ChatCard, il guscio di ogni card in chat.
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

const { WidgetCard } = await import('../components/WidgetCard')

/** La riga del transcript di una card «send-message», come la salva il daemon. */
const entry = (id: number, message: Record<string, unknown>, extra: Record<string, unknown> = {}): TranscriptEntry =>
  ({ id, agentId: 'a-1', kind: 'send-message', role: 'assistant', content: '', createdAt: 1, meta: { message, ...extra } }) as never

const SCELTE = [
  { label: 'Preparare le fatture', value: 'fatture' },
  { label: 'Sentire il commercialista', value: 'commercialista', description: 'Gli chiedo i documenti mancanti', style: 'primary' },
  { label: 'Ci penso io', value: 'io' }
]

const albero = (tipo: unknown, e: TranscriptEntry): HtmlNode => parseHtml(renderHtml(createElement(tipo as never, { entry: e } as never)))
const domanda = (prompt: string, extra: Record<string, unknown> = {}, meta: Record<string, unknown> = {}): HtmlNode =>
  albero(WidgetCard, entry(6, { type: 'widget', prompt, options: SCELTE, ...extra }, meta))

const cls = (n: HtmlNode): string[] => (n.attrs.class ?? '').split(/\s+/).filter(Boolean)
const conId = (root: HtmlNode, id: string): HtmlNode | undefined => findAll(root, (n) => n.attrs['data-testid'] === id)[0]
const bottoni = (root: HtmlNode): HtmlNode[] => findAll(root, (n) => n.tag === 'button')
const bottone = (root: HtmlNode, nome: string): HtmlNode | undefined => bottoni(root).find((b) => textOf(b) === nome)
/** Il posto di un nodo nell'ordine del documento (−1 se manca). */
const posto = (root: HtmlNode, pred: (n: HtmlNode) => boolean): number => findAll(root, () => true).findIndex(pred)
const precede = (root: HtmlNode, a: (n: HtmlNode) => boolean, b: (n: HtmlNode) => boolean): boolean => posto(root, a) < posto(root, b)
/** Il nodo stesso, o il primo antenato, che porta questa classe. */
const suConClasse = (n: HtmlNode, classe: string): HtmlNode | undefined => {
  for (let a: HtmlNode | null = n; a; a = a.parent) if (cls(a).includes(classe)) return a
  return undefined
}
/** Le classi del guscio di ChatCard, come le dà il catalogo alla radice di ogni card. */
const GUSCIO = ['max-w-[85%]', 'rounded-surface', 'p-4', 'flex', 'flex-col', 'gap-2']

describe('K4a: WidgetCard — la domanda con le scelte: stessi dati, testi, azioni e testid', () => {
  it('la domanda è il titolo grande; la scelta raccomandata è piena; ogni opzione porta la sua lettera e il suo testid', () => {
    const t = domanda('Con chi preparo il preventivo?', { helpText: 'Una sola risposta.' })
    expect(textOf(t)).toContain('Con chi preparo il preventivo?')
    expect(textOf(t)).toContain('Una sola risposta.')
    const titolo = findAll(t, (n) => n.text === 'Con chi preparo il preventivo?')[0]!
    for (const k of ['text-title', 'font-semibold']) expect(cls(titolo), k).toContain(k)

    const [fatture, commercialista, io] = ['fatture', 'commercialista', 'io'].map((v) => conId(t, `widget-option-${v}`)!)
    for (const o of [fatture, commercialista, io]) expect(o.tag).toBe('button')
    expect([fatture, commercialista, io].map((o) => o.children[0]!.text)).toEqual(['A', 'B', 'C'])
    expect(textOf(fatture)).toContain('Preparare le fatture')
    expect(textOf(commercialista)).toContain('Sentire il commercialista')
    expect(textOf(io)).toContain('Ci penso io')
    for (const k of ['bg-primary', 'text-primary-foreground']) expect(cls(commercialista), k).toContain(k)
    for (const k of ['bg-card', 'rounded-control', 'min-h-control']) expect(cls(fatture), k).toContain(k)
    expect(fatture.attrs.title).toBeUndefined()
    expect(commercialista.attrs.title).toBe('Gli chiedo i documenti mancanti')
  })

  it('la risposta libera: il campo «Scrivi tu…» e Invia, disattivato finché il campo è vuoto', () => {
    const t = domanda('Con chi preparo il preventivo?', { allowCustom: true })
    const campo = conId(t, 'widget-custom-input')!
    expect(campo.tag).toBe('input')
    expect(campo.attrs.placeholder).toBe('Scrivi tu…')
    expect(bottone(t, 'Invia')!.attrs.disabled).toBe('')
    expect(precede(t, (n) => n === conId(t, 'widget-option-io'), (n) => n === campo)).toBe(true)
    // senza allowCustom niente campo libero
    expect(conId(domanda('Con chi preparo il preventivo?'), 'widget-custom-input')).toBeUndefined()
  })

  it('il focus dell’onboarding si può CHIUDERE senza scegliere, finché non è decisa', () => {
    const focus = { onboardingFocus: true }
    const aperta = domanda('Con chi preparo il preventivo?', {}, focus)
    expect(textOf(conId(aperta, 'focus-dismiss')!)).toBe('Chiudi')
    expect(conId(domanda('Con chi preparo il preventivo?', {}, {}), 'focus-dismiss')).toBeUndefined()
    expect(conId(domanda('Con chi preparo il preventivo?', {}, { ...focus, respondedValue: 'fatture' }), 'focus-dismiss')).toBeUndefined()
    expect(conId(domanda('Con chi preparo il preventivo?', {}, { ...focus, widgetDismissed: true }), 'focus-dismiss')).toBeUndefined()
  })

  it('dopo: UNA riga («Hai scelto: …» / «domanda scavalcata…»), riapribile; la scavalcata non ha più il campo libero', () => {
    // l'esito sta nel meta della riga (respondedValue, widgetDismissed), come lo scrive il daemon
    const scelta = domanda('Con chi preparo il preventivo?', {}, { respondedValue: 'commercialista' })
    expect(textOf(bottoni(scelta)[0]!)).toContain('Sentire il commercialista')
    expect(textOf(scelta)).toContain('riapri in sola lettura')
    const libera = domanda('Con chi preparo il preventivo?', { allowCustom: true }, { respondedValue: 'Alle 8' })
    expect(textOf(bottoni(libera)[0]!)).toContain('Alle 8')
    const scavalcata = domanda('Con chi preparo il preventivo?', { allowCustom: true }, { widgetDismissed: true })
    expect(textOf(bottoni(scavalcata)[0]!)).toContain('domanda scavalcata, hai proseguito senza rispondere')
    expect(conId(scavalcata, 'widget-custom-input')).toBeUndefined()
  })

  it('la card è il GUSCIO di ChatCard: la colonna dei blocchi a 8 px intorno alle scelte', () => {
    const t = domanda('Con chi preparo il preventivo?', { allowCustom: true })
    const primaScelta = conId(t, 'widget-option-fatture')!
    const guscio = suConClasse(primaScelta, 'rounded-surface')!
    expect(guscio).toBeTruthy()
    for (const k of GUSCIO) expect(cls(guscio), k).toContain(k)
    expect(precede(guscio, (n) => n.text === 'Con chi preparo il preventivo?', (n) => n === primaScelta)).toBe(true)
    expect(precede(guscio, (n) => n === conId(guscio, 'widget-custom-input'), (n) => n === bottone(guscio, 'Invia'))).toBe(true)
  })
})
