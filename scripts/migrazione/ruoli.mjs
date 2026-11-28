#!/usr/bin/env node
// Fase migrazione-catalogo (M4a): IL RUOLO di ogni voce. Solo lettura: non
// cambia nessun sorgente.
//
// Le voci sono quelle di docs/migrazione/mappa.json col tag <button> scritto
// a mano, più gli elementi nativi con classi di superficie (bg-, rounded,
// shadow, border, ring). Il ruolo viene da un elenco CHIUSO (RUOLI) e si
// decide leggendo il codice — lo stesso parser di mappa.mjs — non le classi
// da sole: tag, attributi aria/role, figli (icona sola? testo? mascotte,
// logo, immagine?), stato acceso nel className, componente e file in cui sta.
// Dove i segnali non lasciano dubbi la voce è certa (certezza «alta»); le
// altre sono INCERTE e si leggono dalle schede (certezza «letta»): --scrivi
// rifiuta finché ne resta una senza lettura.
//
//   node scripts/migrazione/ruoli.mjs                     la prova: ricalcola e confronta con ruoli.json, non scrive
//   node scripts/migrazione/ruoli.mjs --scrivi            scrive docs/migrazione/ruoli.json (le voci già «lette» restano)
//   node scripts/migrazione/ruoli.mjs --scrivi --lette F  e prima assorbe F: una riga per lettura «file:riga | ruolo | motivo»
//   node scripts/migrazione/ruoli.mjs --schede F          scrive in F le schede da leggere: le incerte, poi 1 su 5 delle certe
//
// LA REGOLA DEI CERCHI (Fabio, 28/11): un pulsante tondo a misura fissa non
// contiene mai testo. Si elencano i tondi scritti a mano (rounded-full + size-*)
// e i <Button icon> di tutto il renderer, e si dice quali hanno testo dentro.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { èFunzione, leggi, nomeTag, scorri, senzaParentesi, tipoDi } from './ast.mjs'
import { jsonDellaMappa, pesoTetto } from './mappa.mjs'

export const RADICE = join(import.meta.dirname, '..', '..')
export const MAPPA_JSON = 'docs/migrazione/mappa.json'
export const DOC_JSON = 'docs/migrazione/ruoli.json'
const PREFISSO_RENDERER = 'src/renderer/src/'
/** Una classe di superficie: fondo, raggio, ombra, bordo, anello. */
export const SUPERFICIE = /^(bg-|rounded|shadow-|border|ring)/

/** L'ELENCO CHIUSO: i ruoli dei pulsanti, quelli dei riquadri, e «a-mano» coi suoi motivi. */
export const RUOLI = {
  pulsanti: ['azione-principale', 'azione-secondaria', 'azione-discreta', 'link', 'icona', 'scelta', 'riga', 'tessera', 'area'],
  riquadri: ['sospesa', 'card', 'incasso', 'codice', 'etichetta', 'avviso', 'indicatore', 'interruttore', 'separatore'],
  'a-mano': ['documento', 'fondale', 'bolla', 'colore-bot', 'guida', 'altro']
}
export const MOTIVI_A_MANO = RUOLI['a-mano']
const TUTTI_I_RUOLI = new Set([...RUOLI.pulsanti, ...RUOLI.riquadri, 'a-mano'])

const èNativo = (tag) => /^[a-z][a-z0-9]*$/.test(tag)
const chiaveDi = (v) => `${v.file}:${v.riga}`
/** `azione-principale`, oppure `a-mano/colore-bot`. */
export const ruoloPieno = (v) => (v.ruolo === 'a-mano' ? `a-mano/${v['a-mano']}` : v.ruolo)
export const compattezza = (s, n) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t }

/** LE VOCI: i <button> scritti a mano, più gli elementi nativi con classi di superficie. */
export const vociDi = (mappa) => mappa.voci.filter((v) => v.tipo === 'elemento'
  && ((v.tagAMano && v.tag === 'button') || (èNativo(v.tag) && [...v.visive, ...v.disposizione, ...v.altre].some((c) => SUPERFICIE.test(c)))))

// ---------------------------------------------------------------- il letto del codice

const MACRO = /^(t|msg|plural|select)$/ // le macro di Lingui: testo
const IMMAGINE = /Mascot|Mascotte|Avatar|Logo|Portrait|Face|Emblem|Stemma|Thumb|Preview|Illustration|Screenshot|Emoji|ProviderMark|RowLogo|AppLogo/i
const MARKDOWN = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'table', 'thead', 'tbody', 'th', 'td', 'blockquote'])
const CAMPO = new Set(['input', 'textarea', 'select'])
const BLOCCO = new Set(['div', 'section', 'article', 'aside', 'header', 'footer', 'nav', 'ul', 'ol', 'li', 'form', 'main', 'figure'])
const RUOLI_SOSPESA = new Set(['menu', 'dialog', 'alertdialog', 'listbox', 'tooltip'])
/** Lo stato ACCESO, com'è scritto nel className: fondo o testo in tinta, sottolineatura, grassetto. */
const STATO = /^(bg|text|border)-(primary|accent|foreground|sidebar-accent|sidebar-primary)( |$)|^underline$|^font-(medium|semibold|bold)$/
const TONO = /destructive|warning|success|error|amber|emerald|^text-red|^text-green|^bg-red|^bg-green|chart-/

