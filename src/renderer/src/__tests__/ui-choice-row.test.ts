// K4a (fase conversione-chat): il rendering di ChoiceRow — LA RIGA-SCELTA di
// una domanda in chat — e della risposta libera sotto le scelte (Input dashed).
import './render-helper-install'
import { describe, expect, it } from 'vitest'
import { createElement, type ReactNode } from 'react'
import { renderHtml, parseHtml, findAll, textOf, type HtmlNode } from './render-helper'
import { compileRenderer, deadClasses } from './tailwind-compile'
import { ChoiceRow } from '../components/ui/choice-row'
import { Input } from '../components/ui/input'

/** Il createElement tollerante dei figli come terzo argomento (come gli altri test di ui/). */
const ce = (type: unknown, props: Record<string, unknown> | null, figli?: ReactNode): React.ReactElement =>
  createElement(type as never, (props ?? {}) as never, figli)

const cls = (n: HtmlNode): string[] => (n.attrs.class ?? '').split(/\s+/).filter(Boolean)
const ordinate = (n: HtmlNode): string[] => [...cls(n)].sort()
const stessaLista = (n: HtmlNode, attese: string[]): void => expect(ordinate(n)).toEqual([...attese].sort())
/** Le classi del campo (FIELD_CLASS) e quelle dell'Input: il contratto che `dashed` non deve toccare. */
const CAMPO = ['h-control', 'w-full', 'rounded-control', 'text-body', 'outline-none', 'focus-visible:ring-2', 'focus-visible:ring-ring/50', 'focus-visible:border-ring']

const riga = (props: Record<string, unknown> = {}, figli: ReactNode = 'Preparare le fatture'): HtmlNode =>
  findAll(parseHtml(renderHtml(ce(ChoiceRow, { 'data-testid': 'scelta-prova', ...props }, figli))), (n) => n.tag === 'button')[0]!

