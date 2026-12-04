// Il server LOCALE del modello di Engramma delle sonde (ENGRAMMA_PULL_BASE): la
// decisione del 4/12 (fase prove-rilascio, PR2) è che il modello NON si scarica
// dalla rete. Il server serve la copia locale in sola lettura, su 127.0.0.1, e
// NON legge mai fuori dalla sua cartella. Rete: solo 127.0.0.1; la copia qui è
// una temporanea (mai ~/.cache/engramma/models).
import { describe, expect, it, beforeAll, afterAll } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { request } from 'node:http'
import { TEST_TMP_BASE } from '../../src/test-tmp'

// l'helper è un .mjs delle sonde: si importa com'è
const { modelloLocale, percorsoModello, fileDellaCopia, MODELLO_ENGRAMMA } = await import('../lib/modello-locale.mjs')

const dir = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-modello-locale-test-'))
// la copia è <dir>/cache; FUORI (a <dir>/segreto.txt) c'è un file che il server non deve mai servire
const cacheDir = join(dir, 'cache')
const COMMIT = '835ad14087e140460703cf0fae09f97d469d65c2'
const BASE = `/ibm-granite/${MODELLO_ENGRAMMA}/resolve/${COMMIT}`
const CONFIG = '{"model_type":"finto-di-prova"}'
const PESI = 'pesi finti'
let server: any = null
let porta = 0

/** una richiesta GREZZA: il percorso parte com'è scritto (fetch normalizzerebbe i punti) */
const grezza = (metodo: string, percorso: string) => new Promise<{ codice: number; corpo: string; intestazioni: Record<string, string | string[] | undefined> }>((r, g) => {
  const q = request({ host: '127.0.0.1', port: porta, method: metodo, path: percorso }, (res) => {
    let corpo = ''
    res.setEncoding('utf8')
    res.on('data', (c) => (corpo += c))
    res.on('end', () => r({ codice: res.statusCode ?? 0, corpo, intestazioni: res.headers }))
  })
  q.on('error', g)
  q.end()
})

beforeAll(async () => {
  mkdirSync(join(cacheDir, COMMIT, 'onnx'), { recursive: true })
  writeFileSync(join(cacheDir, COMMIT, 'config.json'), CONFIG)
  writeFileSync(join(cacheDir, COMMIT, 'onnx', 'model.onnx'), PESI)
  writeFileSync(join(dir, 'segreto.txt'), 'FUORI dalla copia')
  server = modelloLocale({ cacheDir })
  const url = await server.avvia()
  porta = Number(new URL(url).port)
})

afterAll(async () => {
  await server?.chiudi()
  rmSync(dir, { recursive: true, force: true })
})

describe('modello-locale: il percorso che il motore chiede', () => {
  it('riconosce un commit di 40 cifre esadecimali e il file sotto la cartella del commit', () => {
    expect(percorsoModello(`${BASE}/config.json`)?.slice(1)).toEqual([COMMIT, 'config.json'])
    expect(percorsoModello(`${BASE}/onnx/model.onnx`)?.slice(1)).toEqual([COMMIT, 'onnx/model.onnx'])
    expect(percorsoModello(`${BASE}/.engramma-sha256.json`)?.[2]).toBe('.engramma-sha256.json')
  })

  it('NON riconosce un altro modello, un commit più corto o non esadecimale, un percorso senza file', () => {
    expect(percorsoModello(`/ibm-granite/altro-modello/resolve/${COMMIT}/config.json`)).toBeNull()
    expect(percorsoModello(`/ibm-granite/${MODELLO_ENGRAMMA}/resolve/${COMMIT.slice(0, 39)}/config.json`)).toBeNull()
    expect(percorsoModello(`/ibm-granite/${MODELLO_ENGRAMMA}/resolve/${COMMIT.replace(/0/g, 'z')}/config.json`)).toBeNull()
    expect(percorsoModello(`/ibm-granite/${MODELLO_ENGRAMMA}/resolve/${COMMIT}/`)).toBeNull()
    expect(percorsoModello(null)).toBeNull()
  })
})

describe('modello-locale: il file della copia', () => {
  it("trova il file che c'è, anche in una sottocartella", () => {
    expect(fileDellaCopia(cacheDir, COMMIT, 'config.json')).toBe(join(cacheDir, COMMIT, 'config.json'))
    expect(fileDellaCopia(cacheDir, COMMIT, 'onnx%2Fmodel.onnx')).toBe(join(cacheDir, COMMIT, 'onnx', 'model.onnx'))
  })

  it('è null se il file manca, se il percorso esce dal commit o dalla copia, se punta a una cartella, se non si può decodificare', () => {
    expect(fileDellaCopia(cacheDir, COMMIT, 'manca.bin')).toBeNull()
    expect(fileDellaCopia(cacheDir, COMMIT, '../segreto-dentro-la-cache.txt')).toBeNull()
    // senza la guardia risalirebbe a <dir>/segreto.txt, FUORI dalla copia
    expect(fileDellaCopia(cacheDir, COMMIT, '../../segreto.txt')).toBeNull()
    expect(fileDellaCopia(cacheDir, COMMIT, 'onnx')).toBeNull()
    expect(fileDellaCopia(cacheDir, COMMIT, '%E0%A4%A')).toBeNull()
  })
})

describe('modello-locale: il server su 127.0.0.1', () => {
  it('serve i file della copia con la lunghezza; HEAD dà la lunghezza e nessun corpo', async () => {
    const r = await grezza('GET', `${BASE}/config.json`)
    expect(r.codice).toBe(200)
    expect(r.corpo).toBe(CONFIG)
    expect(Number(r.intestazioni['content-length'])).toBe(Buffer.byteLength(CONFIG))
    const h = await grezza('HEAD', `${BASE}/onnx/model.onnx`)
    expect(h.codice).toBe(200)
    expect(h.corpo).toBe('')
    expect(Number(h.intestazioni['content-length'])).toBe(Buffer.byteLength(PESI))
  })

  it("dà 404 a ciò che non è un file della copia, senza leggere fuori dalla copia", async () => {
    const fuori = await grezza('GET', `${BASE}/%2e%2e/%2e%2e/segreto.txt`)
    expect([fuori.codice, fuori.corpo]).toEqual([404, 'not found'])
    for (const p of ['/ibm-granite/altro-modello/resolve/x/y', `${BASE}/manca.bin`, `${BASE}/onnx`, '/v1/models', '/']) {
      const r = await grezza('GET', p)
      expect([r.codice, r.corpo]).toEqual([404, 'not found'])
    }
    expect(server.url).toBe(`http://127.0.0.1:${porta}`)
    expect(server.porta).toBe(porta)
  })

  it('registra le richieste che ha servito e quelle rifiutate', () => {
    const r = server.richieste
    expect(r.some((x: { codice: number; percorso: string }) => x.codice === 200 && x.percorso === `${BASE}/config.json`)).toBe(true)
    expect(r.some((x: { codice: number; percorso: string }) => x.codice === 404 && x.percorso === `${BASE}/%2e%2e/%2e%2e/segreto.txt`)).toBe(true)
  })
})

describe('modello-locale: senza la copia locale non si avvia', () => {
  it('avvia() rifiuta col motivo (nessuna porta aperta, niente rete)', async () => {
    const senza = modelloLocale({ cacheDir: join(dir, 'non-ce') })
    await expect(senza.avvia()).rejects.toThrow(/manca il modello nella copia locale .*non-ce.*ENGRAMMA_PULL_BASE/)
    expect(senza.url).toBeNull()
  })
})
