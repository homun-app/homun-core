// Fase mcp-setup (M3): IL modulo di configurazione di un server MCP — uno
// solo, usato dalla card in chat (M4) e dal foglio della finestra App (M6),
// nello stile delle Impostazioni (SettingsGroup/SettingsRow/SettingsAdvanced).
// Le variabili OBBLIGATORIE non segrete sono righe di campo; l'accesso segue
// `auth`: OAuth di default col bottone «Accedi con <Nome>» (il token sta
// sotto «Avanzate», facoltativo), il token SUBITO quando l'header è
// obbligatorio. L'utente scrive SOLO il valore della variabile: «Bearer » lo
// mette il template del registro. I segreti non tornano mai all'interfaccia:
// un token salvato si mostra «•••• salvato · cambia».
// Ritocchi (R3): il campo del token ha l'ETICHETTA vista sopra e, appena è
// pieno, il pulsante diventa «Collega» con la via OAuth attenuata. Ritocchi
// (R2): le righe del modulo sono SEMPRE impilate (`stacked`) — i campi
// vogliono la larghezza, a differenza degli interruttori del foglio.
//
// Fase design (DS4): ai token ciò che è del modulo — i campi e il bottone.
// I campi sono alti 36 (h-control), col raggio dei controlli e il testo di
// riga: prima erano larghi di raggio (14 px: quello delle superfici) e si
// stringevano solo sopra i 640 px della finestra. Il bottone che collega è un
// Button: l'azione che fa andare avanti, l'unica piena. I gruppi
// (SettingsGroup, SettingsRow, SettingsAdvanced) restano quelli delle
// Impostazioni, com'erano: li porta ai token chi li possiede.
import { useEffect, useMemo, useState } from 'react'
import { useLingui, Trans } from '@lingui/react/macro'
import { api } from '../store'
import type { McpServerConnectResult, McpServerSetupSpec } from '../../../shared/types'
import { hostValueError, resolvedUrlOk, varLabel, varRole, setupCanConnect } from '../../../shared/registry-vars'
import { SettingsAdvanced } from './settings/SettingsAdvanced'
import { SettingsGroup } from './settings/SettingsGroup'
import { SettingsRow } from './settings/SettingsRow'
import { Button } from './ui/button'
import { Text } from './ui/text'

/** Il campo del modulo (DS1): 36 px, il raggio dei controlli, il testo di riga, sul fondo chiaro della scheda tenue in cui sta. */
const FIELD = 'h-control rounded-control bg-card px-3 text-body outline-none placeholder:text-muted-foreground'

/** L'etichetta di una variabile, tradotta (varLabel decide la forma; R6: dal ruolo nel template, non dal nome). */
function FieldLabel({ name, serverName, urlTemplate }: { name: string; serverName: string; urlTemplate?: string }): React.ReactNode {
  const { t } = useLingui()
  const label = varLabel(name, serverName, urlTemplate)
  return 'addressOf' in label ? t`Indirizzo del server ${label.addressOf}` : label.plain
}

/** L'errore di validazione accanto al campo (M1.4 + R6), nella lingua attiva. */
function FieldError({ code }: { code: string }): React.ReactNode {
  const { t } = useLingui()
  if (code === 'empty' || code === 'vuoto') return <Trans>Inserisci un valore</Trans>
  if (code === '/') return <Trans>Niente «/»: serve il solo indirizzo, non un percorso</Trans>
  if (code === '@') return <Trans>Niente «@»: serve l'indirizzo del server, non un account</Trans>
  if (code === 'spazi') return <Trans>Niente spazi nell'indirizzo</Trans>
  if (code === 'url') return t`Serve un indirizzo completo, che comincia con https://`
  return <Trans>Non valido</Trans>
}

