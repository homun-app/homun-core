// Fase migrazione-catalogo (M2): la PROVA del codemod. L'elemento di PRIMA
// (com'è scritto nel sorgente: il codemod ne riporta tag, className e
// attributi) e il Text di DOPO (LETTO dal testo di dopo, con il parser: non
// è il codemod che dice cosa ha scritto) resi con react-dom/server: stesso
// tag, stesso insieme di classi, stessi attributi.
//
// Le espressioni degli attributi si valutano così come sono scritte (i tipi si
// tolgono con stripTypeScriptTypes di Node) in un ambito in cui un nome libero
// vale una stringa — e, se l'espressione lo chiama o lo attraversa, un
// sostituto che regge tutto. `cn` è quello vero del renderer.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { stripTypeScriptTypes } from 'node:module'
import { parse } from '@babel/parser'
import { Text } from '../../src/renderer/src/components/ui/text'
import { cn } from '../../src/renderer/src/lib/utils'

/** Un elemento com'è scritto: il className (l'espressione, com'è quotata; null se non c'è) e gli altri attributi (null: senza valore). */
export interface ElementoLetto {
  className: string | null
  attributi: Array<[string, string | null]>
}
export interface ElementoDiPrima extends ElementoLetto {
  tag: string
}
export interface TextDiDopo extends ElementoLetto {
  /** le prop della variante, come le ha scritte il codemod (chi manca prende il default di Text) */
  props: Record<string, unknown>
}

// il sostituto: si chiama, si attraversa, si legge, si costruisce — e vale sempre sé stesso
const sostituto: unknown = new Proxy(function () {}, {
  get: (_t, k) => (k === Symbol.toPrimitive ? () => 'sostituto' : k === 'toString' ? () => 'sostituto' : sostituto),
  apply: () => sostituto,
  construct: () => sostituto
})
/** I nomi che valgono per davvero: le funzioni del renderer che il className può chiamare. */
const legami: Record<string, unknown> = { cn, Text }

/** L'ambito di valutazione: ogni nome libero passa da qui (i costrutti di JavaScript restano i loro). */
const ambito = (nomeIgnoto: () => unknown): unknown =>
  new Proxy({}, {
    has: () => true,
    get: (_t, k) => {
      if (typeof k === 'symbol') return undefined // Symbol.unscopables: nessun nome è escluso
      if (k in legami) return legami[k]
      if (k in globalThis) return globalThis[k as keyof typeof globalThis]
      return nomeIgnoto()
    }
  })

function valuta(espressione: string, nomeIgnoto: () => unknown): unknown {
  const js = stripTypeScriptTypes(`(${espressione})`)
  // qui si valuta il sorgente com'è scritto, in un ambito finto e senza niente di vero
  return new Function('ambito', `with (ambito) { return (${js}) }`)(ambito(nomeIgnoto))
}

/**
 * Il valore di un'espressione com'è scritta (null: un attributo senza valore).
 * I nomi liberi valgono una stringa; se l'espressione non regge (chiama un
 * nome, lo attraversa), il sostituto; se non si valuta, null — ai due lati, e
 * resta uguale.
 */
export const valoreDi = (espressione: string | null): unknown => {
  if (espressione === null) return true
  try {
    return valuta(espressione, () => 'testo')
  } catch {
    try {
      return valuta(espressione, () => sostituto)
    } catch {
      return null
    }
  }
}

