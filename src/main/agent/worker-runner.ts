// fase cartelle-mac (CM3): il WORKER dell'estrazione (worker_threads). Il
// daemon NON parse mai un documento nel suo thread: manda il buffer a un
// worker e aspetta la risposta con un tempo massimo (30 s) e un limite di
// memoria (resourceLimits di V8: un worker che esagera muore, il daemon no).
// Al tempo scaduto il worker viene ucciso (terminate) e l'errore è in parole.
// Lo script del worker entra nell'output di electron-vite accanto a index.js
// (input «file-read-worker» in electron.vite.config.ts): qui si risolve il
// percorso, l'unico punto che sa dove sta il bundle. Nei test lo script si
// inietta (il sorgente è TypeScript: Node non lo carica da solo).
import { Worker } from 'node:worker_threads'
import { dirname, basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const EXTRACT_TIMEOUT_MS = 30_000
export const EXTRACT_MEMORY_MB = 512

export type ExtractionErrorCode = 'timeout' | 'worker-error' | 'worker-exited'

export class ExtractionError extends Error {
  constructor(readonly code: ExtractionErrorCode, message: string) {
    super(message)
    this.name = 'ExtractionError'
  }
}

export interface RunWorkerOptions {
  /** il tempo massimo prima di uccidere il worker (default 30 s) */
  timeoutMs?: number
  /** il tetto dell'heap del worker, in MB (default 512) */
  memoryMb?: number
  /** vede il worker appena nasce (i test controllano che venga distrutto) */
  observe?: (worker: Worker) => void
}

/**
 * Il protocollo col worker: workerData è il carico; il worker risponde con UN
 * messaggio { ok: true, result } oppure { ok: false, error, code }.
 */
export interface WorkerReply<T> {
  ok: boolean
  result?: T
  error?: string
  code?: string
}

/** Dove sta lo script del worker: accanto a index.js nell'output del main (se questo modulo finisce in chunks/, si sale di un livello). */
export function workerScriptPath(): string {
  const here = dirname(fileURLToPath(import.meta.url))
  return join(basename(here) === 'chunks' ? dirname(here) : here, 'file-read-worker.js')
}

/**
 * Fa girare `script` in un worker con `payload` e rende la risposta; a tempo
 * scaduto uccide il thread e rifiuta con ExtractionError('timeout').
 */
export function runExtraction<T, R>(script: string, payload: T, opts: RunWorkerOptions = {}): Promise<R> {
  const timeoutMs = opts.timeoutMs ?? EXTRACT_TIMEOUT_MS
  const memoryMb = opts.memoryMb ?? EXTRACT_MEMORY_MB
  return new Promise<R>((resolve, reject) => {
    const worker = new Worker(script, {
      workerData: payload,
      resourceLimits: { maxOldGenerationSizeMb: memoryMb, maxYoungGenerationSizeMb: Math.min(64, memoryMb), stackSizeMb: 4 }
    })
    opts.observe?.(worker)
    let done = false
    const finish = (fn: () => void): void => {
      if (done) return
      done = true
      clearTimeout(timer)
      fn()
    }
    const timer = setTimeout(() => {
      finish(() => {
        void worker.terminate()
        reject(new ExtractionError('timeout', `the extraction did not finish within ${Math.round(timeoutMs / 1000)} s: the worker was stopped`))
      })
    }, timeoutMs)
    worker.once('message', (m: WorkerReply<R>) =>
      finish(() => {
        if (m && m.ok) resolve(m.result as R)
        else reject(new ExtractionError('worker-error', String((m && m.error) || 'the extraction failed')))
      })
    )
    worker.once('error', (e) => finish(() => reject(new ExtractionError('worker-error', e instanceof Error ? e.message : String(e)))))
    worker.once('exit', (code) => finish(() => reject(new ExtractionError('worker-exited', `the worker exited with code ${code} before answering`))))
  })
}
