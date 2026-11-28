#!/usr/bin/env node
// Fase migrazione-catalogo (M0): LA MAPPA del tetto. Solo lettura: non cambia
// nessun sorgente.
//
// Conta con le STESSE regole della guardia (tetto-regole.ts, importate: non
// copiate) e ritrova nel sorgente, una per una, le occorrenze che il tetto
// conta; con l'AST dice a che elemento appartiene ciascuna — il tag, la riga,
// se il className è statico o dinamico, quali classi di disposizione gli
// stanno accanto. Poi raggruppa gli insiemi identici, cerca per ciascuno
// l'oggetto del catalogo che produce le stesse classi (catalogo.mjs) e scrive
// docs/migrazione/mappa.md e mappa.json.
//
//   node scripts/migrazione/mappa.mjs           la prova: conta, confronta con tetto-ui.json, non scrive
//   node scripts/migrazione/mappa.mjs --scrivi  e scrive anche i due docs
//   node scripts/migrazione/mappa.mjs --tetto --scrivi  e prima ricalcola tetto-ui.json con le regole della guardia
//                                               (cambia una regola, non una pagina: il tetto può anche salire)
//
// La somma per file deve coincidere con tetto-ui.json: se non coincide lo
// script lo dice ed esce con 1.
import './node-ts.mjs'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { èFunzione, leggi, nomeTag, senzaParentesi, scorri, tipoDi } from './ast.mjs'
import { classiDelCatalogo, chiaveClassi } from './catalogo.mjs'
import { report } from './report.mjs'

// la radice del repo e le regole del tetto: dopo l'aggancio (node-ts.mjs)
const { RADICE } = await import('../../src/__tests__/guardie/sorgenti.ts')
const { fileDelTetto, jsonDelTetto, occorrenzeDi, tettoRicalcolato, violazioniDi, èDisposizione, èVisiva, TAG_A_MANO } = await import('../../src/__tests__/guardie/tetto-regole.ts')

export const TETTO_JSON = 'src/__tests__/guardie/tetto-ui.json'
export const DOC_MD = 'docs/migrazione/mappa.md'
export const DOC_JSON = 'docs/migrazione/mappa.json'

/** Una classe conta nel tetto? L'ordine è quello della guardia: prima fuori la disposizione, poi è visiva. */
export const èClasseVisiva = (classe) => !èDisposizione(classe) && èVisiva(classe)
const PREFISSO_RENDERER = 'src/renderer/src/'

/**
 * Le aree della fase (M3 applica un lotto per area), con i file rispetto a
 * src/renderer/src/. Quel che non è elencato sta in «chat e card».
 */
export const AREE = [
  // App e la barra (quella da 76 px)
  { nome: 'shell', file: ['App.tsx', 'components/Sidebar.tsx'] },
  { nome: 'squadra', file: ['components/TeamChat.tsx', 'components/TeamAutonomySheet.tsx', 'components/AgentSendRow.tsx'] },
  // le impostazioni e i plugin (la pagina «Plugin» sta nelle Impostazioni)
  { nome: 'impostazioni', file: ['components/Settings.tsx', 'components/VaultSettings.tsx'], prefissi: ['components/settings/', 'components/plugin/'] },
  // le viste che occupano il centro come la Libreria e l'elenco dei plugin
  { nome: 'elenchi', file: ['components/LibraryPanel.tsx', 'components/ActivityPanel.tsx', 'components/PluginPanel.tsx', 'components/PluginCard.tsx', 'components/ApprovalsCenter.tsx', 'components/ApprovalsQueue.tsx', 'components/ApprovalsBanner.tsx', 'components/DecidedRow.tsx'] },
  { nome: 'chat e card', resto: true }
]

export const areaDi = (file) => {
  const rel = file.startsWith(PREFISSO_RENDERER) ? file.slice(PREFISSO_RENDERER.length) : file
  return (AREE.find((a) => a.file?.includes(rel) || a.prefissi?.some((p) => rel.startsWith(p))) ?? AREE.find((a) => a.resto)).nome
}

/** Il numero di riga (da 1) di ogni punto del testo. */
export const righe = (testo) => {
  const inizi = [0]
  for (let i = 0; i < testo.length; i++) if (testo.charCodeAt(i) === 10) inizi.push(i + 1)
  return (indice) => {
    let basso = 0, alto = inizi.length - 1
    while (basso < alto) { const m = (basso + alto + 1) >> 1; if (inizi[m] <= indice) basso = m; else alto = m - 1 }
    return basso + 1
  }
}