/** La componente in cui sta un nodo: la funzione più interna che lo contiene, col suo nome. */
function componenteDi(antenati) {
  for (let i = antenati.length - 1; i >= 0; i--) {
    const a = antenati[i]
    if (a.type === 'FunctionDeclaration' && a.id) return a.id.name
    if (èFunzione(a)) { const p = antenati[i - 1]; if (p?.type === 'VariableDeclarator' && p.id.type === 'Identifier') return p.id.name }
  }
  return '(modulo)'
}

/**
 * Un file letto: le icone che importa da lucide-react e, per OGNI elemento
 * JSX, il nodo di apertura, i figli, la riga e la componente in cui sta.
 */
export function contestoDi(testo) {
  const ast = leggi(testo)
  const daLucide = new Set()
  for (const n of ast.program.body) {
    if (n.type !== 'ImportDeclaration' || !/lucide-react$/.test(n.source.value)) continue
    for (const s of n.specifiers) daLucide.add(s.imported?.name ?? '*')
  }
  const elementi = []
  scorri(ast, (n, antenati) => {
    if (tipoDi(n) === 'JsxElement') elementi.push({ nodo: n.openingElement, figli: n.children, antenati })
    else if (tipoDi(n) === 'JsxSelfClosingElement') elementi.push({ nodo: n, figli: [], antenati })
  })
  for (const e of elementi) { e.riga = e.nodo.loc.start.line; e.tag = nomeTag(e.nodo.name, testo); e.componente = componenteDi(e.antenati) }
  return { testo, elementi, daLucide }
}

/** Di un elemento dentro un'espressione (`{aperto ? <Su/> : <Giù/>}`) che cosa mostra. */
function descriviEspressione(e, ctx, acc) {
  if (!e) return
  if (e.type === 'StringLiteral') { if (e.value.trim()) acc.tipi.push('testo'); return }
  if (e.type === 'TemplateLiteral') { acc.tipi.push(e.expressions.length ? 'espr' : 'testo'); return }
  if (e.type === 'TaggedTemplateExpression') { acc.tipi.push('testo'); return } // t`…`
  if (tipoDi(e) === 'JsxElement' || tipoDi(e) === 'JsxFragment') return descrivi(e, ctx, acc)
  if (e.type === 'ConditionalExpression') { descriviEspressione(e.consequent, ctx, acc); descriviEspressione(e.alternate, ctx, acc); return }
  if (e.type === 'LogicalExpression') return descriviEspressione(e.right, ctx, acc)
  if (e.type === 'CallExpression' && e.callee.type === 'Identifier' && MACRO.test(e.callee.name)) { acc.tipi.push('testo'); return }
  acc.tipi.push(`espr:${compattezza(ctx.testo.slice(e.start, e.end), 24)}`)
}

/** Che cosa mostra un elemento col suo tag; null se è un contenitore nativo (contano i figli). */
function mostraTag(tag, ctx) {
  if (tag === 'svg') return 'icona:svg'
  if (tag === 'img' || tag === 'video') return 'immagine:img'
  if (ctx.daLucide.has(tag)) return `icona:${tag}`
  if (/^(Trans|T|Msg)$/.test(tag)) return 'testo' // la macro di Lingui: testo
  if (IMMAGINE.test(tag)) return `immagine:${tag}`
  return èNativo(tag) ? null : `comp:${tag}`
}

/** Che cosa mostra un figlio: icona, testo (col primo pezzo), immagine, una componente, un'espressione. */
function descrivi(n, ctx, acc) {
  const T = tipoDi(n)
  if (T === 'JsxText') {
    const t = ctx.testo.slice(n.start, n.end).trim()
    if (!t) return
    acc.tipi.push('testo')
    if (acc.testi.length < 2) acc.testi.push(t.slice(0, 30))
    return
  }
  if (T === 'JsxExpressionContainer') return descriviEspressione(senzaParentesi(n.expression), ctx, acc)
  if (T === 'JsxSelfClosingElement') { const m = mostraTag(nomeTag(n.name, ctx.testo), ctx); if (m) acc.tipi.push(m); return }
  if (T === 'JsxElement') {
    const m = mostraTag(nomeTag(n.openingElement.name, ctx.testo), ctx)
    // un testo di componente (Trans, Text, Title…): contano i figli; le altre componenti restano nomi
    if (m && !/^(testo|comp:(Text|Title|Label|Strong|Em))$/.test(m)) return acc.tipi.push(m)
    for (const f of n.children) descrivi(f, ctx, acc)
    if (m === 'testo' && !n.children.length) acc.tipi.push('testo')
    return
  }
  if (T === 'JsxFragment') for (const f of n.children) descrivi(f, ctx, acc)
}

/** Che cosa mostrano dei figli: i tipi (senza doppioni) e i primi pezzi di testo. */
export const tipiDi = (figli, ctx) => {
  const acc = { tipi: [], testi: [] }
  for (const f of figli) descrivi(f, ctx, acc)
  acc.tipi = [...new Set(acc.tipi)]
  return acc
}

