// fase prove-rilascio (PR1): il confronto della galleria è PURO e sta in
// scripts/lib/galleria-confronto.mjs — come un occhio, non come cmp. I pixel
// di antialiasing NON contano, i cambi veri sì (l'algoritmo di pixelmatch).
// Le immagini qui sono SINTETICHE, buffer RGBA fatti nel test: mai le
// approvate. I sei casi sono quelli della spec, nello stesso ordine.
import { describe, expect, it } from 'vitest'
import { confronta } from '../lib/galleria-confronto.mjs'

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
