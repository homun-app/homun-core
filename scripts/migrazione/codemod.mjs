#!/usr/bin/env node
// Fase migrazione-catalogo (M2): IL CODEMOD. Sposta sul catalogo ciò che si
// può spostare SENZA cambiare il DOM: lo stesso tag, lo stesso insieme di
// classi, gli stessi attributi. La prova è automatica e resta nel repo
// (scripts/__tests__/codemod-prova.test.ts): per OGNI voce che la regola
// sostituirebbe, l'elemento di prima e il Text di dopo, resi con
// react-dom/server, devono coincidere — tag, classi, attributi.
//
// Stesso parser e stesse regole della mappa (ast.mjs, tetto-regole.ts) e lo
// stesso lettore del catalogo (catalogo.mjs): le classi di Text sono quelle
// vere, valutate dal suo sorgente. Mai indovinate.
//
// Una regola, `testo`: un elemento JSX nativo col tag fra quelli di Text
// (`as`), className STATICO (una stringa, un template senza espressioni o un
// cn(…) di soli pezzi fissi), le classi visive TUTTE nel vocabolario di Text,
// con figli, senza ref né spread:
//
//   <p className="text-small text-muted-foreground">…</p>
//     → <Text size="small" tone="muted">…</Text>
//   <span className="flex min-w-0 text-caption text-destructive truncate">…</span>
//     → <Text as="span" size="caption" tone="destructive" truncate className="flex">…</Text>
//   <label className="text-small font-medium" htmlFor="q">…</label>
//     → <Text as="label" size="small" weight="medium" shrink={false} htmlFor="q">…</Text>
//
// `as` si omette se il tag è p, `size` se le classi dicono body; `shrink={false}`
// quando min-w-0 NON c'era (se c'era lo mette Text e sparisce dal className).
// Le classi di disposizione e le altre restano in className, nello stesso
// ordine; gli altri attributi restano identici; il tag di chiusura cambia con
// lui; l'import di Text si aggiunge se manca, mai due volte. Tutto il resto si
// salta e va nell'elenco, con file:riga e motivo.
//
//   node scripts/migrazione/codemod.mjs --prova [cartella|file]   non scrive: per file quante sostituzioni e quanto scende il tetto, il totale, l'elenco
//   node scripts/migrazione/codemod.mjs --applica <cartella|file>  scrive per posizioni (la formattazione resta) e ricalcola tetto-ui.json
//
// Senza cartella né file: il tetto intero (i file di fileDelTetto: il
// catalogo, i test e la galleria non si toccano).
import './node-ts.mjs'
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { leggi, nomeTag, scorri, tipoDi } from './ast.mjs'
import { chiaveClassi, classiDelCatalogo } from './catalogo.mjs'
import { AREE, TETTO_JSON, areaDi, èClasseVisiva, righe } from './mappa.mjs'

// la radice del repo e le regole del tetto: dopo l'aggancio (node-ts.mjs)
const { RADICE } = await import('../../src/__tests__/guardie/sorgenti.ts')
const { fileDelTetto, jsonDelTetto, tettoRicalcolato, violazioniDi } = await import('../../src/__tests__/guardie/tetto-regole.ts')

export const REGOLA = 'testo'
/** Il modulo di Text nel repo: è l'import che il codemod aggiunge. */
export const MODULO_TEXT = 'src/renderer/src/components/ui/text'
/** Le classi che Text mette da sé con le sue prop: escono dal className e tornano come prop. */
const MIN_W_0 = 'min-w-0'
const TRUNCATE = 'truncate'
/** I componenti di Lingui la cui macro legge i figli (da lì si estrae il messaggio): dentro, un elemento si lascia com'è. */
const LINGUI = new Set(['Trans', 'Plural', 'Select', 'SelectOrdinal', 'Ordinal', 'Choose'])

