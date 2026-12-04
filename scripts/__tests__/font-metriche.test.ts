// fase prove-rilascio (PR1b): le metriche verticali dei caratteri IMPACCHETTATI,
// lette dai .woff2 veri del pacchetto — scripts/lib/font-metriche.mjs.
//
// I VALORI ATTESI sono letti A MANO (4/12) dall'esadecimale delle tabelle dei
// file veri, prima di scrivere la funzione: head+18 (unitsPerEm), hhea+4/+6/+8
// (ascender, descender, lineGap), OS/2+62 (fsSelection: il bit 0x80 è
// USE_TYPO_METRICS), OS/2+68/+70/+72 (typo) e +74/+76 (win). La funzione li
// rilegge da sola: se fosse sbagliata su un campo, qui non tornerebbe.
// Il resto è SINTETICO: un woff2 costruito nel test, coi byte scelti da noi.
import { brotliCompressSync } from 'node:zlib'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { leggiMetricheFont, overrideFont, tabelleWoff2 } from '../lib/font-metriche.mjs'

const PACCHETTO = join(import.meta.dirname, '..', '..', 'node_modules', '@fontsource-variable')
const vero = (famiglia: string, file: string): Buffer => readFileSync(join(PACCHETTO, famiglia, 'files', file))

// letti a mano: Figtree (latin e latin-ext, wght normal) — hhea e typo UGUALI,
// USE_TYPO_METRICS acceso (fsSelection 0x00C0), win più ampio (979 / 222)
const FIGTREE = {
  unitsPerEm: 1000,
  hhea: { ascender: 950, descender: -250, lineGap: 0 },
  typo: { ascender: 950, descender: -250, lineGap: 0 },
  win: { ascent: 979, descent: 222 },
  useTypoMetrics: true,
}
// letti a mano: Bricolage Grotesque (vietnamese, latin-ext e latin, wght normal) —
// hhea e typo UGUALI, USE_TYPO_METRICS acceso (0x00C0), win 1160 / 400
const BRICOLAGE = {
  unitsPerEm: 1000,
  hhea: { ascender: 930, descender: -270, lineGap: 0 },
  typo: { ascender: 930, descender: -270, lineGap: 0 },
  win: { ascent: 1160, descent: 400 },
  useTypoMetrics: true,
}

describe('font-metriche: i woff2 VERI del pacchetto (valori letti a mano)', () => {
  it('Figtree Variable, latin e latin-ext', () => {
    for (const file of ['figtree-latin-wght-normal.woff2', 'figtree-latin-ext-wght-normal.woff2']) {
      expect(leggiMetricheFont(vero('figtree', file)), file).toEqual(FIGTREE)
    }
  })

  it('Bricolage Grotesque Variable, vietnamese, latin-ext e latin', () => {
    for (const file of ['bricolage-grotesque-vietnamese-wght-normal.woff2', 'bricolage-grotesque-latin-ext-wght-normal.woff2', 'bricolage-grotesque-latin-wght-normal.woff2']) {
      expect(leggiMetricheFont(vero('bricolage-grotesque', file)), file).toEqual(BRICOLAGE)
    }
  })

  it('tabelleWoff2: head 54 byte, hhea 36, OS/2 96 — i byte veri, non trasformati', () => {
    const tabelle = tabelleWoff2(vero('figtree', 'figtree-latin-wght-normal.woff2'))
    expect([...tabelle.keys()].filter((t) => ['head', 'hhea', 'OS/2'].includes(t)).sort()).toEqual(['OS/2', 'head', 'hhea'])
    expect(tabelle.get('head')?.length).toBe(54)
    expect(tabelle.get('head')?.readUInt32BE(12)).toBe(0x5f0f3cf5)
    expect(tabelle.get('hhea')?.length).toBe(36)
    expect(tabelle.get('OS/2')?.length).toBe(96)
    // glyf c'è, nel formato della trasformazione (non sono i byte dell'originale): qui non si legge
    expect(tabelle.get('glyf')?.length).toBeGreaterThan(0)
  })

  it('overrideFont: le percentuali di unitsPerEm del CSS Fonts 4, da hhea o da OS/2 typo — il discendente POSITIVO, come vuole il CSS', () => {
    const figtree = leggiMetricheFont(vero('figtree', 'figtree-latin-wght-normal.woff2'))
    expect(overrideFont(figtree, 'hhea')).toEqual({ ascent: 95, descent: 25, lineGap: 0 })
    expect(overrideFont(figtree, 'typo')).toEqual({ ascent: 95, descent: 25, lineGap: 0 })
    // nel font il discendente è negativo; «descent-override: -25%» non è valido e il sistema lo scarta
    expect(figtree.hhea.descender).toBe(-250)
    expect(overrideFont(leggiMetricheFont(vero('bricolage-grotesque', 'bricolage-grotesque-latin-wght-normal.woff2')))).toEqual({ ascent: 93, descent: 27, lineGap: 0 })
    expect(() => overrideFont(figtree, 'win' as never)).toThrow(/hhea|typo/)
  })
})

