// RW (fase revisore sulla richiesta, punto 3): il nome che non esiste si
// rifiuta SUBITO, prima del gate — con i nomi validi VICINI per distanza di
// edit (COMPROSIO_PROXY_EXECUTE → COMPOSIO_PROXY_EXECUTE, il caso vero del
// grant 2). Tutto PURO.
import { describe, expect, it } from 'vitest'
import { editDistance, closestToolNames, unknownToolMessage } from '../unknown-tool'

const OFFERED = [
  'mcp__composio__COMPROSIO_PROXY_EXECUTE',
  'mcp__composio__COMPOSIO_MULTI_EXECUTE_TOOL',
  'mcp__composio__COMPOSIO_SEARCH_TOOLS',
  'mcp__gmail__send_message',
  'run-command',
  'read-file'
]

describe('RW3: editDistance (Levenshtein)', () => {
  it('i casi noti: il typo del caso vero 1, un insert 1, uguali 0', () => {
    expect(editDistance('COMPROSIO', 'COMPOSIO')).toBe(1)
    expect(editDistance('abc', 'abcd')).toBe(1)
    expect(editDistance('abc', 'abc')).toBe(0)
    expect(editDistance('', 'abc')).toBe(3)
  })
})

describe('RW3: closestToolNames — fino a 3 nomi validi vicini', () => {
  it('il nome inventato del caso vero propone lo strumento VERO per primo', () => {
    const close = closestToolNames('mcp__composio-2__COMPROSIO_PROXY_EXECUTE', OFFERED)
    expect(close[0]).toBe('mcp__composio__COMPROSIO_PROXY_EXECUTE')
    expect(close.length).toBeLessThanOrEqual(3)
  })

  it('un nome lontano non propone niente (max 3, solo i vicini)', () => {
    expect(closestToolNames('cucina la pasta', OFFERED)).toEqual([])
    expect(closestToolNames('zzzzzzzzzz', OFFERED)).toEqual([])
  })

  it('un errore di battitura minimo trova il nome giusto', () => {
    expect(closestToolNames('mcp__gmail__send_messag', OFFERED)).toContain('mcp__gmail__send_message')
  })
})

describe('RW3: unknownToolMessage — il testo per il modello', () => {
  it('dice che lo strumento non esiste e propone i vicini', () => {
    const msg = unknownToolMessage('mcp__composio-2__COMPROSIO_PROXY_EXECUTE', OFFERED)
    expect(msg).toContain('mcp__composio-2__COMPROSIO_PROXY_EXECUTE')
    expect(msg).toContain('does not exist')
    expect(msg).toContain('mcp__composio__COMPROSIO_PROXY_EXECUTE')
  })

  it('senza vicini resta la sola dichiarazione di inesistenza', () => {
    const msg = unknownToolMessage('cucina la pasta', OFFERED)
    expect(msg).toContain('does not exist')
    expect(msg).not.toContain('COMPROSIO_PROXY_EXECUTE')
  })
})

// B4 (fase box-motore-auto): il caso vero della beta.23 — il modello ha
// chiamato `find_idra` senza prefisso; lo strumento offerto era
// mcp__orion-moon__find_idra. La distanza di edit non lo trova (19 lettere
// di differenza contro una soglia di 3): il vicino si cerca anche per
// SUFFISSO, sul segmento dopo l'ultimo `__` del nome offerto.
describe('B4: il nome senza prefisso trova lo strumento per suffisso', () => {
  const OFFERED_IDRA = ['mcp__orion-moon__find_stella', 'mcp__orion-moon__find_idra', 'run-command', 'read-file']

  it('find_idra → mcp__orion-moon__find_idra (primo, e nel testo per il modello)', () => {
    expect(closestToolNames('find_idra', OFFERED_IDRA)).toEqual(['mcp__orion-moon__find_idra'])
    const msg = unknownToolMessage('find_idra', OFFERED_IDRA)
    expect(msg).toContain('Unknown tool "find_idra"')
    expect(msg).toContain('Closest available tools: mcp__orion-moon__find_idra.')
  })

  it('anche il nome senza «mcp__» (orion-moon__find_idra) trova lo strumento', () => {
    expect(closestToolNames('orion-moon__find_idra', ['mcp__orion-moon__find_idra'])).toEqual(['mcp__orion-moon__find_idra'])
  })

  it('il suffisso è un SEGMENTO intero dopo `__`: find_idr e ind_idra non entrano per suffisso', () => {
    const offered = ['mcp__orion-moon__find_idra']
    expect(closestToolNames('find_idr', offered)).toEqual([])
    expect(closestToolNames('ind_idra', offered)).toEqual([])
  })

  it('un nome CORTO non si propone per suffisso (troppi strumenti finiscono così)', () => {
    expect(closestToolNames('run', ['mcp__x__run', 'mcp__y__run'])).toEqual([])
    expect(closestToolNames('get', ['mcp__x__get'])).toEqual([])
  })

  it('i vicini per suffisso stanno PRIMA di quelli per distanza di edit, e restano al massimo 3', () => {
    const offered = ['find_idrb', 'mcp__a__find_idra', 'find_idrc', 'find_idr', 'find_idrx']
    expect(closestToolNames('find_idra', offered)).toEqual(['mcp__a__find_idra', 'find_idr', 'find_idrb'])
  })
})