let inMemoria = null
/**
 * Il vocabolario di Text, letto dal suo sorgente con catalogo.mjs: per ogni
 * insieme di classi visive che Text rende, il prodotto (le prop della
 * variante); tutte le classi che sa rendere; i tag con cui le rende; qual è
 * il tag di default. Se Text non si legge il codemod si ferma: non indovina.
 */
export function vocabolarioDiTesto(radice = RADICE) {
  const chiave = resolve(radice)
  if (inMemoria && inMemoria.radice === chiave) return inMemoria.vocabolario
  const text = classiDelCatalogo(chiave).find((o) => o.nome === 'Text')
  if (!text || text.stato !== 'letto') throw new Error(`Text non si legge dal catalogo (${text?.stato}: ${text?.motivo}): senza le sue classi il codemod non sostituisce niente`)
  const prodotti = new Map()
  // un prodotto per insieme di classi visive: quello scritto con MENO prop (senza truncate, col default di shrink) —
  // truncate e min-w-0 sono di disposizione, non cambiano l'insieme, e li decide il codemod dalle classi dell'elemento.
  // I prodotti senza classi visive (size="inherit", tono e peso normali) non sono una combinazione da cercare
  for (const p of text.prodotti) {
    if (!p.visive.length) continue
    const k = chiaveClassi(p.visive.join(' '))
    if (!prodotti.has(k) || Object.keys(p.props).length < Object.keys(prodotti.get(k).props).length) prodotti.set(k, p)
  }
  inMemoria = { radice: chiave, vocabolario: { prodotti, classi: new Set(text.prodotti.flatMap((p) => p.visive)), tags: new Set(text.prodotti.flatMap((p) => p.tags)), tagDefault: text.tag } }
  return inMemoria.vocabolario
}

const grezza = (n, testo) => n.extra?.raw ?? testo.slice(n.start, n.end)
const senzaDoppioni = (lista) => [...new Set(lista)]
/** Le classi scritte in un pezzo fisso (una stringa o un template senza espressioni), nell'ordine. */
const classiDi = (n, testo) =>
  n.type === 'StringLiteral' ? grezza(n, testo).slice(1, -1).match(/\S+/g) ?? []
    : n.quasis.flatMap((q) => q.value.cooked?.match(/\S+/g) ?? [])
/** Un argomento fisso di cn(…): una stringa o un template senza espressioni. Altrimenti null. */
const pezzoFisso = (n) => (n.type === 'StringLiteral' || (n.type === 'TemplateLiteral' && !n.expressions.length) ? n : null)

/**
 * Il className di un elemento: le classi scritte (nell'ordine) e se è
 * STATICO — una stringa, un template senza espressioni, un cn(…) di soli
 * pezzi fissi — o dinamico (di un dinamico si vedono le stringhe, per dire se
 * è testo: ma non si tocca).
 */
function classNameDi(attr, testo) {
  const v = attr.value
  // di un className si tengono: `sorgente`, l'espressione com'è scritta (per la prova: si valuta così);
  // `rimasti`, le classi che restano — come espressione e come valore dell'attributo JSX (`{cn(…)}` ha le sue graffe)
  const fissa = (_resta, restano) => { const s = `"${restano.join(' ')}"`; return { espressione: s, valore: s } }
  if (v.type === 'StringLiteral') return { statico: true, forma: 'stringa', classi: classiDi(v, testo), sorgente: grezza(v, testo), rimasti: fissa }
  if (tipoDi(v) !== 'JsxExpressionContainer' || !v.expression) return { statico: false, forma: 'senza valore', classi: [] }
  const e = v.expression
  if (e.type === 'TemplateLiteral' && !e.expressions.length) return { statico: true, forma: 'template', classi: classiDi(e, testo), sorgente: grezza(e, testo), rimasti: fissa }
  if (e.type === 'CallExpression' && e.callee.type === 'Identifier' && e.callee.name === 'cn') {
    if (e.arguments.every((a) => pezzoFisso(a))) {
      const argomenti = e.arguments
      // cn(…) resta cn(…), con gli stessi argomenti (com'erano quotati) meno le classi uscite: il calcolo di cn è identico a prima
      const espressione = (resta) => `cn(${argomenti.map((a) => [grezza(a, testo)[0], classiDi(a, testo).filter(resta)]).filter(([, cs]) => cs.length).map(([q, cs]) => `${q}${cs.join(' ')}${q}`).join(', ')})`
      return { statico: true, forma: 'cn', classi: argomenti.flatMap((a) => classiDi(a, testo)), argomenti, sorgente: testo.slice(e.start, e.end), rimasti: (resta) => ({ espressione: espressione(resta), valore: `{${espressione(resta)}}` }) }
    }
  }
  const classi = []
  scorri(v, (n) => { if (n.type === 'StringLiteral' || n.type === 'TemplateLiteral') classi.push(...classiDi(n, testo)) })
  return { statico: false, forma: 'espressione', classi }
}

