// Fase migrazione-catalogo (M0): le classi che gli oggetti di components/ui/
// producono DAVVERO, lette dal loro sorgente. Per ogni componente esportato si
// trova l'elemento che rende, si leggono le sue varianti (le unioni di letterali
// e i booleani delle prop) e si VALUTA la sua espressione className per ogni
// combinazione, con le funzioni vere: cn (clsx + tailwind-merge con i token di
// lib/utils) e cva. Chi scrive le classi con qualcos'altro che non si riesce a
// valutare — un pacchetto esterno, lo stato, una prop senza tipo leggibile —
// resta «non letto», col motivo: non si indovina.
import './node-ts.mjs'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { cva } from 'class-variance-authority'
import { clsx } from 'clsx'
import { cn } from '../../src/renderer/src/lib/utils.ts'
import { èFunzione, leggi, nomeTag, senzaParentesi, scorri, tipoDi } from './ast.mjs'

// le regole del tetto (quali classi sono visive, quali di disposizione): dopo l'aggancio, vedi node-ts.mjs
const { èDisposizione, èVisiva } = await import('../../src/__tests__/guardie/tetto-regole.ts')

/** Sopra questo numero di combinazioni di varianti un componente non si legge. (Text, con `as` che non cambia le classi, arriva a 8316: i prodotti restano 504.) */
export const MAX_COMBINAZIONI = 10_000

/** I valori veri dei pacchetti esterni con cui il catalogo compone le classi. */
const ESTERNI = { 'class-variance-authority': { cva }, clsx: { clsx } }

class NonLeggibile extends Error {}

const moduli = new Map()

/** Un modulo letto: le sue dichiarazioni (costanti, funzioni, tipi), gli import, i nomi esportati. */
function contesto(testo, file) {
  const mod = { file, testo, ast: leggi(testo), costanti: new Map(), funzioni: new Map(), tipi: new Map(), importati: new Map(), esportati: new Map(), cache: new Map() }
  const nomiDi = (d) =>
    d.type === 'VariableDeclaration' ? d.declarations.filter((x) => x.id.type === 'Identifier').map((x) => x.id.name)
      : d.id?.type === 'Identifier' ? [d.id.name] : []
  const dichiara = (d) => {
    if (d.type === 'VariableDeclaration') {
      for (const x of d.declarations) if (x.id.type === 'Identifier' && x.init) (èFunzione(x.init) ? mod.funzioni : mod.costanti).set(x.id.name, x.init)
    } else if (d.type === 'FunctionDeclaration' && d.id) mod.funzioni.set(d.id.name, d)
    else if (d.type === 'TSInterfaceDeclaration' || d.type === 'TSTypeAliasDeclaration') mod.tipi.set(d.id.name, d)
  }
  for (const istruzione of mod.ast.program.body) {
    if (istruzione.type === 'ImportDeclaration') {
      if (istruzione.importKind === 'type') continue
      for (const s of istruzione.specifiers) if (s.importKind !== 'type') mod.importati.set(s.local.name, { da: istruzione.source.value, nome: s.imported?.name ?? s.local.name })
    } else if (istruzione.type === 'ExportNamedDeclaration') {
      if (istruzione.declaration) {
        dichiara(istruzione.declaration)
        for (const nome of nomiDi(istruzione.declaration)) mod.esportati.set(nome, nome)
      }
      for (const s of istruzione.specifiers ?? []) mod.esportati.set(s.exported.name, s.local.name)
    } else if (istruzione.type === 'ExportDefaultDeclaration') {
      const d = istruzione.declaration
      if (d.type === 'FunctionDeclaration' && d.id) { dichiara(d); mod.esportati.set('default', d.id.name) } else { dichiara(d); mod.esportati.set('default', d.id?.name ?? 'default') }
    } else dichiara(istruzione)
  }
  moduli.set(file, mod)
  return mod
}

function moduloDa(percorso) {
  return moduli.get(percorso) ?? contesto(readFileSync(percorso, 'utf8'), percorso)
}

function risolviImport(file, da) {
  for (const suffisso of ['.tsx', '.ts', '/index.ts', '/index.tsx']) {
    const p = resolve(dirname(file), da + suffisso)
    if (existsSync(p)) return p
  }
  return null
}

