// B3 (fase box-motore-auto): l'errore del MOTORE del box nella riga di un
// risultato. Il caso vero della beta.23: ogni comando del bot cadeva con
// «box image build (sandbot-box:…) failed: check the daemon logs (docker
// build); the Dockerfile is /Applications/…» e il bot ripeteva «errore
// Docker, riavvia Homun». Adesso la riga parla in parole — la frase del
// catalogo con l'azione — e il motivo tecnico sta chiuso nei «Dettagli
// tecnici» (K3: la card in errore divisa in due).
import './render-helper-install'
import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderHtml, parseHtml, textOf, findAll } from './render-helper'
import type { TranscriptEntry } from '../../../shared/types'

const { ToolResultRow } = await import('../components/ToolResultRow')
const { erroreMotoreBoxDi } = await import('../lib/ui-text')
const { BOX_ENGINE_ERROR_UI_ID, describeBoxEngineError } = await import('../../../main/sandbox/engine')

/** Una riga di risultato come la scrive il loop (loop.ts, il catch del tool): codice, frase, motivo tecnico. */
const riga = async (code: string, reason: string): Promise<TranscriptEntry> => {
  const e = await import('../../../main/sandbox/engine')
  const err = code === 'BOX_NO_ENGINE' ? new e.NoBoxEngineError(reason)
    : code === 'BOX_ENGINE_STARTING' ? new e.BoxEngineStartingError(reason)
      : code === 'BOX_SERVICE_START_FAILED' ? new e.AppleServiceStartError(reason)
        : new e.BoxEngineError(reason)
  const d = describeBoxEngineError(err)!
  return {
    id: 9, agentId: 'a-1', kind: 'tool-result', role: 'system', content: d.text, createdAt: 1,
    meta: { callId: 'c1', error: true, ui: { id: d.uiId }, tech: d.reason, errorCode: d.code }
  } as never
}

const testo = async (code: string, reason: string): Promise<string> => textOf(parseHtml(renderHtml(createElement(ToolResultRow, { entry: await riga(code, reason) }))))

describe('B3: i codici del motore → le tre frasi del catalogo (id di ui-messages)', () => {
  it('spento → lo sto riaccendendo; non parte → apri Impostazioni; nessun motore → non disponibile', () => {
    expect(BOX_ENGINE_ERROR_UI_ID).toEqual({
      BOX_ENGINE_STARTING: 'notice.boxEngineStarting',
      BOX_SERVICE_START_FAILED: 'notice.boxEngineNotStarting',
      BOX_ENGINE_FAILED: 'notice.boxEngineNotStarting',
      BOX_NO_ENGINE: 'notice.boxEngineUnavailable'
    })
  })

  it('il testo per il modello è breve, in inglese, e non suggerisce Docker né il riavvio (tutti e quattro i codici)', async () => {
    const { BoxEngineStartingError, NoBoxEngineError, AppleServiceStartError, BoxEngineError } = await import('../../../main/sandbox/engine')
    const errs = [
      new BoxEngineStartingError('probe late'),
      new AppleServiceStartError('system start exit 1'),
      new BoxEngineError('box image build failed'),
      new NoBoxEngineError('none')
    ]
    const texts = errs.map((e) => describeBoxEngineError(e)!.text)
    expect(texts[0]).toBe("the bots' computer is starting, retry in a moment")
    expect(texts[3]).toBe("the bots' computer is unavailable: tell the user to open Settings → Bots' computer")
    expect(texts[1]).toBe(texts[2])
    for (const t of texts) expect(t).not.toMatch(/docker|riavvia|restart/i)
    // il motivo tecnico sta a parte, mai nel testo per il modello
    for (const e of errs) expect(describeBoxEngineError(e)!.text).not.toContain(describeBoxEngineError(e)!.reason)
  })
})

describe('B3: la riga di risultato di un errore del motore — la frase all\'utente, il motivo nei «Dettagli tecnici»', () => {
  it('BOX_NO_ENGINE → «Su questo Mac il computer dei bot non è disponibile»', async () => {
    const t = await testo('BOX_NO_ENGINE', 'sandbox.engine=auto: Apple container not installed; Docker not installed')
    expect(t).toContain('Su questo Mac il computer dei bot non è disponibile')
    expect(t).toContain('Dettagli tecnici')
  })

  it('BOX_SERVICE_START_FAILED → «Il computer dei bot non parte: apri Impostazioni → Computer dei bot», col motivo tecnico chiuso nei dettagli', async () => {
    const html = renderHtml(createElement(ToolResultRow, { entry: await riga('BOX_SERVICE_START_FAILED', 'system start exit 1: Error: apiserver failed to start') }))
    const root = parseHtml(html)
    const details = findAll(root, (n) => n.tag === 'details')
    expect(details).toHaveLength(1)
    expect(details[0]!.attrs?.open).toBeUndefined()
    const t = textOf(root)
    expect(t).toContain('Il computer dei bot non parte: apri Impostazioni → Computer dei bot')
    expect(t).toContain('Dettagli tecnici')
    expect(t).toContain('system start exit 1: Error: apiserver failed to start')
    // il testo per il modello non si mostra: all'utente la frase, nei dettagli il motivo
    expect(t).not.toContain("tell the user")
  })

  it('BOX_ENGINE_STARTING → «Il computer dei bot è spento: lo sto riaccendendo»', async () => {
    const t = await testo('BOX_ENGINE_STARTING', 'sandbox.engine=auto: the engine probe did not answer within 20s')
    expect(t).toContain('Il computer dei bot è spento: lo sto riaccendendo')
  })

  it('la riga di SEMPRE non cambia: «risultato … errore» e il testo nel dettaglio (un errore che non è del motore)', async () => {
    const entry = {
      id: 10, agentId: 'a-1', kind: 'tool-result', role: 'system', content: 'Error: creation of home /box/home/a-1 in the container failed: exit 1', createdAt: 1,
      meta: { callId: 'c2', error: true }
    } as never as TranscriptEntry
    expect(erroreMotoreBoxDi(entry.meta)).toBeNull()
    const t = textOf(parseHtml(renderHtml(createElement(ToolResultRow, { entry }))))
    expect(t).toContain('risultato')
    expect(t).toContain('errore')
    expect(t).toContain('Error: creation of home')
    expect(t).not.toContain('Dettagli tecnici')
  })
})