const dentro = (intervalli, indice) => intervalli.some(([a, b]) => a <= indice && indice < b)

/** Le classi scritte in una stringa, con il punto in cui stanno: `{ indice, classe }`. */
const gettoniDiStringa = (stringa, base) => [...stringa.matchAll(/\S+/g)].map((m) => ({ indice: base + m.index, classe: m[0] }))

/** Le classi scritte in un'espressione (le stringhe e i pezzi fissi dei template), con il punto in cui stanno. */
function gettoniDi(espressione, testo) {
  const out = []
  scorri(espressione, (n) => {
    if (n.type === 'StringLiteral') out.push(...gettoniDiStringa((n.extra?.raw ?? testo.slice(n.start, n.end)).slice(1, -1), n.start + 1))
    else if (n.type === 'TemplateLiteral') {
      let da = n.start
      for (const q of n.quasis) { const inizio = testo.indexOf(q.value.raw, da); out.push(...gettoniDiStringa(q.value.raw, inizio)); da = inizio + q.value.raw.length }
    }
  })
  return out
}

/** La `const x = …` che un riferimento nomina: la più interna fra i corpi che lo contengono. */
function dichiarazioneDi(riferimento, antenati) {
  for (let i = antenati.length - 1; i >= 0; i--) {
    const a = antenati[i]
    const corpo = a.type === 'Program' ? a.body : (a.type === 'BlockStatement' || (èFunzione(a) && a.body.type === 'BlockStatement')) ? a.body.body : null
    for (const istruzione of corpo ?? []) {
      if (istruzione.type !== 'VariableDeclaration') continue
      for (const d of istruzione.declarations) if (d.id.type === 'Identifier' && d.id.name === riferimento.name && d.init) return d
    }
  }
  return null
}

/**
 * Com'è scritto il className di un elemento: STATICO (una stringa, un template
 * senza espressioni, un cn() di sole stringhe fisse) o DINAMICO (condizioni,
 * variabili, altre espressioni) — e in che forma.
 */
export function formaDi(espressione, prefisso = '') {
  const e = senzaParentesi(espressione)
  if (e.type === 'StringLiteral') return { statico: true, forma: `${prefisso}stringa` }
  if (e.type === 'TemplateLiteral') return e.expressions.length ? { statico: false, forma: `${prefisso}template con espressioni` } : { statico: true, forma: `${prefisso}template` }
  if (e.type === 'CallExpression' && e.callee.type === 'Identifier' && e.callee.name === 'cn') {
    const parti = new Set()
    for (const arg of e.arguments) {
      const a = arg.type === 'SpreadElement' ? arg : senzaParentesi(arg)
      if (a.type === 'StringLiteral' || (a.type === 'TemplateLiteral' && !a.expressions.length)) continue
      if (a.type === 'LogicalExpression' || a.type === 'ConditionalExpression' || a.type === 'UnaryExpression') parti.add('condizione')
      else if (a.type === 'Identifier' && a.name === 'className') parti.add('className')
      else if (a.type === 'Identifier' || a.type === 'MemberExpression') parti.add('variabile')
      else if (a.type === 'CallExpression') parti.add('funzione')
      else if (a.type === 'TemplateLiteral') parti.add('template')
      else if (a.type === 'SpreadElement') parti.add('spread')
      else parti.add('espressione')
    }
    return parti.size ? { statico: false, forma: `${prefisso}cn+${[...parti].join('+')}` } : { statico: true, forma: `${prefisso}cn` }
  }
  return { statico: false, forma: `${prefisso}${e.type === 'CallExpression' ? 'funzione' : 'espressione'}` }
}

