// Fase 17c (C1): il testo della UI di una entry del transcript. Le entry
// scritte dalla 17c portano meta.ui = {id, values} (o una LISTA di UiText,
// per i motivi multipli di run-command): si traducono col catalogo del
// renderer NEL MOMENTO in cui si mostrano, così la storia cambia lingua con
// l'interfaccia. Le entry vecchie (o con id sconosciuto) mostrano il loro
// content com'è: mai crash, nessuna migrazione del database.
//
// K2 (fase 17a): chi chiama queste funzioni deve usare useLingui() nel
// componente, così il cambio lingua ri-renderizza e il testo si aggiorna.
import { i18n } from '@lingui/core'
import { msg } from '@lingui/core/macro'
import { UI } from '../../../shared/ui-messages'
import type { TranscriptEntry, UiText } from '../../../shared/types'
import { toolDisplayName, type ToolDisplayCtx } from '../../../shared/tool-names'
import type { UiLanguage } from '../../../shared/ui-language'

/** Un UiText (o lista) dal meta di una entry, già normalizzato. */
export function uiListOf(meta: Record<string, unknown> | null | undefined): UiText[] | null {
  const raw = meta?.ui
  if (!raw || typeof raw !== 'object') return null
  const one = (v: unknown): UiText | null => {
    const c = v as { id?: unknown; values?: unknown } | null
    if (!c || typeof c.id !== 'string') return null
    const values = c.values && typeof c.values === 'object' ? (c.values as Record<string, string | number>) : undefined
    return { id: c.id, ...(values ? { values } : {}) }
  }
  if (Array.isArray(raw)) {
    const list = raw.map(one).filter((v): v is UiText => v !== null)
    return list.length ? list : null
  }
  const single = one(raw)
  return single ? [single] : null
}

/** Il testo del meta.ui nella lingua attiva (null se l'entry non ce l'ha). */
export function uiTextOfMeta(meta: Record<string, unknown> | null | undefined): string | null {
  const list = uiListOf(meta)
  if (!list) return null
  return list.map((u) => i18n._(u.id, u.values ?? {})).join('; ')
}

/**
 * K2 (fase conversione-chat): il MOTIVO dell'errore di una card, dal meta
 * dell'entry. Il daemon lo salva in `error` quando il click non riesce
 * (Aggiungi · Installa): alla RIAPERTURA della chat la card lo ritrova qui,
 * non nel risultato della chiamata — prima lo perdeva e diceva solo «— chiudi».
 * Il testo com'è quando è testo; quando è un CODICE del catalogo UI
 * ({id, values}, come meta.ui) nella lingua attiva. Null se non c'è.
 */
export function erroreOfMeta(meta: Record<string, unknown> | null | undefined): string | null {
  const raw = meta?.error
  if (typeof raw === 'string') return raw.trim() ? raw : null
  if (!raw || typeof raw !== 'object') return null
  const { id, values } = raw as { id?: unknown; values?: unknown }
  if (typeof id !== 'string') return null
  return i18n._(id, values && typeof values === 'object' ? (values as Record<string, string | number>) : {})
}

/**
 * K3 (fase conversione-chat): l'errore di una card di proposta, DIVISO IN DUE.
 * All'utente si mostra una FRASE del catalogo in italiano: quella del codice
 * che il daemon ha assegnato dove l'errore nasce (`code`: un id di
 * ui-messages, proposta*), oppure la generica «Non riuscito». Il testo
 * tecnico — l'inglese del daemon — va solo nei «Dettagli tecnici» (tecnico:
 * null quando non c'è, o quando è già una frase del catalogo).
 */
export function errorePropostaDi(tecnico: string | null, code: string | null | undefined): { frase: string; tecnico: string | null } {
  const noto = typeof code === 'string' && Object.values(UI).some((m) => m.id === code)
  const frase = noto ? i18n._(code!, {}) : i18n.t(msg`Non riuscito`)
  return { frase, tecnico: tecnico !== null && tecnico !== frase ? tecnico : null }
}

/** K3: lo stesso, dall'entry salvata dal daemon (la riapertura della chat): meta.error con accanto meta.errorCode. */
export function erroreDiPropostaMeta(meta: Record<string, unknown> | null | undefined): { frase: string; tecnico: string | null } {
  // un CODICE del catalogo UI ({id, values}) è già una frase nella lingua attiva: niente dettagli sotto
  if (meta?.error && typeof meta.error === 'object') return { frase: erroreOfMeta(meta) ?? i18n.t(msg`Non riuscito`), tecnico: null }
  return errorePropostaDi(erroreOfMeta(meta), typeof meta?.errorCode === 'string' ? meta.errorCode : null)
}