/** L'esito sotto il pulsante (M3.3): la prova, il successo o l'errore umano. */
export function ConnectOutcome({ state, result }: { state: 'idle' | 'connecting' | 'ok' | 'error'; result: McpServerConnectResult | null }): React.ReactNode {
  const { t } = useLingui()
  if (state === 'connecting') return <Text size="small" tone="muted" shrink={false} data-testid="setup-connecting"><Trans>Provo a collegarmi…</Trans></Text>
  if (state === 'ok') {
    return (
      <Text size="small" tone="ok" shrink={false} data-testid="setup-connected">
        {t`✓ Collegato · ${(result?.tools ?? []).length} strumenti`}
      </Text>
    )
  }
  if (state === 'error' && result) {
    const reason = result.reason
    return (
      <div className="space-y-0.5" data-testid="setup-error">
        <Text size="small" tone="destructive" shrink={false}>
          {reason === 'unreachable' ? <Trans>L'indirizzo non risponde: controllalo e riprova.</Trans>
            : reason === 'unauthorized' ? <Trans>Accesso rifiutato: il token non è valido.</Trans>
            : reason === 'not-mcp' ? <Trans>Questo non sembra un server MCP: controlla l'indirizzo.</Trans>
            : reason === 'oauth' ? <Trans>Questo server non permette l'accesso dal browser: usa un token di accesso.</Trans>
            : reason === 'needs-window' ? <Trans>Apri la finestra dell'app per autorizzare.</Trans>
            : reason === 'invalid-value' ? <Trans>Alcuni valori non vanno bene: correggili e riprova.</Trans>
            : <Trans>Non riesco a collegarmi: riprova.</Trans>}
        </Text>
        {reason !== 'oauth' && reason !== 'invalid-value' && result.error && (
          <Text size="caption" tone="muted" shrink={false}>{result.error}</Text>
        )}
      </div>
    )
  }
  return null
}

/** Un token salvato si mostra così: MAI il valore, solo «salvato · cambia». */
function SavedToken({ onChange, standalone = false }: { onChange(): void; standalone?: boolean }): React.ReactNode {
  const { t } = useLingui()
  return (
    <span className="block">
      {standalone && <Text as="span" size="small" weight="medium" shrink={false} data-testid="setup-token-label" className="mb-1 block">{t`Token di accesso (facoltativo)`}</Text>}
      <Text as="span" size="small" tone="muted" shrink={false} className="flex items-center gap-2">
        <Trans>•••• salvato</Trans>
        <button type="button" className="underline underline-offset-2 transition hover:text-foreground" onClick={onChange}>
          <Trans>cambia</Trans>
        </button>
      </Text>
    </span>
  )
}

/**
 * Il campo password del token (sotto Avanzate o subito, secondo auth). R3:
 * quando sta da SOLO (sotto «Avanzate» dell'OAuth) ha un'ETICHETTA VISTA sopra
 * il campo; nella riga «Token di accesso» (auth headers) l'etichetta è già il
 * titolo della riga e resta sola lettura per gli screen reader.
 */
function TokenField({ spec, token, setToken, standalone = false }: { spec: McpServerSetupSpec; token: string; setToken(v: string): void; standalone?: boolean }): React.ReactNode {
  const { t } = useLingui()
  const h = spec.tokenHeader
  if (!h) return null
  const desc = h.variableDescription ?? h.description
  return (
    <label className="block min-w-0">
      {standalone
        ? <Text as="span" size="small" weight="medium" shrink={false} data-testid="setup-token-label" className="mb-1 block">{t`Token di accesso (facoltativo)`}</Text>
        : <span className="sr-only">{t`Token di accesso (facoltativo)`}</span>}
      <input
        type="password"
        autoComplete="off"
        data-testid={`setup-token-${h.name.toLowerCase()}`}
        className={`${FIELD} w-64`}
        placeholder={t`Token di accesso (facoltativo)`}
        value={token}
        onChange={(e) => setToken(e.target.value)}
      />
      {/* la descrizione solo quando il campo sta da SOLO (sotto «Avanzate»):
          nella riga «Token di accesso» la descrizione è già quella della riga,
          ripeterla sarebbe un doppione */}
      {desc && standalone && <Text as="span" size="small" tone="muted" shrink={false} className="mt-1 block max-w-md">{desc}</Text>}
    </label>
  )
}

