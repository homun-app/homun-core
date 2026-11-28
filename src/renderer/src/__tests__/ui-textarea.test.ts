// C1 (fase linguaggio): il rendering di Textarea.
import './render-helper-install'
import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderHtml, parseHtml, findAll } from './render-helper'
import { compileRenderer, deadClasses } from './tailwind-compile'
import { Textarea } from '../components/ui/textarea'

const cls = (props: Record<string, unknown>) => {
  const tree = parseHtml(renderHtml(createElement(Textarea, props as never)))
  return (findAll(tree, (n) => n.tag === 'textarea')[0]!.attrs.class ?? '').split(/\s+/)
}
const tutteLeClassi = async (): Promise<string[]> => {
  const tutte = new Set<string>([...cls({}), ...cls({ surface: 'card' })])
  const css = await compileRenderer([...tutte])
  return deadClasses(css, [...tutte])
}

describe('C1: Textarea — l\'area di testo, gemella dell\'Input', () => {
  it('porta le classi del campo (FIELD_CLASS): bordo, raggio dei controlli, testo del corpo', () => {
    const c = cls({ min: undefined })
    for (const k of ['rounded-control', 'border-input', 'text-body', 'outline-none']) expect(c).toContain(k)
    expect(c).not.toContain('h-control') // l'altezza NON è fissa: cresce col testo
  })

  it('l\'altezza minima è una variante chiusa: sm 64 (default) · md 96 · lg 160', () => {
    expect(cls({})).toContain('min-h-16')
    expect(cls({ min: 'md' })).toContain('min-h-24')
    expect(cls({ min: 'lg' })).toContain('min-h-40')
  })

  it('si può ridimensionare in verticale (resize-y), mai in orizzontale', () => {
    expect(cls({})).toContain('resize-y')
    expect(cls({})).not.toContain('resize')
    expect(cls({}).filter((c) => c === 'resize-x' || c === 'resize')).toEqual([])
  })
})

describe('K4a (fase conversione-chat): Textarea surface="card" — l\'area DENTRO una card in chat', () => {
  it('la bozza in modifica: lo stesso incavo di CardBlock (fondo card, nessun bordo visibile) con l\'anello del fuoco del sistema; il resto del campo non cambia', () => {
    const c = cls({ surface: 'card' })
    for (const k of ['bg-card', 'border', 'border-transparent', 'rounded-control', 'text-body', 'resize-y', 'outline-none', 'focus-visible:ring-2', 'focus-visible:border-ring']) expect(c, k).toContain(k)
    expect(c).not.toContain('border-input')
    expect(c).not.toContain('bg-transparent')
    // un fondo e un colore del bordo, uno solo
    expect(c.filter((x) => /^bg-/.test(x))).toEqual(['bg-card'])
    expect(c.filter((x) => /^border-[a-z]/.test(x))).toEqual(['border-transparent'])
  })

  it('senza surface resta il campo di sempre: bordo input, fondo trasparente', () => {
    for (const k of ['border-input', 'bg-transparent']) expect(cls({})).toContain(k)
    expect(cls({})).not.toContain('bg-card')
    expect(cls({})).not.toContain('border-transparent')
  })

  it('nessuna classe morta, dentro la card e fuori', async () => {
    expect(await tutteLeClassi()).toEqual([])
  })
})
