// Fase migrazione-catalogo (M4a): il config del build dei RITAGLI. Prende il
// config VERO dell'app (electron.vite.config.ts) e mette nella pipeline babel
// del renderer — la stessa, nello stesso punto e con lo stesso include — il
// plugin dei ritagli accanto alla macro di Lingui. Vale SOLO per la corsa, e
// il build esce in una cartella temporanea:
//   node_modules/.bin/electron-vite build --config scripts/migrazione/ritagli.config.mjs --outDir <T>/out
// L'app di produzione non lo usa: in out/ del repo il marcatore non entra mai.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import babel from '@rolldown/plugin-babel'
import voci, { mappaDelleVoci } from './babel-plugin-voci.mjs'

export const RADICE = join(import.meta.dirname, '..', '..')
export const NOME_BABEL = '@rolldown/plugin-babel'
export const LINGUI = '@lingui/babel-plugin-lingui-macro'
/** L'include della pipeline babel del renderer: deve restare quello di electron.vite.config.ts (lo prova il test). */
export const INCLUDE_RENDERER = ['src/renderer/**/*.ts', 'src/renderer/**/*.tsx', 'src/shared/**/*.ts']

/**
 * Il config col plugin dei ritagli al posto della sola pipeline babel del
 * renderer; null se quella pipeline non c'è. Il plugin babel di rolldown è
 * una funzione ASINCRONA: nel config vero al suo posto c'è una promessa, e si
 * aspetta (Vite accetta plugin promessi; qui si sciolgono prima).
 */
export async function conRitagli(config, mappa) {
  const sostituisci = async (elenco) => {
    const fuori = []
    for (let p of elenco) {
      if (p && typeof p.then === 'function') p = await p
      if (Array.isArray(p)) fuori.push(...await sostituisci(p))
      else fuori.push(p?.name === NOME_BABEL ? await babel({ plugins: [[LINGUI], [voci, { mappa }]], include: INCLUDE_RENDERER }) : p)
    }
    return fuori
  }
  const plugins = await sostituisci(config.renderer.plugins)
  if (plugins.filter((p) => p?.name === NOME_BABEL).length !== 1) return null
  return { ...config, renderer: { ...config.renderer, plugins } }
}

/**
 * Il config vero dell'app, caricato da NODE e non impacchettato insieme a
 * questo file. Il config usa import.meta.dirname per le sue radici (src/main,
 * src/renderer…): se Vite lo bundlessa qui, quella directory diventerebbe la
 * cartella di QUESTO file e le radici andrebbero a finire sotto
 * scripts/migrazione/. Con un import dinamico da percorso calcolato Vite lo
 * lascia a Node, che legge il .ts togliendo i tipi: il config è quello vero.
 */
export const configVero = async () => {
  const nome = 'electron.vite.config.ts' // un percorso calcolato: Vite non lo vede e lo lascia a Node
  return (await import(new URL(`../../${nome}`, import.meta.url).href)).default
}

export default await conRitagli(await configVero(), mappaDelleVoci(JSON.parse(readFileSync(join(RADICE, 'docs/migrazione/ruoli.json'), 'utf8'))))
