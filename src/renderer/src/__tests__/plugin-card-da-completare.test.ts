// PL7 (fase plugin, 21/11) + decisione di Fabio del 4/12 (fase prove-rilascio,
// tappa 2e): «Completa» fa quello che dice (PP4). Difetto visto nella 2d: nella
// pagina Plugin un server MCP «da completare» NON si completava — «Completa»
// apriva «Account e bot» SENZA campi (il modulo viveva solo nella card in
// chat). Ora la scheda di un server «da completare» ha IL modulo della card
// (ServerSetupModule: quello, non un secondo) dove «Completa» porta, e si apre
// lì anche dal clic sulla riga; lo spec è quello che il daemon costruisce per
// la card (connectors:server-setup). Dopo il collegamento la scheda chiede il
// dato nuovo (onChanged) e mostra lo stato di oggi, senza ricaricare.
//
// Nel repo non c'è Testing Library né jsdom (e i vincoli vietano i download):
// il render è quello dei vicini (render-helper) — componente VERO, store VERO,
// handler VEROI catturati dal runtime JSX. Il render è statico: lo spec e il
// valore «scritto» entrano dai dati iniziali (PluginCardInitial), come fanno
// plugin-card e plugin-secret-row con tools e segreti; i setState chiamati
// dagli handler si leggono da una spia su useState (il render statico non
// ri-renderizza: senza, il clic sulle righe non lascerebbe traccia).
import './render-helper-install'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { createElement } from 'react'
import { renderHtml, setStoreStateForRender, parseHtml, textOf, findAll, hasAncestor, dialogPassThroughMock, type HtmlNode } from './render-helper'
import { stubApiMethod, callsOf } from './render-helper-install'
import type { McpServerInfo, McpServerSetupSpec } from '../../../shared/types'

const capture = vi.hoisted(() => ({ els: [] as Array<{ type: unknown; props: Record<string, unknown> }> }))
// gli argomenti di OGNI setState chiamato fuori dal render (dagli handler): il clic su una riga chiede setCard(…)
const sets = vi.hoisted(() => ({ calls: [] as unknown[][] }))
vi.mock('react/jsx-dev-runtime', async (orig) => {
  const m = (await orig()) as Record<string, (...a: unknown[]) => unknown>
  return {
    ...m,
    jsxDEV: (type: unknown, props: Record<string, unknown>, ...rest: unknown[]) => {
      capture.els.push({ type, props })
      return m.jsxDEV!(type, props, ...rest)
    }
  }
})
vi.mock('react', async (orig) => {
  const m = (await orig()) as Record<string, (...a: unknown[]) => unknown>
  return {
    ...m,
    useState: (init: unknown) => {
      const [value, set] = (m.useState!(init)) as [unknown, (...a: unknown[]) => void]
      return [value, (...a: unknown[]) => { sets.calls.push(a); set(...a) }]
    }
  }
})
vi.mock('../components/ui/dialog', () => dialogPassThroughMock())

const { PluginPanel } = await import('../components/PluginPanel')
const { PluginCard } = await import('../components/PluginCard')
const { useStore } = await import('../store')

// la fixture della sonda fase-mcp-setup (M7): il server del registro dopo la migrazione — urlTemplate + needsAuth setup
const ID = 'registry-io-github-mattermost-mattermost-plugin-a-7134f7f8'
const NOME = 'io.github.mattermost/mattermost-plugin-agents'
const TEMPLATE = 'http://{mattermost_host}/plugins/mattermost-ai/mcp-server/mcp'
const DA_COMPLETARE: McpServerInfo = {
  id: ID, name: NOME, transport: 'http', enabled: true, enabledFor: ['*'], urlTemplate: TEMPLATE,
  auth: { kind: 'headers' }, source: { kind: 'registry', name: NOME, version: '2.12.0' }, needsAuth: { kind: 'setup', keys: ['mattermost_host'] }
}
const { needsAuth: _daFare, ...SENZA_BUCO } = DA_COMPLETARE
const COLLEGATO: McpServerInfo = { ...SENZA_BUCO, name: 'Mattermost', auth: { kind: 'bearer' }, vars: { mattermost_host: 'chat.example.com' } }
// lo spec che connectors:server-setup costruisce (serverSetupSpec): le descrizioni dalla voce del registro, mai i segreti
const HOST: McpServerSetupSpec['variables'][number] = {
  name: 'mattermost_host', isRequired: true, isSecret: false,
  description: 'Hostname of your own Mattermost server (add a port or subpath if your Site URL has one), for example chat.example.com.',
  placeholder: 'chat.example.com'
}
const SPEC: McpServerSetupSpec = {
  serverId: ID, name: NOME, transport: 'http', auth: 'headers', urlTemplate: TEMPLATE,
  variables: [HOST],
  tokenHeader: { name: 'Authorization', valueTemplate: 'Bearer {personal_access_token}', variable: 'personal_access_token', saved: false },
  needsSetup: true
}
// l'indirizzo scritto nel campo e il token già salvato da un tentativo di prima: il modulo si può collegare
const SPEC_COMPILATO: McpServerSetupSpec = {
  ...SPEC,
  variables: [{ ...HOST, value: 'chat.example.com' }],
  tokenHeader: { ...SPEC.tokenHeader!, saved: true }
}

