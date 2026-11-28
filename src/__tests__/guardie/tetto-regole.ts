// C4 (fase linguaggio): IL TETTO. Fuori da components/ui/ non si disegna: le
// pagine si compongono con gli oggetti del catalogo. Convertire tutto in una
// fase non è realistico, così le violazioni si CONTANO e il numero può solo
// scendere: la guardia (tetto-ui.test.ts) confronta i numeri di oggi con il
// budget scritto in tetto-ui.json (per file e totale) e fallisce se un file
// SUPERA il suo numero o se compare un file NUOVO con violazioni. Ogni fase di
// conversione abbassa il tetto e aggiorna il json NELLO STESSO COMMIT.
//
// Fase migrazione-catalogo (M0): le REGOLE stanno qui, in un modulo che
// importano sia la guardia sia la mappa (scripts/migrazione/mappa.mjs). Le
// regole sono UNA sola volta: la mappa ritrova nel sorgente, una per una, le
// stesse occorrenze che il tetto conta — con il punto in cui stanno — così la
// sua somma per file è quella di tetto-ui.json per costruzione.
//
// Cosa conta (nei .tsx fuori da components/ui/, galleria esclusa — la pagina
// dei componenti è demo di sviluppo e disegna apposta):
//   · i TAG scritti a mano: <button, <input, <select, <textarea;
//   · le classi VISIVE nei className/cn(...): colore, sfondo, bordo, raggio,
//     ombra, taglia del testo, margine interno, valori arbitrari […].
// Le classi di DISPOSIZIONE non contano: flex, grid, items-*, justify-*,
// gap-* dei token, posizione, overflow, w-full/min-w-0/flex-1, le misure
// (h-*, min-h-*, w-*) e le larghezze dei token.
//
// Fase migrazione-catalogo (M1+M2, correzione segnalata in M0): il tetto conta
// gli ELEMENTI VERI, con l'AST (@babel/parser, lo stesso di
// scripts/migrazione/ast.mjs), non più tre regex sul testo:
//   · un tag a mano è un elemento JSX: uno scritto in un commento o in una
//     stringa non è un elemento e non conta (prima: 10);
//   · le classi visive sono quelle scritte in un attributo className — una
//     stringa o qualunque espressione: condizioni, template, oggetti — e
//     dentro una chiamata cn(…), anche in una costante (prima le espressioni
//     senza cn e le stringhe dopo una parentesi interna restavano fuori: 89).
// Le regole restano le stesse (èDisposizione, èVisiva): cambia dove si guarda.
// Restano fuori, e non entrano in questa fase, le classi scritte in costanti
// FUORI da className e cn (una stima in docs/migrazione/mappa.md).
import { parse, type ParserOptions } from '@babel/parser'
import { leggiSorgenti } from './sorgenti'

/** I file contati: il renderer, senza il catalogo, senza i test, senza la pagina demo dei componenti. */
export const fileDelTetto = () =>
  leggiSorgenti('src/renderer/src', ['.tsx'], { escludi: ['components/ui/', '__tests__/', 'galleria/'] })

/** Le classi di SOLA disposizione (e misura), che non contano: chi le scrive sta disponendo, non disegnando. */
const DISPOSIZIONE = new Set([
  'flex', 'grid', 'contents', 'block', 'inline', 'inline-flex', 'hidden',
  'min-w-0', 'w-full', 'flex-1', 'shrink-0', 'grow', 'truncate', 'capitalize',
  'absolute', 'relative', 'fixed', 'sticky', 'inset-0', 'z-20', 'z-30', 'z-40', 'z-50',
  'overflow-hidden', 'overflow-auto', 'overflow-visible', 'overflow-x-auto', 'overflow-y-auto', 'overflow-x-hidden', 'overflow-y-hidden', 'overflow-scroll',
  'items-center', 'items-start', 'items-end', 'items-baseline', 'items-stretch',
  'justify-center', 'justify-between', 'justify-end', 'justify-start',
  'flex-col', 'flex-row', 'flex-wrap', 'flex-nowrap', 'flex-none',
  'place-items-center', 'self-start', 'self-end', 'table-fixed', 'text-left', 'text-right', 'tabular-nums'
])