/** B3: i codici con cui il daemon marca l'errore del MOTORE del box (engine.ts, dove l'errore nasce). */
const BOX_ENGINE_ERROR_CODES = new Set(['BOX_ENGINE_STARTING', 'BOX_SERVICE_START_FAILED', 'BOX_ENGINE_FAILED', 'BOX_NO_ENGINE'])

/**
 * B3 (fase box-motore-auto): l'errore del MOTORE del box in una riga di
 * risultato, DIVISO IN DUE. Il daemon scrive il codice (meta.errorCode,
 * BOX_*), la frase del catalogo (meta.ui) e il motivo tecnico (meta.tech):
 * all'utente la FRASE nella lingua attiva — con l'azione: lo sto
 * riaccendendo / apri Impostazioni / non è disponibile — e l'inglese del
 * motivo solo nei «Dettagli tecnici» chiusi. Null se il risultato non è un
 * errore del motore (le righe di sempre non cambiano).
 */
export function erroreMotoreBoxDi(meta: Record<string, unknown> | null | undefined): { frase: string; tecnico: string | null } | null {
  const code = typeof meta?.errorCode === 'string' ? meta.errorCode : ''
  if (!BOX_ENGINE_ERROR_CODES.has(code)) return null
  const frase = uiTextOfMeta(meta)
  if (!frase) return null
  const tech = typeof meta?.tech === 'string' ? meta.tech.trim() : ''
  return { frase, tecnico: tech && tech !== frase ? tech : null }
}

/** Il testo da mostrare dell'entry: meta.ui se c'è (nella lingua attiva), altrimenti il content. */
export function uiTextOf(entry: Pick<TranscriptEntry, 'content' | 'meta'>): string {
  return uiTextOfMeta(entry.meta) ?? entry.content
}

// ---- fase pulizia (P2): il nome dello strumento DENTRO i testi del meta.ui ----

/** Le id il cui valore {tool} è un DATO di configurazione, non un nome da umanizzare. */
const TOOL_VALUE_DATA_IDS = new Set(['trigger.tool'])

/** Il ctx di toolDisplayName ricavato dal meta dell'entry (mcpApp, composioAction). */
export function toolCtxOfMeta(meta: Record<string, unknown> | null | undefined, lang: UiLanguage): ToolDisplayCtx {
  const mcpApp = typeof meta?.mcpApp === 'string' ? meta.mcpApp : undefined
  const composioAction = meta?.composioAction as { app?: string; action?: string; original?: string } | undefined
  return {
    lang,
    ...(mcpApp ? { mcpServer: mcpApp } : {}),
    ...(composioAction && typeof composioAction === 'object' ? { composio: composioAction } : {})
  }
}

/**
 * P2: il testo del meta.ui col nome dello strumento IN PAROLE — il valore
 * {tool} passa da toolDisplayName («Creare un bot», «Slack · Create
 * reminder», «Notion · <strumento>»), così card e notice non mostrano mai il
 * nome tecnico. Le id dei dati di configurazione (trigger.tool) non si
 * toccano. Null se l'entry non ha meta.ui.
 */
export function uiTextOfMetaTools(meta: Record<string, unknown> | null | undefined, lang: UiLanguage): string | null {
  const list = uiListOf(meta)
  if (!list) return null
  const ctx = toolCtxOfMeta(meta, lang)
  return list
    .map((u) => {
      const tool = u.values?.tool
      if (tool === undefined || TOOL_VALUE_DATA_IDS.has(u.id)) return i18n._(u.id, u.values ?? {})
      return i18n._(u.id, { ...u.values, tool: toolDisplayName(String(tool), ctx) })
    })
    .join('; ')
}

/** Come uiTextOf, ma col nome dello strumento in parole (P2): vale il content senza meta.ui. */
export function uiTextOfTools(entry: Pick<TranscriptEntry, 'content' | 'meta'>, lang: UiLanguage = i18n.locale === 'en' ? 'en' : 'it'): string {
  return uiTextOfMetaTools(entry.meta, lang) ?? entry.content
}
