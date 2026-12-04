// PR2 (fase prove-rilascio, 4/12): la GUIDA del primo avvio si chiude da
// qualsiasi client CDP. Dal 12/11 (OA2, fase onboarding-a, commit 060c89ccb:
// «Prepariamo Homun», un flusso a passi che COPRE l'app) sotto la guida non c'è
// compositore: le sonde che preparano l'app solo via RPC (fase-memoria-engramma,
// fase-memoria-engramma-correzioni, fase-mcp-setup) si fermavano con
// «compositore non trovato» — la guida era aperta al passo «Tu». Il ciclo per
// saltare i passi stava dentro closeGuide (scripts/lib/primo-avvio.mjs): da qui
// è saltaGuida(cdp), e lo usano closeGuide e le sonde.
import { describe, expect, it } from 'vitest'
import { closeGuide, chatIsUp, saltaGuida } from '../lib/primo-avvio.mjs'

/** I passi della guida, nell'ordine in cui la sonda li salta. */
const PASSI = ['welcome', 'model', 'computer', 'approvals']

/**
 * Un client CDP finto: `send('Runtime.evaluate', { expression })` risponde
 * come il renderer. `chatDopo` = quante volte i quattro passi devono esser
 * stati saltati prima che la chat compaia (0 = mai).
 */
function rendererFinto({ chatDopo = 1, preloadProntoAl = 1 } = {}) {
  const chiamate: string[] = []
  const saltati: string[] = []
  let evaluate = 0
  return {
    chiamate,
    saltati,
    send: async (_method: string, params: { expression: string }) => {
      evaluate++
      const expr = params.expression
      const rpc = /window\.sandbot\.(saveProvider\(|settingsSet\(|onboardingAdvance\()/.exec(expr)
      if (rpc) {
        const corpo = expr.slice(expr.indexOf('window.sandbot.') + 'window.sandbot.'.length).replace(/\s*\}\)\(\)\)\s*$/, '')
        if (evaluate < preloadProntoAl) throw new Error('eccezione nel renderer: Error: preload non pronto')
        chiamate.push(corpo)
        const passo = /onboardingAdvance\("(\w+)", 'skipped'\)/.exec(corpo)
        if (passo) saltati.push(passo[1]!)
        return { result: { value: true } }
      }
      if (expr.includes("document.querySelector('form textarea')")) {
        // la chat c'è quando i quattro passi sono stati saltati IN ORDINE `chatDopo` volte
        const inOrdine = saltati.every((s, i) => PASSI[i % PASSI.length] === s)
        const passate = inOrdine ? Math.floor(saltati.length / PASSI.length) : 0
        return { result: { value: chatDopo > 0 && passate >= chatDopo } }
      }
      return { result: { value: null } }
    }
  }
}

describe('PR2: saltaGuida — la guida del primo avvio si chiude via RPC finché la chat non c\'è', () => {
  it('salta i QUATTRO passi nell\'ordine e torna true appena la chat compare', async () => {
    const cdp = rendererFinto({ chatDopo: 1 })
    expect(await saltaGuida(cdp, { pausaMs: 1 })).toBe(true)
    expect(cdp.saltati).toEqual(PASSI)
  })

  it('la prima passata può arrivare prima che lo stato dell\'onboarding sia pronto: ripete i passi finché la chat non compare', async () => {
    const cdp = rendererFinto({ chatDopo: 2 })
    expect(await saltaGuida(cdp, { pausaMs: 1 })).toBe(true)
    expect(cdp.saltati).toEqual([...PASSI, ...PASSI])
  })

  it('dopo l\'ultima passata senza chat torna false (decide chi chiama: qui la guida non si è chiusa)', async () => {
    const cdp = rendererFinto({ chatDopo: 0 })
    expect(await saltaGuida(cdp, { passate: 3, pausaMs: 1 })).toBe(false)
    expect(cdp.saltati).toEqual([...PASSI, ...PASSI, ...PASSI])
  })

  it('un passo che il renderer non ha potuto saltare non ferma gli altri (catch → undefined), e il preload non ancora pronto si ripete', async () => {
    const cdp = rendererFinto({ chatDopo: 1, preloadProntoAl: 2 })
    expect(await saltaGuida(cdp, { pausaMs: 1 })).toBe(true)
    // la prima chiamata (il primo passo) è caduta col preload non pronto: rpcOn l'ha ripetuta
    expect(cdp.chiamate).toEqual(PASSI.map((p) => `onboardingAdvance("${p}", 'skipped')`))
  })

  it('chatIsUp: true col compositore, false senza — e false anche se il renderer risponde male', async () => {
    expect(await chatIsUp(rendererFinto({ chatDopo: 0 }))).toBe(false)
    const con = rendererFinto({ chatDopo: 1 })
    con.saltati.push(...PASSI)
    expect(await chatIsUp(con)).toBe(true)
    const rotto = { send: async () => { throw new Error('socket chiuso') } }
    expect(await chatIsUp(rotto as never)).toBe(false)
  })
})

describe('PR2: closeGuide — stessa sequenza di prima (il comportamento della prova dell\'app della CI non cambia)', () => {
  it('provider finto, modello, modo host (tollerato), poi la guida saltata: torna true con la chat', async () => {
    const cdp = rendererFinto({ chatDopo: 1 })
    // closeGuide usa le pause vere (500 ms a passo): la corsa buona è una passata
    expect(await closeGuide(cdp as never, 4321)).toBe(true)
    expect(cdp.chiamate.slice(0, 3)).toEqual([
      'saveProvider({"id":"finto","name":"Finto locale","kind":"openai-compatible","baseUrl":"http://127.0.0.1:4321/v1","enabled":true})',
      'settingsSet("models.main", {"providerId":"finto","model":"finto","thinking":null})',
      'settingsSet("sandbox.mode", "host")'
    ])
    expect(cdp.saltati).toEqual(PASSI)
  })
})
