// La finestra COPERTA (F7, 25/11; fase prove-rilascio PR2, tappa 2f): una
// finestra che un'altra copre è NASCOSTA per Chromium — i fotogrammi non
// partono, e una sonda che aspetta un requestAnimationFrame o uno scatto CDP
// resta appesa con l'app ferma a 0% di CPU. Gli interruttori che lo evitano
// stanno in UN posto solo (CHROMIUM_COVERED in scripts/lib/sonda.mjs): il
// motore comune (avviaSonda → avvia) li passa SEMPRE, e con lui le sonde che
// avviano l'app da sé (fase-prima-release). Qui niente si avvia: l'argv è
// PURO e le guardie leggono i sorgenti.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// l'helper è un .mjs delle sonde: si importa com'è (niente si avvia: argvDellApp è pura)
const { CHROMIUM_COVERED, argvDellApp } = await import('../lib/sonda.mjs')

const sondaSrc = readFileSync(fileURLToPath(new URL('../lib/sonda.mjs', import.meta.url)), 'utf8')
const primaReleaseSrc = readFileSync(fileURLToPath(new URL('../fase-prima-release-probe.mjs', import.meta.url)), 'utf8')

const TRE = [
  '--disable-features=MacWebContentsOcclusion',
  '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding'
]
/** quante volte una stringa sta in un testo */
const volte = (testo: string, parte: string): number => testo.split(parte).length - 1

describe('la finestra coperta: gli interruttori di Chromium in un posto solo', () => {
  it('CHROMIUM_COVERED sono i tre, in quest\'ordine, e non si toccano', () => {
    expect([...CHROMIUM_COVERED]).toEqual(TRE)
    expect(Object.isFrozen(CHROMIUM_COVERED)).toBe(true)
  })

  it('l\'argv dell\'app: la porta CDP, la lingua, i tre SEMPRE, poi quelli della sonda', () => {
    expect(argvDellApp(9375)).toEqual(['.', '--remote-debugging-port=9375', '--lang=it', ...TRE])
    expect(argvDellApp(4321, ['--force-device-scale-factor=1'])).toEqual([
      '.', '--remote-debugging-port=4321', '--lang=it', ...TRE, '--force-device-scale-factor=1'
    ])
    // la porta CDP è UNA, quella ricevuta (mai una fissa, mai calcolata da --run)
    expect(argvDellApp(4321).filter((a) => a.startsWith('--remote-debugging-port='))).toEqual(['--remote-debugging-port=4321'])
  })

  it('il motore comune avvia l\'app con quell\'argv: gli interruttori stanno nel sorgente UNA volta sola', () => {
    expect(sondaSrc).toContain('spawn(ELECTRON, argvDellApp(debugPort, interruttoriChromium)')
    expect(volte(sondaSrc, "'--disable-features=MacWebContentsOcclusion'")).toBe(1)
    expect(volte(sondaSrc, "'--disable-renderer-backgrounding'")).toBe(1)
  })

  it('fase-prima-release avvia l\'app da sé: prende l\'argv dal motore, senza una seconda copia', () => {
    expect(primaReleaseSrc).toContain("import { argvDellApp } from './lib/sonda.mjs'")
    expect(primaReleaseSrc).toContain('spawn(ELECTRON, argvDellApp(DEBUG_PORT)')
    expect(primaReleaseSrc).not.toContain('MacWebContentsOcclusion')
    expect(primaReleaseSrc).not.toContain('--remote-debugging-port=')
    expect(primaReleaseSrc).not.toContain("'--lang=it'")
  })
})