/** Un elemento JSX: il tag, il suo className e le espressioni in cui sono scritte le classi. */
function elementoDi(n, testo, antenati) {
  const attr = n.attributes.find((a) => tipoDi(a) === 'JsxAttribute' && a.name.name === 'className') ?? null
  const el = { nodo: n, start: n.start, tag: nomeTag(n.name, testo), attr, espressioni: [], stringa: null, forma: 'senza className', statico: true, occorrenze: [] }
  el.tagAMano = TAG_A_MANO.has(el.tag)
  if (!attr?.value) return el
  const v = attr.value
  if (v.type === 'StringLiteral') { el.stringa = (v.extra?.raw ?? testo.slice(v.start, v.end)).slice(1, -1); el.forma = 'stringa'; el.statico = true; return el }
  if (tipoDi(v) !== 'JsxExpressionContainer' || !v.expression) return el
  // `className={cls}`, con `const cls = …`: le classi stanno nella costante, e si segue la catena
  let e = v.expression
  el.espressioni.push(e)
  const visti = new Set()
  while (senzaParentesi(e).type === 'Identifier' && !visti.has(senzaParentesi(e).name)) {
    const d = dichiarazioneDi(senzaParentesi(e), antenati)
    if (!d) break
    visti.add(d.id.name)
    el.espressioni.push(d.init)
    e = d.init
  }
  const prima = senzaParentesi(v.expression)
  Object.assign(el, prima.type === 'Identifier' ? formaDi(e, 'variabile: ') : formaDi(prima))
  return el
}

/** Le classi di un elemento (o di una chiamata cn) divise per come le conta il tetto: visive, di disposizione, le altre. */
function classiDi(gettoni) {
  const tutte = [...new Set(gettoni.map((g) => g.classe))].sort()
  return {
    visive: tutte.filter(èClasseVisiva),
    disposizione: tutte.filter((c) => èDisposizione(c)),
    altre: tutte.filter((c) => !èDisposizione(c) && !èVisiva(c))
  }
}

/**
 * La mappa di UN file: per ogni elemento con classi visive (o con un tag a
 * mano) una voce col tag, la riga, la forma del className e le sue classi; più
 * le occorrenze del tetto che non stanno in nessun elemento (in un commento,
 * in una stringa) e le classi che l'AST vede ma la guardia non conta.
 */
