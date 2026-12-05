// fase prove-rilascio (PR1): il confronto della galleria è PURO e sta in
// scripts/lib/galleria-confronto.mjs — come un occhio, non come cmp. I pixel
// di antialiasing NON contano, i cambi veri sì (l'algoritmo di pixelmatch).
// Le immagini qui sono SINTETICHE, buffer RGBA fatti nel test: mai le
// approvate. I sei casi sono quelli della spec, nello stesso ordine.
import { spawnSync } from 'node:child_process'
import { afterAll, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../src/test-tmp'
import { confronta, confrontaPng, figuraDifferenza, leggiPng, scriviPng, testoEsito, MAGICK } from '../lib/galleria-confronto.mjs'

type Rgba = [number, number, number]
const BIANCO: Rgba = [255, 255, 255]
const NERO: Rgba = [0, 0, 0]
const LARGHEZZA = 24
const ALTEZZA = 16

/** Un'immagine RGBA piena di un colore. */
const piena = (larghezza: number, altezza: number, [r, g, b]: Rgba): Buffer => {
  const px = Buffer.alloc(larghezza * altezza * 4)
  for (let i = 0; i < px.length; i += 4) {
    px[i] = r
    px[i + 1] = g
    px[i + 2] = b
    px[i + 3] = 255
  }
  return px
}
const pixel = (img: Buffer, larghezza: number, x: number, y: number, [r, g, b]: Rgba): void => {
  const i = (y * larghezza + x) * 4
  img[i] = r
  img[i + 1] = g
  img[i + 2] = b
  img[i + 3] = 255
}
const rettangolo = (img: Buffer, larghezza: number, x0: number, y0: number, x1: number, y1: number, colore: Rgba): void => {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) pixel(img, larghezza, x, y, colore)
}
const grigio = (livello: number): Rgba => [livello, livello, livello]

/**
 * Un glifo su fondo bianco: l'asta nera di 2 px (il NUCLEO, uguale sempre) con
 * le due colonne di bordo al livello di grigio dato — 255 = nessun bordo, più
 * basso = bordo più scuro (il glifo pare più largo, o spostato).
 */
const glifo = (bordoSx: number, bordoDx: number): Buffer => {
  const img = piena(LARGHEZZA, ALTEZZA, BIANCO)
  rettangolo(img, LARGHEZZA, 10, 4, 11, 11, NERO)
  rettangolo(img, LARGHEZZA, 9, 4, 9, 11, grigio(bordoSx))
  rettangolo(img, LARGHEZZA, 12, 4, 12, 11, grigio(bordoDx))
  return img
}