/** Dove sta il valore di un nome: una dichiarazione di questo modulo o di un modulo importato con percorso relativo. */
function legameDi(nome, mod) {
  if (mod.costanti.has(nome)) return { nodo: mod.costanti.get(nome), mod }
  if (mod.funzioni.has(nome)) return { nodo: mod.funzioni.get(nome), mod }
  const imp = mod.importati.get(nome)
  if (!imp || !imp.da.startsWith('.')) return null
  const percorso = risolviImport(mod.file, imp.da)
  if (!percorso) return null
  const altro = moduloDa(percorso)
  const locale = altro.esportati.get(imp.nome)
  if (!locale || (!altro.costanti.has(locale) && !altro.funzioni.has(locale))) return null
  return { nodo: altro.costanti.get(locale) ?? altro.funzioni.get(locale), mod: altro }
}

function valoreDelLegame({ nodo, mod }, nome) {
  if (èFunzione(nodo)) return { fun: nodo, ambito: { mod } }
  if (!mod.cache.has(nome)) mod.cache.set(nome, valuta(nodo, { mod }))
  return mod.cache.get(nome)
}

/** Valuta un'espressione a valore noto: le stringhe, gli oggetti, le condizioni, le chiamate a cn e alle funzioni del modulo. */
function valuta(n, a) {
  switch (n.type) {
    case 'StringLiteral': case 'NumericLiteral': case 'BooleanLiteral': return n.value
    case 'NullLiteral': return null
    case 'Identifier': case 'JSXIdentifier': {
      if (n.name === 'undefined') return undefined
      if (Object.hasOwn(a.valori ?? {}, n.name)) return a.valori[n.name]
      if (a.locali?.has(n.name)) {
        if (!a.cache.has(n.name)) a.cache.set(n.name, valuta(a.locali.get(n.name), a))
        return a.cache.get(n.name)
      }
      const imp = a.mod.importati.get(n.name)
      if (imp && ESTERNI[imp.da]?.[imp.nome]) return ESTERNI[imp.da][imp.nome]
      const legame = legameDi(n.name, a.mod)
      if (!legame) throw new NonLeggibile(`«${n.name}» non ha un valore leggibile`)
      return valoreDelLegame(legame, n.name)
    }
    case 'TemplateLiteral': {
      // anche con espressioni: a valore noto si interpolano come fa JavaScript
      let testo = n.quasis[0].value.cooked
      n.expressions.forEach((e, i) => { testo += String(valuta(e, a)) + n.quasis[i + 1].value.cooked })
      return testo
    }
    case 'TSAsExpression': case 'TSTypeAssertion': case 'TSNonNullExpression': case 'TSInstantiationExpression': case 'ParenthesizedExpression': case 'ChainExpression':
      return valuta(n.expression, a)
    case 'UnaryExpression':
      if (n.operator === '!') return !valuta(n.argument, a)
      throw new NonLeggibile(`operatore non leggibile: ${n.operator}`)
    case 'BinaryExpression': {
      const f = OPERATORI[n.operator]
      if (!f) throw new NonLeggibile(`operatore non leggibile: ${n.operator}`)
      return f(valuta(n.left, a), valuta(n.right, a))
    }
    case 'LogicalExpression': {
      const x = valuta(n.left, a)
      if (n.operator === '&&') return x ? valuta(n.right, a) : x
      if (n.operator === '||') return x || valuta(n.right, a)
      return x ?? valuta(n.right, a)
    }
    case 'ConditionalExpression': return valuta(n.test, a) ? valuta(n.consequent, a) : valuta(n.alternate, a)
    case 'ObjectExpression': {
      const o = {}
      for (const p of n.properties) {
        if (p.type === 'SpreadElement') Object.assign(o, valuta(p.argument, a))
        else if (p.type === 'ObjectProperty') o[p.computed ? valuta(p.key, a) : p.key.name ?? String(p.key.value)] = valuta(p.value, a)
        else throw new NonLeggibile(`proprietà non leggibile: ${p.type}`)
      }
      return o
    }
    case 'ArrayExpression': {
      const o = []
      for (const e of n.elements) { if (e == null) continue; if (e.type === 'SpreadElement') o.push(...valuta(e.argument, a)); else o.push(valuta(e, a)) }
      return o
    }
    case 'MemberExpression': case 'OptionalMemberExpression': {
      const o = valuta(n.object, a)
      if (o == null) return undefined
      return o[n.computed ? valuta(n.property, a) : n.property.name]
    }
    case 'CallExpression': case 'OptionalCallExpression': {
      const args = []
      for (const arg of n.arguments) { if (arg.type === 'SpreadElement') args.push(...valuta(arg.argument, a)); else args.push(valuta(arg, a)) }
      if (n.callee.type === 'Identifier' && n.callee.name === 'cn') return cn(...args)
      const f = valuta(n.callee, a)
      if (typeof f === 'function') return f(...args)
      if (f?.fun) return applica(f, args)
      throw new NonLeggibile(`chiamata non leggibile: ${n.callee.type}`)
    }
    default: throw new NonLeggibile(`espressione non leggibile: ${n.type}`)
  }
}