export function mappaDiFile(testo, rel = 'esempio.tsx') {
  const ast = leggi(testo)
  const rigaDi = righe(testo)
  const commenti = (ast.comments ?? []).map((c) => [c.start, c.end])
  const elementi = []
  const chiamate = []
  scorri(ast, (n, antenati) => {
    if (tipoDi(n) === 'JsxOpeningElement' || tipoDi(n) === 'JsxSelfClosingElement') elementi.push(elementoDi(n, testo, antenati))
    else if (n.type === 'CallExpression' && n.callee.type === 'Identifier' && n.callee.name === 'cn') chiamate.push({ nodo: n, start: n.start, end: n.end, padrone: null, occorrenze: [] })
  })
  // dove stanno le classi di ciascun elemento: dall'inizio alla fine delle sue espressioni
  const campi = elementi.filter((e) => e.espressioni.length).map((e) => [e, Math.min(...e.espressioni.map((x) => x.start)), Math.max(...e.espressioni.map((x) => x.end))])
  const padroneDel = (call) => campi.find(([, a, b]) => a <= call.start && call.start <= b)?.[0] ?? null

  // LE OCCORRENZE DEL TETTO, una per una: le dà la regola (sullo stesso AST), qui si dice solo dove stanno
  const occorrenze = occorrenzeDi(testo, ast)
  const nonLocalizzate = []
  const riga = (o) => ({ riga: rigaDi(o.indice), tipo: o.tipo, classe: o.classe, conta: o.conta })
  for (const o of occorrenze) {
    if (dentro(commenti, o.indice)) { nonLocalizzate.push({ ...riga(o), dove: 'commento' }); continue }
    let el = null
    let call = null
    if (o.tipo === 'tag') el = elementi.find((e) => e.start === o.indice) ?? null
    else {
      // dentro cn(…): la chiamata più stretta; e la chiamata sta nel className di un elemento
      call = chiamate.filter((c) => c.start <= o.indice && o.indice < c.end).sort((a, b) => (a.end - a.start) - (b.end - b.start))[0]
      if (call) { call.padrone ??= padroneDel(call); el = call.padrone }
      else el = elementi.find((e) => e.attr && e.attr.start <= o.indice && o.indice < e.attr.end) ?? null
    }
    if (el) el.occorrenze.push(riga(o))
    else if (call) call.occorrenze.push(riga(o))
    else nonLocalizzate.push({ ...riga(o), dove: 'fuori dal codice' })
  }

  const voceDi = (base, gettoni, lista) => ({ ...base, ...classiDi(gettoni), peso: lista.filter((o) => o.conta && o.tipo !== 'tag').length, righe: [...new Set(lista.filter((o) => o.conta).map((o) => o.riga))].sort((a, b) => a - b) })

  const voci = []
  for (const el of elementi) {
    const gettoni = gettoniDiElemento(el, testo)
    // entra chi ha classi visive (le veda la guardia o solo l'AST) o un tag a mano
    if (!gettoni.some((g) => èClasseVisiva(g.classe)) && !el.tagAMano) continue
    voci.push(voceDi({ tipo: 'elemento', file: rel, riga: rigaDi(el.start), tag: el.tag, tagAMano: el.tagAMano, statico: el.statico, forma: el.forma }, gettoni, el.occorrenze))
  }
  // le cn(...) che non stanno nel className di nessun elemento (per esempio una costante di modulo)
  for (const c of chiamate) {
    if (c.padrone || !c.occorrenze.some((o) => o.conta)) continue
    voci.push(voceDi({ tipo: 'cn', file: rel, riga: rigaDi(c.start), tag: null, tagAMano: false, statico: formaDi(c.nodo).statico, forma: formaDi(c.nodo).forma }, gettoniDi(c.nodo, testo), c.occorrenze))
  }

  // CIÒ CHE L'AST VEDE E LA GUARDIA NON CONTA: dentro className/cn (con la guardia sull'AST non dev'esserci più niente:
  // se compare, la mappa e la guardia guardano diversamente) o fuori (costanti, altre chiamate)
  const viste = new Set(occorrenze.filter((o) => o.conta).map((o) => o.indice))
  const inClasse = chiamate.map((c) => [c.start, c.end]).concat(elementi.filter((e) => e.attr).map((e) => [e.attr.start, e.attr.end]))
  const nonContate = []
  const nonViste = []
  const gettoni = (stringa, base) => {
    for (const g of gettoniDiStringa(stringa, base)) {
      if (viste.has(g.indice) || !èClasseVisiva(g.classe)) continue
      ;(dentro(inClasse, g.indice) ? nonContate : nonViste).push({ riga: rigaDi(g.indice), classe: g.classe })
    }
  }
  scorri(ast, (n, antenati) => {
    const padre = antenati.at(-1)
    // le stringhe degli ALTRI attributi non sono classi (placeholder, title…)
    if (n.type === 'StringLiteral' && !(padre && tipoDi(padre) === 'JsxAttribute' && padre.name.name !== 'className')) gettoni((n.extra?.raw ?? testo.slice(n.start, n.end)).slice(1, -1), n.start + 1)
    else if (n.type === 'TemplateLiteral') { let da = n.start; for (const q of n.quasis) { const inizio = testo.indexOf(q.value.raw, da); gettoni(q.value.raw, inizio); da = inizio + q.value.raw.length } }
  })

  const tetto = violazioniDi(testo, ast)
  const contato = voci.reduce((s, v) => s + v.peso + (v.tagAMano ? 1 : 0), 0) + nonLocalizzate.filter((o) => o.conta).length
  if (contato !== tetto) throw new Error(`${rel}: la mappa conta ${contato} occorrenze, la guardia ${tetto}`)
  return { file: rel, area: areaDi(rel), tetto, voci, nonLocalizzate, nonContate, nonViste }
}

function gettoniDiElemento(el, testo) {
  return [...(el.stringa != null ? gettoniDiStringa(el.stringa, el.attr.value.start + 1) : []), ...el.espressioni.flatMap((x) => gettoniDi(x, testo))]
}

/** Il peso di una voce nel tetto: le sue classi visive contate, più uno se il tag è scritto a mano. */
export const pesoTetto = (v) => v.peso + (v.tagAMano ? 1 : 0)

function indiceDelCatalogo(catalogo) {
  const indice = new Map()
  for (const oggetto of catalogo) for (const prodotto of oggetto.prodotti) {
    const k = chiaveClassi(prodotto.visive.join(' '))
    if (!indice.has(k)) indice.set(k, [])
    indice.get(k).push({ oggetto: oggetto.nome, prodotto })
  }
  return indice
}

