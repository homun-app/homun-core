// fase prove-rilascio (PR1): IL CONFRONTO DELLA GALLERIA — come un occhio, non
// come cmp. Una scena è UGUALE se nessun pixel è DIVERSO VERO; i pixel che
// cambiano solo per l'antialiasing non contano.
//
// Perché: il 4/12 la galleria dava 172/172 diverse senza che fosse cambiata
// una riga del renderer, e sembrava che cambiasse solo la forma dei glifi (circa
// 1.650 pixel per scena, percettivamente identiche, PHASH 8e-7). La causa vera
// (tappa 1c): la SCALA DELLO SCHERMO collegato — col solo Retina (scala 2) la
// cattura a scala 1 spostava il testo GIÙ di 1 px, e nelle liste lo scarto si
// accumulava. Questo confronto lo ha visto GIUSTO: erano spostamenti VERI, non
// antialiasing, e li conta tutti (quel giorno, senza l'interruttore della scala:
// attivita-chiaro 2123 px veri, chat-chiaro 10929, chat-squadra-coda-chiaro
// 13157). La causa è levata alla radice nella galleria
// (lib/galleria-interruttori.mjs: --force-device-scale-factor=1).
//
// Il confronto resta, e ignora UNA cosa sola: l'antialiasing, NON gli
// spostamenti — lo stato dell'arte delle regressioni visive (pixelmatch, dietro
// `toHaveScreenshot` di Playwright e reg-suit): la cattura dipende comunque
// dalla rasterizzazione del testo.
//
// L'algoritmo è PORTATO A MANO da pixelmatch 7.1.0 (mapbox/pixelmatch,
// https://github.com/mapbox/pixelmatch), licenza ISC — qui sotto, come vuole
// la licenza:
//
//   Copyright (c) 2017, Mapbox, LLC. All rights reserved.
//
//   Permission to use, copy, modify, and/or distribute this software for any
//   purpose with or without fee is hereby granted, provided that the above
//   copyright notice and this permission notice appear in all copies.
//
//   THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
//   WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
//   MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
//   ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
//   WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
//   ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
//   OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
//
// Scritto qui e non importato: nessun pacchetto nuovo (npm install è negato).
// Il rilevatore di antialiasing è quello di V. Vysniauskas, «Anti-aliased
// Pixel and Intensity Slope Detector» (2009); la distanza in colore è in YIQ
// (Kotsarenko e Ramos, «Measuring perceived color difference using YIQ NTSC
// transmission color space in mobile applications»). Nomi e commenti nostri;
// costanti e passaggi quelli di pixelmatch, uno per uno — si provano in
// scripts/__tests__/galleria-confronto.test.ts, su immagini SINTETICHE.

import { spawnSync } from 'node:child_process'

/** Il massimo del quadrato della distanza in YIQ fra due colori: con soglia 1 nessun pixel è diverso. */
export const MASSIMO_DELTA = 35215
/** La soglia di pixelmatch: quanto deve essere diverso un pixel per contare (0 = ogni pixel non identico). */
export const SOGLIA = 0.1

// ---- la distanza in colore (YIQ) ----

const LUCE = [0.29889531, 0.58662247, 0.11448223]
const IN_FASE = [0.59597799, 0.27417610, 0.32180189]
const QUADRATURA = [0.21147017, 0.52261711, 0.31114694]

/**
 * La distanza fra il pixel k della prima immagine e il pixel m della seconda
 * (offset in BYTE). Con soloY torna la sola differenza di luminanza, col
 * segno; altrimenti il quadrato della distanza in YIQ, negativo se il pixel
 * della seconda è più scuro. Un pixel trasparente si fonde col fondo a
 * scacchi, come in pixelmatch.
 */
function deltaColore(a, b, k, m, soloY) {
  const r1 = a[k], g1 = a[k + 1], b1 = a[k + 2], alfa1 = a[k + 3]
  const r2 = b[m], g2 = b[m + 1], b2 = b[m + 2], alfa2 = b[m + 3]
  let dr = r1 - r2
  let dg = g1 - g2
  let db = b1 - b2
  const da = alfa1 - alfa2
  if (!dr && !dg && !db && !da) return 0
  if (alfa1 < 255 || alfa2 < 255) {
    const rb = 48 + 159 * (k % 2)
    const gb = 48 + 159 * ((k / 1.618033988749895 | 0) % 2)
    const bb = 48 + 159 * ((k / 2.618033988749895 | 0) % 2)
    dr = (r1 * alfa1 - r2 * alfa2 - rb * da) / 255
    dg = (g1 * alfa1 - g2 * alfa2 - gb * da) / 255
    db = (b1 * alfa1 - b2 * alfa2 - bb * da) / 255
  }
  const y = dr * LUCE[0] + dg * LUCE[1] + db * LUCE[2]
  if (soloY) return y
  const i = dr * IN_FASE[0] - dg * IN_FASE[1] - db * IN_FASE[2]
  const q = dr * QUADRATURA[0] - dg * QUADRATURA[1] + db * QUADRATURA[2]
  const delta = 0.5053 * y * y + 0.299 * i * i + 0.1957 * q * q
  return y > 0 ? -delta : delta
}