/** Una classe è di disposizione (o misura)? */
export const èDisposizione = (cls: string): boolean => {
  if (DISPOSIZIONE.has(cls)) return true
  // le misure: altezze, larghezze minime di contenuto, le posizioni di stack
  if (/^(?:min-)?h-(?:control|control-sm|col-head|row|row-text|full|screen|auto)$/.test(cls)) return true
  if (/^(?:min-|max-)?w-(?:full|auto|fit|screen|min|max)$/.test(cls)) return true
  // gap dei token e della scala di Tailwind: DISTANZE, non disegno
  if (/^gap-(?:0(?:\.5)?|1|1\.5|2|3|4|5|6|8|10|12|16|block|section|section-head|row-gap)$/.test(cls)) return true
  // le posizioni scritte con la scala (top-, left-, inset-, z-…)
  if (/^(?:top|left|right|bottom|inset)-/.test(cls)) return true
  if (/^z-\d+$/.test(cls)) return true
  // lo scorrimento interno delle tabelle e i cursori
  if (/^scroll-thin$/.test(cls)) return true
  // i filetti strutturali di larghezza (border-t/border-b/border-x da soli: lo SPESSORE, non il colore)
  if (/^border(?:-(?:t|b|l|r|x|y))?$/.test(cls)) return true
  if (/^divide-(?:x|y)$/.test(cls)) return true
  return false
}

/** Le classi VISIVE di una stringa di classi: quelle che il catalogo deve possedere lui. */
export const classiVisive = (stringaClassi: string): string[] =>
  stringaClassi.split(/\s+/).filter(Boolean).filter((c) => !èDisposizione(c))

/** Il pezzo di classe che conta come VIOLAZIONE visiva: colore, bordo-color, raggio, ombra, taglia, respiro, arbitrario. */
export const èVisiva = (cls: string): boolean => {
  // arbitrary […]: vietati sempre (le misure le decidono i token)
  if (/\[[^\]]+\]/.test(cls)) return true
  // colore e sfondo (anche con opacità /50) — compresi i colori del tema
  if (/^(?:bg|text|border|ring|outline|fill|stroke|divide|decoration|accent|caret|shadow)-[a-z]/.test(cls)) {
    // …ma lo SPESSORE del bordo (border-t e fratelli senza colore) e divide-x/y non contano
    if (!/^border(?:-(?:t|b|l|r|x|y|\d))?$/.test(cls) && !/^divide-(?:x|y)$/.test(cls)) return true
  }
  // il raggio e l'ombra
  if (/^rounded-/.test(cls)) return true
  if (/^shadow-/.test(cls)) return true
  // la taglia del testo (i sei token e le taglie di fabbrica)
  if (/^text-(?:caption|small|body|reading|title|page|xs|sm|base|lg|xl|2xl|3xl|4xl|5xl)$/.test(cls)) return true
  // il margine interno (il respiro di un oggetto lo decide il catalogo)
  if (/^(?:p|px|py|pt|pb|pl|pr)-/.test(cls)) return true
  // i pesi e le trasformazioni del testo sono del catalogo (Text weight)
  if (/^font-(?:medium|semibold|bold|normal|light|thin|black|display|mono|sans)$/.test(cls)) return true
  return false
}

/** i tag scritti a mano */
export const TAG_A_MANO: ReadonlySet<string> = new Set(['button', 'input', 'select', 'textarea'])

export interface Occorrenza {
  /** il punto del file (offset nel testo) in cui sta la classe, o il `<` del tag */
  indice: number
  /** 'tag': un tag scritto a mano · 'className': una classe nell'espressione di un attributo className · 'cn': una classe dentro cn(…) */
  tipo: 'tag' | 'className' | 'cn'
  /** il nome del tag (per 'tag'), altrimenti la classe */
  classe: string
  /** conta nel tetto? I tag sempre; le classi solo se visive */
  conta: boolean
}

/** L'AST di un file TSX del renderer (chi lo ha già lo passa: non si legge due volte). */
export type Ast = unknown

type Nodo = { type: string; start: number; end: number } & Record<string, unknown>

const OPZIONI: ParserOptions = { sourceType: 'module', plugins: ['typescript', 'jsx'] }
const èNodo = (v: unknown): v is Nodo => typeof v === 'object' && v !== null && typeof (v as Nodo).type === 'string' && typeof (v as Nodo).start === 'number'
/** I nomi JSX nella grafia `Jsx*`: Babel 7 li scrive JSXAttribute…, Babel 8 JsxAttribute. */
const tipoDi = (n: Nodo): string => n.type.replace(/^JSX/, 'Jsx')
// i campi di un nodo che non sono figli: la posizione, i commenti, i token
const NON_FIGLI = new Set(['loc', 'range', 'extra', 'leadingComments', 'trailingComments', 'innerComments', 'comments', 'errors', 'tokens'])

/** Visita in profondità, i figli nell'ordine del sorgente. */
function scorri(radice: Nodo, fn: (n: Nodo) => void): void {
  fn(radice)
  for (const [campo, valore] of Object.entries(radice)) {
    if (NON_FIGLI.has(campo)) continue
    if (Array.isArray(valore)) {
      for (const v of valore) if (èNodo(v)) scorri(v, fn)
    } else if (èNodo(valore)) scorri(valore, fn)
  }
}

const dentro = (intervalli: Array<[number, number]>, indice: number): boolean => intervalli.some(([a, b]) => a <= indice && indice < b)

