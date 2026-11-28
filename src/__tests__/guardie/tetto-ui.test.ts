// C4 (fase linguaggio): IL TETTO — la guardia. Le regole (quali file si
// contano, quali classi sono visive, dove si cercano nel sorgente) stanno in
// tetto-regole.ts e la guardia le importa: le importa anche la mappa della
// fase migrazione-catalogo (scripts/migrazione/mappa.mjs), che deve contare le
// stesse occorrenze. Cambiare una regola qui dentro non si può: si cambia là.
//
// Fuori da components/ui/ non si disegna: le pagine si compongono con gli
// oggetti del catalogo. Convertire tutto in una fase non è realistico, così le
// violazioni si CONTANO e il numero può solo scendere: il test confronta i
// numeri di oggi con il budget scritto in tetto-ui.json (per file e totale) e
// fallisce se un file SUPERA il suo numero o se compare un file NUOVO con
// violazioni. Ogni fase di conversione abbassa il tetto e aggiorna il json
// NELLO STESSO COMMIT (il test suggerisce i numeri nuovi).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileDelTetto, violazioniDi } from './tetto-regole'
import { RADICE } from './sorgenti'

const tettoJson = JSON.parse(readFileSync(join(RADICE, 'src/__tests__/guardie/tetto-ui.json'), 'utf8')) as Record<string, number>

describe('C4: il tetto — fuori da components/ui/ non si disegna (e il numero può solo scendere)', () => {
  it('nessun file SUPERA il suo numero, nessun file NUOVO con violazioni, il totale non cresce', () => {
    const conti = new Map<string, number>()
    let totale = 0
    for (const f of fileDelTetto()) {
      const n = violazioniDi(f.testo)
      conti.set(f.rel, n)
      totale += n
    }
    const problemi: string[] = []
    for (const [file, n] of conti) {
      const budget = tettoJson[file]
      if (budget === undefined) {
        if (n > 0) problemi.push(`NUOVO ${file}: ${n} violazioni (non sta nel tetto: aggiungilo con il suo numero, o convertilo)`)
      } else if (n > budget) {
        problemi.push(`${file}: ${n} > ${budget} (il tetto si ABBASSA converting, non si alza)`)
      }
    }
    // i file nel json che non esistono più: il budget esce (il json si pulisce nello stesso commit)
    for (const file of Object.keys(tettoJson)) {
      if (file !== '__totale' && !conti.has(file)) problemi.push(`${file}: sta nel tetto ma il file non esiste più`)
    }
    const budgetTotale = tettoJson.__totale ?? 0
    if (totale > budgetTotale) problemi.push(`TOTALE ${totale} > ${budgetTotale}`)
    expect(problemi, `tetto-ui.json — numeri di oggi:\n${[...conti].filter(([, n]) => n > 0).map(([f, n]) => `  ${JSON.stringify(f)}: ${n}`).join('\n')}\ntotale: ${totale}\n`).toEqual([])
  })
})