/**
 * Per una voce, gli oggetti del catalogo che rendono le sue stesse classi
 * visive col suo tag: IDENTICI quelli le cui classi ci sono già tutte
 * sull'elemento — sostituirlo lascia lo stesso DOM; VICINI quelli che portano
 * in più SOLO classi di disposizione (per esempio `Text` porta min-w-0). Chi
 * porta altro (stati, cursori…) o rende un tag diverso senza una prop che lo renda non viene.
 */
function corrispondenzeDi(voce, indice) {
  const identiche = [], vicine = []
  if (voce.tag == null) return { identiche, vicine }
  const classe = new Set([...voce.visive, ...voce.disposizione, ...voce.altre])
  for (const { oggetto, prodotto } of indice.get(chiaveClassi(voce.visive.join(' '))) ?? []) {
    // il tag: l'oggetto lo rende di default, o con una prop (`as` di Text, M1)
    if (prodotto.tag !== voce.tag && !prodotto.tags?.includes(voce.tag)) continue
    const inPiu = prodotto.classi.filter((c) => !classe.has(c))
    const nome = [oggetto, prodotto.tag === voce.tag ? '' : `as="${voce.tag}"`, prodotto.etichetta].filter(Boolean).join(' ')
    if (!inPiu.length) identiche.push(nome)
    else if (inPiu.every(èDisposizione)) vicine.push({ nome, inPiu })
  }
  return { identiche, vicine }
}

/**
 * Raggruppa le voci con lo stesso insieme ordinato di classi visive: le
 * combinazioni, dalla più frequente. `peso` è quanto pesano nel tetto;
 * `catalogo` dice, voce per voce, se un oggetto del catalogo le rende già
 * identiche (coperte) o ci arriva solo per la disposizione (quasi).
 */
export function sintesi(voci, catalogo) {
  const indice = indiceDelCatalogo(catalogo)
  const gruppi = new Map()
  for (const v of voci.filter((x) => x.visive.length && x.peso > 0)) {
    const chiave = v.visive.join(' ')
    const g = gruppi.get(chiave) ?? { chiave, visive: v.visive, numero: 0, peso: 0, file: new Set(), tag: {}, statiche: 0, dinamiche: 0, tagAMano: 0, esempio: null, voci: [] }
    g.numero++; g.peso += pesoTetto(v); g.file.add(v.file); g.tag[v.tag ?? '—'] = (g.tag[v.tag ?? '—'] ?? 0) + 1
    v.statico ? g.statiche++ : g.dinamiche++
    if (v.tagAMano) g.tagAMano++
    g.voci.push(v)
    // l'esempio: prima uno statico, poi il primo del file che viene prima
    const prima = (a, b) => a.file < b.file || (a.file === b.file && a.riga < b.riga)
    if (!g.esempio || (!g.esempio.statico && v.statico) || (g.esempio.statico === v.statico && prima(v, g.esempio))) g.esempio = v
    gruppi.set(chiave, g)
  }
  const combinazioni = [...gruppi.values()].sort((a, b) => b.numero - a.numero || b.peso - a.peso || (a.chiave < b.chiave ? -1 : 1))
  for (const g of combinazioni) g.catalogo = catalogoDelGruppo(g, indice)
  return combinazioni
}

/** Di un gruppo di voci: quante (e quanto pesano) ha già un oggetto identico, quante solo vicino. */
function catalogoDelGruppo(gruppo, indice) {
  const identiche = new Map(), vicine = new Map()
  let coperte = 0, pesoCoperte = 0, quasi = 0, pesoQuasi = 0, mancano = 0
  for (const v of gruppo.voci) {
    const c = corrispondenzeDi(v, indice)
    if (c.identiche.length) {
      coperte++; pesoCoperte += pesoTetto(v)
      identiche.set(c.identiche[0], (identiche.get(c.identiche[0]) ?? 0) + 1)
    } else if (c.vicine.length) {
      quasi++; pesoQuasi += pesoTetto(v)
      const k = `${c.vicine[0].nome} (+${c.vicine[0].inPiu.join(' ')})`
      vicine.set(k, (vicine.get(k) ?? 0) + 1)
    } else mancano++
  }
  const ordina = (m) => [...m].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
  return { coperte, pesoCoperte, identiche: ordina(identiche), quasi, pesoQuasi, vicine: ordina(vicine), mancano }
}