/** Gli elementi JSX del file: l'apertura (o l'elemento auto-chiuso), il suo elemento (se ha figli) e, se sta dentro un componente di Lingui, quale. */
function elementiDi(ast) {
  const out = []
  scorri(ast, (n, antenati) => {
    const lingui = antenati.findLast((a) => tipoDi(a) === 'JsxElement' && LINGUI.has(a.openingElement.name.name))?.openingElement.name.name ?? null
    if (tipoDi(n) === 'JsxOpeningElement') out.push({ apertura: n, elemento: antenati.at(-1), autochiuso: false, lingui })
    else if (tipoDi(n) === 'JsxSelfClosingElement') out.push({ apertura: n, elemento: null, autochiuso: true, lingui })
  })
  return out
}

const èAttributo = (a) => tipoDi(a) === 'JsxAttribute'
const nomeAttributo = (a) => (a.name.type === 'JSXIdentifier' ? a.name.name : null)

/** Le prop come si scrivono nel tag: `as="span" size="small" truncate shrink={false}`. */
export const propsDiTesto = (props) =>
  Object.entries(props).map(([k, v]) => (v === true ? k : v === false ? `${k}={false}` : `${k}="${v}"`)).join(' ')

/**
 * La regola `testo` su UN elemento. Null se non è una voce di testo (nessuna
 * classe del vocabolario di Text, o un tag fuori da `as` che ha anche
 * altro che lo ferma: un'icona colorata, un campo, un bottone): non si tocca
 * e non sta nemmeno nell'elenco. `{ saltata: motivo }` se è una voce di testo
 * ma non si sostituisce; `{ punti, prima, dopo, modifiche }` se si
 * sostituisce — le modifiche per posizioni, e ciò che serve alla prova
 * (l'elemento di prima e il Text di dopo, con gli attributi com'erano scritti).
 *
 * L'ordine dei motivi è quello della regola: ref, spread, i figli, la macro
 * di Lingui, il className statico, le classi nel vocabolario — e per ultimo il
 * tag. Così «tag non ammesso» dice: tutto il resto andrebbe bene, manca solo
 * il tag (`<a className="text-primary">`); e chi ha il tag sbagliato E anche
 * altro che lo ferma non intasa l'elenco.
 */