const OPERATORI = {
  '+': (x, y) => x + y, '-': (x, y) => x - y, '*': (x, y) => x * y, '/': (x, y) => x / y, '%': (x, y) => x % y,
  '===': (x, y) => x === y, '!==': (x, y) => x !== y, '==': (x, y) => x == y, '!=': (x, y) => x != y,
  '<': (x, y) => x < y, '>': (x, y) => x > y, '<=': (x, y) => x <= y, '>=': (x, y) => x >= y
}

/** Le `const` in cima al corpo di una funzione: le valuta solo se la classe le nomina. */
function raccogliLocali(corpo, a) {
  if (corpo.type !== 'BlockStatement') return
  for (const istruzione of corpo.body) {
    if (istruzione.type !== 'VariableDeclaration') continue
    for (const d of istruzione.declarations) if (d.id.type === 'Identifier' && d.init) a.locali.set(d.id.name, d.init)
  }
}

function applica({ fun, ambito }, args) {
  const a = { mod: ambito.mod, valori: {}, locali: new Map(), cache: new Map() }
  fun.params.forEach((p, i) => legaParametro(p, args[i], a, ambito))
  raccogliLocali(fun.body, a)
  if (fun.body.type !== 'BlockStatement') return valuta(fun.body, a)
  const [prima, ...resto] = fun.body.body
  if (resto.length || prima.type !== 'ReturnStatement' || !prima.argument) throw new NonLeggibile('il corpo della funzione non è un solo `return`')
  return valuta(prima.argument, a)
}

function legaParametro(p, valore, a, esterno) {
  if (p.type === 'Identifier') a.valori[p.name] = valore
  else if (p.type === 'AssignmentPattern') legaParametro(p.left, valore === undefined ? valuta(p.right, esterno) : valore, a, esterno)
  else if (p.type === 'ObjectPattern') legaOggetto(p, valore ?? {}, a, esterno)
  else throw new NonLeggibile(`parametro non leggibile: ${p.type}`)
}

function legaOggetto(pattern, oggetto, a, esterno) {
  for (const p of pattern.properties) {
    if (p.type === 'RestElement') continue
    let chiave, bersaglio
    if (p.type === 'ObjectProperty') { chiave = p.computed ? valuta(p.key, esterno) : p.key.name ?? String(p.key.value); bersaglio = p.value } else { chiave = p.left.name; bersaglio = p }
    const v = oggetto?.[chiave]
    if (bersaglio.type === 'AssignmentPattern') legaParametro(bersaglio.left, v === undefined ? valuta(bersaglio.right, esterno) : v, a, esterno)
    else legaParametro(bersaglio, v, a, esterno)
  }
}