/** Se il pixel (x, y) ha 3 o più vicini del suo stesso colore (è dentro un area piena). */
function moltiFratelli(img32, x1, y1, larghezza, altezza) {
  const x0 = Math.max(x1 - 1, 0)
  const y0 = Math.max(y1 - 1, 0)
  const x2 = Math.min(x1 + 1, larghezza - 1)
  const y2 = Math.min(y1 + 1, altezza - 1)
  const valore = img32[y1 * larghezza + x1]
  let uguali = x1 === x0 || x1 === x2 || y1 === y0 || y1 === y2 ? 1 : 0
  for (let x = x0; x <= x2; x++) {
    for (let y = y0; y <= y2; y++) {
      if (x === x1 && y === y1) continue
      uguali += +(valore === img32[y * larghezza + x])
      if (uguali > 2) return true
    }
  }
  return false
}

/**
 * Se il pixel (x1, y1) di `img` è con tutta probabilità un pixel di
 * ANTIALIASING (il rilevatore di Vysniauskas): sta su un gradiente — ha vicini
 * sia più chiari che più scuri — e il più chiaro o lo scuro è dentro un'area
 * piena in ENTRAMBE le immagini (a32 e b32 sono le viste a 32 bit).
 */
function eAntialiasing(img, x1, y1, larghezza, altezza, a32, b32) {
  const x0 = Math.max(x1 - 1, 0)
  const y0 = Math.max(y1 - 1, 0)
  const x2 = Math.min(x1 + 1, larghezza - 1)
  const y2 = Math.min(y1 + 1, altezza - 1)
  const pos = (y1 * larghezza + x1) * 4
  // sul bordo dell'immagine un vicino manca: vale come uguale (in pixelmatch lo stesso)
  let uguali = x1 === x0 || x1 === x2 || y1 === y0 || y1 === y2 ? 1 : 0
  let min = 0
  let max = 0
  let minX = 0
  let minY = 0
  let maxX = 0
  let maxY = 0
  // gli 8 vicini
  for (let x = x0; x <= x2; x++) {
    for (let y = y0; y <= y2; y++) {
      if (x === x1 && y === y1) continue
      // differenza di luminanza fra il centro e il vicino
      const delta = deltaColore(img, img, pos, (y * larghezza + x) * 4, true)
      if (delta === 0) {
        uguali++
        // più di 2 vicini uguali al centro: non è antialiasing, di sicuro
        if (uguali > 2) return false
      } else if (delta < min) {
        min = delta
        minX = x
        minY = y
      } else if (delta > max) {
        max = delta
        maxX = x
        maxY = y
      }
    }
  }
  // senza un vicino più chiaro E uno più scuro non è antialiasing
  if (min === 0 || max === 0) return false
  return (moltiFratelli(a32, minX, minY, larghezza, altezza) && moltiFratelli(b32, minX, minY, larghezza, altezza)) ||
    (moltiFratelli(a32, maxX, maxY, larghezza, altezza) && moltiFratelli(b32, maxX, maxY, larghezza, altezza))
}

// ---- il confronto ----

function controlla(buf, larghezza, altezza, chi) {
  if (!Number.isInteger(larghezza) || !Number.isInteger(altezza) || larghezza <= 0 || altezza <= 0) throw new Error(`dimensioni non valide: ${larghezza}×${altezza}`)
  const attesi = larghezza * altezza * 4
  if (buf?.length !== attesi) throw new Error(`${chi}: i dati non sono ${larghezza}×${altezza} RGBA (${attesi} byte): ${buf?.length} byte`)
}

/** La vista a 32 bit, per il «identico?» rapido di un pixel in un colpo solo. Un buffer non allineato a 4 si copia. */
function vista32(buf, pixel) {
  const allineato = buf.byteOffset % 4 === 0 ? buf : Uint8Array.from(buf)
  return new Uint32Array(allineato.buffer, allineato.byteOffset, pixel)
}

const UGUALE = 0
const ANTIALIASING = 1
const VERO = 2