describe('galleria-confronto: i sei casi della spec (immagini sintetiche)', () => {
  it('uguali → 0 veri', () => {
    const a = piena(LARGHEZZA, ALTEZZA, BIANCO)
    rettangolo(a, LARGHEZZA, 5, 5, 10, 10, NERO)
    rettangolo(a, LARGHEZZA, 0, 0, LARGHEZZA - 1, 0, grigio(30))
    expect(confronta(a, Buffer.from(a), LARGHEZZA, ALTEZZA)).toEqual({ diversi: 0, antialiasing: 0, riquadro: null })
  })

  it('un glifo con i bordi sfumati in modo diverso (stesso nucleo, bordi a intensità diverse) → 0 veri, antialiasing > 0', () => {
    const r = confronta(glifo(160, 160), glifo(110, 110), LARGHEZZA, ALTEZZA)
    expect(r.diversi).toBe(0)
    // le due colonne di bordo (8 righe per colonna): 16 pixel diversi, tutti di antialiasing
    expect(r.antialiasing).toBe(16)
    expect(r.riquadro).toBeNull()
  })

  it('un glifo i cui bordi sono spostati di 1 px (l\'hinting cambiato, il caso di CoreText) → 0 veri, antialiasing > 0', () => {
    // a sinistra il bordo sparisce, a destra compare: l'asta è la stessa, pare scivolata
    const r = confronta(glifo(255, 110), glifo(110, 255), LARGHEZZA, ALTEZZA)
    expect(r.diversi).toBe(0)
    expect(r.antialiasing).toBe(16)
    expect(r.riquadro).toBeNull()
  })

  it('un blocco pieno spostato di 1 px → veri > 0', () => {
    const a = piena(LARGHEZZA, ALTEZZA, BIANCO)
    rettangolo(a, LARGHEZZA, 5, 5, 10, 10, NERO)
    const b = piena(LARGHEZZA, ALTEZZA, BIANCO)
    rettangolo(b, LARGHEZZA, 6, 5, 11, 10, NERO)
    // la colonna che si scopre e quella che si copre: 6 + 6 pixel VERI, nessuno di antialiasing
    expect(confronta(a, b, LARGHEZZA, ALTEZZA)).toEqual({ diversi: 12, antialiasing: 0, riquadro: { x: 5, y: 5, larghezza: 7, altezza: 6 } })
  })

  it('un bottone di colore diverso (stessa forma) → veri > 0', () => {
    const a = piena(LARGHEZZA, ALTEZZA, grigio(245))
    rettangolo(a, LARGHEZZA, 7, 6, 16, 9, [37, 99, 235])
    const b = piena(LARGHEZZA, ALTEZZA, grigio(245))
    rettangolo(b, LARGHEZZA, 7, 6, 16, 9, [22, 163, 74])
    // tutta l'area del bottone: 10 × 4
    expect(confronta(a, b, LARGHEZZA, ALTEZZA)).toEqual({ diversi: 40, antialiasing: 0, riquadro: { x: 7, y: 6, larghezza: 10, altezza: 4 } })
  })

  it('un\'icona 8×8 mancante → veri > 0', () => {
    const a = piena(LARGHEZZA, ALTEZZA, BIANCO)
    // l'icona: una diagonale in una scatola 8×8 (angolo in alto a sinistra 14,2)
    for (let i = 0; i < 8; i++) pixel(a, LARGHEZZA, 14 + i, 2 + i, NERO)
    const b = piena(LARGHEZZA, ALTEZZA, BIANCO)
    // il riquadro è la SCATOLA dell'icona, non la riga più corta della diagonale
    expect(confronta(a, b, LARGHEZZA, ALTEZZA)).toEqual({ diversi: 8, antialiasing: 0, riquadro: { x: 14, y: 2, larghezza: 8, altezza: 8 } })
  })

  it('dimensioni diverse → diversa: dati che non sono larghezza×altezza RGBA si rifiutano, non si confrontano a cavioni', () => {
    expect(() => confronta(piena(LARGHEZZA, ALTEZZA, BIANCO), piena(16, ALTEZZA, BIANCO), LARGHEZZA, ALTEZZA)).toThrow(/24×16/)
    expect(() => confronta(piena(LARGHEZZA, ALTEZZA, BIANCO), piena(LARGHEZZA, ALTEZZA, BIANCO).subarray(0, 100), LARGHEZZA, ALTEZZA)).toThrow(/100 byte/)
  })
})

describe('galleria-confronto: la soglia (quanto deve essere diverso un pixel per contare)', () => {
  it('sotto la soglia 0.1 non conta: 10 livelli di grigio su tutto il fondo no, 60 sì', () => {
    expect(confronta(piena(LARGHEZZA, ALTEZZA, grigio(30)), piena(LARGHEZZA, ALTEZZA, grigio(40)), LARGHEZZA, ALTEZZA).diversi).toBe(0)
    // 60 livelli su TUTTA l'immagine: un fondo cambiato è un cambio vero, ogni pixel lo dice
    expect(confronta(piena(LARGHEZZA, ALTEZZA, grigio(30)), piena(LARGHEZZA, ALTEZZA, grigio(90)), LARGHEZZA, ALTEZZA)).toEqual({ diversi: LARGHEZZA * ALTEZZA, antialiasing: 0, riquadro: { x: 0, y: 0, larghezza: LARGHEZZA, altezza: ALTEZZA } })
  })

  it('la soglia si dice: con 0 ogni pixel non identico è sopra soglia', () => {
    expect(confronta(piena(LARGHEZZA, ALTEZZA, grigio(30)), piena(LARGHEZZA, ALTEZZA, grigio(40)), LARGHEZZA, ALTEZZA, { soglia: 0 }).diversi).toBe(LARGHEZZA * ALTEZZA)
    expect(confronta(piena(LARGHEZZA, ALTEZZA, grigio(30)), piena(LARGHEZZA, ALTEZZA, grigio(90)), LARGHEZZA, ALTEZZA, { soglia: 0.5 }).diversi).toBe(0)
  })
})