/** Le proprietà di un tipo (letterale, intersezione, interfaccia o alias del modulo). */
function propsDi(tipo, mod, visti) {
  const props = new Map()
  if (!tipo || visti.has(tipo)) return props
  visti.add(tipo)
  // un alias (`type P = …`): le proprietà di ciò a cui è uguale (le sue parti generiche, come `AttributiDi<TAG>`, non ne hanno di leggibili)
  if (tipo.type === 'TSTypeAliasDeclaration') return propsDi(tipo.typeAnnotation, mod, visti)
  const membri = tipo.members ?? (Array.isArray(tipo.body) ? tipo.body : [])  // TSTypeLiteral.members · TSInterfaceBody.body
  for (const m of membri) if (m.type === 'TSPropertySignature' && m.typeAnnotation) props.set(m.key.name ?? String(m.key.value), m.typeAnnotation.typeAnnotation)
  if (tipo.type === 'TSIntersectionType') for (const parte of tipo.types) for (const [k, v] of propsDi(parte, mod, visti)) if (!props.has(k)) props.set(k, v)
  if (tipo.type === 'TSTypeReference' && tipo.typeName.type === 'Identifier') {
    for (const [k, v] of propsDi(mod.tipi.get(tipo.typeName.name), mod, visti)) if (!props.has(k)) props.set(k, v)
  }
  if (tipo.type === 'TSInterfaceDeclaration') {
    // l'interfaccia: prima ciò che estende, poi le sue proprietà (che vincono)
    for (const esteso of tipo.extends ?? []) for (const [k, v] of propsDi(esteso, mod, visti)) if (!props.has(k)) props.set(k, v)
    for (const [k, v] of propsDi(tipo.body, mod, visti)) props.set(k, v)
  }
  return props
}

/** I valori di un tipo quando si possono elencare: un'unione di letterali, un booleano, un alias dell'uno o dell'altro. Altrimenti null. */
function valoriDiTipo(nodo, mod, visti) {
  if (!nodo || visti.has(nodo)) return null
  visti.add(nodo)
  switch (nodo.type) {
    case 'TSUnionType': { const vs = nodo.types.map((t) => valoriDiTipo(t, mod, visti)); return vs.every(Boolean) ? vs.flat() : null }
    case 'TSLiteralType': return nodo.literal.type === 'StringLiteral' || nodo.literal.type === 'NumericLiteral' ? [nodo.literal.value] : null
    case 'TSBooleanKeyword': return [false, true]
    case 'TSParenthesizedType': return valoriDiTipo(nodo.typeAnnotation, mod, visti)
    case 'TSTypeReference': {
      const d = nodo.typeName.type === 'Identifier' ? mod.tipi.get(nodo.typeName.name) : null
      return d?.type === 'TSTypeAliasDeclaration' ? valoriDiTipo(d.typeAnnotation, mod, visti) : null
    }
    default: return null
  }
}

/** Le varianti di un componente: le prop con valori elencabili, col loro default. */
function variantiDi(fn, mod) {
  const out = { pattern: null, nomi: [], valori: {}, defaults: {} }
  const p = fn.params[0]
  if (!p) return out
  const pattern = p.type === 'AssignmentPattern' ? p.left : p
  out.pattern = pattern
  const props = propsDi(pattern.typeAnnotation?.typeAnnotation, mod, new Set())
  const lega = (nome, defaultNode) => {
    out.nomi.push(nome)
    out.defaults[nome] = undefined
    if (defaultNode) { try { out.defaults[nome] = valuta(defaultNode, { mod }) } catch { /* default non leggibile: vale come non dato */ } }
  }
  if (pattern.type === 'ObjectPattern') {
    for (const p of pattern.properties) {
      if (p.type === 'ObjectProperty' && !p.computed) lega(p.key.name ?? String(p.key.value), p.value.type === 'AssignmentPattern' ? p.value.right : null)
      else if (p.type === 'AssignmentPattern' && p.left.type === 'Identifier') lega(p.left.name, p.right)
    }
  } else if (pattern.type === 'Identifier') for (const nome of props.keys()) lega(nome, null)
  // un generico della funzione (`TAG extends TextTag`) vale come il suo vincolo: è così che si legge `as?: TAG`
  const tipi = new Map(mod.tipi)
  for (const p of fn.typeParameters?.params ?? []) if (p.constraint) tipi.set(p.name, { type: 'TSTypeAliasDeclaration', typeAnnotation: p.constraint })
  for (const nome of out.nomi) {
    const valori = valoriDiTipo(props.get(nome), { tipi }, new Set())
    // senza default si prova anche «non data» (undefined): è il prodotto col nome dell'oggetto solo
    if (valori) out.valori[nome] = out.defaults[nome] === undefined ? [undefined, ...valori] : valori
  }
  return out
}

