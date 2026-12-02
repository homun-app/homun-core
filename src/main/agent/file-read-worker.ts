// fase cartelle-mac (CM3): lo script del WORKER dell'estrazione. È un input
// a sé di electron-vite (file-read-worker.js accanto a index.js): riceve il
// buffer e l'estensione, estrae (file-extract.ts, PURA) e risponde con UN
// messaggio. Tutto ciò che può bloccare o gonfiare la memoria sta di là dal
// thread del daemon: il tempo e il limite li mette worker-runner.ts.
import { parentPort, workerData } from 'node:worker_threads'
import { extractDocument, type ExtractOptions } from './file-extract'

interface Payload {
  buf: Uint8Array
  ext: string
  opts: ExtractOptions
}

const port = parentPort
if (port) {
  const { buf, ext, opts } = workerData as Payload
  // il buffer arriva per copia strutturata come Uint8Array: torna Buffer
  const buffer = Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength)
  extractDocument(buffer, ext, opts).then(
    (result) => port.postMessage({ ok: true, result }),
    (e: unknown) => port.postMessage({ ok: false, error: e instanceof Error ? e.message : String(e), ...(e && typeof e === 'object' && 'code' in e ? { code: String(e.code) } : {}) })
  )
}
