// fase cartelle-mac (CM3): l'ESTRAZIONE del testo dai formati — PURO, gira
// nel WORKER (file-read-worker.ts): qui niente fs, niente Electron, niente
// DB; entra un buffer con l'estensione, escono i PEZZI del documento (pagine,
// slide, righe, fogli) già tagliati sull'intervallo chiesto. Una libreria
// leggera per formato, JS puro (CM0): unpdf (PDF, a pagine), mammoth (docx,
// testo semplice), read-excel-file (xlsx), word-extractor (doc); pptx e
// odt/ods/odp si aprono come zip con fflate e il testo si prende dall'XML
// (codice nostro, piccolo). Un file malformato lancia ExtractError: il worker
// lo riporta, il daemon non si blocca mai.
// Il tetto di caratteri NON sta qui: lo applica file-read.ts (pezzo da
// ~40.000), che decide anche cosa chiedere dopo.
import { extractText, getDocumentProxy } from 'unpdf'
import mammoth from 'mammoth'
import readXlsxFile from 'read-excel-file/node'
import WordExtractor from 'word-extractor'
import { unzipSync, type Unzipped } from 'fflate'
import { BINARY_EXTS, TEXT_EXTS, looksBinary, decodeText } from './file-formats'

export { BINARY_EXTS, TEXT_EXTS, looksBinary, decodeText }

/** L'unità con cui si sfoglia il documento: pagine (PDF), slide (pptx, odp), righe (testi e fogli), fogli (xlsx, ods). */
export type ExtractUnit = 'pagine' | 'righe' | 'fogli' | 'testo' | 'slide'

export interface ExtractPart {
  /** l'intestazione del pezzo: «page 3», «slide 2», «sheet Vendite» (null per le righe) */
  label: string | null
  text: string
}

export interface ExtractResult {
  unit: ExtractUnit
  /** i pezzi dell'intervallo chiesto, in ordine */
  parts: ExtractPart[]
  /** quante unità ha il documento (pagine, righe, slide; per i fogli, le righe del foglio scelto) */
  total: number
  /** la prima unità resa (1-based) */
  first: number
  /** i fogli del documento (xlsx, ods) e quello scelto */
  sheets?: string[]
  sheet?: string
}

export interface ExtractOptions {
  pagine?: string
  foglio?: string
  righe?: string
  da?: number
  a?: number
}

/** L'errore di estrazione, in parole (inglese, per il modello). */
export class ExtractError extends Error {
  constructor(readonly code: 'malformed' | 'binary' | 'format' | 'range' | 'not-found', message: string) {
    super(message)
    this.name = 'ExtractError'
  }
}

// ---- gli intervalli ----

/** «3», «3-7», «3,5,9-12» → i numeri (1-based) ordinati e senza doppioni, dentro `total`. */
export function parseNumbers(v: string | number | undefined, total: number): number[] {
  const s = String(v ?? '').trim()
  if (!s) return []
  const out = new Set<number>()
  for (const piece of s.split(',')) {
    const m = /^\s*(\d+)\s*(?:-\s*(\d+)\s*)?$/.exec(piece)
    if (!m) throw new ExtractError('range', `"${piece.trim()}" is not a page number or range (use 3 or 3-7).`)
    const a = Number(m[1])
    const b = m[2] ? Number(m[2]) : a
    for (let n = Math.min(a, b); n <= Math.max(a, b); n++) if (n >= 1 && n <= total) out.add(n)
  }
  return [...out].sort((x, y) => x - y)
}

/** Un intero positivo scritto dal modello (da, a): altrimenti errore di intervallo. */
function positiveInt(v: unknown, name: string): number | undefined {
  if (v === undefined || v === null || v === '') return undefined
  const n = Number(v)
  if (!Number.isInteger(n) || n < 1) throw new ExtractError('range', `${name} must be a positive line number, not "${String(v)}".`)
  return n
}

