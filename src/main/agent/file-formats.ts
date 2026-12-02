// fase cartelle-mac (CM3): le ESTENSIONI e il riconoscimento dei binari —
// PURO, senza dipendenze. Lo legge anche file-read.ts (nel thread del daemon)
// per rifiutare un binario PRIMA di mandarlo al worker: per questo sta fuori
// da file-extract.ts, che si porta dietro le librerie dei formati.
/** Le estensioni che sono testo o codice (UTF-8): si leggono come righe. */
export const TEXT_EXTS: ReadonlySet<string> = new Set([
  '.txt', '.md', '.markdown', '.mdx', '.rst', '.adoc', '.org', '.tex', '.csv', '.tsv', '.json', '.jsonl', '.json5', '.yaml', '.yml', '.toml', '.ini', '.cfg', '.conf', '.log',
  '.xml', '.html', '.htm', '.svg', '.css', '.scss', '.less',
  '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.py', '.rb', '.go', '.rs', '.java', '.kt', '.kts', '.swift', '.m', '.mm', '.c', '.h', '.cpp', '.hpp', '.cs', '.php', '.pl', '.lua', '.sql', '.sh', '.bash', '.zsh', '.fish', '.ps1', '.bat', '.gradle', '.properties', '.proto', '.dockerfile', '.makefile', '.r', '.jl', '.dart', '.ex', '.exs', '.erl', '.hs', '.clj', '.vim', '.lock'
])

/** I formati che NON si leggono in questa fase (binari, pacchetti Apple): rifiuto in parole, con la via d'uscita. */
export const BINARY_EXTS: ReadonlySet<string> = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.heic', '.heif', '.tiff', '.tif', '.bmp', '.ico', '.icns', '.psd', '.ai',
  '.zip', '.tar', '.gz', '.tgz', '.bz2', '.xz', '.7z', '.rar', '.dmg', '.iso', '.pkg', '.app', '.jar', '.class', '.war',
  '.exe', '.dll', '.so', '.dylib', '.bin', '.o', '.a', '.wasm', '.woff', '.woff2', '.ttf', '.otf', '.eot',
  '.mp3', '.wav', '.aac', '.flac', '.ogg', '.m4a', '.mp4', '.mov', '.avi', '.mkv', '.webm',
  '.pages', '.numbers', '.key', '.one', '.accdb', '.mdb', '.sqlite', '.db', '.bak'
])

/** Un binario si riconosce dai byte: uno zero, o tanti caratteri di controllo, nei primi 8 KB. */
export function looksBinary(buf: Buffer): boolean {
  const n = Math.min(buf.length, 8192)
  let controls = 0
  for (let i = 0; i < n; i++) {
    const b = buf[i]!
    if (b === 0) return true
    if (b < 0x20 && b !== 0x09 && b !== 0x0a && b !== 0x0d && b !== 0x0c && b !== 0x1b) controls++
  }
  return n > 0 && controls / n > 0.1
}

/** Decodifica UTF-8; se non è UTF-8 valido lo si dice (caratteri sostituiti), senza rifiutare. */
export function decodeText(buf: Buffer): { text: string; valid: boolean } {
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(buf), valid: true }
  } catch {
    return { text: new TextDecoder('utf-8', { fatal: false }).decode(buf), valid: false }
  }
}