/** Il JSON della mappa: un record per riga (si legge nel diff, i dati restano compatti). */
export const jsonDellaMappa = (dati) => `{\n${Object.entries(dati).map(([k, v]) => `  ${JSON.stringify(k)}: ${Array.isArray(v) ? `[\n${v.map((x) => `    ${JSON.stringify(x)}`).join(',\n')}\n  ]` : JSON.stringify(v)}`).join(',\n')}\n}\n`

const breve = (file) => file.replace(PREFISSO_RENDERER, '')

/** La mappa intera, a HEAD: le voci, le combinazioni, i tag a mano, le aree, ciò che resta fuori dal conteggio, il confronto con tetto-ui.json. */
export function mappaIntera() {
  const tetto = JSON.parse(readFileSync(join(RADICE, TETTO_JSON), 'utf8'))
  const catalogo = classiDelCatalogo(RADICE)
  const indice = indiceDelCatalogo(catalogo)
  const file = []
  const differenze = []
  for (const f of fileDelTetto()) {
    const m = mappaDiFile(f.testo, f.rel)
    // come la guardia: un file fuori dal json va bene se conta 0
    if (tetto[f.rel] === undefined ? m.tetto > 0 : m.tetto !== tetto[f.rel]) differenze.push(`${f.rel}: la mappa conta ${m.tetto}, tetto-ui.json ${tetto[f.rel] ?? 'assente'}`)
    file.push(m)
  }
  for (const nome of Object.keys(tetto)) if (nome !== '__totale' && !file.some((m) => m.file === nome)) differenze.push(`${nome}: sta nel tetto ma non è più un file contato`)

  const voci = file.flatMap((m) => m.voci)
  const inCommento = file.flatMap((m) => m.nonLocalizzate.map((o) => ({ file: breve(m.file), ...o })))
  const totale = voci.reduce((s, v) => s + pesoTetto(v), 0) + inCommento.length
  if (totale !== tetto.__totale) differenze.push(`TOTALE: la mappa conta ${totale}, tetto-ui.json ${tetto.__totale}`)

  // LE COMBINAZIONI: le voci con classi visive raggruppate per insieme ordinato, dalla più frequente
  // sintesi() ha già cercato nel catalogo ogni combinazione
  const combinazioni = sintesi(voci, catalogo).map(({ voci: _, esempio, ...g }) => ({
    ...g, file: [...g.file].map(breve).sort(), esempio: `${breve(esempio.file)}:${esempio.riga}`, esempioTag: esempio.tag
  }))

  // I TAG A MANO: raggruppati per tag e classi
  const gruppiMano = new Map()
  for (const v of voci.filter((x) => x.tagAMano)) {
    const chiave = `${v.tag}|${v.visive.join(' ')}`
    const g = gruppiMano.get(chiave) ?? { tag: v.tag, chiave: v.visive.join(' '), visive: v.visive, numero: 0, file: new Set(), esempio: v, voci: [] }
    g.numero++; g.file.add(breve(v.file)); g.voci.push(v)
    gruppiMano.set(chiave, g)
  }
  const tagAMano = [...gruppiMano.values()].sort((a, b) => b.numero - a.numero || (a.chiave < b.chiave ? -1 : 1))
    .map(({ voci: _, esempio, ...g }) => ({ ...g, file: [...g.file].sort(), esempio: `${breve(esempio.file)}:${esempio.riga}`, catalogo: catalogoDelGruppo({ voci: gruppiMano.get(`${g.tag}|${g.chiave}`).voci }, indice) }))

  // LE AREE: il tetto è quello che la guardia conta nei file dell'area (comprese le occorrenze in un commento)
  const aree = AREE.map((a) => {
    const v = voci.filter((x) => areaDi(x.file) === a.nome)
    const perFile = file.filter((m) => m.area === a.nome && m.tetto > 0).map((m) => ({ file: breve(m.file), tetto: m.tetto }))
    return {
      nome: a.nome, tetto: perFile.reduce((s, f) => s + f.tetto, 0), file: perFile.length, files: perFile, voci: v.length,
      statiche: v.filter((x) => x.statico).reduce((s, x) => s + x.peso, 0), dinamiche: v.filter((x) => !x.statico).reduce((s, x) => s + x.peso, 0), tagAMano: v.filter((x) => x.tagAMano).length
    }
  })

  const cifre = {
    classiVisive: voci.reduce((s, v) => s + v.peso, 0),
    classiStatiche: voci.filter((v) => v.statico).reduce((s, v) => s + v.peso, 0),
    classiDinamiche: voci.filter((v) => !v.statico).reduce((s, v) => s + v.peso, 0),
    tagAMano: voci.filter((v) => v.tagAMano).length,
    inCommento: inCommento.length,
    file: file.length,
    elementi: voci.length,
    combinazioni: combinazioni.length,
    copertura: Object.fromEntries([10, 20, 40].map((n) => [n, combinazioni.slice(0, n).reduce((s, g) => s + g.peso, 0)])),
    nonContate: file.reduce((s, m) => s + m.nonContate.length, 0),
    nonViste: file.reduce((s, m) => s + m.nonViste.length, 0)
  }
  return {
    generata: { da: 'scripts/migrazione/mappa.mjs', commit: execFileSync('git', ['rev-parse', '--short=9', 'HEAD'], { cwd: RADICE, encoding: 'utf8' }).trim(), data: new Date().toISOString() },
    totale, differenze, cifre, aree, combinazioni, tagAMano,
    fuori: {
      perFile: file.filter((m) => m.nonContate.length || m.nonViste.length || m.nonLocalizzate.length).map((m) => ({ file: breve(m.file), nonContate: m.nonContate.length, nonViste: m.nonViste.length, inCommento: m.nonLocalizzate.length })),
      nonContate: file.flatMap((m) => m.nonContate.map((o) => ({ file: breve(m.file), ...o }))),
      nonViste: file.flatMap((m) => m.nonViste.map((o) => ({ file: breve(m.file), ...o }))),
      inCommento
    },
    voci: voci.map(({ file: f, righe, ...v }) => ({ file: breve(f), ...v, ...(righe.length > 1 || righe[0] !== v.riga ? { righe } : {}) })),
    catalogo: catalogo.map(({ prodotti, ...o }) => ({ ...o, file: o.file.replace('src/renderer/src/components/ui/', ''), prodotti: prodotti.map(({ visive, proprie, ...p }) => p) }))
  }
}

