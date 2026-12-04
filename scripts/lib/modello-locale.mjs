// Il server LOCALE del modello di Engramma per le sonde (fase prove-rilascio,
// PR2, tappa 2b — decisione di Fabio del 4/12: il modello NON si scarica dalla
// rete). Il motore lo chiede all'indirizzo di ENGRAMMA_PULL_BASE (una variabile
// letta dal binario del motore, che in produzione non esiste): qui quel base è
// un server su 127.0.0.1, porta 0 (la sceglie il sistema), che serve in SOLA
// LETTURA la copia già scaricata in ~/.cache/engramma/models. È il server che
// la sonda delle correzioni (C8/C9) aveva dentro di sé: ora è uno per tutte le
// sonde della memoria, niente seconda copia.
//   GET  /ibm-granite/granite-embedding-97m-multilingual-r2/resolve/<commit>/<file>
// <commit> sono 40 cifre esadecimali, <file> sta sotto la cartella del commit.
// Tutto il resto — un altro modello, un file che manca, un percorso che esce
// dalla cartella della copia — è un 404: il server non legge MAI fuori dalla
// copia locale. `richieste` tiene { metodo, file, codice } per i controlli di
// chi l'ha avviato. Nessuna rete fuori da 127.0.0.1.
// Il controllo «il modello si scarica e diventa presente» resta delle sonde.
import { createServer } from 'node:http'
import { createReadStream, existsSync, statSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { homedir } from 'node:os'

export const MODELLO_ENGRAMMA = 'granite-embedding-97m-multilingual-r2'
/** La copia locale (sola lettura): <cache>/<modello>/<commit>/<file>. */
export const CACHE_MODELLI_ENGRAMMA = join(homedir(), '.cache', 'engramma', 'models', MODELLO_ENGRAMMA)

/** Il percorso che il motore chiede: [ , commit, file ] oppure null. */
export const percorsoModello = (percorso) =>
  /^\/ibm-granite\/granite-embedding-97m-multilingual-r2\/resolve\/([0-9a-f]{40})\/(.+)$/.exec(percorso ?? '') ?? null

/** Il file della copia per commit + file richiesto, o null se manca o esce dalla cartella. */
export const fileDellaCopia = (cacheDir, commit, richiesto) => {
  let decodificato
  try { decodificato = decodeURIComponent(richiesto) } catch { return null }
  const radice = resolve(cacheDir)
  const file = resolve(radice, commit, decodificato)
  return file.startsWith(radice + sep) && existsSync(file) && statSync(file).isFile() ? file : null
}

/** Il server del modello: avvia() sceglie la porta, richieste è il registro, chiudi() spegne. */
export const modelloLocale = ({ cacheDir = CACHE_MODELLI_ENGRAMMA } = {}) => {
  let url = null
  const richieste = []
  const server = createServer((req, res) => {
    req.on('error', () => { /* il client è andato via */ })
    res.on('close', () => { /* come sopra */ })
    req.resume()
    const percorso = (req.url ?? '/').split('?')[0]
    const m = percorsoModello(percorso)
    const file = m ? fileDellaCopia(cacheDir, m[1], m[2]) : null
    if (!file) {
      richieste.push({ metodo: req.method ?? '?', percorso, codice: 404 })
      res.statusCode = 404
      res.end('not found')
      return
    }
    richieste.push({ metodo: req.method ?? '?', percorso, codice: 200 })
    res.statusCode = 200
    res.setHeader('content-type', 'application/octet-stream')
    res.setHeader('content-length', statSync(file).size)
    if (req.method === 'HEAD') { res.end(); return }
    createReadStream(file).on('error', () => { res.destroy() }).pipe(res)
  })
  server.on('clientError', (_e, socket) => { try { socket.end('HTTP/1.1 400 Bad Request\r\n\r\n') } catch { /* già chiuso */ } })
  return {
    richieste,
    /** L'indirizzo da dare a ENGRAMMA_PULL_BASE (null prima di avvia()). */
    get url() { return url },
    get porta() { return url === null ? null : Number(new URL(url).port) },
    avvia: async () => {
      if (!existsSync(cacheDir)) throw new Error(`manca il modello nella copia locale ${cacheDir} (serve per ENGRAMMA_PULL_BASE)`)
      await new Promise((r) => server.listen(0, '127.0.0.1', r))
      url = `http://127.0.0.1:${server.address().port}`
      return url
    },
    chiudi: () => new Promise((r) => { server.closeAllConnections?.(); server.close(() => r()) })
  }
}
