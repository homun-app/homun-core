// fase prove-rilascio (PR1, tappa 1c): la guardia sulla SCALA. Il 4/12 la
// galleria dava 172/172 diverse senza una riga del renderer cambiata: le catture
// a scala 1 (Emulation.setDeviceMetricsOverride) dipendevano dallo SCHERMO
// collegato — le approvate del 3/12 erano nate con uno schermo a scala 1, col
// solo Retina (scala 2) il testo scendeva di 1 px e lo scarto si accumulava
// nelle liste (chat-squadra-coda). --force-device-scale-factor=1 leva la
// dipendenza: una galleria non dipende dal monitor. La lista è PURA
// (scripts/lib/galleria-interruttori.mjs); qui si prova senza app né cattura,
// più una guardia sul sorgente della galleria (come le altre *-guard): che
// passi QUELLA lista e nessun'altra.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { INTERRUTTORI_GALLERIA } from '../lib/galleria-interruttori.mjs'

const GALLERIA = readFileSync(fileURLToPath(new URL('../galleria.mjs', import.meta.url)), 'utf8')

describe('galleria: gli interruttori del rendering deterministico non dipendono dallo schermo', () => {
  it('la scala del dispositivo è forzata a 1 (--force-device-scale-factor=1)', () => {
    expect(INTERRUTTORI_GALLERIA).toContain('--force-device-scale-factor=1')
  })

  it('la galleria passa QUELLA lista ad avviaSonda, e nessun\'altra (nessuna lista in linea che la scavalchi)', () => {
    expect(GALLERIA).toMatch(/interruttoriChromium:\s*INTERRUTTORI_GALLERIA\b/)
    expect(GALLERIA.match(/interruttoriChromium:/g)).toHaveLength(1)
    expect(GALLERIA).not.toMatch(/['"]--disable-gpu['"]/)
  })
})