// ——— SINTETICO: un woff2 fatto nel test ———————————————————————————————————

type Voce = {
  /** l'indice nella lista delle tabelle NOTE (WOFF2, §5.1); 63 = il tag di 4 byte segue i flag */
  indice: number
  tag?: string
  byte: Buffer
  /** trasformata (versione 1), o a trasformazione NULLA (versione 0: glyf e loca): nel flusso vale questa lunghezza */
  trasformata?: { versione: 0 | 1; lunghezza: number }
  /** i byte di origLength al posto di quelli veri: per dichiarare il falso */
  dichiarata?: number[]
}

const base128 = (n: number): number[] => {
  if (n === 0) return [0]
  const byte: number[] = []
  for (let v = n; v > 0; v >>>= 7) byte.unshift(v & 0x7f)
  for (let i = 0; i < byte.length - 1; i++) byte[i] |= 0x80
  return byte
}

const pezziWoff2 = (voci: Voce[]) => {
  const directory: number[] = []
  const flusso: Buffer[] = []
  for (const v of voci) {
    directory.push(v.indice === 63 ? 0x3f : v.indice | (v.trasformata?.versione === 1 ? 0x80 : 0))
    if (v.indice === 63) directory.push(...Buffer.from(v.tag!, 'latin1'))
    directory.push(...(v.dichiarata ?? base128(v.byte.length)))
    if (v.trasformata) directory.push(...base128(v.trasformata.lunghezza))
    flusso.push(v.trasformata ? v.byte.subarray(0, v.trasformata.lunghezza) : v.byte)
  }
  const compriso = brotliCompressSync(Buffer.concat(flusso))
  const header = Buffer.alloc(48)
  header.write('wOF2', 0, 'latin1')
  header.writeUInt32BE(0x00010000, 4)
  header.writeUInt16BE(voci.length, 12)
  header.writeUInt32BE(40084, 16)
  header.writeUInt32BE(compriso.length, 20)
  header.writeUInt16BE(1, 24)
  const directoryBuf = Buffer.from(directory)
  // in coda 3 byte zero: il file si riempie a multiplo di 4 e il flusso è uno solo, lungo come dice l'intestazione
  const coda = Buffer.alloc(3)
  header.writeUInt32BE(48 + directoryBuf.length + compriso.length + coda.length, 8)
  return { header, directory: directoryBuf, flusso: compriso, coda }
}
const assembla = ({ header, directory, flusso, coda }: ReturnType<typeof pezziWoff2>): Buffer => Buffer.concat([header, directory, flusso, coda])

const head = (unitsPerEm: number, magia = 0x5f0f3cf5): Buffer => {
  const b = Buffer.alloc(54)
  b.writeUInt32BE(0x00010000, 0)
  b.writeUInt32BE(magia, 12)
  b.writeUInt16BE(unitsPerEm, 18)
  return b
}
const hhea = (ascender: number, descender: number, lineGap: number): Buffer => {
  const b = Buffer.alloc(36)
  b.writeUInt32BE(0x00010000, 0)
  b.writeInt16BE(ascender, 4)
  b.writeInt16BE(descender, 6)
  b.writeInt16BE(lineGap, 8)
  b.writeUInt16BE(1, 34)
  return b
}
const os2 = (typo: [number, number, number], win: [number, number], useTypoMetrics: boolean): Buffer => {
  const b = Buffer.alloc(96)
  b.writeUInt16BE(4, 0)
  b.writeUInt16BE(0x0040 | (useTypoMetrics ? 0x80 : 0), 62)
  b.writeInt16BE(typo[0], 68)
  b.writeInt16BE(typo[1], 70)
  b.writeInt16BE(typo[2], 72)
  b.writeUInt16BE(win[0], 74)
  b.writeUInt16BE(win[1], 76)
  return b
}

// gli indici della lista delle tabelle NOTE
const INDICE = { head: 1, hhea: 2, maxp: 4, os2: 6, glyf: 10, loca: 11 } as const

const FONT_SINTETICO = (): Voce[] => [
  // glyf e loca a TRASFORMAZIONE NULLA (versione 0): la lunghezza c'è lo stesso, e nel flusso vale lei
  { indice: INDICE.glyf, byte: Buffer.alloc(300, 0x11), trasformata: { versione: 0, lunghezza: 200 } },
  { indice: INDICE.loca, byte: Buffer.alloc(64, 0x22), trasformata: { versione: 0, lunghezza: 0 } },
  // una tabella trasformata (versione 1)
  { indice: INDICE.maxp, byte: Buffer.alloc(32, 0x33), trasformata: { versione: 1, lunghezza: 6 } },
  // un tag fuori dalla lista NOTE, e una lunghezza su due byte (700 = 0x85 0x1c)
  { indice: 63, tag: 'HVAR', byte: Buffer.alloc(700, 0x44) },
  { indice: INDICE.head, byte: head(2048) },
  { indice: INDICE.hhea, byte: hhea(1901, -483, 67) },
  { indice: INDICE.os2, byte: os2([1980, -500, 0], [2000, 500], false) },
]
const SINTETICO_ATTESO = {
  unitsPerEm: 2048,
  hhea: { ascender: 1901, descender: -483, lineGap: 67 },
  typo: { ascender: 1980, descender: -500, lineGap: 0 },
  win: { ascent: 2000, descent: 500 },
  useTypoMetrics: false,
}

