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

// I tre modi in cui le classi entrano nel sorgente — e l'unico in cui entrano i tag.
// Le espressioni sono condivise: matchAll() le clona e non sposta il loro lastIndex.
/** i tag scritti a mano */
export const TAG_A_MANO = /<(?:button|input|select|textarea)\b/g
/** gli attributi className="…" e i template className={`…`} */
export const RE_CLASSNAME = /className=(?:"([^"]*)"|\{`([^`]*)`\})/g
/** le chiamate cn(…): fino alla prima parentesi chiusa */
export const RE_CN = /cn\(([^)]*)\)/g
/** le stringhe dentro cn(…), con apici singoli o doppi */
export const RE_PEZZO = /'([^']*)'|"([^"]*)"/g

export interface Occorrenza {
  /** il punto del file (offset nel testo) in cui sta la classe, o il `<` del tag */
  indice: number
  /** 'tag': un tag scritto a mano · 'className': un attributo o un template · 'cn': una stringa dentro cn(…) */
  tipo: 'tag' | 'className' | 'cn'
  /** il nome del tag (per 'tag'), altrimenti la classe */
  classe: string
  /** conta nel tetto? I tag sempre; le classi solo se visive */
  conta: boolean
}

const aggiungiClassi = (out: Occorrenza[], tipo: 'className' | 'cn', stringaClassi: string, base: number): void => {
  // stesse classi di classiVisive(): i pezzi senza spazi, fuori quelle di disposizione
  for (const pezzo of stringaClassi.matchAll(/\S+/g)) {
    const cls = pezzo[0]
    if (èDisposizione(cls)) continue
    out.push({ indice: base + (pezzo.index ?? 0), tipo, classe: cls, conta: èVisiva(cls) })
  }
}

/** Tutto ciò che il tetto può contare in un file, una voce per occorrenza, col punto in cui sta. */
export const occorrenzeDi = (testo: string): Occorrenza[] => {
  const out: Occorrenza[] = []
  // i TAG a mano (button, input, select, textarea)
  for (const m of testo.matchAll(TAG_A_MANO)) out.push({ indice: m.index ?? 0, tipo: 'tag', classe: m[0].slice(1), conta: true })
  // le classi negli attributi className="…" e template `…`
  for (const m of testo.matchAll(RE_CLASSNAME)) {
    const cls = m[1] ?? m[2] ?? ''
    aggiungiClassi(out, 'className', cls, (m.index ?? 0) + m[0].indexOf(cls))
  }
  // le classi dentro cn(…), stringa per stringa
  for (const m of testo.matchAll(RE_CN)) {
    for (const pezzo of m[1].matchAll(RE_PEZZO)) {
      const cls = pezzo[1] ?? pezzo[2] ?? ''
      aggiungiClassi(out, 'cn', cls, (m.index ?? 0) + m[0].indexOf(m[1]) + pezzo.index + 1)
    }
  }
  return out
}

/** Le violazioni di un file: i tag scritti a mano e le classi visive nei className/cn(...). */
export const violazioniDi = (testo: string): number => occorrenzeDi(testo).filter((o) => o.conta).length