// ---- le parti pure che toccano la galleria: i FILE (letti e scritti col magick) e il testo dei riepiloghi ----

// magick c'è, al percorso che usa la galleria? Sul runner della CI manca (corsa
// 47506855132: lo spawn fallisce, status null) e i test dei file PNG diventavano
// rossi. Come `lsofAvailable` in delete-agent.test.ts: se manca si SALTA in modo
// esplicito (describe.skipIf) e una riga sul log lo dice — mai in silenzio. Il
// controllo guarda LO STESSO percorso assoluto della lib (MAGICK), non PATH: è
// quello che la galleria chiama. I test puri (buffer RGBA, testo) girano sempre.
const magickPresente = (() => {
  try {
    return spawnSync(MAGICK, ['-version'], { stdio: 'ignore' }).status === 0
  } catch {
    return false
  }
})()
// la riga va dritta su stderr: vitest intercetta i console del corpo del modulo e
// degli hook, ma col reporter predefinito (quello della CI) li mostra solo per i
// test — una corsa verde non la direbbe
if (!magickPresente) {
  process.stderr.write(`[galleria-confronto] saltati: magick assente (${MAGICK}) — i test dei file PNG; i test puri girano\n`)
}
// le cartelle di prova: mkdtemp nell'aiutante, cancellate a fine corsa
const fatte: string[] = []
afterAll(() => { for (const d of fatte) rmSync(d, { recursive: true, force: true }) })
/** Due PNG piccoli (6×4) fatti col magick nella temporanea: fondo bianco, un quadrato rosso 2×2 — nella nuova spostato di 1 px a destra. Nessuna libreria PNG, nessuna approvata. */
const coppia = () => {
  const base = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-galleria-confronto-'))
  fatte.push(base)
  const approvata = join(base, 'approvata.png')
  const nuova = join(base, 'nuova.png')
  const quadrato = (percorso: string, x: number) => {
    const r = spawnSync(MAGICK, ['-size', '6x4', 'xc:#ffffff', '-fill', '#ff0000', '-draw', `rectangle ${x},1 ${x + 1},2`, percorso])
    if (r.status !== 0) throw new Error(`magick non ha scritto ${percorso}: ${String(r.stderr)}`)
  }
  quadrato(approvata, 2)
  quadrato(nuova, 3)
  return { base, approvata, nuova, quadrato }
}