function main() {
  const scrivi = process.argv.includes('--scrivi')
  // --tetto: il json si ricalcola PRIMA della prova (la mappa deve coincidere col json nuovo)
  if (process.argv.includes('--tetto')) {
    const prima = readFileSync(join(RADICE, TETTO_JSON), 'utf8')
    const dopo = jsonDelTetto(tettoRicalcolato(JSON.parse(prima)))
    if (prima === dopo) console.log(`tetto-ui.json già giusto: ${JSON.parse(prima).__totale}`)
    else {
      writeFileSync(join(RADICE, TETTO_JSON), dopo)
      console.log(`tetto-ui.json riscritto: ${JSON.parse(prima).__totale} → ${JSON.parse(dopo).__totale}`)
    }
  }
  const mappa = mappaIntera()
  if (mappa.differenze.length) {
    console.error('LA MAPPA NON COINCIDE CON tetto-ui.json:')
    for (const d of mappa.differenze) console.error(`  ${d}`)
    process.exit(1)
  }
  if (scrivi) {
    mkdirSync(join(RADICE, dirname(DOC_MD)), { recursive: true })
    writeFileSync(join(RADICE, DOC_MD), report(mappa))
    const { differenze: _, ...dati } = mappa
    writeFileSync(join(RADICE, DOC_JSON), jsonDellaMappa(dati))
  }
  const c = mappa.cifre
  const pct = (n) => `${((100 * n) / mappa.totale).toFixed(1)}%`
  console.log(`tetto ${mappa.totale} = tetto-ui.json (${mappa.cifre.file} file) — coincidono`)
  console.log(`classi visive ${c.classiVisive} (statiche ${c.classiStatiche}, ${pct(c.classiStatiche)} · dinamiche ${c.classiDinamiche}, ${pct(c.classiDinamiche)}) + tag a mano ${c.tagAMano} + in commento ${c.inCommento}`)
  console.log(`combinazioni ${c.combinazioni}; copertura prime 10 ${pct(c.copertura[10])} · 20 ${pct(c.copertura[20])} · 40 ${pct(c.copertura[40])}`)
  console.log(`fuori dal conteggio della guardia: ${c.nonContate} dentro className/cn, ${c.nonViste} in costanti o altre chiamate`)
  console.log(scrivi ? `scritti ${DOC_MD} e ${DOC_JSON}` : '--scrivi non dato: niente scritto')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main()
