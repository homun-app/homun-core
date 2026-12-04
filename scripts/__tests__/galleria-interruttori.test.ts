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
//
// fase prove-rilascio (PR1, tappa 1e): la guardia sulle BARRE DI SCORRIMENTO.
// Il 4/12 componenti-modulo è uscita diversa (2 su 2) con lo stesso codice e
// la stessa build delle 12:10: alle 13:11:27 bluetoothd ha perso il mouse
// («Device disconnected - Logi POP Mouse») e macOS, con «Mostra barre di
// scorrimento» non impostato (Automatico), è passato dalle barre CLASSICHE a
// quelle a SOVRAPPOSIZIONE. Blink riserva alla barra, nella larghezza che dà a
// una textarea dai `cols`, 15 px con le barre classiche e 16 con quelle a
// sovrapposizione (misurato: 11 e 14 con scrollbar-width: thin, 0 con hidden):
// ceil(20 × 7) + 15 + 24 + 2 = 181 (le approvate) diventa 182. L'interruttore
// --disable-features=OverlayScrollbar le tiene CLASSICHE qualunque dispositivo
// sia collegato; la galleria lo VERIFICA nella pagina prima della prima scena
// (la lista può restare giusta mentre un Electron nuovo smette di onorarla).
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { INTERRUTTORI_GALLERIA, SPESSORE_BARRA_CLASSICA, controlloBarreClassiche, leggiSpessoreBarra } from '../lib/galleria-interruttori.mjs'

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

describe('galleria: le barre di scorrimento sono CLASSICHE sempre (non dipendono dal mouse collegato)', () => {
  it('la lista spegne le barre a sovrapposizione (--disable-features=OverlayScrollbar), una volta sola', () => {
    expect(INTERRUTTORI_GALLERIA).toContain('--disable-features=OverlayScrollbar')
    // Chromium tiene l'ULTIMO --disable-features: due liste si scavalcano in silenzio
    expect(INTERRUTTORI_GALLERIA.filter((x) => x.startsWith('--disable-features=') || x.startsWith('--enable-features='))).toHaveLength(1)
  })

  it('la premessa verificata nella pagina: 15 px è la barra classica; un altro numero è il motivo per fermarsi', () => {
    expect(SPESSORE_BARRA_CLASSICA).toBe(15)
    expect(controlloBarreClassiche(SPESSORE_BARRA_CLASSICA)).toBeNull()
    for (const spessore of [0, 14, 16]) {
      const rosso = controlloBarreClassiche(spessore)
      expect(rosso).toContain(`${spessore} px`)
      expect(rosso).toContain('15 px')
      expect(rosso).toContain('--disable-features=OverlayScrollbar')
    }
  })

  it('la lettura chiede alla pagina quanto occupa nel layout una barra VERA (overflow-y: scroll), e lascia la pagina com\'era', async () => {
    let espressione = ''
    const spessore = await leggiSpessoreBarra({ eval: async (e: string) => { espressione = e; return 15 } })
    expect(spessore).toBe(15)
    expect(espressione).toMatch(/overflow-y:\s*scroll/)
    expect(espressione).toMatch(/offsetWidth\s*-\s*[a-zA-Z]+\.clientWidth/)
    expect(espressione).toMatch(/\.remove\(\)/)
  })

  it('la galleria verifica la premessa nella pagina PRIMA della prima scena (source guard)', () => {
    expect(GALLERIA).toMatch(/controlloBarreClassiche\(await leggiSpessoreBarra\(s\)\)/)
    // la verifica sta tra la pagina su e la prima scena della corsa (la
    // guida): senza, la lista può restare giusta mentre un Electron nuovo
    // smette di onorarla, e lo si scopre da N scene «diverse» senza motivo
    const paginaSu = GALLERIA.indexOf("log('pagina su; orologio fermo")
    const verifica = GALLERIA.indexOf('controlloBarreClassiche(await leggiSpessoreBarra(s))')
    const primaScena = GALLERIA.indexOf("await s.scena('avvio (guida)')")
    expect(paginaSu).toBeGreaterThan(0)
    expect(primaScena).toBeGreaterThan(paginaSu)
    expect(verifica).toBeGreaterThan(paginaSu)
    expect(verifica).toBeLessThan(primaScena)
  })
})