describe.skipIf(!magickPresente)('galleria-confronto: la lettura dei PNG col magick della galleria', () => {
  it('leggiPng: le dimensioni con magick identify -format e i pixel con magick <file> -depth 8 rgba:-', () => {
    const { approvata } = coppia()
    const img = leggiPng(approvata)
    expect([img.larghezza, img.altezza]).toEqual([6, 4])
    expect(img.rgba).toBeInstanceOf(Buffer)
    expect(img.rgba.length).toBe(6 * 4 * 4)
    // l'angolo è bianco, il quadrato rosso sta in (2,1)–(3,2): RGBA, alpha piena
    expect([...img.rgba.subarray(0, 4)]).toEqual([255, 255, 255, 255])
    expect([...img.rgba.subarray((1 * 6 + 2) * 4, (1 * 6 + 2) * 4 + 4)]).toEqual([255, 0, 0, 255])
    expect([...img.rgba.subarray((2 * 6 + 3) * 4, (2 * 6 + 3) * 4 + 4)]).toEqual([255, 0, 0, 255])
    expect([...img.rgba.subarray((3 * 6 + 5) * 4, (3 * 6 + 5) * 4 + 4)]).toEqual([255, 255, 255, 255])
  })

  it('leggiPng: un file che non c\'è è un ERRORE chiaro, non un\'immagine vuota', () => {
    const { base } = coppia()
    expect(() => leggiPng(join(base, 'non-ce.png'))).toThrow(/magick identify è fallito/)
  })

  it('scriviPng scrive i pixel com\'erano (l\'andata e il ritorno col magick dicono lo stesso)', () => {
    const { base, approvata } = coppia()
    const img = leggiPng(approvata)
    const percorso = join(base, 'figura.png')
    scriviPng(img.rgba, img.larghezza, img.altezza, percorso)
    expect(leggiPng(percorso).rgba.equals(img.rgba)).toBe(true)
  })
})

describe.skipIf(!magickPresente)('galleria-confronto: due file a confronto (confrontaPng)', () => {
  it('una regola sola: UGUALE se e solo se diversi === 0 — e allora niente figura', () => {
    const { base, approvata, nuova, quadrato } = coppia()
    const stessa = join(base, 'stessa.png')
    quadrato(stessa, 2)
    expect(confrontaPng(approvata, stessa)).toEqual({ esito: 'uguale', larghezza: 6, altezza: 4, diversi: 0, antialiasing: 0, riquadro: null })
    // il quadrato spostato di 1 px: la colonna che si scopre e quella che si copre, 4 pixel VERI
    const r = confrontaPng(approvata, nuova)
    const { figura, ...senzaFigura } = r
    expect(senzaFigura).toEqual({ esito: 'diversa', larghezza: 6, altezza: 4, diversi: 4, antialiasing: 0, riquadro: { x: 2, y: 1, larghezza: 3, altezza: 2 } })
    // la figura è un buffer RGBA della misura della scena
    expect(figura?.length).toBe(6 * 4 * 4)
  })

  it('dimensioni diverse = DIVERSA, e lo dice: ogni pixel della nuova è senza il suo corrispondente', () => {
    const { base, approvata, quadrato } = coppia()
    const stretta = join(base, 'stretta.png')
    const r0 = spawnSync(MAGICK, ['-size', '5x4', 'xc:#ffffff', '-fill', '#ff0000', '-draw', 'rectangle 2,1 3,2', stretta])
    expect(r0.status).toBe(0)
    const { figura, ...e } = confrontaPng(approvata, stretta)
    expect(e).toEqual({
      esito: 'diversa', larghezza: 5, altezza: 4, dettaglio: 'dimensioni diverse: approvata 6×4, nuova 5×4',
      diversi: 5 * 4, antialiasing: 0, riquadro: { x: 0, y: 0, larghezza: 5, altezza: 4 }
    })
    // la figura è tutta rossa, della misura della nuova
    expect(figura?.length).toBe(5 * 4 * 4)
    expect([...figura!].every((v, i) => (i % 4 === 3 ? v === 255 : i % 4 === 0 ? v === 255 : v === 0))).toBe(true)
  })
})