/**
 * Le classi del className divise in FISSE (una stringa, un template, le
 * stringhe fisse di cn()) e di STATO (quelle dentro una condizione:
 * `attiva && 'bg-primary'`). Un className passato come variabile si dice opaco.
 */
function classiDelClassName(attr, testo) {
  const fisse = new Set(), stato = new Set()
  let opaco = false
  const metti = (n, dove) => {
    if (n.type === 'StringLiteral') for (const c of n.extra.raw.slice(1, -1).split(/\s+/)) if (c) dove.add(c)
    else for (const q of n.quasis) for (const c of q.value.raw.split(/\s+/)) if (c) dove.add(c)
  }
  const visita = (n, cond) => {
    n = senzaParentesi(n)
    if (!n) return
    if (n.type === 'StringLiteral' || n.type === 'TemplateLiteral') return metti(n, cond ? stato : fisse)
    if (n.type === 'CallExpression' && n.callee.type === 'Identifier' && n.callee.name === 'cn') { for (const a of n.arguments) visita(a.type === 'SpreadElement' ? a.argument : a, cond); return }
    if (n.type === 'ConditionalExpression') { visita(n.consequent, true); visita(n.alternate, true); return }
    if (n.type === 'LogicalExpression') return visita(n.right, true)
    if (n.type !== 'NumericLiteral') opaco = true // una variabile, props.className, una funzione: le classi non si leggono qui
  }
  const v = attr?.value
  if (v?.type === 'StringLiteral') metti(v, fisse)
  else if (v?.expression) visita(v.expression, false)
  return { fisse, stato, opaco }
}

/**
 * I SEGNALI di una voce: tag, attributi, figli, classi fisse e di stato,
 * forma (tondo, a misura fissa, posizionato, filetto, pallino…). È ciò che
 * `ruoloDi` legge: mai le classi da sole.
 */
export function segnaliDi(ctx, v) {
  const candidati = ctx.elementi.filter((e) => e.riga === v.riga && e.tag === v.tag)
  if (!candidati.length) throw new Error(`${v.file}:${v.riga}: nessun <${v.tag}> che inizia a questa riga (mappa.json non è quello di HEAD)`)
  const tutte = new Set([...v.visive, ...v.disposizione, ...v.altre])
  // alla stessa riga più elementi con lo stesso tag: quello con le classi della voce
  let el = candidati[0], comune = -1, cls = null
  for (const c of candidati) {
    const k = classiDelClassName(c.nodo.attributes.find((a) => tipoDi(a) === 'JsxAttribute' && a.name.name === 'className'), ctx.testo)
    const n = [...k.fisse, ...k.stato].filter((x) => tutte.has(x)).length
    if (n > comune) { comune = n; el = c; cls = k }
  }
  const attributi = new Map()
  let spread = false
  for (const a of el.nodo.attributes) {
    if (tipoDi(a) !== 'JsxAttribute') { spread = true; continue }
    if (a.name.name === 'className' || a.name.name === 'key') continue
    attributi.set(a.name.name, a.value == null ? true : a.value.type === 'StringLiteral' ? a.value.value : `{${compattezza(ctx.testo.slice(a.value.start + 1, a.value.end - 1), 60)}}`)
  }
  const { tipi, testi } = tipiDi(el.figli, ctx)
  const className = el.nodo.attributes.find((a) => tipoDi(a) === 'JsxAttribute' && a.name.name === 'className')
  const lista = [...tutte]
  const h = lista.find((c) => /^h-\d+(\.\d+)?$/.test(c))?.slice(2)
  const w = lista.find((c) => /^w-\d+(\.\d+)?$/.test(c))?.slice(2)
  const piccolo = lista.find((c) => /^(size|h)-(0\.5|1|1\.5|2|2\.5|3)$/.test(c))
  const solo = (...ammessi) => tipi.length > 0 && tipi.every((t) => ammessi.some((a) => (a instanceof RegExp ? a.test(t) : t === a)))
  return {
    file: v.file, riga: v.riga, tag: v.tag, componente: el.componente, attributi, spread,
    role: attributi.get('role'), ariaLabel: attributi.get('aria-label'), title: attributi.get('title'),
    ariaPressed: attributi.has('aria-pressed'), ariaChecked: attributi.has('aria-checked'), ariaExpanded: attributi.has('aria-expanded'),
    tipo: attributi.get('type'), stile: attributi.get('style'),
    tipi, testi,
    testo: tipi.includes('testo'), espr: tipi.some((t) => t.startsWith('espr')),
    icona: tipi.find((t) => t.startsWith('icona:'))?.slice(6) ?? null,
    immagine: tipi.some((t) => t.startsWith('immagine:')),
    comp: tipi.filter((t) => t.startsWith('comp:')).map((t) => t.slice(5)),
    // solo icona: nessun testo, nessuna espressione, nessun componente; solo testo: testo o espressioni, nient'altro
    soloIcona: solo(/^icona:/), soloTesto: solo('testo', /^espr/),
    nFigli: el.figli.filter((f) => !(tipoDi(f) === 'JsxText' && !ctx.testo.slice(f.start, f.end).trim())).length,
    fisse: cls.fisse, stato: cls.stato, tutte,
    className: className?.value ? (className.value.type === 'StringLiteral' ? className.value.extra.raw.slice(1, -1) : ctx.testo.slice(className.value.start + 1, className.value.end - 1)) : '',
    tondo: tutte.has('rounded-full'),
    misuraFissa: lista.some((c) => /^size-/.test(c)) || !!(h && h === w),
    pallino: tipi.length === 0 && tutte.has('rounded-full') && !!(piccolo && Number(piccolo.split('-')[1]) <= 3),
    animata: lista.some((c) => /^animate-(spin|pulse|ping|bounce)/.test(c)),
    testata: (v.tag === 'header' || v.tag === 'footer') && [...cls.fisse].some((c) => /^border-[tb]$/.test(c)),
    filetto: tipi.length === 0 && lista.some((c) => /^h-(px|0\.5|\[1px\]|\[0\.5px\])$/.test(c)) && lista.some((c) => /^(bg-|border-[tb]$)/.test(c))
  }
}