describe('font-metriche: un woff2 SINTETICO costruito nel test', () => {
  it('i valori letti sono quelli scritti: glyf e loca a trasformazione nulla, una tabella trasformata, un tag fuori lista, lunghezze su due byte, 3 byte zero in coda', () => {
    expect(leggiMetricheFont(assembla(pezziWoff2(FONT_SINTETICO())))).toEqual(SINTETICO_ATTESO)
    const tabelle = tabelleWoff2(assembla(pezziWoff2(FONT_SINTETICO())))
    expect(tabelle.size).toBe(7)
    expect(tabelle.get('HVAR')?.length).toBe(700)
    // la tabella trasformata: i 6 byte del flusso, non i 32 dell'originale
    expect(tabelle.get('maxp')?.length).toBe(6)
    expect(tabelle.get('glyf')?.length).toBe(200)
    expect(tabelle.get('loca')?.length).toBe(0)
    expect(tabelle.get('head')?.readUInt16BE(18)).toBe(2048)
  })

  it('USE_TYPO_METRICS si legge dal bit 7 di fsSelection', () => {
    const voci = FONT_SINTETICO()
    voci[6] = { indice: INDICE.os2, byte: os2([1901, -483, 67], [2000, 500], true) }
    expect(leggiMetricheFont(assembla(pezziWoff2(voci))).useTypoMetrics).toBe(true)
  })

  it('un Uint8Array va bene come un Buffer', () => {
    const file = assembla(pezziWoff2(FONT_SINTETICO()))
    expect(leggiMetricheFont(new Uint8Array(file))).toEqual(SINTETICO_ATTESO)
    expect(() => leggiMetricheFont('wOF2' as never)).toThrow(/Buffer/)
  })

  it('i file che non sono woff2 validi si RIFIUTANO, non si leggono a cavioni', () => {
    const pezzi = () => pezziWoff2(FONT_SINTETICO())
    const con = (cambia: (p: ReturnType<typeof pezzi>) => void): Buffer => { const p = pezzi(); cambia(p); return assembla(p) }
    const conVoci = (voci: Voce[]): Buffer => assembla(pezziWoff2(voci))

    // meno dei 48 byte dell'intestazione
    expect(() => tabelleWoff2(assembla(pezzi()).subarray(0, 47))).toThrow(/47 byte/)
    // la firma
    expect(() => tabelleWoff2(con((p) => p.header.write('wOF1', 0, 'latin1')))).toThrow(/firma/)
    // length che non è la lunghezza del file
    expect(() => tabelleWoff2(con((p) => p.header.writeUInt32BE(p.header.readUInt32BE(8) + 4, 8)))).toThrow(/length/)
    // il flusso che esce dal file, e il flusso corrotto
    expect(() => tabelleWoff2(con((p) => p.header.writeUInt32BE(p.flusso.length + 100, 20)))).toThrow(/flusso/)
    const corrotto = assembla(pezzi())
    corrotto[48 + pezzi().directory.length + 40] ^= 0xff
    expect(() => tabelleWoff2(corrotto)).toThrow(/Brotli|somman/)
    // tabelle in directory più di quelle scritte: la directory esce dal file o non torna
    expect(() => tabelleWoff2(con((p) => p.header.writeUInt16BE(8, 12)))).toThrow()
    // origLength falso (40 invece di 36): la somma non è la lunghezza del flusso
    expect(() => tabelleWoff2(conVoci(FONT_SINTETICO().map((v, i) => (i === 5 ? { ...v, dichiarata: base128(40) } : v))))).toThrow(/somman/)
    // uintBase128 non minimale (0x80 0x24 = 36 con uno zero in testa)
    expect(() => tabelleWoff2(conVoci(FONT_SINTETICO().map((v, i) => (i === 5 ? { ...v, dichiarata: [0x80, 0x24] } : v))))).toThrow(/uintBase128/)
    // niente OS/2: le tabelle si leggono, le metriche no
    expect(() => tabelleWoff2(conVoci(FONT_SINTETICO().filter((v) => v.indice !== INDICE.os2)))).not.toThrow()
    expect(() => leggiMetricheFont(conVoci(FONT_SINTETICO().filter((v) => v.indice !== INDICE.os2)))).toThrow(/OS\/2/)
    // unitsPerEm fuori scala, e head senza la magia
    expect(() => leggiMetricheFont(conVoci(FONT_SINTETICO().map((v, i) => (i === 4 ? { ...v, byte: head(8) } : v))))).toThrow(/unitsPerEm/)
    expect(() => leggiMetricheFont(conVoci(FONT_SINTETICO().map((v, i) => (i === 4 ? { ...v, byte: head(1000, 0x5f0f3cf4) } : v))))).toThrow(/5F0F3CF5/)
  })
})