function cartesiani(liste, i = 0, preso = {}, out = []) {
  if (i === liste.length) { out.push({ ...preso }); return out }
  for (const v of liste[i].valori) { preso[liste[i].nome] = v; cartesiani(liste, i + 1, preso, out) }
  return out
}

/** Il nome del tag è un riferimento da valutare (`Comp`, `Primitive.button`), non un elemento (`div`)? In JSX lo dice l'iniziale. */
const èRiferimento = (nome) => tipoDi(nome) === 'JsxMemberExpression' || (tipoDi(nome) === 'JsxIdentifier' && /^[A-Z$_]/.test(nome.name))

const omessa = (v, d) => v === d || (v == null && d == null) || (v === false && d == null)

const etichettaDi = (nomi, combo, defaults) =>
  nomi.filter((k) => !omessa(combo[k], defaults[k])).map((k) => (combo[k] === true ? k : combo[k] === false ? `${k}={false}` : `${k}=${JSON.stringify(combo[k])}`)).join(' ')

/** L'insieme ordinato delle classi di una stringa: la chiave con cui si confrontano. */
export const chiaveClassi = (cls) => [...new Set(cls.split(/\s+/).filter(Boolean))].sort().join(' ')

/** L'elemento che il componente rende: l'unico `return <…>` del suo corpo (non scende nelle funzioni annidate). */
function radiceDi(fn) {
  const ritorni = []
  if (fn.body.type === 'BlockStatement') {
    scorri(fn.body, (n) => {
      const arg = n.type === 'ReturnStatement' && n.argument ? senzaParentesi(n.argument) : null
      if (arg && (tipoDi(arg) === 'JsxElement' || tipoDi(arg) === 'JsxFragment')) ritorni.push(arg)
    }, (n) => èFunzione(n))
  } else {
    const b = senzaParentesi(fn.body)
    if (tipoDi(b) === 'JsxElement' || tipoDi(b) === 'JsxFragment') ritorni.push(b)
  }
  return ritorni.length === 1 ? ritorni[0] : { quante: ritorni.length, nessuna: ritorni.length === 0 }
}