/** Le righe da/a (1-based, chiuse) su un elenco di righe: senza intervallo dalla prima. */
function sliceLines(lines: string[], opts: ExtractOptions): { parts: ExtractPart[]; first: number } {
  const da = positiveInt(opts.da, 'da') ?? 1
  const a = positiveInt(opts.a, 'a') ?? lines.length
  if (a < da) throw new ExtractError('range', `a (${a}) is before da (${da}).`)
  const first = Math.min(da, Math.max(lines.length, 1))
  return { parts: lines.slice(first - 1, a).map((text) => ({ label: null, text })), first }
}

// ---- testo e codice ----

const textResult = (text: string, opts: ExtractOptions): ExtractResult => {
  // l'a-capo finale non è una riga (come wc -l)
  const lines = text.split('\n')
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop()
  const { parts, first } = sliceLines(lines, opts)
  return { unit: 'testo', parts, total: lines.length, first }
}

// ---- PDF (unpdf, a pagine) ----

async function extractPdf(buf: Buffer, opts: ExtractOptions): Promise<ExtractResult> {
  let proxy: Awaited<ReturnType<typeof getDocumentProxy>>
  try {
    proxy = await getDocumentProxy(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength))
  } catch (e) {
    throw new ExtractError('malformed', `not a readable PDF (${e instanceof Error ? e.message.slice(0, 200) : String(e)})`)
  }
  const { totalPages, text } = await extractText(proxy, { mergePages: false })
  const pages = parseNumbers(opts.pagine, totalPages)
  const chosen = pages.length ? pages : Array.from({ length: totalPages }, (_, i) => i + 1)
  return {
    unit: 'pagine',
    parts: chosen.map((n) => ({ label: `page ${n}`, text: (text[n - 1] ?? '').replace(/[ \t]+\n/g, '\n').trimEnd() })),
    total: totalPages,
    first: chosen[0] ?? 1
  }
}

// ---- docx (mammoth), doc (word-extractor) ----

async function extractDocx(buf: Buffer, opts: ExtractOptions): Promise<ExtractResult> {
  let value: string
  try {
    value = (await mammoth.extractRawText({ buffer: buf })).value
  } catch (e) {
    throw new ExtractError('malformed', `not a readable .docx (${e instanceof Error ? e.message.slice(0, 200) : String(e)})`)
  }
  return textResult(value, opts)
}

async function extractDoc(buf: Buffer, opts: ExtractOptions): Promise<ExtractResult> {
  let value: string
  try {
    value = (await new WordExtractor().extract(buf)).getBody()
  } catch (e) {
    throw new ExtractError('malformed', `not a readable .doc (${e instanceof Error ? e.message.slice(0, 200) : String(e)})`)
  }
  return textResult(value, opts)
}

// ---- i fogli (xlsx con read-excel-file, ods dal suo XML): righe come tabella testuale ----

/** Una cella in testo: i numeri come scritti, le date ISO, gli oggetti (collegamenti) col loro testo; niente barre né a-capo dentro. */
function cellText(c: unknown): string {
  if (c === null || c === undefined) return ''
  if (c instanceof Date) return c.toISOString().slice(0, 10)
  if (typeof c === 'object') {
    const o = c as { text?: unknown; url?: unknown }
    return cellText(o.text ?? o.url ?? '')
  }
  return String(c).replace(/[|\r\n]+/g, ' ').trim()
}

/** Le righe di un foglio come testo: le celle separate da « | », le righe vuote in coda tolte. */
export function rowsToLines(rows: unknown[][]): string[] {
  const lines = rows.map((r) => {
    const cells = r.map(cellText)
    while (cells.length && cells[cells.length - 1] === '') cells.pop()
    return cells.join(' | ')
  })
  while (lines.length && lines[lines.length - 1] === '') lines.pop()
  return lines
}

