// Fase migrazione-catalogo (M2): LA PROVA PER COSTRUZIONE. Per OGNI voce che
// la regola sostituirebbe nel repo — le stesse che conta `--prova`, lette con
// la stessa funzione — l'elemento di prima e il Text di dopo, resi con
// react-dom/server, devono essere lo stesso elemento: tag, insieme delle
// classi, attributi (equivale.ts). Resta nel repo e copre M3, lotto per lotto:
// man mano che le pagine passano a Text le voci calano, e quando sono zero la
// prova resta verde (non c'è più niente da sostituire). Le combinazioni che
// invece il repo smette di offrire le coprono i file d'esempio di
// codemod.test.ts e i test di Text.
//
// In più, sul repo intero e in memoria (non scrive niente): la seconda corsa
// non cambia una riga, e il tetto scende esattamente di quante classi visive
// escono. Il testo di dopo lo rilegge il parser dentro `sostituisci`.
import { describe, expect, it } from 'vitest'
import { join } from 'node:path'
import { corsa, sostituisci } from '../migrazione/codemod.mjs'
import { differenzaPer } from './equivale'

const ROOT = join(import.meta.dirname, '..', '..')

describe('M2 (migrazione-catalogo): la prova per costruzione — ogni voce del repo', () => {
  const esito = corsa({ applica: false, radice: ROOT })
  const voci = esito.perFile.flatMap((f) => f.sostituzioni.map((s) => ({ file: f.file, ...s })))

  it('l’elemento di prima e il Text di dopo (letto dal testo di dopo) rendono lo stesso tag, lo stesso insieme di classi, gli stessi attributi', () => {
    expect(esito.applica).toBe(false)
    const diverse = voci
      .map((v) => ({ file: v.file, riga: v.riga, testo: esito.perFile.find((f) => f.file === v.file)!.testo, v }))
      .map(({ file, riga, testo, v }) => ({ dove: `${file}:${riga}`, differenza: differenzaPer(v, testo) }))
      .filter((x) => x.differenza)
      .map((x) => `  ${x.dove} — ${x.differenza}`)
    expect(diverse, `voci confrontate: ${voci.length}; diverse: ${diverse.length}\n${diverse.slice(0, 10).join('\n')}`).toEqual([])
    // e il tag che Text rende è quello che l'elemento aveva
    expect(voci.filter((v) => v.dopo.props.as !== undefined && v.dopo.props.as !== v.prima.tag).map((v) => `${v.file}:${v.riga}`)).toEqual([])
  })

  it('sul repo intero, in memoria: la seconda corsa non cambia una riga, il tetto scende di quante classi visive escono', () => {
    const problemi = []
    for (const f of esito.perFile) {
      const seconda = sostituisci(f.testo, { file: f.file, radice: ROOT })
      if (seconda.testo !== f.testo) problemi.push(`${f.file}: la seconda corsa cambia ancora il testo`)
      if (seconda.sostituzioni.length) problemi.push(`${f.file}: la seconda corsa sostituisce ancora ${seconda.sostituzioni.length}`)
      // le saltate restano saltate, e sono le stesse
      if (seconda.saltate.length !== f.saltate.length) problemi.push(`${f.file}: la seconda corsa salta ${seconda.saltate.length}, la prima ${f.saltate.length}`)
      const uscite = f.sostituzioni.reduce((s, x) => s + x.punti, 0)
      if (f.tettoPrima - f.tettoDopo !== uscite) problemi.push(`${f.file}: il tetto scende di ${f.tettoPrima - f.tettoDopo}, le classi visive uscite sono ${uscite}`)
    }
    expect(problemi).toEqual([])
    // il riepilogo è quello della prova: niente scritto
    expect(esito.scritti).toBe(0)
    expect(esito.tettoJson.riscritto).toBe(false)
    expect(esito.tettoJson.dopo).toBeNull()
  })
})
