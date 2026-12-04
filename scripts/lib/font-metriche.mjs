// fase prove-rilascio (PR1b): LE METRICHE VERTICALI DI UN CARATTERE, lette dal
// file .woff2 IMPACCHETTATO — funzioni PURE (solo node:zlib), per scrivere nel
// CSS gli override del CSS Fonts 4 (ascent-override, descent-override,
// line-gap-override: percentuali di unitsPerEm) e per il test di guardia che
// li tiene uguali ai file veri.
//
// Perché: il 4/12 la galleria dava 172 scene diverse senza che fosse cambiata
// una riga del renderer. Il testo scendeva di 1 px a glifi identici e riquadri
// fermi: l'ipotesi (PR1b) era l'altezza della riga, cioè le metriche verticali
// che IL SISTEMA restituisce a Chromium, da fissare nel CSS. LA PROVA del 4/12
// NON la conferma: con hhea (e con OS/2 typo, che qui è uguale) scritto negli
// override le 6 scene sono identiche pixel per pixel a senza — il sistema oggi
// dà proprio le metriche del font, e la causa dello spostamento resta da trovare.
//
// Il formato (WOFF2, https://www.w3.org/TR/WOFF2/), com'è nei file veri:
//   · intestazione di 48 byte: firma «wOF2», flavor, length, numTables,
//     reserved, totalSavings, totalCompressedSize, majorVersion, minorVersion,
//     metaOffset, metaLength, metaOrigLength, privOffset, privLength;
//   · la directory, una voce per tabella: flags (i 6 bit bassi sono l'indice
//     nella lista delle tabelle NOTE qui sotto; 63 = il tag di 4 byte segue),
//     origLength in uintBase128 e — solo alle tabelle trasformate, e SEMPRE a
//     glyf e loca (versione 0 = trasformazione nulla) — transformLength;
//   · [metadati] [dati privati] e poi UN solo flusso Brotli: le tabelle in
//     fila, senza allineamento; in coda al più 3 byte zero.
//   head, hhea e OS/2 non si trasformano mai: nel flusso sono i byte veri.
// Qui si controlla che la somma delle tabelle sia la lunghezza del flusso
// decompresso: una directory letta male non passa in silenzio.
import { brotliDecompressSync } from 'node:zlib'

/** Le 63 tabelle NOTE della directory WOFF2 (§5.1), in ordine di indice. */
export const TABELLE_NOTE = Object.freeze([
  'cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'cvt ', 'fpgm', 'glyf', 'loca', 'prep', 'CFF ', 'VORG',
  'EBDT', 'EBLC', 'gasp', 'hdmx', 'kern', 'LTSH', 'PCLT', 'VDMX', 'vhea', 'vmtx', 'BASE', 'GDEF', 'GPOS', 'GSUB', 'EBSC',
  'JSTF', 'MATH', 'CBDT', 'CBLC', 'COLR', 'CPAL', 'SVG ', 'sbix', 'acnt', 'avar', 'bdat', 'bloc', 'bsln', 'cvar', 'fdsc',
  'feat', 'fmtx', 'fvar', 'gvar', 'hsty', 'just', 'lcar', 'mort', 'morx', 'opbd', 'prop', 'trak', 'Zapf', 'Silf', 'Glat',
  'Gloc', 'Feat', 'Sill',
])

const HEAD = 48
const MAGIA_HEAD = 0x5f0f3cf5

const errore = (testo) => new Error(`woff2: ${testo}`)

const comeBuffer = (dati) => {
  if (Buffer.isBuffer(dati)) return dati
  if (dati instanceof Uint8Array) return Buffer.from(dati.buffer, dati.byteOffset, dati.byteLength)
  throw new TypeError('woff2: vuole un Buffer o uno Uint8Array')
}

/**
 * uintBase128: 7 bit per byte, il bit alto dice «segue»; al più 5 byte, senza
 * uno zero in testa (una codifica non minimale è un errore, non un'alternativa).
 */
function uintBase128(buf, stato, cosa) {
  let valore = 0
  for (let i = 0; i < 5; i++) {
    if (stato.pos >= buf.length) throw errore(`la directory esce dal file (${cosa})`)
    const byte = buf[stato.pos++]
    if (valore === 0 && byte === 0x80) throw errore(`uintBase128 non minimale, uno zero in testa (${cosa})`)
    valore = valore * 128 + (byte & 0x7f)
    if (valore > 0xffffffff) throw errore(`uintBase128 oltre 32 bit (${cosa})`)
    if (!(byte & 0x80)) return valore
  }
  throw errore(`uintBase128 più lungo di 5 byte (${cosa})`)
}

/**
 * Le tabelle di un woff2: Map dal tag ai byte COME SONO NEL FLUSSO. Per head,
 * hhea, OS/2 e le altre non trasformate sono i byte veri; per glyf, loca e le
 * trasformate sono il formato trasformato (qui non si interpretano).
 * @param {Buffer | Uint8Array} dati
 * @returns {Map<string, Buffer>}
 */
