// fase cartelle-mac (tappa 6): la decisione di --approva della galleria è PURA
// (scripts/lib/galleria-approva.mjs) e si prova con cartelle FINTE — qui non
// si approva niente di vero. Il difetto del revisore: `--solo card-scrivi-file
// --approva tutte` ha approvato anche guida-chiaro.png e guida-scuro.png. La
// guida si cattura SEMPRE, come scena d'apertura, e --approva la prendeva
// senza passare da --solo. La regola: con --solo si tocca SOLO ciò che
// l'elenco nomina, la guida d'apertura compresa.
import { afterAll, describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../src/test-tmp'
import { applicaApprovazione, pianoApprovazione } from '../lib/galleria-approva.mjs'

// le scene come le vede la galleria a fine corsa: i nomi delle catture che ESISTONO
const scene = (id: string, ...catture: string[]) => ({ id, catture })
const CHAT = scene('chat', 'chat-chiaro.png', 'chat-scuro.png', 'chat-chiaro-900.png', 'chat-scuro-900.png')
const CARD = scene('card-scrivi-file', 'card-scrivi-file-chiaro.png', 'card-scrivi-file-scuro.png')
const GUIDA = scene('guida', 'guida-chiaro.png', 'guida-scuro.png')
const PAGES = [CHAT, CARD]
const DELLA_CARD = ['card-scrivi-file-chiaro.png', 'card-scrivi-file-scuro.png']
const DELLA_GUIDA = ['guida-chiaro.png', 'guida-scuro.png']

// le cartelle di prova: mkdtemp nell'aiutante, cancellate a fine corsa
const fatte: string[] = []
afterAll(() => { for (const d of fatte) rmSync(d, { recursive: true, force: true }) })
/** Una galleria finta: .catture/ con le catture di card-scrivi-file e della guida, approvate/ con una vecchia e un'orfana. */
const galleriaFinta = () => {
  const base = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-galleria-approva-'))
  fatte.push(base)
  const catture = join(base, '.catture')
  const approvate = join(base, 'approvate')
  mkdirSync(catture)
  mkdirSync(approvate)
  for (const nome of [...DELLA_CARD, ...DELLA_GUIDA]) writeFileSync(join(catture, nome), `cattura ${nome}`)
  writeFileSync(join(approvate, 'chat-chiaro.png'), 'approvata vecchia')
  writeFileSync(join(approvate, 'scena-morta-chiaro.png'), 'orfana')
  return { catture, approvate }
}

describe('galleria --approva: con --solo si toccano SOLO le scene dell\'elenco', () => {
  it('il difetto del revisore: --solo card-scrivi-file --approva tutte NON approva la guida d\'apertura', () => {
    const { copiate, valide } = pianoApprovazione({ pages: PAGES, guida: GUIDA, solo: ['card-scrivi-file'], approva: 'tutte' })
    expect(copiate).toEqual(DELLA_CARD)
    expect(valide).toEqual(DELLA_CARD)
  })

  it('--solo card-scrivi-file --approva guida: la guida non è nell\'elenco, non si tocca nemmeno nominandola', () => {
    expect(pianoApprovazione({ pages: PAGES, guida: GUIDA, solo: ['card-scrivi-file'], approva: ['guida', 'card-scrivi-file'] }).copiate).toEqual(DELLA_CARD)
  })

  it('--solo chat,guida --approva tutte: la guida NOMINATA nell\'elenco si approva', () => {
    expect(pianoApprovazione({ pages: PAGES, guida: GUIDA, solo: ['chat', 'guida'], approva: 'tutte' }).copiate).toEqual([...CHAT.catture, ...DELLA_GUIDA])
  })

  it('--solo chat --approva card-scrivi-file: una scena fuori da --solo non si tocca anche se --approva la nomina', () => {
    expect(pianoApprovazione({ pages: PAGES, guida: GUIDA, solo: ['chat'], approva: ['card-scrivi-file'] }).copiate).toEqual([])
  })

  it('senza --solo (corsa intera) --approva tutte prende tutto, la guida d\'apertura compresa', () => {
    const { copiate, valide } = pianoApprovazione({ pages: PAGES, guida: GUIDA, solo: null, approva: 'tutte' })
    expect(copiate).toEqual([...CHAT.catture, ...DELLA_CARD, ...DELLA_GUIDA])
    expect(valide).toEqual(copiate)
  })

  it('senza --solo, --approva chat prende solo le sue catture (le 900 comprese)', () => {
    expect(pianoApprovazione({ pages: PAGES, guida: GUIDA, solo: null, approva: ['chat'] }).copiate).toEqual(CHAT.catture)
  })

  it('una scena senza catture (rossa, o non corsa) non dà niente nemmeno con tutte', () => {
    expect(pianoApprovazione({ pages: [scene('chat'), CARD], guida: scene('guida'), solo: null, approva: 'tutte' }).copiate).toEqual(DELLA_CARD)
  })
})

describe('galleria --approva: l\'esecuzione su una cartella approvate FINTA', () => {
  it('--solo card-scrivi-file --approva tutte: copia le due della card, la guida no, le altre approvate restano (niente orfane tolte)', () => {
    const { catture, approvate } = galleriaFinta()
    const piano = pianoApprovazione({ pages: PAGES, guida: GUIDA, solo: ['card-scrivi-file'], approva: 'tutte' })
    const { copiate, rimosse } = applicaApprovazione({ piano, catture, approvate, togliOrfane: false })
    expect(copiate).toEqual(DELLA_CARD)
    expect(rimosse).toEqual([])
    expect(readdirSync(approvate).sort()).toEqual(['card-scrivi-file-chiaro.png', 'card-scrivi-file-scuro.png', 'chat-chiaro.png', 'scena-morta-chiaro.png'])
    expect(readFileSync(join(approvate, 'card-scrivi-file-chiaro.png'), 'utf8')).toBe('cattura card-scrivi-file-chiaro.png')
    expect(readFileSync(join(approvate, 'chat-chiaro.png'), 'utf8')).toBe('approvata vecchia')
  })

  it('la corsa intera con tutte: sovrascrive le vecchie e toglie l\'orfana, e lo dice', () => {
    const { catture, approvate } = galleriaFinta()
    const piano = pianoApprovazione({ pages: PAGES, guida: GUIDA, solo: null, approva: 'tutte' })
    // la chat non ha catture in questa cartella finta: resta la sua approvata vecchia, ed è fra le valide
    const { copiate, rimosse } = applicaApprovazione({ piano: { ...piano, copiate: piano.copiate.filter((n) => !n.startsWith('chat-')) }, catture, approvate, togliOrfane: true })
    expect(copiate).toEqual([...DELLA_CARD, ...DELLA_GUIDA])
    expect(rimosse).toEqual(['scena-morta-chiaro.png'])
    expect(readdirSync(approvate).sort()).toEqual([...DELLA_CARD, ...DELLA_GUIDA, 'chat-chiaro.png'].sort())
    expect(readFileSync(join(approvate, 'guida-scuro.png'), 'utf8')).toBe('cattura guida-scuro.png')
  })
})