/** Un elemento reso con react-dom/server (un figlio fisso: i figli non cambiano il tag, le classi né gli attributi). */
export function rende(tag: string | typeof Text, props: Record<string, unknown>): ElementoReso {
  const html = renderToStaticMarkup(createElement(tag, props, '•'))
  const m = /^<([a-z0-9]+)([^>]*?)>/.exec(html)
  if (!m) throw new Error(`markup inatteso: ${html}`)
  const attributi: Record<string, string> = {}
  for (const a of m[2]!.matchAll(/([^\s=]+)(?:="([^"]*)")?/g)) attributi[a[1]!] = a[2] ?? ''
  const { class: classe, ...altri } = attributi
  return { tag: m[1]!, classi: (classe ?? '').split(/\s+/).filter(Boolean).sort(), attributi: altri }
}

export interface ElementoReso {
  tag: string
  classi: string[]
  attributi: Record<string, string>
}

type Nodo = { type: string; start: number; end: number } & Record<string, unknown>
const èNodo = (v: unknown): v is Nodo => typeof v === 'object' && v !== null && typeof (v as Nodo).type === 'string' && typeof (v as Nodo).start === 'number'

/** Il `<Text …>` che il codemod ha scritto in `posizione` (il `<`) del testo di dopo — letto col parser, non dal resoconto del codemod. Una stringa se non è come deve essere. */
export function textDiDopo(testo: string, posizione: number): TextDiDopo | string {
  const ast = parse(testo, { sourceType: 'module', plugins: ['typescript', 'jsx'] }) as unknown as Nodo
  let elemento: Nodo | null = null
  const visita = (n: Nodo): void => {
    if (elemento) return
    if ((n.type === 'JSXOpeningElement' || n.type === 'JSXSelfClosingElement') && n.start === posizione) { elemento = n; return }
    for (const [campo, valore] of Object.entries(n)) {
      if (['loc', 'range', 'extra', 'leadingComments', 'trailingComments', 'innerComments', 'comments', 'errors', 'tokens'].includes(campo)) continue
      if (Array.isArray(valore)) { for (const v of valore) if (èNodo(v)) visita(v) } else if (èNodo(valore)) visita(valore)
    }
  }
  visita(ast)
  if (!elemento) return `in posizione ${posizione} non c'è un elemento`
  const nome = (elemento.name as Nodo).name
  if (nome !== 'Text') return `in posizione ${posizione} c'è <${String(nome)}>, non <Text>`
  const sorgente = (n: Nodo) => testo.slice(n.start, n.end)
  const letto: TextDiDopo = { className: null, attributi: [], props: {} }
  for (const a of elemento.attributes as Nodo[]) {
    if (a.type === 'JSXSpreadAttribute') return `lo <Text> di dopo ha uno spread`
    const attributo = a.name as { name: string }
    const v = a.value as Nodo | null
    const espressione = v ? (v.type === 'StringLiteral' ? sorgente(v) : sorgente(v.expression as Nodo)) : null
    switch (attributo.name) {
      case 'as': case 'size': case 'tone': case 'weight':
        if (!v || v.type !== 'StringLiteral') return `la prop ${attributo.name} non è una stringa fissa (${espressione})`
        letto.props[attributo.name] = v.value
        break
      case 'truncate':
        letto.props.truncate = true
        break
      case 'shrink':
        letto.props.shrink = espressione !== 'false'
        break
      case 'className':
        letto.className = espressione
        break
      default:
        letto.attributi.push([attributo.name, espressione])
    }
  }
  return letto
}

/** La prima differenza fra l'elemento di prima e il Text di dopo, o null se sono lo stesso elemento. */
export function differenzaDi(prima: ElementoDiPrima, dopo: TextDiDopo): string | null {
  const attributi = (el: ElementoLetto) => Object.fromEntries(el.attributi.map(([nome, valore]) => [nome, valoreDi(valore)]))
  const a = rende(prima.tag, { className: valoreDi(prima.className), ...attributi(prima) })
  const b = rende(Text, { className: dopo.className === null ? undefined : valoreDi(dopo.className), ...attributi(dopo), ...dopo.props })
  const stesse = (x: string[], y: string[]) => x.length === y.length && x.every((classe, i) => classe === y[i])
  if (a.tag !== b.tag) return `il tag: <${a.tag}> → <${b.tag}>`
  if (!stesse(a.classi, b.classi)) return `le classi: [${a.classi.join(' ')}] → [${b.classi.join(' ')}]`
  if (JSON.stringify(a.attributi) !== JSON.stringify(b.attributi)) return `gli attributi: ${JSON.stringify(a.attributi)} → ${JSON.stringify(b.attributi)}`
  return null
}

/** Una sostituzione com'è nel resoconto del codemod: l'elemento di prima, e dove sta nel testo di dopo. */
export interface Sostituzione {
  riga: number
  posizioneDopo: number
  prima: ElementoDiPrima
}

/** La differenza per una sostituzione: il Text lo si legge dal TESTO DI DOPO, in `posizioneDopo` (non dal resoconto del codemod). */
export function differenzaPer(s: Sostituzione, testoDopo: string): string | null {
  const dopo = textDiDopo(testoDopo, s.posizioneDopo)
  return typeof dopo === 'string' ? dopo : differenzaDi(s.prima, dopo)
}
