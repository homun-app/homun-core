// C1 (fase linguaggio): il rendering di Text — le taglie dei token e il tono
// come varianti chiuse.
import './render-helper-install'
import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderHtml, parseHtml, findAll } from './render-helper'
import { Text } from '../components/ui/text'

const rootOf = (props: Record<string, unknown>) => {
  const tree = parseHtml(renderHtml(createElement(Text, { testId: 'text-prova', ...props } as never)))
  return findAll(tree, (n) => n.attrs['data-testid'] === 'text-prova')[0]!
}
const cls = (props: Record<string, unknown>) => (rootOf(props).attrs.class ?? '').split(/\s+/).filter(Boolean)

describe('C1: Text — le sei taglie dei token, il tono e il peso', () => {
  it('il default è body, tono normale, peso normale', () => {
    const c = cls({ children: 'x' })
    expect(c).toContain('text-body')
    expect(c).not.toContain('text-muted-foreground')
    expect(c).not.toContain('font-medium')
  })

  it('le taglie sono le sei dei token (con la loro interlinea)', () => {
    for (const s of ['page', 'title', 'body', 'small', 'caption', 'reading']) {
      expect(cls({ children: 'x', size: s }), s).toContain(`text-${s}`)
    }
  })

  it('il tono: grigio per le seconde righe, errore nel distruttivo', () => {
    expect(cls({ children: 'x', tone: 'muted' })).toContain('text-muted-foreground')
    expect(cls({ children: 'x', tone: 'destructive' })).toContain('text-destructive')
  })

  it('il peso: i tre del tema; truncate taglia la riga', () => {
    expect(cls({ children: 'x', weight: 'medium' })).toContain('font-medium')
    expect(cls({ children: 'x', weight: 'semibold' })).toContain('font-semibold')
    expect(cls({ children: 'x', truncate: true })).toContain('truncate')
  })

  it('è un <p>: un blocco di testo, non un involucro qualunque', () => {
    expect(rootOf({ children: 'x' }).tag).toBe('p')
  })

  it('K2 (fase conversione-chat): i toni dell’esito nelle card in chat — riuscito (il verde dei grafici) e attesa (l’ambra)', () => {
    expect(cls({ children: 'x', tone: 'ok' })).toContain('text-chart-2')
    expect(cls({ children: 'x', tone: 'waiting' })).toContain('text-waiting')
    // un tono alla volta: il nuovo non porta dietro gli altri
    for (const tone of ['ok', 'waiting']) {
      const c = cls({ children: 'x', tone })
      expect(c).not.toContain('text-muted-foreground')
      expect(c).not.toContain('text-destructive')
    }
  })

  it('K4a (fase conversione-chat): l’inchiostro dell’app (primary) — lo stato che LAVORA («al lavoro») nella card dell’aiutante; un tono alla volta', () => {
    const c = cls({ children: 'x', tone: 'primary' })
    expect(c).toContain('text-primary')
    for (const altro of ['text-muted-foreground', 'text-destructive', 'text-chart-2', 'text-waiting']) expect(c).not.toContain(altro)
  })
})

// M1 (fase migrazione-catalogo): le tre prop nuove — `as`, `size="inherit"`,
// `shrink` — servono al codemod per spostare sulle pagine il testo scritto a
// mano SENZA cambiare un pixel. E la prova che chi usa Text da prima non cambia
// niente: le prop di prima danno le classi di prima, byte per byte.
const TAG_DI_TEXT = ['p', 'span', 'div', 'label', 'h2', 'h3', 'strong', 'li', 'figcaption', 'legend']

describe('M1 (migrazione-catalogo): Text rende il tag che il testo è davvero', () => {
  it('`as`: i dieci tag, ognuno col suo nome — e il default resta <p>', () => {
    for (const as of TAG_DI_TEXT) expect(rootOf({ children: 'x', as }).tag, as).toBe(as)
    expect(rootOf({ children: 'x' }).tag).toBe('p')
  })

  it('`as` non tocca le classi: lo stesso testo in uno span, in una label, in un h3 ha le classi che ha in un p', () => {
    const varianti = { size: 'small', tone: 'muted', weight: 'medium', truncate: true, children: 'x' }
    const nelP = rootOf(varianti).attrs.class
    for (const as of TAG_DI_TEXT) expect(rootOf({ ...varianti, as }).attrs.class, as).toBe(nelP)
    expect(nelP).toBe('min-w-0 text-small text-muted-foreground font-medium truncate')
  })

  it('gli attributi passano al tag (id, data-*, title, lang) — e di una label anche htmlFor', () => {
    const label = rootOf({ as: 'label', htmlFor: 'q', id: 'etichetta', title: 'Cerca', lang: 'it', onClick: () => {}, children: 'Cerca' })
    expect(label.tag).toBe('label')
    expect(label.attrs).toEqual({ class: 'min-w-0 text-body', 'data-testid': 'text-prova', for: 'q', id: 'etichetta', title: 'Cerca', lang: 'it' })
  })
})