export function giudica(el, testo, vocab) {
  const attributi = el.apertura.attributes
  const attr = attributi.find((a) => èAttributo(a) && nomeAttributo(a) === 'className')
  if (!attr?.value) return null
  const className = classNameDi(attr, testo)
  const classi = senzaDoppioni(className.classi)
  const visive = classi.filter(èClasseVisiva)
  const fuori = visive.filter((c) => !vocab.classi.has(c))
  // non è testo: nessuna classe viene dal vocabolario di Text
  if (visive.length === fuori.length) return null
  const tag = nomeTag(el.apertura.name, testo)
  const base = { riga: righe(testo)(el.apertura.start), tag, sorgente: testo.slice(el.apertura.start, el.apertura.end).replace(/\s+/g, ' ').slice(0, 140) }
  const salta = (saltata) => ({ ...base, saltata })
  // IL PRIMO OSTACOLO, nell'ordine della regola
  const prodotto = vocab.prodotti.get(chiaveClassi(visive.join(' ')))
  const ostacolo =
    attributi.some((a) => èAttributo(a) && nomeAttributo(a) === 'ref') ? 'ref'
      : attributi.some((a) => a.type === 'JSXSpreadAttribute') ? 'spread'
        : el.autochiuso || !el.elemento.children.length ? 'senza figli'
          : el.lingui ? `dentro <${el.lingui}> (la macro di Lingui legge i figli)`
            : !className.statico ? 'className dinamico'
              : !prodotto ? (fuori.length ? `classi fuori vocabolario: ${fuori.join(' ')}` : `classi fuori vocabolario: Text non rende insieme ${visive.join(' ')}`)
                : null
  if (!vocab.tags.has(tag)) return ostacolo ? null : salta('tag non ammesso')
  if (ostacolo) return salta(ostacolo)

  // LA SOSTITUZIONE: le prop della variante (letta dal catalogo), il tag, truncate e shrink
  const props = {}
  if (tag !== vocab.tagDefault) props.as = tag
  Object.assign(props, prodotto.props)
  if (classi.includes(TRUNCATE)) props.truncate = true
  if (!classi.includes(MIN_W_0)) props.shrink = false
  // in className restano le classi che Text non mette da sé: la disposizione e le altre, nello stesso ordine
  const resta = (c) => !èClasseVisiva(c) && c !== TRUNCATE && c !== MIN_W_0
  const restano = classi.filter(resta)
  const modifiche = [
    { start: el.apertura.name.start, end: el.apertura.name.end, testo: 'Text' },
    { start: el.apertura.name.end, end: el.apertura.name.end, testo: ` ${propsDiTesto(props)}` }
  ]
  const rimasti = restano.length ? className.rimasti(resta, restano) : null
  if (rimasti) modifiche.push({ start: attr.start, end: attr.end, testo: `className=${rimasti.valore}` })
  else {
    // il className esce, con lo spazio che lo separava da ciò che lo precede
    const da = attributi.indexOf(attr) > 0 ? attributi[attributi.indexOf(attr) - 1].end : el.apertura.name.end
    modifiche.push({ start: da, end: attr.end, testo: '' })
  }
  modifiche.push({ start: el.elemento.closingElement.name.start, end: el.elemento.closingElement.name.end, testo: 'Text' })
  // gli altri attributi, com'erano scritti: [nome, valore] (una stringa com'è quotata, un'espressione senza le graffe, null se senza valore)
  const altri = attributi.filter((a) => a !== attr && èAttributo(a)).map((a) => {
    if (!a.value) return [nomeAttributo(a), null]
    return [nomeAttributo(a), a.value.type === 'StringLiteral' ? grezza(a.value, testo) : testo.slice(a.value.expression.start, a.value.expression.end)]
  })
  return {
    ...base,
    punti: visive.length,
    // `posizione` è il `<` dell'elemento nel testo di PRIMA: nel testo di dopo la dice `sostituisci` (le modifiche spostano tutto)
    posizione: el.apertura.start,
    prima: { tag, className: className.sorgente, attributi: altri },
    dopo: { props, className: rimasti?.espressione ?? null },
    modifiche
  }
}