/**
 * ServerSetupModule: il modulo vero. `spec` arriva dalla card (payload
 * costruito in codice) o dal foglio (RPC connectors:server-setup). Al
 * collegamento riuscito chiama onConnected (la card si chiude in una riga,
 * il foglio si aggiorna).
 */
export function ServerSetupModule({ spec, onConnected, testid = 'server-setup' }: {
  spec: McpServerSetupSpec
  onConnected?(r: McpServerConnectResult): void
  testid?: string
}): React.ReactNode {
  const { t } = useLingui()
  // i valori dei campi: i default del registro entrano già compilati
  const [values, setValues] = useState<Record<string, string>>(() => {
    const out: Record<string, string> = {}
    for (const f of spec.variables) if (!f.isSecret && f.value) out[f.name] = f.value
    return out
  })
  const [token, setToken] = useState('')
  const [tokenEditing, setTokenEditing] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [state, setState] = useState<'idle' | 'connecting' | 'ok' | 'error'>('idle')
  const [result, setResult] = useState<McpServerConnectResult | null>(null)
  // l'errore di OAuth apre «Avanzate» (M3.3: usa un token di accesso)
  const [advancedForced, setAdvancedForced] = useState(false)
  useEffect(() => {
    if (result?.reason === 'oauth') setAdvancedForced(true)
  }, [result])

  const visibleVars = spec.variables.filter((f) => !f.isSecret || f.isRequired || f.value || f.saved)
  // quando il pulsante è attivo (puro, testato): i campi obbligatori pieni e
  // validi (R6: secondo il RUOLO nell'URL), il token quando è la via obbligatoria
  const tokenRequired = spec.auth === 'headers' && !!spec.tokenHeader && !spec.tokenHeader.saved
  const canConnect = useMemo(
    () => setupCanConnect(spec.variables, values, { tokenRequired, token, tokenSaved: spec.tokenHeader?.saved === true, urlTemplate: spec.urlTemplate }),
    [spec, values, tokenRequired, token]
  )

  const connect = async (): Promise<void> => {
    // la validazione locale prima di tutto: l'errore accanto al campo
    // (R6: il ruolo nel template decide la regola, non il nome della variabile)
    const errs: Record<string, string> = {}
    for (const f of spec.variables) {
      if (f.isSecret) continue
      const v = (values[f.name] ?? '').trim()
      if (f.isRequired && !v) errs[f.name] = 'empty'
      else if (v) {
        const role = varRole(f.name, spec.urlTemplate ?? '')
        if (role === 'host' && hostValueError(v)) errs[f.name] = hostValueError(v)!
        else if (role === 'url' && !resolvedUrlOk(v)) errs[f.name] = 'url'
      }
    }
    setFieldErrors(errs)
    if (Object.keys(errs).length) {
      setState('error')
      setResult({ ok: false, reason: 'invalid-value', error: 'invalid values' })
      return
    }
    setState('connecting')
    setResult(null)
    try {
      const r = await api.connectorsServerConnect(spec.serverId, { vars: values, ...(token.trim() ? { token: token.trim() } : {}) })
      if (r.ok) {
        setState('ok')
        setResult(r)
        onConnected?.(r)
      } else {
        setState('error')
        setResult(r)
        if (r.fieldErrors) setFieldErrors(r.fieldErrors)
      }
    } catch (e) {
      setState('error')
      setResult({ ok: false, error: e instanceof Error ? e.message : String(e) })
    }
  }

  // R3: appena il campo del token non è vuoto, il collegamento avviene col
  // token (non col browser): il pulsante diventa «Collega» e la via OAuth si
  // attenua; svuotando il campo si torna ad «Accedi con <Nome>»
  const tokenFilled = token.trim() !== ''
  const buttonLabel = spec.auth === 'oauth' && !tokenFilled
    ? t`Accedi con ${spec.name}`
    : t`Collega`

  return (
    <div data-testid={testid} className="flex flex-col gap-block">
      {visibleVars.length > 0 && (
        <SettingsGroup label={<Trans>Configurazione</Trans>}>
          {visibleVars.map((f) => (
            <SettingsRow
              stacked
              key={f.name}
              title={<FieldLabel name={f.name} serverName={spec.name} urlTemplate={spec.urlTemplate} />}
              description={f.description}
              control={
                <span className="flex w-full min-w-0 flex-col gap-1">
                  <input
                    data-testid={`setup-field-${f.name}`}
                    className={`${FIELD} w-full`}
                    placeholder={f.placeholder ?? f.name}
                    value={values[f.name] ?? ''}
                    onChange={(e) => {
                      setValues((p) => ({ ...p, [f.name]: e.target.value }))
                      setFieldErrors((p) => ({ ...p, [f.name]: '' }))
                    }}
                    onBlur={(e) => {
                      // l'indirizzo HOST incollato per intero si ripulisce
                      // (M1.4 + R6: solo chi sta dopo «://»; l'URL intero no)
                      if (e.target.value.trim() && varRole(f.name, spec.urlTemplate ?? '') === 'host') {
                        const cleaned = e.target.value.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '')
                        setValues((p) => ({ ...p, [f.name]: cleaned }))
                      }
                    }}
                  />
                  {fieldErrors[f.name] ? <Text as="span" size="small" tone="destructive" shrink={false}><FieldError code={fieldErrors[f.name]} /></Text> : null}
                </span>
              }
            />
          ))}
        </SettingsGroup>
      )}

      <SettingsGroup label={<Trans>Accesso</Trans>}>
        {spec.auth === 'env' ? (
          <SettingsRow
            stacked
            title={<Trans>Variabili d'ambiente</Trans>}
            description={<Trans>Si salvano cifrate sul tuo Mac quando premi Collega.</Trans>}
          />
        ) : spec.auth === 'oauth' ? (
          <SettingsRow
            stacked
            title={<Trans>Con il tuo account</Trans>}
            description={<Trans>Si apre il browser per accedere: è la via più semplice.</Trans>}
            muted={tokenFilled}
          />
        ) : (
          <SettingsRow
            stacked
            title={<Trans>Token di accesso</Trans>}
            description={spec.tokenHeader?.variableDescription ?? spec.tokenHeader?.description}
            control={
              spec.tokenHeader?.saved && !tokenEditing
                ? <SavedToken onChange={() => setTokenEditing(true)} />
                : <TokenField spec={spec} token={token} setToken={setToken} />
            }
          />
        )}
        <div className="px-4 py-3">
          <div className="flex flex-wrap items-center gap-3">
            {/* l'azione che fa andare avanti: l'unico bottone pieno del modulo */}
            <Button
              data-testid="setup-connect"
              disabled={!canConnect || state === 'connecting'}
              onClick={() => void connect()}
            >
              {buttonLabel}
            </Button>
            <ConnectOutcome state={state} result={result} />
          </div>
          {/* OAuth: il token sta sotto «Avanzate», CHIUSO — un errore di OAuth
              (niente accesso dal browser) lo apre (M3.3); R3: col campo
              ETICHETTATO («Token di accesso (facoltativo)») */}
          {spec.auth === 'oauth' && spec.tokenHeader && (
            <SettingsAdvanced key={advancedForced ? 'aperto' : 'chiuso'} defaultOpen={advancedForced}>
              {spec.tokenHeader.saved && !tokenEditing
                ? <SavedToken onChange={() => setTokenEditing(true)} standalone />
                : <TokenField spec={spec} token={token} setToken={setToken} standalone />}
            </SettingsAdvanced>
          )}
        </div>
      </SettingsGroup>
    </div>
  )
}