function analizzaComponente(nome, fn, mod) {
  const radice = radiceDi(fn)
  if (radice.quante !== undefined) return radice.nessuna ? null : { nome, file: mod.file, stato: 'non letto', motivo: `restituisce ${radice.quante} elementi, non uno`, tag: null, prodotti: [] }
  const esito = { nome, file: mod.file, stato: 'letto', motivo: null, tag: null, prodotti: [] }
  const apertura = tipoDi(radice) === 'JsxElement' ? radice.openingElement : radice
  const tagNodo = apertura.name
  const attr = apertura.attributes.find((a) => tipoDi(a) === 'JsxAttribute' && a.name.name === 'className')
  if (!attr?.value) { esito.stato = 'senza classi'; esito.tag = nomeTag(tagNodo, mod.testo); return esito }
  const { pattern, nomi, valori, defaults } = variantiDi(fn, mod)
  const liste = nomi.filter((k) => valori[k]).map((k) => ({ nome: k, valori: valori[k] }))
  const quante = liste.reduce((n, l) => n * l.valori.length, 1)
  if (quante > MAX_COMBINAZIONI) return { ...esito, stato: 'non letto', motivo: `troppe varianti (${quante})` }
  const fissa = attr.value.type === 'StringLiteral'
  const prodotti = new Map()
  let errore = null
  // il tag di default: quello che rende la combinazione scritta con meno prop esplicite (`as` non dato)
  let tagDefault = null
  let minEsplicite = Infinity
  for (const combo of fissa ? [{}] : cartesiani(liste)) {
    const a = { mod, valori: { className: '', ...combo }, locali: new Map(), cache: new Map() }
    raccogliLocali(fn.body, a)
    if (pattern?.type === 'Identifier') a.valori[pattern.name] = { className: '', ...combo }
    try {
      const cls = fissa ? attr.value.value : valuta(attr.value.expression, a)
      if (typeof cls !== 'string' && typeof cls !== 'number') throw new NonLeggibile('le classi non sono una stringa')
      // il tag è un elemento (div) o un riferimento (Comp, Primitive.button): il riferimento si valuta
      let tag = nomeTag(tagNodo, mod.testo)
      if (èRiferimento(tagNodo)) {
        tag = null
        try { tag = valuta(tagNodo, a) } catch { /* dipende da ciò che non si legge: resta ignoto */ }
        if (typeof tag !== 'string') tag = null
      }
      const chiave = chiaveClassi(String(cls))
      const esplicite = liste.filter((l) => !omessa(combo[l.nome], defaults[l.nome])).length
      const visto = prodotti.get(chiave)
      const prodotto = { etichetta: etichettaDi(nomi, combo, defaults), props: Object.fromEntries(liste.filter((l) => !omessa(combo[l.nome], defaults[l.nome])).map((l) => [l.nome, combo[l.nome]])), tag, esplicite }
      // lo stesso insieme di classi con più tag (una prop `as`, M1 di migrazione-catalogo): UN prodotto, con tutti i tag che lo rendono;
      // il rappresentante è chi dà quelle classi con meno prop esplicite
      if (!visto) prodotti.set(chiave, { classi: chiave ? chiave.split(' ') : [], ...prodotto, tags: new Set([tag]) })
      else {
        visto.tags.add(tag)
        if (esplicite < visto.esplicite) Object.assign(visto, prodotto)
      }
      if (tag != null && esplicite < minEsplicite) { tagDefault = tag; minEsplicite = esplicite }
    } catch (e) { errore ??= e.message }
  }
  if (!prodotti.size) return { ...esito, tag: èRiferimento(tagNodo) ? null : nomeTag(tagNodo, mod.testo), stato: 'non letto', motivo: errore }
  // di ogni prodotto: le classi visive (l'ordine della guardia: non di disposizione) e tutte quelle fuori la disposizione; i tag con cui si rende
  esito.prodotti = [...prodotti.values()].map(({ esplicite, tags, ...p }) => ({ ...p, tags: [...tags].sort(), visive: p.classi.filter((c) => !èDisposizione(c) && èVisiva(c)), proprie: p.classi.filter((c) => !èDisposizione(c)) }))
  // il tag dell'oggetto è quello di default; `tags` di ogni prodotto sono tutti quelli con cui si rende
  esito.tag = tagDefault ?? esito.prodotti[0].tag
  if (errore) { esito.stato = 'parziale'; esito.motivo = `${errore} (in ${prodotti.size} prodotti letti su ${quante} combinazioni)` }
  return esito
}

/**
 * I componenti esportati da un sorgente del catalogo e i prodotti di ciascuno:
 * per ogni variante l'insieme ordinato delle classi che rende. `stato` è
 * 'letto', 'parziale' (qualche combinazione non si è potuta valutare), 'non
 * letto' (col motivo) oppure 'senza classi' (l'elemento non ha className).
 */
export function prodottiDelSorgente(testo, file = join('<memoria>', 'catalogo.tsx')) {
  const mod = contesto(testo, file)
  const out = []
  for (const [esportato, locale] of mod.esportati) {
    const fn = mod.funzioni.get(locale)
    if (èFunzione(fn)) { const esito = analizzaComponente(esportato, fn, mod); if (esito) out.push(esito) }
  }
  return out
}

/** Tutto il catalogo: components/ui/, un oggetto per componente esportato, i percorsi relativi a `radice`. */
export function classiDelCatalogo(radice, cartella = 'src/renderer/src/components/ui') {
  const dir = join(radice, cartella)
  const oggetti = []
  for (const nome of readdirSync(dir).filter((f) => f.endsWith('.tsx')).sort()) {
    for (const oggetto of prodottiDelSorgente(readFileSync(join(dir, nome), 'utf8'), join(dir, nome))) oggetti.push({ ...oggetto, file: `${cartella}/${nome}` })

  }
  return oggetti
}