/**
 * IL RUOLO di una voce dai suoi segnali. `{ ruolo, mano, certa, motivo }`:
 * certa è true solo dove i segnali non lasciano dubbi; altrimenti il ruolo è
 * una PROPOSTA da leggere (certa false, anche null).
 */
export function ruoloDi(s) {
  const r = (ruolo, certa, motivo, mano) => ({ ruolo, certa, motivo, ...(mano ? { mano } : {}) })
  const ha = (re) => [...s.tutte].some((c) => re.test(c))
  const lista = [...s.tutte].join(' ')
  const bg = [...s.fisse, ...s.stato].find((c) => /^bg-/.test(c)) ?? null
  const acceso = [...s.stato].filter((c) => STATO.test(c))
  const clic = [...s.attributi.keys()].some((k) => /^on(Click|PointerDown|MouseDown|DoubleClick)$/.test(k))
  const cliccabile = s.tag === 'button' || s.tag === 'a' || s.role === 'button' || clic
  const selezionabile = [...s.stato].some((c) => /^ring-/.test(c)) // l'anello di selezione è nello stato: non è un riquadro qualunque
  const interattiva = selezionabile || /hover:/.test(s.className) || [...s.stato].some((c) => /^bg-/.test(c)) // …come una riga che si evidenzia al passaggio o quando è attiva
  const posizionata = s.fisse.has('absolute') || s.fisse.has('fixed')
  const nome = s.file.split('/').pop()
  const collo = s.ariaLabel ? `«${s.ariaLabel}»` : s.title ? `«${s.title}»` : 'senza nome accessibile'

  // ---- ciò che il tag o il ruolo dicono da soli
  if (s.tag === 'hr') return r('separatore', true, 'un <hr>: il filetto')
  if (s.tag === 'code' || s.tag === 'pre') return r('codice', true, `il <${s.tag}> del codice ${s.tag === 'code' ? 'in linea' : 'a blocco'}`)
  if (s.tag === 'span' && !cliccabile && s.soloTesto && ha(/^font-mono$/) && ha(/^bg-/)) return r('codice', true, 'uno span a spaziatura fissa col fondo: codice in linea')
  if (MARKDOWN.has(s.tag)) return r('a-mano', true, `il <${s.tag}> del markdown reso a mano`, 'documento')
  if (s.role === 'switch' || (s.ariaChecked && !/menuitem|option|checkbox|radio|tab/.test(s.role ?? ''))) return r('interruttore', true, s.role === 'switch' ? 'role="switch": un interruttore' : 'aria-checked fuori da un ruolo di scelta: un interruttore')
  if (s.tag === 'input' && s.tipo === 'checkbox' && s.tondo) return r('interruttore', true, 'una casella a pillola disegnata a mano: interruttore')
  if (s.tag === 'input' && s.tipo === 'radio') return r('scelta', true, 'una casella di scelta (radio) disegnata a mano')
  // ---- i pulsanti: prima i soli-icona, poi i ruoli espliciti, poi aria-*
  if (cliccabile && s.soloIcona) return r('icona', !!(s.ariaLabel || s.title), `solo l'icona ${s.icona}${s.ariaPressed ? ', accesa e spenta (aria-pressed)' : ''}, ${collo}`)
  if (s.role === 'menuitem' || s.role === 'option') return r('riga', true, `role="${s.role}": una riga di ${s.role === 'menuitem' ? 'menu' : 'elenco'}`)
  if (s.ariaPressed || s.ariaChecked || /radio|checkbox/.test(s.role ?? '')) {
    // la stessa aria-pressed vale per una pillola e per una card grande selezionabile: le dice il raggio
    if (!s.tondo && !/radio|checkbox/.test(s.role ?? '') && (s.tutte.has('rounded-surface') || s.immagine || s.comp.length)) return r('tessera', false, 'selezionabile (aria-pressed) a card, con titolo e descrizione')
    return r('scelta', true, `${s.ariaPressed ? 'aria-pressed' : 'aria-checked'}: una scelta che si preme`)
  }
  if (s.ariaExpanded) return r('riga', true, 'espande o chiude una sezione (aria-expanded)')
  if (s.tag === 'a' && !s.soloIcona) return r('link', true, `un <a> con ${s.testo ? 'testo' : 'contenuto'}`)
  if (cliccabile && s.soloTesto && s.tondo && s.misuraFissa) return r('icona', false, 'tondo a misura fissa ma con testo: da leggere')
  // ---- a mano
  if (posizionata && s.tutte.has('inset-0') && bg && !s.testo && s.nFigli === 0) return r('a-mano', true, 'un velo a tutta finestra, senza contenuto', 'fondale')
  if (s.stile && /(background|border(?!Width|Radius|Style)|color|hsl|oklch)/i.test(String(s.stile))) return r('a-mano', /^Bot/.test(nome) && ha(/^bg-|^border/), `lo style porta un colore della mascotte (${compattezza(String(s.stile), 40)})`, 'colore-bot')
  // ---- i riquadri
  if (RUOLI_SOSPESA.has(s.role) && !cliccabile) return r('sospesa', true, `role="${s.role}": ${s.role === 'menu' ? 'un menu' : s.role === 'tooltip' ? 'un suggerimento' : 'una finestra'}`)
  if (posizionata && ha(/^shadow-/) && bg && !s.soloTesto && BLOCCO.has(s.tag) && !cliccabile) return r('sospesa', true, 'sospeso: posizionato, con ombra e fondo')
  if (cliccabile && s.immagine && (s.testo || s.comp.length)) return r('tessera', false, 'cliccabile, con immagine e testo')
  if (cliccabile && (s.immagine || s.comp.length)) return r('area', false, 'cliccabile, avvolge un\'immagine o una componente')
  if (s.animata) return r('indicatore', true, 'gira o pulsa senza testo: segnaposto di caricamento')
  if (s.pallino) return r('indicatore', true, 'un pallino pieno, senza contenuto: stato')
  if (s.testata) return r('separatore', true, `${s.tag === 'header' ? 'la testata' : 'il piede'} con la linea`)
  if (s.filetto) return r('separatore', true, 'un filetto: alto un pixel, senza contenuto')
  if (s.tag === 'span' && s.soloTesto && s.tondo && !cliccabile && !TONO.test(lista)) return r('etichetta', true, 'una pillola neutra col solo testo, non cliccabile')
  if (!posizionata && !cliccabile && !interattiva && s.nFigli > 0 && BLOCCO.has(s.tag) && !s.icona && /^bg-(muted|secondary|accent|black|white|sidebar-accent)/.test(bg ?? '')) return r('incasso', true, `riquadro grigio (${bg}) nel flusso della pagina, non cliccabile`)
  if (!posizionata && !cliccabile && !interattiva && s.nFigli > 0 && BLOCCO.has(s.tag) && /^bg-(card|popover|background)$/.test(bg ?? '') && ha(/^rounded/) && !/chat|guide|bot/i.test(s.file) && !TONO.test(lista)) return r('card', true, `card (${bg}) nel flusso della pagina, non cliccabile`)
  if (!posizionata && !cliccabile && s.nFigli === 0 && bg === 'bg-primary' && ha(/^rounded/) && !s.misuraFissa) return r('indicatore', true, 'una barra piena, senza contenuto: avanzamento')
  // ---- le proposte: il ruolo probabile, da leggere
  if (/^bg-black/.test(bg ?? '')) return r('a-mano', false, 'fondo nero: lo schermo del bot o un velo', 'fondale')
  if (cliccabile && s.soloTesto && s.fisse.has('bg-primary')) return r('azione-principale', false, 'pulsante pieno con testo')
  if (cliccabile && s.soloTesto && ha(/^underline$|^text-(primary|link)/) && !ha(/^border$|^shadow-/)) return r('link', false, 'testo che sembra un link')
  if (cliccabile && s.soloTesto && (ha(/^border$|^shadow-|^bg-(?!transparent)/) || acceso.length)) return r('azione-secondaria', false, 'pulsante con testo e un bordo o un fondo')
  if (cliccabile && s.soloTesto) return r('azione-discreta', false, 'pulsante col solo testo')
  if (s.tag === 'img') return r('area', false, 'una <img>')
  if (CAMPO.has(s.tag)) return r(/chat/i.test(nome) ? 'sospesa' : 'incasso', false, 'un campo')
  if (/^guide/i.test(nome)) return r('a-mano', false, 'nella guida', 'guida')
  if (/chat|message/i.test(nome) && !posizionata && !cliccabile) return r('a-mano', false, 'nel flusso della chat', 'bolla')
  if (TONO.test(lista)) return r('avviso', false, 'colori di stato')
  if (cliccabile && s.testo) return r('riga', false, 'cliccabile, con testo e altro')
  if (posizionata) return r('sospesa', false, 'posizionato')
  if (/^bg-card/.test(bg ?? '')) return r('card', false, 'fondo card')
  if (/^bg-(muted|secondary|accent|black|white)/.test(bg ?? '')) return r('incasso', false, 'fondo grigio')
  if (s.nFigli === 0) return r('indicatore', false, 'senza contenuto')
  return r(null, false, 'nessun segnale')
}