/** Il foglio scelto (per nome, senza distinguere le maiuscole, o per numero da 1); senza, il primo. */
export function pickSheet<T extends { sheet?: string; name?: string }>(sheets: T[], v: string | number | undefined, ext: string): T {
  const s = String(v ?? '').trim()
  if (!s) {
    if (!sheets.length) throw new ExtractError('malformed', `the ${ext} has no sheet.`)
    return sheets[0]!
  }
  const byName = sheets.find((x) => (x.sheet ?? x.name ?? '').toLowerCase() === s.toLowerCase())
  if (byName) return byName
  if (/^\d+$/.test(s)) {
    const n = Number(s)
    if (n >= 1 && n <= sheets.length) return sheets[n - 1]!
  }
  const names = sheets.map((x) => x.sheet ?? x.name ?? '')
  throw new ExtractError('not-found', `there is no sheet "${s}" in this ${ext}: ${names.join(', ')}.`)
}

function sheetResult(name: string, rows: unknown[][], opts: ExtractOptions, all: string[]): ExtractResult {
  const lines = rowsToLines(rows)
  let first = 1
  let chosen = lines
  const r = String(opts.righe ?? '').trim()
  if (r) {
    const nums = parseNumbers(r, lines.length)
    if (!nums.length) throw new ExtractError('range', `righe "${r}" is beyond the ${lines.length} rows of the sheet.`)
    first = nums[0]!
    chosen = lines.slice(first - 1, nums[nums.length - 1])
  }
  return {
    unit: 'fogli',
    parts: [{ label: `sheet ${name}`, text: '' }, ...chosen.map((text) => ({ label: null, text }))],
    total: lines.length,
    first,
    sheets: all,
    sheet: name
  }
}

async function extractXlsx(buf: Buffer, opts: ExtractOptions): Promise<ExtractResult> {
  let sheets: Awaited<ReturnType<typeof readXlsxFile>>
  try {
    sheets = await readXlsxFile(buf, { dateFormat: 'YYYY-MM-DD' })
  } catch (e) {
    throw new ExtractError('malformed', `not a readable .xlsx (${e instanceof Error ? e.message.slice(0, 200) : String(e)})`)
  }
  const chosen = pickSheet(sheets, opts.foglio, '.xlsx')
  return sheetResult(chosen.sheet, chosen.data, opts, sheets.map((s) => s.sheet))
}

// ---- gli zip (fflate): pptx e ODF ----

const openZip = (buf: Buffer, keep: (name: string) => boolean): Unzipped => {
  let z: Unzipped
  try {
    z = unzipSync(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength), { filter: (f) => keep(f.name) })
  } catch (e) {
    throw new ExtractError('malformed', `the file is not a readable zip (${e instanceof Error ? e.message.slice(0, 200) : String(e)})`)
  }
  return z
}
const entry = (z: Unzipped, name: string): string | null => {
  const u8 = z[name] ?? z[name.replace(/^\//, '')]
  return u8 ? new TextDecoder('utf-8', { fatal: false }).decode(u8) : null
}
const need = (v: string | null, what: string): string => {
  if (v === null) throw new ExtractError('malformed', `${what} is missing.`)
  return v
}

/** Le entità XML, in un colpo solo (anche &#233; e &#xE9;), così «&amp;lt;» resta «&lt;». */
function decodeXml(s: string): string {
  return s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|([a-z]+));/gi, (m, hex: string | undefined, dec: string | undefined, name: string | undefined) => {
    if (hex) return String.fromCodePoint(parseInt(hex, 16))
    if (dec) return String.fromCodePoint(Number(dec))
    switch (name?.toLowerCase()) {
      case 'lt': return '<'
      case 'gt': return '>'
      case 'quot': return '"'
      case 'apos': return "'"
      case 'amp': return '&'
      default: return m
    }
  })
}

