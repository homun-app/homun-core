// Fase migrazione-catalogo: fa caricare a Node, dagli script, i moduli .ts
// delle guardie (tetto-regole.ts). Node toglie i tipi da solo, ma coi moduli ES
// chiede l'estensione nel percorso, e nei sorgenti del repo si scrive
// './sorgenti' — come vuole tsc, che qui non ha allowImportingTsExtensions.
// L'aggancio prova il percorso com'è e, se il file manca, con '.ts' in coda.
// Vale solo per chi lo importa: i moduli .ts vanno chiesti DOPO, con un
// import() dinamico (l'albero dei import statici è già tutto risolto quando
// questo modulo viene eseguito).
import { registerHooks } from 'node:module'

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context)
    } catch (e) {
      if (e?.code === 'ERR_MODULE_NOT_FOUND' && specifier.startsWith('.') && context.parentURL?.endsWith('.ts')) return nextResolve(`${specifier}.ts`, context)
      throw e
    }
  }
})