// ---------------------------------------------------------------- i cerchi, l'analisi, le schede

/** I file .tsx del renderer (senza le prove). */
function tsxSotto(cartella, rel = '') {
  const out = []
  for (const nome of readdirSync(cartella).sort()) {
    const percorso = join(cartella, nome)
    if (statSync(percorso).isDirectory()) { if (nome !== '__tests__') out.push(...tsxSotto(percorso, `${rel}${nome}/`)) }
    else if (nome.endsWith('.tsx')) out.push(`${rel}${nome}`)
  }
  return out
}

/**
 * LA REGOLA DEI CERCHI: i pulsanti tondi a misura fissa (gli <button> a mano
 * con rounded-full + size-*, e i <Button icon> di tutto il renderer) e quelli
 * che hanno TESTO dentro. `conTesto` deve restare vuoto; `conEspressione` sono
 * quelli con un'espressione al posto dei figli (`{label}`): da guardare, non è testo sicuro.
 */
export function cerchiDi(analisi, radice = RADICE) {
  const cerchi = { tondi: [], buttonIcon: [], conTesto: [], conEspressione: [] }
  const giudica = (chiave, s) => { if (s.testo) cerchi.conTesto.push(chiave); else if (s.soloTesto) cerchi.conEspressione.push(chiave) }
  for (const { v, s } of analisi) if (v.tag === 'button' && s.tondo && s.misuraFissa) { cerchi.tondi.push(chiaveDi(v)); giudica(chiaveDi(v), s) }
  // i <Button icon> di tutto il renderer (senza le prove): i file fuori dal tetto non stanno nelle voci
  for (const rel of radice ? tsxSotto(join(radice, PREFISSO_RENDERER)) : []) aggiungiButtonIcon(readFileSync(join(radice, PREFISSO_RENDERER, rel), 'utf8'), rel, cerchi)
  return cerchi
}