describe('galleria-confronto: la figura della differenza a due colori', () => {
  const px = (img: Buffer, larghezza: number, x: number, y: number) => [...img.subarray((y * larghezza + x) * 4, (y * larghezza + x) * 4 + 4)]

  it('i pixel VERI in rosso, quelli di antialiasing in giallo tenue, il resto in grigio (l\'approvata, spenta)', () => {
    // il glifo dei bordi sfumati: 16 pixel di antialiasing e 0 veri
    const f = figuraDifferenza(glifo(160, 160), glifo(110, 110), LARGHEZZA, ALTEZZA)
    expect(f.length).toBe(LARGHEZZA * ALTEZZA * 4)
    const bordo = px(f, LARGHEZZA, 9, 6)
    const nucleo = px(f, LARGHEZZA, 10, 6)
    const fondo = px(f, LARGHEZZA, 0, 0)
    expect(bordo[3]).toBe(255)
    // giallo tenue: rosso e verde alti, blu più basso — e non è grigio
    expect(bordo[0]).toBeGreaterThan(200)
    expect(bordo[1]).toBeGreaterThan(170)
    expect(bordo[2]).toBeLessThan(120)
    // il resto è grigio: rosso = verde = blu, l'approvata spenta (il nucleo nero resta quasi nero, il fondo bianco non è bianco)
    expect(nucleo.slice(0, 3)).toEqual([0, 0, 0])
    expect(fondo[0]).toBe(fondo[1])
    expect(fondo[0]).toBe(fondo[2])
    expect(fondo[0]).toBeGreaterThan(60)
    expect(fondo[0]).toBeLessThan(150)

    // il blocco spostato: 12 pixel VERI, tutti rossi
    const a = piena(LARGHEZZA, ALTEZZA, BIANCO)
    rettangolo(a, LARGHEZZA, 5, 5, 10, 10, NERO)
    const b = piena(LARGHEZZA, ALTEZZA, BIANCO)
    rettangolo(b, LARGHEZZA, 6, 5, 11, 10, NERO)
    const g = figuraDifferenza(a, b, LARGHEZZA, ALTEZZA)
    let rossi = 0
    for (let i = 0; i < g.length; i += 4) if (g[i] === 255 && g[i + 1] === 0 && g[i + 2] === 0 && g[i + 3] === 255) rossi++
    expect(rossi).toBe(12)
    expect(px(g, LARGHEZZA, 5, 7)).toEqual([255, 0, 0, 255])
  })
})

describe('galleria-confronto: il testo dei riepiloghi', () => {
  it('una scena diversa: «diversa N px (+M di antialiasing)»', () => {
    expect(testoEsito({ esito: 'diversa', diversi: 12, antialiasing: 34 })).toBe('diversa 12 px (+34 di antialiasing)')
    expect(testoEsito({ esito: 'diversa', diversi: 1650, antialiasing: 0 })).toBe('diversa 1650 px (+0 di antialiasing)')
  })

  it('una scena uguale dice anche quanti pixel di antialiasing non ha contati', () => {
    expect(testoEsito({ esito: 'uguale', diversi: 0, antialiasing: 1650 })).toBe('uguale (+1650 di antialiasing)')
    expect(testoEsito({ esito: 'uguale', diversi: 0, antialiasing: 0 })).toBe('uguale')
  })

  it('con --esatto il numero è quello di magick compare, non un conteggio di pixel', () => {
    expect(testoEsito({ esito: 'diversa', esatto: true, ae: 1.07983e8 })).toBe('diversa — confronto esatto (magick compare -metric AE -fuzz 1%), AE 107983000')
    expect(testoEsito({ esito: 'uguale', esatto: true })).toBe('uguale')
  })

  it('le dimensioni diverse e gli altri esiti hanno il loro motivo accanto', () => {
    expect(testoEsito({ esito: 'diversa', diversi: 20, antialiasing: 0, dettaglio: 'dimensioni diverse: approvata 6×4, nuova 5×4' })).toBe('diversa 20 px — dimensioni diverse: approvata 6×4, nuova 5×4')
    expect(testoEsito({ esito: 'nuova' })).toBe('nuova senza approvata')
    expect(testoEsito({ esito: 'rossa', dettaglio: 'avanzano 2 rettangoli' })).toBe('rossa — avanzano 2 rettangoli')
    expect(testoEsito({ esito: 'errore', dettaglio: 'magick identify è fallito' })).toBe('errore — magick identify è fallito')
  })
})