/** Il file importa già Text dal suo modulo? E se no, dove va l'import. */
function importDiText(ast, filePieno, radice) {
  const modulo = join(radice, MODULO_TEXT)
  const imports = ast.program.body.filter((n) => n.type === 'ImportDeclaration')
  const diText = imports.filter((n) => n.source.value.startsWith('.') && resolve(dirname(filePieno), n.source.value) === modulo)
  for (const n of diText) {
    // `import type {…}` non porta valori: non si tocca, l'import di Text va in una riga sua
    if (n.importKind === 'type') continue
    const specifiers = n.specifiers.filter((s) => s.type === 'ImportSpecifier')
    if (specifiers.some((s) => s.imported.name === 'Text' && s.importKind !== 'type')) return []
    if (specifiers.length) return [{ start: specifiers[0].start, end: specifiers[0].start, testo: 'Text, ' }]
  }
  // un import nuovo: il percorso relativo dal file al modulo, come lo scrivono le pagine («./ui/text», «../components/ui/text»);
  // fuori dal repo (le prove su file d'esempio) il percorso è assoluto
  const rel = relative(dirname(filePieno), dirname(modulo))
  const da = filePieno.startsWith(`${radice}/`) ? (rel.startsWith('.') ? `${rel}/text` : `./${rel}/text`) : modulo
  const riga = `import { Text } from '${da}'`
  // dopo l'ultimo import del file (con la sua riga); se non c'è nessun import, in cima
  const ultimo = imports.at(-1)
  return [ultimo ? { start: ultimo.end, end: ultimo.end, testo: `\n${riga}` } : { start: 0, end: 0, testo: `${riga}\n` }]
}

/** Nel file c'è già un `Text` che non è quello del catalogo (un import da altrove, una funzione, una costante)? Allora non si tocca: l'import andrebbe a collidere. */
function textGiaInUso(ast, filePieno, radice) {
  const modulo = join(radice, MODULO_TEXT)
  let inUso = false
  scorri(ast, (n, antenati) => {
    if (inUso) return
    if (n.type === 'ImportSpecifier' && n.local.name === 'Text') inUso = resolve(dirname(filePieno), antenati.at(-1).source.value) !== modulo
    else if ((n.type === 'FunctionDeclaration' || n.type === 'ClassDeclaration') && n.id?.name === 'Text') inUso = true
    else if (n.type === 'VariableDeclarator' && n.id.type === 'Identifier' && n.id.name === 'Text') inUso = true
  })
  return inUso
}

/**
 * La regola su UN file (in memoria): il testo di dopo, le sostituzioni e le
 * saltate. Non scrive niente. `file` è relativo alla radice (o assoluto):
 * serve per l'import e per i nomi nell'elenco. Il testo di dopo si rilegge
 * con il parser: se non si legge, non esce da qui.
 */
export function sostituisci(testo, { file, radice = RADICE, vocab = vocabolarioDiTesto(radice) } = {}) {
  if (!file) throw new Error('sostituisci vuole il file (relativo alla radice): senza non sa dove mettere l\'import di Text')
  const filePieno = resolve(radice, file)
  const ast = leggi(testo)
  const inUso = textGiaInUso(ast, filePieno, radice)
  const sostituzioni = []
  const saltate = []
  for (const el of elementiDi(ast)) {
    const esito = giudica(el, testo, vocab)
    if (!esito) continue
    if (inUso) saltate.push({ riga: esito.riga, tag: esito.tag, sorgente: esito.sorgente, saltata: 'nel file c’è già un altro Text (import, funzione o costante): l’import andrebbe a collidere' })
    else if (esito.saltata) saltate.push(esito)
    else sostituzioni.push(esito)
  }
  const modifiche = sostituzioni.flatMap((s) => s.modifiche).concat(sostituzioni.length ? importDiText(ast, filePieno, radice) : [])
  // PER POSIZIONI, dalla prima all'ultima: il testo fra una modifica e l'altra resta byte per byte quello com'era
  modifiche.sort((a, b) => a.start - b.start || a.end - b.end)
  let dopo = ''
  let cursore = 0
  let spostamento = 0
  const spostati = [] // [dove FINISCE una modifica, di quanto il testo è spostato da lì in poi]
  for (const m of modifiche) {
    dopo += testo.slice(cursore, m.start) + m.testo
    spostamento += m.testo.length - (m.end - m.start)
    spostati.push([m.end, spostamento])
    cursore = m.end
  }
  dopo += testo.slice(cursore)
  const astDopo = leggi(dopo)
  // dove sta, nel testo di dopo, il `<` di ciascun elemento sostituito: si sposta di quanto l'hanno spostato le modifiche FINITE PRIMA di lui
  const posizioneDopo = (posizione) => posizione + (spostati.filter(([fine]) => fine <= posizione).at(-1)?.[1] ?? 0)
  return {
    testo: dopo,
    tettoPrima: violazioniDi(testo, ast),
    tettoDopo: violazioniDi(dopo, astDopo),
    // le modifiche sono affari di questa funzione: fuori ciò che serve alla prova e all'elenco
    sostituzioni: sostituzioni.map(({ modifiche: _, ...s }) => ({ ...s, posizioneDopo: posizioneDopo(s.posizione) })),
    saltate
  }
}