/** Il testo di un blocco ODF (un paragrafo): i tag di spazio, tab e a-capo diventano caratteri, gli altri tag escono. */
function odfText(block: string): string {
  return decodeXml(
    block
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
      .replace(/<text:s(?:\s+text:c="(\d+)")?\s*\/>/g, (_m, c: string | undefined) => ' '.repeat(Math.min(Number(c ?? 1), 200)))
      .replace(/<text:tab\s*\/>/g, '\t')
      .replace(/<text:line-break\s*\/>/g, '\n')
      .replace(/<[^>]+>/g, '')
  ).replace(/[ \t]{2,}/g, ' ')
}

/** I blocchi che aprono e chiudono un elemento (self-closing compreso): «<p …>…</p>» o «<p …/>». */
function blocks(xml: string, tag: string): Array<{ attrs: string; inner: string }> {
  const re = new RegExp(`<${tag}\\b([^>]*?)(?:/>|>([\\s\\S]*?)</${tag}>)`, 'g')
  const out: Array<{ attrs: string; inner: string }> = []
  let m: RegExpExecArray | null
  while ((m = re.exec(xml))) out.push({ attrs: m[1] ?? '', inner: m[2] ?? '' })
  return out
}
const attr = (attrs: string, name: string): string | undefined => new RegExp(`\\b${name}="([^"]*)"`).exec(attrs)?.[1]

/** Le celle di una riga ODF: le ripetizioni contano fino a un tetto, le celle coperte sono vuote. */
function odsCells(row: string): string[] {
  const cells: string[] = []
  for (const c of blocks(row, '(?:table:table-cell|table:covered-table-cell)')) {
    const text = blocks(c.inner, '(?:text:p|text:h)').map((p) => odfText(p.inner)).join('\n')
    const rep = Math.min(Number(attr(c.attrs, 'table:number-columns-repeated') ?? 1), 1024)
    for (let i = 0; i < rep; i++) cells.push(text)
  }
  return cells
}

function extractOds(buf: Buffer, opts: ExtractOptions): ExtractResult {
  const xml = need(entry(openZip(buf, (n) => n === 'content.xml'), 'content.xml'), 'content.xml')
  const tables = blocks(xml, 'table:table').map((t) => ({ name: decodeXml(attr(t.attrs, 'table:name') ?? ''), rows: odsRows(t.inner) }))
  const chosen = pickSheet(tables, opts.foglio, '.ods')
  return sheetResult(chosen.name, chosen.rows, opts, tables.map((t) => t.name))
}

/** Le righe di un foglio ODF: quelle ripetute contano fino a un tetto. */
function odsRows(inner: string): string[][] {
  const rows: string[][] = []
  for (const r of blocks(inner, 'table:table-row')) {
    const cells = odsCells(r.inner)
    const rep = Math.min(Number(attr(r.attrs, 'table:number-rows-repeated') ?? 1), 200)
    for (let i = 0; i < rep; i++) rows.push(cells)
  }
  return rows
}

function extractOdt(buf: Buffer, opts: ExtractOptions): Promise<ExtractResult> {
  const xml = need(entry(openZip(buf, (n) => n === 'content.xml'), 'content.xml'), 'content.xml')
  const text = blocks(xml, '(?:text:p|text:h)').map((p) => odfText(p.inner)).join('\n')
  return Promise.resolve(textResult(text, opts))
}

function extractOdp(buf: Buffer, opts: ExtractOptions): Promise<ExtractResult> {
  const xml = need(entry(openZip(buf, (n) => n === 'content.xml'), 'content.xml'), 'content.xml')
  const slides = blocks(xml, 'draw:page')
  const chosen = parseNumbers(opts.pagine, slides.length)
  const idx = chosen.length ? chosen : slides.map((_, i) => i + 1)
  return Promise.resolve({
    unit: 'slide',
    parts: idx.map((n) => ({ label: `slide ${n}`, text: blocks(slides[n - 1]!.inner, '(?:text:p|text:h)').map((p) => odfText(p.inner)).join('\n') })),
    total: slides.length,
    first: idx[0] ?? 1
  })
}