const has = (node: HtmlNode, cls: string): boolean => (node.attrs.class ?? '').split(/\s+/).includes(cls)
const byId = (root: HtmlNode, id: string) => findAll(root, (n) => n.attrs['data-testid'] === id)
const el = (id: string) => capture.els.find((e) => e.props['data-testid'] === id)
const schedaAttiva = (root: HtmlNode): string | null =>
  findAll(byId(root, 'plugin-card-tabs')[0]!, (n) => n.tag === 'button' && n.attrs['aria-selected'] === 'true').map((n) => textOf(n))[0] ?? null
const map = (root: HtmlNode) => findAll(root, () => true).map((n) => textOf(n)).join('\n')

/** La pagina con le righe di «I tuoi» e, se chiesta, la scheda già aperta (com'è dopo un clic). */
const pagina = (servers: McpServerInfo[], card?: { serverId: string; tab?: 'overview' | 'permissions' | 'accounts' }): HtmlNode => {
  capture.els.length = 0
  return parseHtml(renderHtml(createElement(PluginPanel, { initial: { installed: { servers, plugins: [] }, ...(card ? { card } : {}) } } as never)))
}
/** La scheda di un server, coi dati iniziali dei test (senza effect). */
const scheda = (server: McpServerInfo, initial: Record<string, unknown> = {}, handlers: Record<string, unknown> = {}): HtmlNode => {
  capture.els.length = 0
  return parseHtml(renderHtml(createElement(PluginCard, {
    server,
    initial: { tools: [], permissions: { default: 'needs_approval', rules: [] }, ...initial },
    onClose: () => undefined,
    onChanged: () => undefined,
    ...handlers
  } as never)))
}

beforeEach(() => {
  capture.els.length = 0
  sets.calls.length = 0
  stubApiMethod('connectorsInstalled', () => ({ servers: [], plugins: [] }))
  stubApiMethod('skillsLibrary', () => ({ library: [], plugins: [] }))
  stubApiMethod('skillsCatalog', () => [])
  stubApiMethod('pluginsUsage', () => [])
  stubApiMethod('mcpList', () => [])
  stubApiMethod('getPermissions', () => ({ default: 'needs_approval', rules: [] }))
  stubApiMethod('setPermissions', () => undefined)
  stubApiMethod('connectorsSetEnabledFor', () => ({ ok: true }))
  stubApiMethod('connectorsServerConnect', () => ({ ok: true, tools: ['mcp__io-github-mattermost-mattermost-plugin-agents__mattermost_search', 'mcp__io-github-mattermost-mattermost-plugin-agents__mattermost_post'] }))
  setStoreStateForRender(useStore, {
    pluginOpen: true, pluginAt: null,
    connectors: [], composio: null, composioGateway: null,
    agents: [{ id: 'a-1', name: 'Competitoor', description: '', providerId: null, model: null, status: 'idle', unread: 0, createdAt: 1 }]
  })
})

describe('PL7: «Completa» porta dove si completa', () => {
  it('la riga dice «da completare · Completa»; «Completa» chiede la scheda su «Account e bot», il clic sulla riga senza tab', () => {
    const root = pagina([DA_COMPLETARE])
    expect(textOf(byId(root, `plugin-state-server:${ID}`)[0]!)).toBe('da completare · Completa')
    expect(textOf(byId(root, `plugin-action-server:${ID}`)[0]!)).toBe('Completa')
    ;(el(`plugin-action-server:${ID}`)!.props.onClick as (e: { stopPropagation(): void }) => void)({ stopPropagation: () => undefined })
    expect(sets.calls).toEqual([[{ serverId: ID, tab: 'accounts' }]])
    sets.calls.length = 0
    ;(el(`plugin-row-server:${ID}`)!.props.onClick as () => void)()
    expect(sets.calls).toEqual([[{ serverId: ID }]])
  })

  it('la scheda di un server «da completare» si apre su «Account e bot» anche senza tab chiesta (il clic sulla riga), e lì sta il posto del modulo', () => {
    const root = pagina([DA_COMPLETARE], { serverId: ID })
    expect(textOf(byId(root, 'plugin-card-state')[0]!)).toBe('da completare')
    expect(schedaAttiva(root)).toBe('Account e bot')
    // lo spec arriva dall'api (connectors:server-setup) e il render statico non fa girare gli effect: il posto del modulo dice che sta caricando
    const accounts = byId(root, 'plugin-accounts')[0]!
    expect(textOf(accounts)).toContain('caricamento…')
    // il pannello visibile è quello: «Account e bot» non è nascosto
    expect('hidden' in accounts.attrs).toBe(false)
  })

  it('un server collegato, senza tab chiesta, si apre ancora su «Panoramica» e non ha il modulo', () => {
    const root = pagina([COLLEGATO], { serverId: ID })
    expect(schedaAttiva(root)).toBe('Panoramica')
    expect(byId(root, 'plugin-card-setup')).toHaveLength(0)
    expect(byId(root, 'plugin-card-state')).toHaveLength(0)
    const daSola = scheda(COLLEGATO)
    expect(byId(daSola, 'plugin-card-setup')).toHaveLength(0)
    expect(byId(daSola, 'plugin-account-rows')).toHaveLength(1)
  })
})

