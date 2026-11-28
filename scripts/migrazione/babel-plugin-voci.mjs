// Fase migrazione-catalogo (M4a): il plugin babel dei RITAGLI VERI. Aggiunge
// `data-voce="file:riga"` agli elementi delle voci (docs/migrazione/ruoli.json),
// così la corsa dei ritagli li trova nel DOM vero e li fotografa uno per uno.
// SOLO per quella corsa: entra nel build di un'app in una cartella temporanea
// (scripts/migrazione/ritagli.config.mjs), mai in out/ del repo. Senza la
// mappa — o su un elemento che non è una voce — non tocca niente: il codice
// generato è identico byte per byte.
import tipi from '@babel/types'

/** Le voci come le cerca il plugin: per file (dalla radice del repo) le righe, ognuna col tag e l'etichetta della voce. */
export function mappaDelleVoci(dati) {
  const mappa = {}
  for (const v of dati.voci) {
    const file = `src/renderer/src/${v.file}`
    mappa[file] ??= {}
    mappa[file][v.riga] = { tag: v.tag, etichetta: `${v.file}:${v.riga}` }
  }
  return mappa
}

/** Il file di cui babel sta leggendo il codice, com'è scritto nella mappa: stesso percorso, o quello com'è visto dal build (con un prefisso). */
export const righeDelFile = (mappa, filename) => Object.entries(mappa ?? {}).find(([f]) => filename === f || filename?.endsWith(`/${f}`))?.[1]

/**
 * L'etichetta «file:riga» di un elemento, oppure null se non è una voce. La
 * riga è quella in cui apre il tag: la stessa che conta mappa.mjs (e
 * ruoli.mjs); e il tag è quello della voce, perché sulla stessa riga può
 * aprirne un altro. Un nodo senza posizione non è una voce: lo creano le
 * altre trasformazioni (la macro di Lingui gira nella stessa traversata).
 */
export const etichettaDi = (mappa, filename, nodo) => {
  const voce = nodo?.loc ? righeDelFile(mappa, filename)?.[nodo.loc.start.line] : null
  return voce && nodo.name?.name === voce.tag ? voce.etichetta : null
}

/**
 * Il plugin. `mappa` è quella di mappaDelleVoci (è il SECONDO argomento: il primo è api).
 */
export default function voci(_api, { mappa = {} } = {}) {
  return {
    name: 'sandbot-data-voce',
    visitor: {
      // in Babel 7 anche l'elemento autochiudente è un JSXOpeningElement (con selfClosing)
      JSXOpeningElement(path, stato) {
        const etichetta = etichettaDi(mappa, stato.file.opts.filename, path.node)
        if (!etichetta) return
        path.node.attributes.push(tipi.jsxAttribute(tipi.jsxIdentifier('data-voce'), tipi.stringLiteral(etichetta)))
      }
    }
  }
}