/** I paragrafi di una slide (a:p): i pezzi di testo (a:t) uniti, un paragrafo per riga. */
function slideText(xml: string): string {
  return blocks(xml, 'a:p').map((p) => decodeXml(blocks(p.inner, 'a:t').map((t) => t.inner).join('')).replace(/<[^>]+>/g, '')).join('\n')
}

/** L'ordine delle slide è quello di presentation.xml (l'elenco r:id + i rels); senza, l'ordine dei numeri. */
function slideOrder(z: Unzipped, names: string[]): string[] {
  const pres = entry(z, 'ppt/presentation.xml')
  const rels = entry(z, 'ppt/_rels/presentation.xml.rels')
  if (pres && rels) {
    const byId = new Map<string, string>()
    for (const r of blocks(rels, 'Relationship')) {
      const id = attr(r.attrs, 'Id')
      const target = attr(r.attrs, 'Target')
      if (id && target) byId.set(id, target.replace(/^\.?\//, '').replace(/^ppt\//, ''))
    }
    const ids = [...pres.matchAll(/<p:sldId\b[^>]*\br:id="([^"]+)"/g)].map((m) => m[1]!)
    const ordered = ids.map((id) => byId.get(id)).filter((t): t is string => !!t)
    if (ordered.length) return ordered.map((t) => (t.startsWith('slides/') ? `ppt/${t}` : `ppt/slides/${t.replace(/^.*\//, '')}`))
  }
  return names.sort((a, b) => Number(/(\d+)\.xml$/.exec(a)?.[1] ?? 0) - Number(/(\d+)\.xml$/.exec(b)?.[1] ?? 0))
}

function extractPptx(buf: Buffer, opts: ExtractOptions): Promise<ExtractResult> {
  const z = openZip(buf, (n) => n === 'ppt/presentation.xml' || n === 'ppt/_rels/presentation.xml.rels' || /^ppt\/slides\/slide\d+\.xml$/.test(n))
  const names = Object.keys(z).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
  if (!names.length) throw new ExtractError('malformed', 'the .pptx has no slides.')
  const ordered = slideOrder(z, names)
  const chosen = parseNumbers(opts.pagine, ordered.length)
  const idx = chosen.length ? chosen : ordered.map((_, i) => i + 1)
  return Promise.resolve({
    unit: 'slide',
    parts: idx.map((n) => ({ label: `slide ${n}`, text: slideText(need(entry(z, ordered[n - 1]!), 'a slide')) })),
    total: ordered.length,
    first: idx[0] ?? 1
  })
}

// ---- il dispatcher ----

/**
 * Estrae il testo di un buffer secondo l'estensione (col punto, minuscola) e
 * l'intervallo chiesto. Lancia ExtractError per un binario, un formato chiuso,
 * un documento malformato o un intervallo che non vale.
 */
export async function extractDocument(buf: Buffer, ext: string, opts: ExtractOptions = {}): Promise<ExtractResult> {
  if (BINARY_EXTS.has(ext)) {
    throw new ExtractError('binary', `it is a ${ext.slice(1)} file: binary files are not read. Office formats to convert: pdf, docx, xlsx; otherwise ask the user for a text export.`)
  }
  switch (ext) {
    case '.pdf': return extractPdf(buf, opts)
    case '.docx': return extractDocx(buf, opts)
    case '.doc': return extractDoc(buf, opts)
    case '.xlsx': case '.xlsm': return extractXlsx(buf, opts)
    case '.pptx': return extractPptx(buf, opts)
    case '.ods': return extractOds(buf, opts)
    case '.odt': return extractOdt(buf, opts)
    case '.odp': return extractOdp(buf, opts)
    default: {
      if (looksBinary(buf)) throw new ExtractError('binary', 'it is a binary file (no readable text): binary files are not read.')
      const { text, valid } = decodeText(buf)
      if (!valid && /[\uFFFD]/.test(text.slice(0, 4096))) throw new ExtractError('binary', 'it is not UTF-8 text (probably a binary or a legacy encoding): only UTF-8 text is read.')
      return textResult(text, opts)
    }
  }
}
