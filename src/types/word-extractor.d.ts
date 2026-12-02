// Dichiarazione locale di word-extractor 1.0.4 (fase cartelle-mac CM3): il
// pacchetto non porta i tipi suoi e @types/word-extractor non è fra le
// dipendenze ammesse. Qui c'è SOLO la superficie usata da
// main/agent/file-extract: extract(buffer) e il corpo del documento.
declare module 'word-extractor' {
  export interface WordDocument {
    getBody(): string
    getFootnotes(): string
    getHeaders(): string
    getAnnotations(): string
    getEndnotes(): string
    getText(): string
  }
  export default class WordExtractor {
    extract(source: Buffer): Promise<WordDocument>
  }
}
