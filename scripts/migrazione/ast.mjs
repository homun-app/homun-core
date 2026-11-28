// Fase migrazione-catalogo (M0): ciò che la mappa e la lettura del catalogo
// condividono — la lettura di un sorgente TSX e una visita dell'albero col
// padre. Il parser è @babel/parser, già in node_modules: `typescript` qui è
// la 7 (nativa) e non espone il parser in JavaScript (niente createSourceFile).
import parser from '@babel/parser'
import tipi from '@babel/types'

export const OPZIONI = { sourceType: 'module', plugins: ['typescript', 'jsx'], ranges: true }

export const leggi = (testo) => parser.parse(testo, OPZIONI)

export const èFunzione = (n) => n != null && (n.type === 'ArrowFunctionExpression' || n.type === 'FunctionExpression' || n.type === 'FunctionDeclaration')

/**
 * Il tipo di un nodo con i nomi JSX nella grafia `Jsx*`: Babel 7 li scrive
 * JSXElement, JSXAttribute… (tutto maiuscolo), Babel 8 JsxElement. Con questo
 * si confrontano sempre con 'JsxElement', 'JsxAttribute', 'JsxExpression'…
 */
export const tipoDi = (n) => n.type.replace(/^JSX/, 'Jsx')

/** Il nodo senza le parentesi che lo avvolgono. */
export const senzaParentesi = (n) => (n.type === 'ParenthesizedExpression' ? senzaParentesi(n.expression) : n)

/**
 * Visita in profondità, i figli nell'ordine del sorgente: `fn(nodo, antenati)`,
 * con `antenati` dalla radice al padre (il padre è l'ultimo). `salta` dice in
 * quali nodi non scendere — per esempio le funzioni annidate.
 */
export function scorri(radice, fn, salta = () => false, antenati = []) {
  fn(radice, antenati)
  if (salta(radice)) return
  for (const chiave of tipi.VISITOR_KEYS[radice.type] ?? []) {
    const figli = radice[chiave]
    if (Array.isArray(figli)) {
      for (const f of figli) if (f?.type) scorri(f, fn, salta, [...antenati, radice])
    } else if (figli?.type) scorri(figli, fn, salta, [...antenati, radice])
  }
}

/** Il nome del tag di un elemento JSX, com'è scritto (`div`, `Comp`, `Primitive.button`). */
export const nomeTag = (nome, testo) => {
  if (tipoDi(nome) === 'JsxIdentifier' || nome.type === 'Identifier') return nome.name
  if (tipoDi(nome) === 'JsxNamespacedName') return `${nome.namespace.name}:${nome.name.name}`
  return testo.slice(nome.start, nome.end)
}