describe('M1 (migrazione-catalogo): size="inherit" e shrink', () => {
  it('size="inherit": nessuna classe di taglia — la prende dal padre; il resto resta', () => {
    const sei = ['text-page', 'text-title', 'text-body', 'text-small', 'text-caption', 'text-reading']
    expect(cls({ children: 'x', size: 'inherit' })).toEqual(['min-w-0'])
    expect(cls({ children: 'x', size: 'inherit', tone: 'muted' })).toEqual(['min-w-0', 'text-muted-foreground'])
    expect(cls({ children: 'x', size: 'inherit', weight: 'semibold', truncate: true })).toEqual(['min-w-0', 'font-semibold', 'truncate'])
    for (const c of cls({ children: 'x', size: 'inherit', tone: 'destructive' })) expect(sei).not.toContain(c)
  })

  it('shrink: di default può stringersi (min-w-0); con false no, e non manca altro', () => {
    expect(cls({ children: 'x' })).toContain('min-w-0')
    expect(cls({ children: 'x', size: 'small', tone: 'muted', truncate: true, shrink: false })).toEqual(['text-small', 'text-muted-foreground', 'truncate'])
    expect(cls({ children: 'x', as: 'span', shrink: false })).toEqual(['text-body'])
    expect(cls({ children: 'x', size: 'inherit', shrink: false, className: 'flex' })).toEqual(['flex'])
  })
})

// Le classi di PRIMA, scritte qui come costanti: non si leggono dal componente (che è quello sotto prova).
type TagliaDiPrima = 'page' | 'title' | 'body' | 'small' | 'caption' | 'reading'
type ToniDiPrima = 'normal' | 'muted' | 'destructive' | 'ok' | 'waiting' | 'primary'
type PesiDiPrima = 'normal' | 'medium' | 'semibold'
const TAGLIE_DI_PRIMA: Array<[taglia: TagliaDiPrima, classe: string]> = [['page', 'text-page'], ['title', 'text-title'], ['body', 'text-body'], ['small', 'text-small'], ['caption', 'text-caption'], ['reading', 'text-reading']]
const TONI_DI_PRIMA: Array<[tono: ToniDiPrima, classe: string]> = [['normal', ''], ['muted', 'text-muted-foreground'], ['destructive', 'text-destructive'], ['ok', 'text-chart-2'], ['waiting', 'text-waiting'], ['primary', 'text-primary']]
const PESI_DI_PRIMA: Array<[peso: PesiDiPrima, classe: string]> = [['normal', ''], ['medium', 'font-medium'], ['semibold', 'font-semibold']]

describe('M1 (migrazione-catalogo): con le prop di prima, le classi di prima', () => {
  it('byte per byte, in tutte le combinazioni size × tone × weight × truncate (× il className del chiamante): 432', () => {
    let quante = 0
    for (const [size, taglia] of TAGLIE_DI_PRIMA)
      for (const [tone, tinta] of TONI_DI_PRIMA)
        for (const [weight, peso] of PESI_DI_PRIMA)
          for (const truncate of [undefined, true])
            for (const className of [undefined, 'flex']) {
              // l'ordine com'era: min-w-0 · la taglia · il tono · il peso · truncate · il className del chiamante
              const attese = ['min-w-0', taglia, tinta, peso, truncate ? 'truncate' : '', className ?? ''].filter(Boolean).join(' ')
              const html = renderHtml(createElement(Text, { size, tone, weight, truncate, className, children: 'x' }))
              expect(html, `${size} ${tone} ${weight} ${truncate} ${className}`).toBe(`<p class="${attese}">x</p>`)
              quante++
            }
    expect(quante).toBe(6 * 6 * 3 * 2 * 2)
    // il testId viene dopo le classi, com'era
    expect(renderHtml(createElement(Text, { testId: 't', children: 'x' }))).toBe('<p class="min-w-0 text-body" data-testid="t">x</p>')
    // e l'ordine, in una combinazione piena
    expect(renderHtml(createElement(Text, { size: 'caption', tone: 'ok', weight: 'semibold', truncate: true, className: 'flex', children: 'x' }))).toBe('<p class="min-w-0 text-caption text-chart-2 font-semibold truncate flex">x</p>')
  })
})