/**
 * Tutto ciò che il tetto può contare in un file, una voce per occorrenza, col
 * punto in cui sta: gli elementi JSX con un tag a mano, le classi scritte in
 * un attributo className (stringa o espressione) e dentro le chiamate cn(…).
 */
export const occorrenzeDi = (testo: string, ast?: Ast): Occorrenza[] => {
  const albero = (ast ?? parse(testo, OPZIONI)) as Nodo
  const out: Occorrenza[] = []
  const gettoni = (tipo: Occorrenza['tipo'], raw: string, base: number): void => {
    // stesse classi di classiVisive(): i pezzi senza spazi, fuori quelle di disposizione
    for (const pezzo of raw.matchAll(/\S+/g)) {
      const cls = pezzo[0]
      if (èDisposizione(cls)) continue
      out.push({ indice: base + (pezzo.index ?? 0), tipo, classe: cls, conta: èVisiva(cls) })
    }
  }
  // PRIMA PASSATA — i tag a mano e DOVE si cercano le classi: le chiamate cn(…), dovunque stiano, e l'espressione di un attributo className
  const cn: Array<[number, number]> = []
  const espressioni: Array<[number, number]> = []
  scorri(albero, (n) => {
    const callee = n.callee as Nodo | undefined
    if (n.type === 'CallExpression' && callee?.type === 'Identifier' && callee.name === 'cn') cn.push([n.start, n.end])
    else if (tipoDi(n) === 'JsxOpeningElement' || tipoDi(n) === 'JsxSelfClosingElement') {
      const nome = (n.name as Nodo).name
      if (typeof nome === 'string' && TAG_A_MANO.has(nome)) out.push({ indice: n.start, tipo: 'tag', classe: nome, conta: true })
    } else if (tipoDi(n) === 'JsxAttribute' && (n.name as Nodo).name === 'className') {
      const v = n.value as Nodo | null | undefined
      if (!v) return
      // className="…": le classi sono scritte lì
      if (v.type === 'StringLiteral') gettoni('className', ((v.extra as { raw?: string } | undefined)?.raw ?? testo.slice(v.start, v.end)).slice(1, -1), v.start + 1)
      // className={…}: le classi stanno nelle stringhe dell'espressione (seconda passata)
      else if (v.type === 'JSXExpressionContainer') espressioni.push([v.start, v.end])
    }
  })
  // SECONDA PASSATA — le classi nelle altre stringhe del sorgente (e nei pezzi fissi dei template), se stanno in uno di quei due posti
  scorri(albero, (n) => {
    if (n.type !== 'StringLiteral' && n.type !== 'TemplateLiteral') return
    const tipo = dentro(cn, n.start) ? 'cn' : dentro(espressioni, n.start) ? 'className' : null
    if (!tipo) return
    if (n.type === 'StringLiteral') {
      gettoni(tipo, ((n.extra as { raw?: string } | undefined)?.raw ?? testo.slice(n.start, n.end)).slice(1, -1), n.start + 1)
      return
    }
    let da = n.start
    for (const q of n.quasis as Array<{ value: { raw: string; cooked: string | null } }>) {
      const inizio = testo.indexOf(q.value.raw, da)
      gettoni(tipo, q.value.cooked ?? '', inizio)
      da = inizio + q.value.raw.length
    }
  })
  return out.sort((a, b) => a.indice - b.indice)
}

/** Le violazioni di un file: i tag scritti a mano e le classi visive nei className/cn(...). */
export const violazioniDi = (testo: string, ast?: Ast): number => occorrenzeDi(testo, ast).filter((o) => o.conta).length

/**
 * Il tetto ricalcolato sui file di oggi con le regole qui sopra — il contenuto
 * di tetto-ui.json. L'ordine è quello di `precedente` (il json com'è): chi c'è
 * resta al suo posto, anche a zero; chi non è più un file contato esce; un
 * file nuovo con violazioni entra in coda. Così ricalcolare non rimescola il diff.
 */
export const tettoRicalcolato = (precedente: Record<string, number> = {}): Record<string, number> => {
  const oggi = new Map(fileDelTetto().map((f) => [f.rel, violazioniDi(f.testo)] as const))
  const out: Record<string, number> = { __totale: 0 }
  const metti = (file: string): void => {
    const n = oggi.get(file) ?? 0
    out[file] = n
    out.__totale += n
  }
  for (const file of Object.keys(precedente)) if (file !== '__totale' && oggi.has(file)) metti(file)
  for (const [file, n] of oggi) if (!(file in out) && n > 0) metti(file)
  return out
}

/** Il testo di tetto-ui.json: due spazi, `__totale` per primo, il fine riga in coda. */
export const jsonDelTetto = (tetto: Record<string, number>): string => `${JSON.stringify(tetto, null, 2)}\n`