/**
 * I file di una corsa: senza bersaglio quelli del tetto; con una cartella i
 * suoi .tsx; con un file lui. Nel repo si prendono SOLO i file del tetto: il
 * catalogo, i test e la galleria non si toccano (e si dicono: `scartati`).
 */
export function fileDellaCorsa(bersaglio = null, { radice = RADICE, cwd = process.cwd() } = {}) {
  if (!bersaglio) return { file: fileDelTetto().map((f) => ({ ...f, pieno: join(radice, f.rel) })).sort((a, b) => (a.rel < b.rel ? -1 : 1)), scartati: 0 }
  const pieno = resolve(cwd, bersaglio)
  if (!existsSync(pieno)) throw new Error(`non trovo ${bersaglio}`)
  const nelRepo = pieno === radice || pieno.startsWith(`${radice}/`)
  const delTetto = new Set(fileDelTetto().map((f) => f.rel))
  const file = []
  let scartati = 0
  const prendi = (p) => {
    if (!p.endsWith('.tsx')) return
    const rel = nelRepo ? relative(radice, p) : p
    if (nelRepo && !delTetto.has(rel)) scartati++
    else file.push({ rel, pieno: p, testo: readFileSync(p, 'utf8') })
  }
  const scendi = (p) => {
    if (!statSync(p).isDirectory()) return prendi(p)
    for (const nome of readdirSync(p).sort()) scendi(join(p, nome))
  }
  scendi(pieno)
  return { file: file.sort((a, b) => (a.rel < b.rel ? -1 : 1)), scartati }
}

/**
 * Una corsa del codemod: `--prova` (non scrive niente) o `--applica` (scrive
 * i file toccati e ricalcola tetto-ui.json con le regole della guardia). Il
 * tetto di prima è quello di tetto-ui.json (il numero ufficiale), così vale
 * anche per un lotto.
 */
export function corsa({ applica = false, bersaglio = null, radice = RADICE } = {}) {
  const vocab = vocabolarioDiTesto(radice)
  const { file, scartati } = fileDellaCorsa(bersaglio, { radice })
  const perFile = file.map((f) => {
    const { testo: dopo, ...esito } = sostituisci(f.testo, { file: f.rel, radice, vocab })
    const cambiato = dopo !== f.testo
    if (applica && cambiato) writeFileSync(f.pieno, dopo)
    return { file: f.rel, area: areaDi(f.rel), cambiato, ...esito, testo: dopo }
  })
  // il tetto di prima è il numero ufficiale di tetto-ui.json (vale anche per un lotto); di dopo, solo applicando, è quello ricalcolato
  const prima = readFileSync(join(radice, TETTO_JSON), 'utf8')
  const tettoPrima = JSON.parse(prima).__totale
  if (!applica) return { regola: REGOLA, applica, bersaglio, perFile, scartati, scritti: 0, tettoJson: { prima: tettoPrima, dopo: null, riscritto: false } }
  const dopo = jsonDelTetto(tettoRicalcolato(JSON.parse(prima)))
  if (dopo !== prima) writeFileSync(join(radice, TETTO_JSON), dopo)
  return {
    regola: REGOLA, applica, bersaglio, perFile, scartati,
    scritti: perFile.filter((f) => f.cambiato).length,
    tettoJson: { prima: tettoPrima, dopo: JSON.parse(dopo).__totale, riscritto: dopo !== prima }
  }
}