/** I <Button icon> di UN file, e quelli che hanno testo (o una espressione) dentro. */
export function aggiungiButtonIcon(testo, rel, cerchi) {
  const ctx = contestoDi(testo)
  for (const el of ctx.elementi) {
    if (el.tag !== 'Button' || !el.nodo.attributes.some((a) => tipoDi(a) === 'JsxAttribute' && a.name.name === 'icon')) continue
    const chiave = `${rel}:${el.riga}`
    cerchi.buttonIcon.push(chiave)
    const { tipi } = tipiDi(el.figli, ctx)
    if (tipi.includes('testo')) cerchi.conTesto.push(chiave)
    else if (tipi.some((t) => t.startsWith('espr'))) cerchi.conEspressione.push(chiave)
  }
  return cerchi
}

/** Le letture assorbite da ruoli.json: chiave «file:riga» → { ruolo, mano, motivo }. */
export const letteDa = (dati) => new Map((dati?.voci ?? []).filter((v) => v.certezza === 'letta').map((v) => [chiaveDi(v), { ruolo: v.ruolo, mano: v['a-mano'], motivo: v.motivo }]))

/** Una lettura è valida solo se dice un ruolo dell'elenco chiuso (e, per a-mano, uno dei motivi). */
export function controllaLettura(dove, letta) {
  if (!TUTTI_I_RUOLI.has(letta.ruolo)) return `${dove}: «${letta.ruolo}» non è un ruolo dell'elenco`
  if (letta.ruolo === 'a-mano' ? !MOTIVI_A_MANO.includes(letta.mano) : letta.mano != null) return `${dove}: «a-mano» vuole uno dei motivi ${MOTIVI_A_MANO.join(', ')}, e solo lui`
  if (!letta.motivo?.trim()) return `${dove}: manca il motivo`
  return null
}

/**
 * L'ANALISI intera: per ogni voce i segnali e il ruolo. Le letture (chiave
 * «file:riga») vincono sulla passata automatica e prendono certezza «letta».
 */