/** La classifica pixel per pixel: UGUALE (identico o sotto soglia) · ANTIALIASING · VERO. */
function classifica(a, b, larghezza, altezza, soglia) {
  controlla(a, larghezza, altezza, 'approvata')
  controlla(b, larghezza, altezza, 'nuova')
  const limite = MASSIMO_DELTA * soglia * soglia
  const a32 = vista32(a, larghezza * altezza)
  const b32 = vista32(b, larghezza * altezza)
  const classe = new Uint8Array(larghezza * altezza)
  for (let y = 0, i = 0; y < altezza; y++) {
    for (let x = 0; x < larghezza; x++, i++) {
      if (a32[i] === b32[i]) continue
      const delta = deltaColore(a, b, i * 4, i * 4, false)
      // sopra soglia: o è antialiasing (in una delle due immagini) o è un cambio VERO
      if (Math.abs(delta) > limite) classe[i] = eAntialiasing(a, x, y, larghezza, altezza, a32, b32) || eAntialiasing(b, x, y, larghezza, altezza, b32, a32) ? ANTIALIASING : VERO
    }
  }
  return classe
}

/** I conti di una classifica: i VERI, quelli di antialiasing, il rettangolo che contiene i VERI. */
function esito(classe, larghezza, altezza) {
  let diversi = 0
  let antialiasing = 0
  let minX = larghezza
  let minY = altezza
  let maxX = -1
  let maxY = -1
  for (let i = 0; i < classe.length; i++) {
    if (classe[i] === UGUALE) continue
    if (classe[i] === ANTIALIASING) {
      antialiasing++
      continue
    }
    diversi++
    const x = i % larghezza
    const y = (i - x) / larghezza
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }
  return {
    diversi,
    antialiasing,
    riquadro: diversi === 0 ? null : { x: minX, y: minY, larghezza: maxX - minX + 1, altezza: maxY - minY + 1 }
  }
}

/**
 * Confronta due buffer RGBA della stessa dimensione.
 *
 * @param {Uint8Array} a l'approvata
 * @param {Uint8Array} b la cattura nuova
 * @param {number} larghezza
 * @param {number} altezza
 * @param {{ soglia?: number }} [opzioni] soglia: 0 = ogni pixel non identico conta, 1 = nessuno (0.1 come pixelmatch)
 * @returns {{ diversi: number, antialiasing: number, riquadro: { x: number, y: number, larghezza: number, altezza: number } | null }}
 */
export function confronta(a, b, larghezza, altezza, { soglia = SOGLIA } = {}) {
  return esito(classifica(a, b, larghezza, altezza, soglia), larghezza, altezza)
}

// ---- i FILE della galleria: PNG letti e scritti col magick che usava già ----

/** Il magick della galleria (Homebrew). */
export const MAGICK = '/opt/homebrew/bin/magick'

const causa = (r) => String(r.stderr ?? r.error ?? `uscita ${r.status}`).trim().slice(0, 200)

/**
 * Un PNG letto col magick: le dimensioni con `magick identify -format '%w %h'`,
 * i pixel con `magick <file> -depth 8 rgba:-` (stdout binario). Niente librerie nuove.
 *
 * @returns {{ larghezza: number, altezza: number, rgba: Buffer }}
 */
export function leggiPng(percorso, { magick = MAGICK } = {}) {
  const dim = spawnSync(magick, ['identify', '-format', '%w %h', percorso], { encoding: 'utf8' })
  const [larghezza, altezza] = String(dim.stdout ?? '').trim().split(/\s+/).map(Number)
  if (dim.status !== 0 || !Number.isInteger(larghezza) || !Number.isInteger(altezza)) throw new Error(`magick identify è fallito su ${percorso}: ${causa(dim)}`)
  const raw = spawnSync(magick, [percorso, '-depth', '8', 'rgba:-'], { maxBuffer: 256 * 1024 * 1024 })
  if (raw.status !== 0 || raw.stdout?.length !== larghezza * altezza * 4) throw new Error(`magick rgba:- è fallito su ${percorso}: ${causa(raw)}`)
  return { larghezza, altezza, rgba: raw.stdout }
}

/** Un buffer RGBA scritto come PNG: `magick -size WxH -depth 8 rgba:- <file>`, i pixel per stdin (niente file intermedi). */
export function scriviPng(rgba, larghezza, altezza, percorso, { magick = MAGICK } = {}) {
  const r = spawnSync(magick, ['-size', `${larghezza}x${altezza}`, '-depth', '8', 'rgba:-', percorso], { input: rgba })
  if (r.status !== 0) throw new Error(`magick non ha scritto ${percorso}: ${causa(r)}`)
  return percorso
}

// ---- la figura della differenza e la decisione su due file ----