/** Il riepilogo a schermo: le cifre, per area e per file, poi l'elenco delle saltate. */
export function riepilogo(esito) {
  const r = []
  const con = esito.perFile.filter((f) => f.sostituzioni.length)
  const quante = con.reduce((s, f) => s + f.sostituzioni.length, 0)
  const calo = esito.perFile.reduce((s, f) => s + f.tettoPrima - f.tettoDopo, 0)
  const prima = esito.tettoJson.prima
  r.push(`codemod «${esito.regola}» — ${esito.applica ? 'APPLICA' : 'PROVA'} su ${esito.bersaglio ?? 'tutto il tetto'}${esito.applica ? '' : ' (non scrive niente)'}`)
  r.push(`${quante} sostituzioni in ${con.length} file su ${esito.perFile.length} · tetto ${prima} → ${esito.tettoJson.dopo ?? prima - calo} (−${calo})`)
  if (esito.scartati) r.push(`${esito.scartati} .tsx fuori dal tetto non si toccano (catalogo, test, galleria)`)
  r.push('per area: ' + AREE.map((a) => { const fs = con.filter((f) => f.area === a.nome); return `${a.nome} ${fs.reduce((s, f) => s + f.sostituzioni.length, 0)} (−${fs.reduce((s, f) => s + f.tettoPrima - f.tettoDopo, 0)})` }).join(' · '))
  r.push('per file:')
  for (const f of con) r.push(`  ${f.file}  ${f.sostituzioni.length}  −${f.tettoPrima - f.tettoDopo}`)
  const saltate = esito.perFile.flatMap((f) => f.saltate.map((s) => ({ file: f.file, ...s })))
  // il motivo, senza i dettagli (le classi, il componente di Lingui): per contare — il più frequente prima, a parità in ordine di nome
  const motivoDi = (s) => s.saltata.replace(/\s*[(=:].*$/, '').replace(/^classi fuori vocabolario.*/, 'classi fuori vocabolario')
  const perMotivo = new Map()
  for (const s of saltate) perMotivo.set(motivoDi(s), (perMotivo.get(motivoDi(s)) ?? 0) + 1)
  r.push(`saltate ${saltate.length}: ` + ([...perMotivo].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([m, n]) => `${m} ${n}`).join(' · ') || 'nessuna'))
  r.push('elenco delle saltate (file:riga · motivo · l\'elemento):')
  for (const s of saltate) r.push(`  ${s.file}:${s.riga}  ${s.saltata}  —  ${s.sorgente}`)
  if (esito.applica) {
    r.push(`scritti ${esito.scritti} file`)
    r.push(`tetto-ui.json ${esito.tettoJson.riscritto ? `riscritto: ${prima} → ${esito.tettoJson.dopo}` : `già giusto: ${esito.tettoJson.dopo}`}`)
  }
  return `${r.join('\n')}\n`
}

function main() {
  const args = process.argv.slice(2)
  const i = args.findIndex((a) => a === '--prova' || a === '--applica')
  if (i === -1 || args.slice(i + 1).some((a) => a.startsWith('--'))) {
    console.error('uso: node scripts/migrazione/codemod.mjs (--prova [cartella|file] | --applica <cartella|file>)')
    process.exit(2)
  }
  const applica = args[i] === '--applica'
  const bersaglio = args[i + 1] ?? null
  if (applica && !bersaglio) {
    console.error('--applica vuole una cartella o un file: il tetto intero si applica un lotto per area (M3)')
    process.exit(2)
  }
  try {
    process.stdout.write(riepilogo(corsa({ applica, bersaglio })))
  } catch (e) {
    console.error(`codemod: ${e.message}`)
    process.exit(1)
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main()