export function ruoliIntera({ lette = new Map(), radice = RADICE } = {}) {
  const mappa = JSON.parse(readFileSync(join(radice, MAPPA_JSON), 'utf8'))
  const voci = vociDi(mappa)
  const contesti = new Map()
  const analisi = voci.map((v) => {
    const rel = `${PREFISSO_RENDERER}${v.file}`
    if (!contesti.has(rel)) contesti.set(rel, contestoDi(readFileSync(join(radice, rel), 'utf8')))
    return { v, s: segnaliDi(contesti.get(rel), v) }
  })
  for (const [dove, letta] of lette) {
    const a = analisi.find((x) => chiaveDi(x.v) === dove)
    if (!a) throw new Error(`lettura di «${dove}», che non è una voce`)
    const errore = controllaLettura(dove, letta)
    if (errore) throw new Error(errore)
  }
  const righe = analisi.map(({ v, s }) => {
    const esito = ruoloDi(s)
    const letta = lette.get(chiaveDi(v))
    return {
      file: v.file, riga: v.riga, tag: v.tag,
      ruolo: letta?.ruolo ?? esito.ruolo,
      ...(letta ? (letta.mano ? { 'a-mano': letta.mano } : {}) : esito.mano ? { 'a-mano': esito.mano } : {}),
      motivo: letta?.motivo ?? esito.motivo,
      // certa e non letta: «alta»; letta: «letta»; altrimenti manca (null) e --scrivi rifiuta
      certezza: letta ? 'letta' : esito.certa ? 'alta' : null,
      punti: pesoTetto(v)
    }
  })
  const perRuolo = {}
  for (const x of righe) if (x.ruolo) { const k = ruoloPieno(x); perRuolo[k] ??= { voci: 0, punti: 0 }; perRuolo[k].voci++; perRuolo[k].punti += x.punti }
  const daLeggere = righe.filter((x) => x.certezza === null).length
  const cifre = {
    voci: righe.length,
    buttonAMano: voci.filter((v) => v.tagAMano && v.tag === 'button').length,
    nativiConSuperficie: voci.filter((v) => èNativo(v.tag) && [...v.visive, ...v.disposizione, ...v.altre].some((c) => SUPERFICIE.test(c))).length,
    inComune: voci.filter((v) => v.tagAMano && v.tag === 'button' && èNativo(v.tag) && [...v.visive, ...v.disposizione, ...v.altre].some((c) => SUPERFICIE.test(c))).length,
    punti: righe.reduce((s, x) => s + x.punti, 0),
    file: new Set(righe.map((x) => x.file)).size,
    certezza: { alta: righe.filter((x) => x.certezza === 'alta').length, letta: righe.filter((x) => x.certezza === 'letta').length, daLeggere, letteTraLeCerte: analisi.filter((x) => lette.has(chiaveDi(x.v)) && ruoloDi(x.s).certa).length },
    perRuolo: Object.fromEntries(Object.entries(perRuolo).sort((a, b) => b[1].voci - a[1].voci || (a[0] < b[0] ? -1 : 1)))
  }
  const cerchi = cerchiDi(analisi, radice)
  return { analisi, righe, cifre, cerchi }
}

/** Ciò che nel className non decide il ruolo: disposizione, spaziature, taglie del testo, varianti. */
const RUMORE = /^(hover:|focus|active:|disabled:|data-|group-|aria-|motion-|sm:|md:|lg:|xl:|2xl:|transition|duration-|ease-|cursor-|select-|whitespace-|truncate|shrink|grow|min-w-|flex$|flex-(col|row|wrap)|inline-flex|items-|justify-|self-|gap-|space-[xy]-|overflow-|(m|p)(t|b|l|r|x|y|s)?-(\d|px|auto|\[)|col-|row-|order-|z-\d|top-|left-|right-|bottom-|(max|min)-[wh]-|leading-|tracking-|text-(left|center|right|xs|sm|base|lg|xl|caption|small|body|title|balance|pretty|ellipsis|nowrap)$|grid|table$|contents|static|relative$|cn\(|,$|^\)$)/
/** Il className come si legge per il ruolo: via il rumore, poi accorciato. */
export const essenza = (className, n = 120) => compattezza(className.split(/\s+/).filter((c) => c && !RUMORE.test(c)).join(' ').replace(/\s+\)/g, ')'), n)

/** Una scheda da leggere: tutto quello che serve per dare il ruolo, in una riga. */
export function schedaDi(v, s, esito) {
  // gli attributi che non dicono il ruolo non si stampano
  const attributi = [...s.attributi.entries()].filter(([k]) => !/^(data-testid|id|name|value|onChange|onMouseEnter|onMouseLeave|onBlur|onFocus|autoComplete|autoFocus|tabIndex|spellCheck|inputMode|maxLength|minLength|aria-(describedby|labelledby|controls|hidden|invalid)|dir|lang|draggable|form|step|min|max|accept|multiple|readOnly|required|cols|rows)$/.test(k)).map(([k, x]) => (x === true ? k : `${k}=${String(x).startsWith('{') ? x : JSON.stringify(x).slice(0, 46)}`)).join(' ')
  const figli = s.tipi.join(' ') + (s.testi.length ? ` «${s.testi.join(' / ').slice(0, 44)}»` : '')
  return `${chiaveDi(v)} <${s.tag}> ${attributi}${s.spread ? ' {…props}' : ''} » ${figli || '(vuoto)'} | ${essenza(s.className)} | ${s.componente} | → ${esito.ruolo ?? '?'}${esito.mano ? `/${esito.mano}` : ''}`
}

export const riepilogo = ({ cifre: c, cerchi }) => [
  `voci ${c.voci} = ${c.buttonAMano} <button> a mano + ${c.nativiConSuperficie} nativi con superficie − ${c.inComune} in comune; punti ${c.punti}; file ${c.file}`,
  `certezza: alta ${c.certezza.alta} · letta ${c.certezza.letta}${c.certezza.daLeggere ? ` · DA LEGGERE ${c.certezza.daLeggere}` : ''}`,
  `per ruolo: ${Object.entries(c.perRuolo).map(([r, x]) => `${r} ${x.voci}/${x.punti}`).join(' · ')}`,
  `cerchi: ${cerchi.tondi.length} tondi a misura fissa scritti a mano + ${cerchi.buttonIcon.length} <Button icon> · con testo ${cerchi.conTesto.length} · con un'espressione ${cerchi.conEspressione.length}`
]