describe('PL7: nella scheda «da completare» c’è IL modulo della card', () => {
  it('il campo dell’indirizzo com’è nel registro (descrizione e placeholder), dentro «Account e bot»; «Collega» spento finché manca', () => {
    const root = scheda(DA_COMPLETARE, { setupSpec: SPEC })
    const modulo = byId(root, 'plugin-card-setup')[0]!
    expect(modulo).toBeTruthy()
    expect(hasAncestor(modulo, (n) => n.attrs['data-testid'] === 'plugin-accounts')).toBe(true)
    // il campo del modulo: il testid di ServerSetupModule, con la descrizione VERA della voce del registro
    const campo = byId(modulo, 'setup-field-mattermost_host')[0]!
    expect(campo.attrs.placeholder).toBe('chat.example.com')
    expect(campo.attrs.value).toBe('')
    expect(textOf(modulo)).toContain('Hostname of your own Mattermost server')
    expect(textOf(modulo)).toContain('Configurazione')
    expect(textOf(modulo)).toContain('Token di accesso')
    // «Collega» (auth headers: il token si chiede subito) spento finché manca l'indirizzo
    const collega = byId(modulo, 'setup-connect')[0]!
    expect(textOf(collega)).toBe('Collega')
    expect('disabled' in collega.attrs).toBe(true)
    // al posto della riga Account di oggi, non insieme a lei
    expect(byId(root, 'plugin-account-rows')).toHaveLength(0)
    expect(byId(root, 'plugin-reconnect')).toHaveLength(0)
    // lo stato resta quello della testata (PP4: la parola quando non va)
    expect(textOf(byId(root, 'plugin-card-state')[0]!)).toBe('da completare')
  })

  it('compilato e confermato: il modulo chiama connectorsServerConnect coi suoi valori, la scheda dice l’esito in testa e chiede il dato nuovo', async () => {
    let cambiato = 0
    scheda(DA_COMPLETARE, { setupSpec: SPEC_COMPILATO }, { onChanged: () => { cambiato++ } })
    const collega = el('setup-connect')!
    expect(collega.props['disabled']).toBe(false)
    const nomiPrima = callsOf('mcpSecretNames').length
    ;(collega.props.onClick as () => void)()
    await new Promise((r) => setTimeout(r, 0))
    // i valori del modulo (non segreti): il token salvato non torna mai dall'interfaccia
    expect(callsOf('connectorsServerConnect').map((c) => c.args)).toEqual([[ID, { vars: { mattermost_host: 'chat.example.com' } }]])
    // onConnected: l'esito dove la scheda mostra quello di «Prova la connessione», la pagina ricarica il dato, e i NOMI dei segreti si rileggono (la riga Account di oggi li dice subito)
    expect(sets.calls).toContainEqual([{ ok: true, tools: ['mcp__io-github-mattermost-mattermost-plugin-agents__mattermost_search', 'mcp__io-github-mattermost-mattermost-plugin-agents__mattermost_post'] }])
    expect(cambiato).toBe(1)
    expect(callsOf('mcpSecretNames').length).toBe(nomiPrima + 1)
    // con il dato nuovo (il server senza needsAuth) la scheda, sulla stessa scheda interna, è quella di un server collegato
    const dopo = scheda(COLLEGATO, { tab: 'accounts' })
    expect(byId(dopo, 'plugin-card-setup')).toHaveLength(0)
    expect(byId(dopo, 'plugin-card-state')).toHaveLength(0)
    expect(byId(dopo, 'plugin-account-rows')).toHaveLength(1)
    expect(map(dopo)).not.toContain('da completare')
  })

  it('se lo spec non serve (needsSetup false) la scheda mostra la riga Account di oggi', () => {
    const root = scheda(DA_COMPLETARE, { setupSpec: { ...SPEC, needsSetup: false }, tab: 'accounts' })
    expect(byId(root, 'plugin-card-setup')).toHaveLength(0)
    expect(byId(root, 'plugin-account-rows')).toHaveLength(1)
  })
})