describe('K4a: ChoiceRow — la riga-scelta di una domanda in chat', () => {
  it('è un <button> (type button) a tutta larghezza, alto quanto un controllo, col raggio di controllo, il testo a sinistra su fondo card; la lettera nel quadratino da 20', () => {
    const n = riga({ lettera: 'A' })
    expect(n.tag).toBe('button')
    expect(n.attrs.type).toBe('button')
    expect(n.attrs['data-slot']).toBe('choice-row')
    expect(n.attrs['data-testid']).toBe('scelta-prova')
    expect(textOf(n.children[0]!)).toBe('A')
    stessaLista(n.children[0]!, ['grid', 'size-5', 'shrink-0', 'place-items-center', 'rounded-control', 'text-caption', 'font-semibold', 'bg-muted'])
    for (const k of ['flex', 'min-h-control', 'w-full', 'cursor-pointer', 'items-center', 'gap-3', 'rounded-control', 'px-3', 'py-2', 'text-left', 'text-body', 'outline-none', 'disabled:opacity-50', 'focus-visible:ring-2', 'focus-visible:ring-ring', 'focus-visible:ring-offset-2', 'focus-visible:ring-offset-muted', 'bg-card']) {
      expect(cls(n), k).toContain(k)
    }
    // nessun raggio, colore o respiro scritti due volte
    expect(cls(n).filter((c) => c.startsWith('rounded-'))).toEqual(['rounded-control'])
    expect(cls(n).filter((c) => c.startsWith('px-') || c.startsWith('py-'))).toEqual(['px-3', 'py-2'])
  })

  it('normale: al passaggio un filetto leggero; nessun filetto fermo, e niente aria-pressed (non è una scelta multipla)', () => {
    const n = riga({ lettera: 'A' })
    for (const k of ['bg-card', 'hover:ring-1', 'hover:ring-foreground/20']) expect(cls(n), k).toContain(k)
    expect(cls(n)).not.toContain('ring-1')
    expect(n.attrs['aria-pressed']).toBeUndefined()
  })

  it('scelta (le domande a più risposte): il filetto FERMO più marcato, niente filetto al passaggio — e lo dice alla tastiera (aria-pressed)', () => {
    const n = riga({ lettera: 'B', scelta: true })
    for (const k of ['bg-card', 'ring-1', 'ring-foreground/30']) expect(cls(n), k).toContain(k)
    expect(cls(n)).not.toContain('hover:ring-1')
    expect(n.attrs['aria-pressed']).toBe('true')
    expect(riga({ scelta: false }).attrs['aria-pressed']).toBe('false')
    // un tono alla volta: la scelta non è la raccomandata
    expect(cls(n)).not.toContain('bg-foreground')
    expect(cls(n)).not.toContain('bg-primary')
  })

  it('primaria (la risposta che il bot raccomanda, nelle domande a risposta sola): piena, foreground, con la lettera su fondo trasparente', () => {
    const n = riga({ lettera: 'B', primaria: true })
    for (const k of ['bg-primary', 'text-primary-foreground', 'hover:opacity-90']) expect(cls(n), k).toContain(k)
    for (const k of ['bg-card', 'ring-1', 'hover:ring-1']) expect(cls(n)).not.toContain(k)
    expect(cls(n.children[0]!)).toContain('bg-background/20')
    expect(cls(n.children[0]!)).not.toContain('bg-muted')
  })

  it('le prop del bottone passano come sono (disabled, title), e senza lettera niente quadratino', () => {
    const n = riga({ lettera: 'C', disabled: true, title: 'Gli chiedo i documenti mancanti' })
    expect(n.attrs.disabled).toBe('')
    expect(n.attrs.title).toBe('Gli chiedo i documenti mancanti')
    const senza = riga({}, 'Ci penso io')
    expect(textOf(senza)).toBe('Ci penso io')
    expect(cls(senza)).toContain('bg-card')
    expect(findAll(senza, (x) => x.tag === 'span')).toEqual([])
  })

  it('nessuna classe morta: ogni classe che ChoiceRow può mettere nell’HTML ha la sua regola nel CSS compilato', async () => {
    const tutte = new Set<string>()
    for (const props of [{ lettera: 'A' }, { lettera: 'A', scelta: true }, { lettera: 'B', primaria: true }]) {
      const n = riga(props)
      for (const c of [n, ...findAll(n, () => true)]) for (const k of cls(c)) tutte.add(k)
    }
    const css = await compileRenderer([...tutte])
    expect(deadClasses(css, [...tutte])).toEqual([])
  })
})

describe('K4a: Input dashed — la risposta libera sotto le scelte', () => {
  const campo = (props: Record<string, unknown>): HtmlNode =>
    findAll(parseHtml(renderHtml(ce(Input, { 'data-testid': 'campo-prova', ...props }))), (n) => n.tag === 'input')[0]!

  it(`è il campo di sempre (FIELD_CLASS: 36, raggio di controllo, l’anello del fuoco solo da tastiera) col bordo TRATTEGGIATO, del colore del bordo`, () => {
    const n = campo({ dashed: true, placeholder: 'Scrivi tu…' })
    expect(n.attrs['data-slot']).toBe('input')
    expect(n.attrs.placeholder).toBe('Scrivi tu…')
    for (const k of [...CAMPO, 'border', 'border-dashed', 'border-border']) expect(cls(n), k).toContain(k)
    expect(cls(n)).not.toContain('border-input')
    // un solo colore del bordo
    expect(cls(n).filter((c) => /^border-[a-z]/.test(c) && c !== 'border-dashed')).toEqual(['border-border'])
  })

  it('senza dashed l’Input resta quello di sempre: bordo pieno, border-input', () => {
    const n = campo({})
    for (const k of [...CAMPO, 'border', 'border-input']) expect(cls(n), k).toContain(k)
    expect(cls(n)).not.toContain('border-dashed')
    expect(cls(n)).not.toContain('border-border')
  })

  it('nessuna classe morta', async () => {
    const tutte = new Set<string>([...cls(campo({ dashed: true })), ...cls(campo({}))])
    const css = await compileRenderer([...tutte])
    expect(deadClasses(css, [...tutte])).toEqual([])
  })
})