function main() {
  const argv = process.argv.slice(2)
  const arg = (flag) => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : undefined)
  const percorso = join(RADICE, DOC_JSON)
  const scrivi = argv.includes('--scrivi')
  const fileSchede = arg('--schede')
  const fileLette = arg('--lette')
  if (!fileSchede && !fileLette && argv.some((a) => a.startsWith('--')) && !scrivi) { console.error('opzione sconosciuta'); process.exit(2) }

  // le letture: quelle già in ruoli.json, più quelle del file
  const lette = existsSync(percorso) ? letteDa(JSON.parse(readFileSync(percorso, 'utf8'))) : new Map()
  if (fileLette) {
    const chiavi = vociDi(JSON.parse(readFileSync(join(RADICE, MAPPA_JSON), 'utf8'))).map(chiaveDi)
    const righe = fileLette.split(',').flatMap((f) => readFileSync(f.trim(), 'utf8').split('\n'))
    for (const riga of righe) {
      if (!riga.trim() || riga.startsWith('#')) continue
      const [dove, ruolo, ...resto] = riga.split('|').map((x) => x.trim())
      const pieno = chiavi.find((k) => k === dove || k.endsWith(`/${dove}`))
      if (!pieno) { console.error(`--lette: «${dove}» non è una voce`); process.exit(1) }
      const [nome, mano] = ruolo.split('/')
      lette.set(pieno, { ruolo: nome, mano, motivo: resto.join(' | ') })
    }
  }

  const dati = ruoliIntera({ lette })
  if (fileSchede) {
    const ordina = (a, b) => a.v.file.localeCompare(b.v.file) || a.v.riga - b.v.riga
    const conEsito = dati.analisi.map((x) => ({ ...x, esito: ruoloDi(x.s) })).sort(ordina)
    // il campione di controllo è 1 su 5 delle certe, SEMPRE lo stesso: quelle già lette non si ristampano
    const incerte = conEsito.filter((x) => !x.esito.certa && !lette.has(chiaveDi(x.v)))
    const certe = conEsito.filter((x) => x.esito.certa)
    const controllo = certe.filter((_, i) => i % 5 === 0).filter((x) => !lette.has(chiaveDi(x.v)))
    const righe = [
      `# schede di ${dati.cifre.voci} voci: ${incerte.length} da leggere (incerte), poi 1 su 5 delle ${certe.length} certe`,
      '# rispondi in --lette con: file:riga | ruolo | motivo   (per a-mano: a-mano/<motivo>)',
      '',
      ...incerte.map((x) => schedaDi(x.v, x.s, x.esito)),
      '',
      '# --- certe, 1 su 5 ---',
      ...controllo.map((x) => schedaDi(x.v, x.s, x.esito))
    ]
    writeFileSync(fileSchede, `${righe.join('\n')}\n`)
    console.log(riepilogo(dati).join('\n'))
    console.log(`scritte ${incerte.length} schede incerte e ${controllo.length} di controllo in ${fileSchede}`)
    return
  }

  if (scrivi) {
    if (dati.cifre.certezza.daLeggere) {
      console.error(`--scrivi: ${dati.cifre.certezza.daLeggere} voci sono ancora da leggere (vedi --schede); le prime: ${dati.righe.filter((x) => x.certezza === null).slice(0, 8).map(chiaveDi).join(', ')}`)
      process.exit(1)
    }
    const { righe, cifre, cerchi } = dati
    writeFileSync(percorso, jsonDellaMappa({
      generata: { da: 'scripts/migrazione/ruoli.mjs', commit: execFileSync('git', ['rev-parse', '--short=9', 'HEAD'], { cwd: RADICE, encoding: 'utf8' }).trim(), data: new Date().toISOString() },
      cifre, cerchi, voci: righe
    }))
    console.log(riepilogo(dati).join('\n'))
    console.log(`scritto ${DOC_JSON}`)
    return
  }

  // la prova: il file su disco è quello che si scriverebbe adesso
  if (!existsSync(percorso)) { console.error(`manca ${DOC_JSON}: --scrivi`); process.exit(1) }
  const suDisco = JSON.parse(readFileSync(percorso, 'utf8'))
  const stesso = (x) => JSON.stringify({ cifre: x.cifre, cerchi: x.cerchi, voci: x.voci })
  if (stesso(suDisco) !== stesso({ cifre: dati.cifre, cerchi: dati.cerchi, voci: dati.righe })) {
    console.error('RUOLI.JSON NON È QUELLO CHE SI SCRIVEREBBE ADESSO: --scrivi (dopo aver letto le incerte)')
    process.exit(1)
  }
  console.log(riepilogo(dati).join('\n'))
  console.log(`ruoli.json = la passata di adesso (${DOC_JSON}) — coincidono`)
  console.log('--scrivi non dato: niente scritto')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main()
