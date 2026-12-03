// La decisione di --approva della galleria (scripts/galleria.mjs), PURA: quali
// catture si copiano in approvate/ e quali nomi sono le scene della corsa.
// Sta in un modulo suo perché galleria.mjs all'import AVVIA la galleria: un
// test non può importarlo. L'esecuzione (applicaApprovazione) riceve le
// cartelle: nella galleria sono quelle vere, nel test sono finte.
//
// UNA porta sola per tutte le scene (`vuole`): con --solo si tocca SOLO ciò
// che l'elenco nomina. Il difetto (fase cartelle-mac, tappa 6, trovato dal
// revisore): la GUIDA si cattura sempre, come scena d'apertura, e --approva la
// metteva nell'elenco senza passare da --solo — `--solo card-scrivi-file
// --approva tutte` ha approvato anche guida-chiaro.png e guida-scuro.png. Ora
// la guida d'apertura si approva solo se --solo la nomina (o nella corsa
// intera, dove --approva la prende come prima).
import { copyFileSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'

/**
 * @param {object} x
 * @param {{ id: string, catture: string[] }[]} x.pages le scene della galleria dopo il setup, ognuna coi nomi delle sue catture che ESISTONO in .catture/
 * @param {{ id: string, catture: string[] } | null} x.guida la scena d'apertura (si cattura sempre, prima del setup), allo stesso modo
 * @param {string[] | null} x.solo l'elenco di --solo (null: corsa intera)
 * @param {'tutte' | string[]} x.approva l'elenco di --approva
 * @returns {{ copiate: string[], valide: string[] }} copiate: le catture da copiare in approvate/; valide: i nomi delle scene della corsa
 */
export const pianoApprovazione = ({ pages, guida, solo, approva }) => {
  const vuole = (p) => !solo || solo.includes(p.id)
  const copiate = []
  const valide = []
  for (const page of pages.concat(guida ? [guida] : []).filter(vuole)) {
    for (const nome of page.catture) {
      valide.push(nome)
      if (approva === 'tutte' || approva.includes(page.id)) copiate.push(nome)
    }
  }
  return { copiate, valide }
}

/**
 * Esegue il piano: copia le catture in approvate/ (SOPRASCRIVENDO quelle
 * vecchie: «rigenera tutte» deve poterle rifare) e, solo quando `togliOrfane`,
 * toglie le ORFANE — le approvate di scene fuori dalle `valide`.
 * @param {object} x
 * @param {{ copiate: string[], valide: string[] }} x.piano quello di pianoApprovazione
 * @param {string} x.catture la cartella delle catture (.catture/)
 * @param {string} x.approvate la cartella delle approvate (approvate/)
 * @param {boolean} x.togliOrfane true solo dalla corsa intera
 * @returns {{ copiate: string[], rimosse: string[] }}
 */
export const applicaApprovazione = ({ piano, catture, approvate, togliOrfane }) => {
  const copiate = []
  for (const nome of piano.copiate) {
    copyFileSync(join(catture, nome), join(approvate, nome))
    copiate.push(nome)
  }
  const rimosse = togliOrfane ? readdirSync(approvate).filter((f) => f.endsWith('.png') && !piano.valide.includes(f)) : []
  for (const f of rimosse) rmSync(join(approvate, f))
  return { copiate, rimosse }
}