/** I pixel VERI diversi, in rosso. */
export const ROSSO = [255, 0, 0]
/** I pixel di antialiasing (non contati), in giallo tenue. */
export const GIALLO_TENUE = [229, 195, 95]
/** Il resto: l'approvata spenta al 40%, perché rosso e giallo si vedano su un pannello scuro. */
const SPENTA = 0.4

/** Un'immagine RGBA di un colore solo. */
function piena(larghezza, altezza, [r, g, b]) {
  const out = Buffer.alloc(larghezza * altezza * 4)
  for (let j = 0; j < out.length; j += 4) {
    out[j] = r
    out[j + 1] = g
    out[j + 2] = b
    out[j + 3] = 255
  }
  return out
}

function disegna(classe, approvata, larghezza, altezza) {
  const out = Buffer.alloc(larghezza * altezza * 4)
  for (let i = 0; i < classe.length; i++) {
    const j = i * 4
    out[j + 3] = 255
    if (classe[i] === VERO) {
      out[j] = ROSSO[0]
      out[j + 1] = ROSSO[1]
      out[j + 2] = ROSSO[2]
    } else if (classe[i] === ANTIALIASING) {
      out[j] = GIALLO_TENUE[0]
      out[j + 1] = GIALLO_TENUE[1]
      out[j + 2] = GIALLO_TENUE[2]
    } else {
      const grigio = Math.round((approvata[j] * LUCE[0] + approvata[j + 1] * LUCE[1] + approvata[j + 2] * LUCE[2]) * SPENTA)
      out[j] = grigio
      out[j + 1] = grigio
      out[j + 2] = grigio
    }
  }
  return out
}

/**
 * Due PNG a confronto (l'approvata e la cattura nuova). LA REGOLA: la scena è
 * UGUALE se e solo se `diversi === 0`. Dimensioni diverse = diversa.
 * Per una scena diversa c'è anche la `figura` (buffer RGBA della misura della
 * scena): i pixel VERI in rosso, quelli di antialiasing in giallo tenue.
 *
 * @returns {{ esito: 'uguale' | 'diversa', larghezza: number, altezza: number, diversi: number, antialiasing: number,
 *   riquadro: object | null, dettaglio?: string, figura?: Buffer }}
 */
export function confrontaPng(approvata, nuova, { soglia = SOGLIA, magick = MAGICK } = {}) {
  const a = leggiPng(approvata, { magick })
  const b = leggiPng(nuova, { magick })
  const { larghezza, altezza } = b
  if (a.larghezza !== larghezza || a.altezza !== altezza) {
    // ogni pixel della nuova non ha il suo corrispondente nell'approvata: la figura è tutta rossa
    return {
      esito: 'diversa',
      larghezza,
      altezza,
      dettaglio: `dimensioni diverse: approvata ${a.larghezza}×${a.altezza}, nuova ${larghezza}×${altezza}`,
      diversi: larghezza * altezza,
      antialiasing: 0,
      riquadro: { x: 0, y: 0, larghezza, altezza },
      figura: piena(larghezza, altezza, ROSSO)
    }
  }
  const classe = classifica(a.rgba, b.rgba, larghezza, altezza, soglia)
  const r = esito(classe, larghezza, altezza)
  if (r.diversi === 0) return { esito: 'uguale', larghezza, altezza, ...r }
  return { esito: 'diversa', larghezza, altezza, ...r, figura: disegna(classe, a.rgba, larghezza, altezza) }
}

/** La figura della differenza da due buffer RGBA (il terzo pannello), da sola. */
export function figuraDifferenza(a, b, larghezza, altezza, { soglia = SOGLIA } = {}) {
  return disegna(classifica(a, b, larghezza, altezza, soglia), a, larghezza, altezza)
}

/**
 * Il testo di un esito nei riepiloghi della galleria (la riga di una scena,
 * l'indice, l'etichetta della figura): «diversa N px (+M di antialiasing)».
 * Con `esatto` il numero è quello di magick compare, che NON è un conteggio di
 * pixel: lo si dice.
 */
export function testoEsito(e) {
  if (e.esito === 'diversa') {
    if (e.esatto) return `diversa — confronto esatto (magick compare -metric AE -fuzz 1%), AE ${e.ae}`
    const px = `diversa ${e.diversi} px`
    // con un motivo accanto (le dimensioni diverse) l'antialiasing non c'entra: non si cita
    return e.dettaglio ? `${px} — ${e.dettaglio}` : `${px} (+${e.antialiasing} di antialiasing)`
  }
  if (e.esito === 'uguale') return e.antialiasing > 0 ? `uguale (+${e.antialiasing} di antialiasing)` : 'uguale'
  if (e.esito === 'nuova') return 'nuova senza approvata'
  return e.dettaglio ? `${e.esito} — ${e.dettaglio}` : e.esito
}