export function tabelleWoff2(dati) {
  const buf = comeBuffer(dati)
  if (buf.length < HEAD) throw errore(`${buf.length} byte, meno dei ${HEAD} dell'intestazione`)
  const firma = buf.toString('latin1', 0, 4)
  if (firma !== 'wOF2') throw errore(`firma ${JSON.stringify(firma)}, non «wOF2»`)
  const length = buf.readUInt32BE(8)
  if (length !== buf.length) throw errore(`length ${length} ma il file ha ${buf.length} byte`)
  const numTables = buf.readUInt16BE(12)
  const totaleCompresso = buf.readUInt32BE(20)
  const metaOffset = buf.readUInt32BE(28)
  const metaLength = buf.readUInt32BE(32)
  const privOffset = buf.readUInt32BE(40)
  const privLength = buf.readUInt32BE(44)

  const stato = { pos: HEAD }
  const voci = []
  for (let i = 0; i < numTables; i++) {
    if (stato.pos >= buf.length) throw errore(`la directory esce dal file (voce ${i})`)
    const flags = buf[stato.pos++]
    const indice = flags & 0x3f
    let tag
    if (indice === 0x3f) {
      if (stato.pos + 4 > buf.length) throw errore(`la directory esce dal file (voce ${i})`)
      tag = buf.toString('latin1', stato.pos, stato.pos + 4)
      stato.pos += 4
    } else tag = TABELLE_NOTE[indice]
    const cosa = `voce ${i} ${tag}`
    const origLength = uintBase128(buf, stato, cosa)
    // bit 7: trasformata. glyf e loca scrivono la lunghezza anche a trasformazione nulla
    const trasformata = (flags & 0x80) !== 0
    const conLunghezzaTrasformata = tag === 'glyf' || tag === 'loca' || trasformata
    const nelFlusso = conLunghezzaTrasformata ? uintBase128(buf, stato, cosa) : origLength
    voci.push({ tag, nelFlusso })
  }

  // il flusso viene dopo la directory e i due blocchi opzionali
  let inizio = stato.pos
  if (metaLength) inizio = Math.max(inizio, metaOffset + metaLength)
  if (privLength) inizio = Math.max(inizio, privOffset + privLength)
  if (totaleCompresso === 0 || inizio + totaleCompresso > buf.length) {
    throw errore(`il flusso compresso (${totaleCompresso} byte da ${inizio}) esce dal file di ${buf.length} byte`)
  }
  let flusso
  try {
    flusso = brotliDecompressSync(buf.subarray(inizio, inizio + totaleCompresso))
  } catch (e) {
    throw errore(`il flusso Brotli non si decodifica (${e?.message ?? e})`)
  }
  const somma = voci.reduce((a, v) => a + v.nelFlusso, 0)
  if (somma !== flusso.length) throw errore(`le tabelle dichiarate sommano ${somma} byte, il flusso ne ha ${flusso.length}`)

  const tabelle = new Map()
  let offset = 0
  for (const v of voci) {
    tabelle.set(v.tag, flusso.subarray(offset, offset + v.nelFlusso))
    offset += v.nelFlusso
  }
  return tabelle
}

/**
 * Le metriche verticali di un woff2, in unità del font (FUnit: si dividono per
 * unitsPerEm): hhea, OS/2 typo, OS/2 win e il bit USE_TYPO_METRICS.
 * @param {Buffer | Uint8Array} dati
 */
export function leggiMetricheFont(dati) {
  const tabelle = tabelleWoff2(dati)
  const presa = (tag, minimo) => {
    const t = tabelle.get(tag)
    if (!t) throw errore(`manca la tabella ${tag}`)
    if (t.length < minimo) throw errore(`${tag} di ${t.length} byte, ne servono ${minimo}`)
    return t
  }
  const head = presa('head', 54)
  const hhea = presa('hhea', 36)
  const os2 = presa('OS/2', 78)
  if (head.readUInt32BE(12) !== MAGIA_HEAD) throw errore(`head senza la magia 5F0F3CF5`)
  const unitsPerEm = head.readUInt16BE(18)
  if (unitsPerEm < 16 || unitsPerEm > 16384) throw errore(`unitsPerEm ${unitsPerEm}, fuori da 16–16384`)
  return {
    unitsPerEm,
    hhea: { ascender: hhea.readInt16BE(4), descender: hhea.readInt16BE(6), lineGap: hhea.readInt16BE(8) },
    typo: { ascender: os2.readInt16BE(68), descender: os2.readInt16BE(70), lineGap: os2.readInt16BE(72) },
    win: { ascent: os2.readUInt16BE(74), descent: os2.readUInt16BE(76) },
    useTypoMetrics: (os2.readUInt16BE(62) & 0x0080) !== 0,
  }
}

/**
 * Le tre percentuali di unitsPerEm degli override del CSS Fonts 4, da hhea o da
 * OS/2 typo (i due set che il sistema può usare per l'altezza della riga), come
 * si SCRIVONO nel CSS. Il discendente è POSITIVO: «descent-override» vuole una
 * percentuale non negativa; uno negato viene scartato e restano le metriche del
 * sistema (visto il 4/12: document.fonts diceva «normal»).
 * @param {ReturnType<typeof leggiMetricheFont>} metriche
 * @param {'hhea' | 'typo'} fonte
 */
export function overrideFont(metriche, fonte = 'hhea') {
  if (fonte !== 'hhea' && fonte !== 'typo') throw new Error(`overrideFont: fonte «${fonte}», non è hhea né typo`)
  const m = metriche[fonte]
  const percentuale = (v) => (v / metriche.unitsPerEm) * 100
  return { ascent: percentuale(m.ascender), descent: -percentuale(m.descender), lineGap: percentuale(m.lineGap) }
}
