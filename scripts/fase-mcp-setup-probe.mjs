#!/usr/bin/env node
// Sonda Electron della fase MCP-SETUP (M1–M8): l'app VERA (build di sviluppo
// in out/) su cartella dati TEMPORANEA, con TUTTO finto e SOLO su 127.0.0.1 —
//   • un REGISTRO finto (SANDBOT_TEST_REGISTRY_URL) che risponde con la voce
//     VERA di Mattermost (2026-11-04), l'URL puntato al server MCP finto:
//     http://{mattermost_host}/plugins/mattermost-ai/mcp-server/mcp;
//   • un SERVER MCP finto con OAuth COMPLETO: 401+PRM → metadati AS → DCR →
//     authorize → token (PKCE), più un Bearer STATICO come alternativa, e due
//     strumenti; registra OGNI Authorization che riceve;
//   • il «browser» finto (SANDBOT_TEST_FAKE_BROWSER=1) che segue i redirect
//     fino al callback di loopback: mai il browser vero;
//   • un provider finto (openai-compatible, SSE) che chiama add_mcp_server.
// I remoti http passano col flag SANDBOT_TEST_ALLOW_HTTP_REMOTES=1; NESSUNA
// chiamata al registro vero né a server veri, niente Docker.
//
// Copre, con CATTURE in docs/catture/mcp-setup/:
//   M2/M4  la card si chiama «Mattermost»: «Dove gira: sul server Mattermost
//          che indichi tu», «Accesso: con il tuo account», avviso terzi in
//          arancione tenue su una riga (chiaro e scuro);
//   M4     «Aggiungi» → la card DIVENTA il modulo («Ultimo passo: collega
//          Mattermost»), host, «Accedi con Mattermost» col browser finto,
//          «✓ collegato · 2 strumenti»;
//   M5     il bot riceve CONNECTOR_CONNECTED con i nomi mcp__mattermost__*;
//   M6     la pagina Plugin (PL7, 21/11: la finestra App e il suo foglio non
//          esistono più): la riga del server «da completare · Completa» PRIMA
//          e, DOPO, senza parole di stato con l'interruttore acceso («I tuoi»,
//          PP4) e «attivo» nella tabella «Collegati»; la scheda del plugin in
//          chiaro e scuro a 1440 e 900;
//   M7     la FIXTURE di un server salvato dalle versioni di prima (URL con
//          {mattermost_host} letterale) aperta e mostrata dopo la migrazione;
//   M3     seconda corsa col TOKEN invece di OAuth: l'header che arriva al
//          server finto è ESATTAMENTE «Bearer <token>» (il «Bearer » lo mette
//          il template, l'utente incolla il valore soltanto).
//
// Ritocchi dopo la verifica (R1–R6):
//   R1     corsa NOTION: il server del catalogo (seedato, URL sul finto senza
//          auth) + la voce com.notion/mcp del registro finto installati
//          INSIEME → prefissi DIVERSI (mcp__notion__* / mcp__notion-2__*) e
//          callTool che instrada ciascuno sul SUO server (i due endpoint
//          rispondono ok:<endpoint>); la FIXTURE M7 si COLLEGA e dimostra che
//          la rinomina (nome tecnico → «Mattermost») NON cambia i nomi degli
//          strumenti (slug congelato, non tagliato);
//   R2     l'interruttore di «Tutti i bot» nella scheda del plugin MISURATO dal
//          DOM (sulla stessa riga del nome: i centri coincidono, ed è a destra),
//          a 1440 e 900;
//   R3     l'etichetta vista del token e il pulsante che diventa «Collega»
//          (col campo pieno) e torna «Accedi con Mattermost» (svuotato);
//   R4     il logo o l'iniziale e la riga grigia «Server MCP · …» sulla riga di
//          «I tuoi» (mai ✦, mai «Diretta…»);
//   R5     niente «Nessuna configurazione in attesa.» nella scheda collegata e
//          il gruppo del modulo si chiama «Configurazione»;
//   R2     PROBE_ONLY=impostazioni (PROBE_TAG=prima|dopo): la cattura di
//          Impostazioni › Generali per provare che le Impostazioni RESTANO
//          COME SONO.
//
// Fase prove-rilascio (4/12, tappa 2d): la sonda al comportamento DECISO di oggi —
//   T2  (fase token, 8/11, commit 6a3869d45): il bot finto RICHIAMA add_mcp_server
//       (la prima chiamata attiva il gruppo `connectors` e non viene eseguita);
//   PL7 (fase plugin, 21/11, 0e34fab1f), C0 (25/11, 16cd3811e) e PP4 (fase
//       plugin-pulita): la finestra App e il foglio → la pagina Plugin (le righe
//       di «I tuoi», la tabella «Collegati», la scheda del plugin);
//   K2  (fase conversione-chat, 27/11, 06998fec8): la card chiusa è `mcp-server-card`.
//   FERMATA (in attesa della decisione del revisore): dalla pagina Plugin un
//       server «da completare» con le variabili del registro NON si completa —
//       «Completa» apre «Account e bot» e la scheda non monta il modulo; i
//       controlli che lo chiedono (uno nella corsa OAuth, quattro nella
//       fixture M7) RESTANO ROSSI, dove sono, finché non si decide.
//
// A FINE SONDA si chiude ANCHE il daemon di sviluppo (pid in daemon.lock
// dentro la cartella dati temporanea; mai il Portachiavi vero, mai la
// cartella dati vera: env SANDBOT_TEST_*), niente Docker, nessun push.
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { createHash, randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync, readFileSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { findProbeDaemons, stopProbeDaemons } from './lib/probe-daemons.mjs'
import { saltaGuida } from './lib/primo-avvio.mjs'

const ROOT = resolve(import.meta.dirname, '..')
// Vincoli della fase: temporanei SOLO con mkdtemp nella cartella indicata
const TMP_BASE = '/var/folders/nb/r6fbsdsn3z58bkbb9w55nn780000gn/T/'
const SHOTS = join(ROOT, 'docs', 'catture', 'mcp-setup')
mkdirSync(SHOTS, { recursive: true })

const log = (...a) => console.log('[sonda]', ...a)
let failures = 0
const checks = []
const check = (id, ok, note = '') => {
  checks.push({ id, ok, note })
  if (!ok) failures++
  console.log(`${ok ? 'OK ' : 'KO '} ${id}${note ? ` — ${note}` : ''}`)
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const s256 = (verifier) => createHash('sha256').update(verifier).digest('base64url')

// ---- il TOKEN STATICO della seconda corsa (il «Bearer » lo mette il template) ----
const STATIC_TOKEN = 'tok-finto-mattermost'

// ---- la voce VERA di Mattermost (2026-11-04), URL puntato al server finto ----
const MATTERMOST_NAME = 'io.github.mattermost/mattermost-plugin-agents'
const mattermostEntry = (mcpUrlTemplate) => ({
  servers: [{
    server: {
      name: MATTERMOST_NAME,
      description: 'Official Mattermost MCP server, built into the Mattermost Agents plugin. Read, search and post.',
      title: 'Mattermost',
      repository: { url: 'https://github.com/mattermost/mattermost-plugin-agents', source: 'github' },
      version: '2.12.0',
      websiteUrl: 'https://github.com/mattermost/mattermost-plugin-agents/blob/master/docs/mcp_server.md',
      remotes: [{
        type: 'streamable-http',
        url: mcpUrlTemplate,
        headers: [{
          name: 'Authorization',
          description: 'Optional. OAuth 2.0 with dynamic client registration is the default and needs no header. To use a Mattermost Personal Access Token instead, set this to Bearer followed by the token.',
          value: 'Bearer {personal_access_token}',
          isSecret: true,
          variables: {
            personal_access_token: {
              description: 'Mattermost Personal Access Token (User Settings > Security > Personal Access Tokens).',
              isSecret: true
            }
          }
        }],
        variables: {
          mattermost_host: {
            description: 'Hostname of your own Mattermost server (add a port or subpath if your Site URL has one), for example chat.example.com. Requires the Mattermost Agents plugin with its HTTP MCP server enabled.',
            isRequired: true,
            placeholder: 'chat.example.com'
          }
        }
      }]
    },
    _meta: { 'io.modelcontextprotocol.registry/official': { status: 'active', isLatest: true } }
  }]
})

// ---- il REGISTRO FINTO (v0.1, la forma che il daemon parsa) ----
// R1: oltre a Mattermost serve anche com.notion/mcp (titolo «Notion», remote
// senza variabili): installata QUANDO c'è già il Notion del catalogo, deve
// ricevere un prefisso DIVERSO (notion-2)
let mcpTemplateUrl = ''
let mcpPort = 0
const registryServer = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1')
  if (url.pathname === '/v0.1/servers') {
    const notionEntry = {
      server: {
        name: 'com.notion/mcp',
        description: 'Notion MCP',
        title: 'Notion',
        version: '1.0.0',
        remotes: [{ type: 'streamable-http', url: notionRegistroUrl }]
      },
      _meta: { 'io.modelcontextprotocol.registry/official': { status: 'active', isLatest: true } }
    }
    const body = JSON.stringify({ servers: [mattermostEntry(mcpTemplateUrl).servers[0], notionEntry] })
    res.writeHead(200, { 'content-type': 'application/json' }).end(body)
    return
  }
  res.writeHead(404).end()
})
await new Promise((r) => registryServer.listen(0, '127.0.0.1', r))
const registryUrl = `http://127.0.0.1:${registryServer.address().port}`

// ---- l'AS FINTO: metadati, DCR, authorize (approva subito), token (PKCE) ----
const asState = { registrations: 0, clients: new Map(), codes: new Map(), tokens: new Set() }
let asUrl = ''
const asServer = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1')
  const json = (code, body) => res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(body))
  if (req.method === 'GET' && url.pathname === '/.well-known/oauth-authorization-server') {
    return json(200, {
      issuer: asUrl,
      authorization_endpoint: `${asUrl}/oauth/authorize`,
      token_endpoint: `${asUrl}/oauth2/token`,
      registration_endpoint: `${asUrl}/oauth2/register`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      scopes_supported: ['mcp']
    })
  }
  if (req.method === 'POST' && url.pathname === '/oauth2/register') {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      asState.registrations++
      const meta = JSON.parse(body)
      const clientId = `client_${asState.registrations}`
      asState.clients.set(clientId, meta)
      json(201, { client_id: clientId, redirect_uris: meta.redirect_uris ?? [] })
    })
    return
  }
  if (req.method === 'GET' && url.pathname === '/oauth/authorize') {
    const clientId = url.searchParams.get('client_id') ?? ''
    const redirectUri = url.searchParams.get('redirect_uri') ?? ''
    const challenge = url.searchParams.get('code_challenge') ?? ''
    const method = url.searchParams.get('code_challenge_method') ?? ''
    const state = url.searchParams.get('state') ?? ''
    if (!asState.clients.has(clientId)) return json(400, { error: 'unauthorized_client' })
    if (!(asState.clients.get(clientId).redirect_uris ?? []).includes(redirectUri)) return json(400, { error: 'invalid_request' })
    if (!challenge || method !== 'S256') return json(400, { error: 'invalid_request', error_description: 'pkce' })
    // il «login finto»: approva subito e torna al callback di loopback
    const code = 'code_' + randomBytes(6).toString('hex')
    asState.codes.set(code, { challenge, redirectUri })
    res.writeHead(302, { location: `${redirectUri}?code=${code}&state=${encodeURIComponent(state)}` }).end()
    return
  }
  if (req.method === 'POST' && url.pathname === '/oauth2/token') {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      const params = new URLSearchParams(body)
      if (params.get('grant_type') === 'authorization_code') {
        const issued = asState.codes.get(params.get('code') ?? '')
        if (!issued || s256(params.get('code_verifier') ?? '') !== issued.challenge) return json(400, { error: 'invalid_grant' })
        asState.codes.delete(params.get('code'))
        const access = 'ACCESS_' + randomBytes(6).toString('hex')
        asState.tokens.add(access)
        return json(200, { access_token: access, token_type: 'bearer', expires_in: 3600, refresh_token: 'REFRESH_' + randomBytes(4).toString('hex') })
      }
      json(400, { error: 'unsupported_grant_type' })
    })
    return
  }
  res.writeHead(404).end()
})
await new Promise((r) => asServer.listen(0, '127.0.0.1', r))
asUrl = `http://127.0.0.1:${asServer.address().port}`

// ---- il SERVER MCP FINTO di Mattermost: OAuth O Bearer statico, 2 strumenti ----
// registra OGNI Authorization ricevuto sul canale MCP (la seconda corsa
// verifica che sia ESATTAMENTE «Bearer <token>»). Per R1 due endpoint SENZA
// auth (i due «Notion»: il server del catalogo e la voce com.notion/mcp del
// registro) che rispondono `ok:<endpoint>` a tools/call: così si vede a QUALE
// server instrada callTool per prefisso.
const mcpState = { url: '', authorizations: [], mcpCalls: [] }
const MCP_TOOLS = [
  { name: 'mattermost_search', description: 'Search messages', inputSchema: { type: 'object', properties: { query: { type: 'string' } } }, annotations: { readOnlyHint: true } },
  { name: 'mattermost_post', description: 'Post a message', inputSchema: { type: 'object', properties: { channel: { type: 'string' }, text: { type: 'string' } } } }
]
const NOTION_TOOLS = [
  { name: 'notion_search', description: 'Search pages', inputSchema: { type: 'object', properties: { query: { type: 'string' } } }, annotations: { readOnlyHint: true } },
  { name: 'notion_post', description: 'Create a page', inputSchema: { type: 'object', properties: { title: { type: 'string' } } } }
]
const NOAUTH_ENDPOINTS = new Set() // '/notion-catalogo/mcp', '/notion-registro/mcp' (riempiti sotto)
const mcpServer = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1')
  const json = (code, body, headers = {}) => res.writeHead(code, { 'content-type': 'application/json', ...headers }).end(JSON.stringify(body))
  if (url.pathname === '/.well-known/oauth-protected-resource') {
    return json(200, { resource: mcpState.url, authorization_servers: [asUrl] })
  }
  // R1: i due Notion finti, senza auth — tools/call risponde ok:<endpoint>
  if (req.method === 'POST' && NOAUTH_ENDPOINTS.has(url.pathname)) {
    let nb = ''
    req.on('data', (c) => (nb += c))
    req.on('end', () => {
      let msg = null
      try { msg = JSON.parse(nb) } catch { res.writeHead(400).end(); return }
      const send = (result) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }))
      if (msg.method === 'initialize') {
        return send({ protocolVersion: msg.params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'notion-finto', version: '1.0.0' } })
      }
      if (String(msg.method).startsWith('notifications/')) {
        res.writeHead(202).end()
        return
      }
      if (msg.method === 'tools/list') return send({ tools: NOTION_TOOLS })
      if (msg.method === 'tools/call') return send({ content: [{ type: 'text', text: `ok:${url.pathname}` }] })
      send({})
    })
    return
  }
  if (req.method !== 'POST' || url.pathname !== '/plugins/mattermost-ai/mcp-server/mcp') {
    res.writeHead(404).end()
    return
  }
  const auth = req.headers.authorization ?? ''
  const ok = (auth.startsWith('Bearer ') && (asState.tokens.has(auth.slice(7)) || auth.slice(7) === STATIC_TOKEN))
  if (!ok) {
    mcpState.authorizations.push(auth)
    return json(401, { jsonrpc: '2.0', error: { code: -32001, message: 'unauthorized' } }, {
      'www-authenticate': `Bearer resource_metadata="http://127.0.0.1:${mcpPort}/.well-known/oauth-protected-resource"`
    })
  }
  mcpState.authorizations.push(auth)
  let body = ''
  req.on('data', (c) => (body += c))
  req.on('end', () => {
    mcpState.mcpCalls.push(body.slice(0, 200))
    let msg = null
    try { msg = JSON.parse(body) } catch { res.writeHead(400).end(); return }
    const send = (result) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }))
    if (msg.method === 'initialize') {
      return send({ protocolVersion: msg.params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'mattermost-finto', version: '2.12.0' } })
    }
    if (String(msg.method).startsWith('notifications/')) {
      res.writeHead(202).end()
      return
    }
    if (msg.method === 'tools/list') return send({ tools: MCP_TOOLS })
    if (msg.method === 'tools/call') return send({ content: [{ type: 'text', text: 'ok' }] })
    send({})
  })
})
await new Promise((r) => mcpServer.listen(0, '127.0.0.1', r))
mcpPort = mcpServer.address().port
mcpState.url = `http://127.0.0.1:${mcpPort}/plugins/mattermost-ai/mcp-server/mcp`
mcpTemplateUrl = `http://{mattermost_host}/plugins/mattermost-ai/mcp-server/mcp`
// R1: gli URL dei due Notion (catalogo e registro) sui due endpoint senza auth
const notionCatalogoUrl = `http://127.0.0.1:${mcpPort}/notion-catalogo/mcp`
const notionRegistroUrl = `http://127.0.0.1:${mcpPort}/notion-registro/mcp`
NOAUTH_ENDPOINTS.add('/notion-catalogo/mcp')
NOAUTH_ENDPOINTS.add('/notion-registro/mcp')
log(`registro finto ${registryUrl} · AS finto ${asUrl} · server MCP finto ${mcpState.url}`)

// ---- il provider FINTO (openai-compatible, SSE su 127.0.0.1) ----
const script = []
const pushTool = (name, args) => script.push({ toolCalls: [{ name, arguments: args }] })
const pushText = (text) => script.push({ text })
const chatRequests = []
const providerServer = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1')
  if (req.method === 'POST' && url.pathname.endsWith('/chat/completions')) {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      chatRequests.push(JSON.parse(body))
      const next = script.shift() ?? { text: 'ok' }
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      const chunk = (delta, finish = null) =>
        res.write(`data: ${JSON.stringify({ id: 'chatcmpl-finto', object: 'chat.completion.chunk', created: 1, model: 'finto', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`)
      chunk({ role: 'assistant', content: '' })
      if (next.text) chunk({ content: next.text })
      for (const [i, tc] of (next.toolCalls ?? []).entries()) {
        chunk({ tool_calls: [{ index: i, id: `call_${i}`, type: 'function', function: { name: tc.name, arguments: JSON.stringify(tc.arguments) } }] })
      }
      chunk({}, next.toolCalls ? 'tool_calls' : 'stop')
      res.write('data: [DONE]\n\n')
      res.end()
    })
    return
  }
  res.writeHead(404).end()
})
await new Promise((r) => providerServer.listen(0, '127.0.0.1', r))
const providerPort = providerServer.address().port

// ---- l'app Electron (build di sviluppo) con dati temporanei ----
const ELECTRON = join(ROOT, 'node_modules', 'electron', 'dist', 'Electron.app', 'Contents', 'MacOS', 'Electron')

/** Lancia l'app su una cartella dati (env -i + SANDBOT_TEST_*: mai i dati veri). */
const launchApp = (dataDir, debugPort) => {
  const app = spawn(ELECTRON, ['.', `--remote-debugging-port=${debugPort}`], {
    cwd: ROOT,
    env: {
      HOME: process.env.HOME,
      PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
      SANDBOT_TEST_USER_DATA: dataDir,
      SANDBOT_TEST_FAKE_KEYCHAIN: join(dataDir, 'keychain-finta.json'),
      SANDBOT_TEST_FAKE_SAFESTORAGE: join(dataDir, 'safestorage-finta.json'),
      // il registro finto e i remoti http di test (SOLO 127.0.0.1)
      SANDBOT_TEST_REGISTRY_URL: registryUrl,
      SANDBOT_TEST_ALLOW_HTTP_REMOTES: '1',
      SANDBOT_WEB_FETCH_ALLOW_LOOPBACK: '1',
      // il «browser» che segue i redirect fino al callback di loopback
      SANDBOT_TEST_FAKE_BROWSER: '1'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  })
  let appLog = ''
  app.stdout.on('data', (d) => { appLog += d.toString() })
  app.stderr.on('data', (d) => { appLog += d.toString() })
  return { app, getLog: () => appLog, stop: () => { try { app.kill('SIGTERM') } catch { /* già via */ } } }
}

/** Il pid del daemon di QUESTA cartella (daemon.lock), se già scritto.
 *  Qui l'argomento è lo USER_DATA della corsa: il lock del daemon sta in
 *  <userData>/data/daemon.lock (la cartella dati dello store è userData/data). */
const daemonPid = (dataDir) => {
  try {
    const v = JSON.parse(readFileSync(join(dataDir, 'data', 'daemon.lock'), 'utf8'))
    return Number.isInteger(v.pid) && v.pid > 1 && v.pid !== process.pid ? v.pid : null
  } catch { return null }
}
/**
 * S10.2 + K8: per ogni cartella usata si legge daemon.lock e si termina il
 * pid. La VERIFICA finale la fa l'helper condiviso probe-daemons, guardando
 * l'AMBIENTE dei processi: il pgrep -fl di prima (prefisso nella riga di
 * comando) non vedeva la cartella dati, che sta nell'env — e nella verifica
 * di fase mcp-setup ne era rimasto vivo uno su tre corse.
 */
const stopDaemon = async (dataDir) => {
  const pid = daemonPid(dataDir)
  if (!pid) return true
  try { process.kill(pid, 'SIGTERM') } catch { /* già via */ }
  for (let i = 0; i < 30; i++) {
    try { process.kill(pid, 0); await sleep(200) } catch { return true }
  }
  try { process.kill(pid, 'SIGKILL') } catch { /* già via */ }
  for (let i = 0; i < 15; i++) {
    try { process.kill(pid, 0); await sleep(200) } catch { return true }
  }
  return false
}
// ---- CDP ----
async function openCdp(url) {
  const sock = new WebSocket(url)
  await new Promise((res, rej) => { sock.onopen = res; sock.onerror = rej })
  let id = 0
  const waits = new Map()
  sock.onmessage = (m) => {
    const v = JSON.parse(m.data)
    if (v.id && waits.has(v.id)) { const w = waits.get(v.id); waits.delete(v.id); v.error ? w.rej(new Error(v.error.message)) : w.res(v.result) }
  }
  return {
    send: (method, params = {}) => new Promise((res, rej) => {
      const mid = ++id
      waits.set(mid, { res, rej })
      sock.send(JSON.stringify({ id: mid, method, params }))
    })
  }
}
async function connectPage(debugPort) {
  for (let i = 0; i < 150; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json()
      const target = list.find((t) => t.type === 'page')
      if (target) return await openCdp(target.webSocketDebuggerUrl)
    } catch { /* il debugger non è ancora su */ }
    await sleep(200)
  }
  throw new Error('nessuna pagina CDP')
}

/** Il contesto di una corsa dell'app. */
async function run(debugPort) {
  const page = await connectPage(debugPort)
  const pageEval = async (expr) => {
    const r = await page.send('Runtime.evaluate', {
      expression: `((async () => { ${expr} })())`,
      awaitPromise: true,
      returnByValue: true
    })
    if (r.exceptionDetails) throw new Error('eccezione nel renderer: ' + JSON.stringify(r.exceptionDetails.exception?.description ?? r.exceptionDetails).slice(0, 400))
    return r?.result?.value
  }
  const rpc = (callExpr) => pageEval(`return await window.sandbot.${callExpr}`)
  const waitDom = async (exprTrue, timeoutMs = 30_000, step = 250) => {
    const deadline = Date.now() + timeoutMs
    for (;;) {
      if (await pageEval(`return !!(${exprTrue})`)) return true
      if (Date.now() > deadline) return false
      await sleep(step)
    }
  }
  const setWindowWidth = async (width, height = 900) => {
    await page.send('Emulation.setDeviceMetricsOverride', { width, height, mobile: false, deviceScaleFactor: 2 })
    await sleep(700)
  }
  const shot = (name) => page.send('Page.captureScreenshot', { format: 'png' }).then((r) => {
    writeFileSync(join(SHOTS, name), Buffer.from(r.data, 'base64'))
    log('cattura', name)
  })
  return { page, pageEval, rpc, waitDom, setWindowWidth, shot }
}

/** Il clic VERO: pointerdown/click (i trigger Radix aprono su pointerdown). */
const pointerClick = (pageEval, selectorExpr) => pageEval(`
  const el = ${selectorExpr}
  if (!el) throw new Error('non trovato (pointerClick)')
  el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 1 }))
  el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerId: 1 }))
  el.click()
  return 'cliccato'
`)
const clickText = (pageEval, text, selector = 'button', exact = false) => pageEval(`
  const els = [...document.querySelectorAll(${JSON.stringify(selector)})]
  const want = ${JSON.stringify(text)}
  const el = els.find((x) => {
    const t = x.textContent.trim()
    return (${exact ? 't === want' : 't.includes(want)'}) && x.offsetParent !== null
  })
  if (!el) throw new Error('non trovato: ' + want)
  el.click()
  return 'cliccato: ' + want
`)
/** Scrive in un input con l'evento input di React (valore nativo). */
const setInput = (pageEval, selector, value, index = 0) => pageEval(`
  const el = [...document.querySelectorAll(${JSON.stringify(selector)})].filter((x) => x.offsetParent !== null)[${index}]
  if (!el) throw new Error('campo non trovato: ' + ${JSON.stringify(selector)})
  const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype
  const set = Object.getOwnPropertyDescriptor(proto, 'value').set
  set.call(el, ${JSON.stringify(value)})
  el.dispatchEvent(new Event('input', { bubbles: true }))
  return 'scritto'
`)
const uiSend = (pageEval, text) => pageEval(`
  const ta = document.querySelector('form textarea')
  if (!ta) throw new Error('compositore non trovato')
  const set = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set
  set.call(ta, ${JSON.stringify(text)})
  ta.dispatchEvent(new Event('input', { bubbles: true }))
  await new Promise((r) => setTimeout(r, 120))
  ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
  return 'inviato'
`)
const setDark = async (pageEval, dark) => {
  await pageEval(`document.documentElement.classList.${dark ? 'add' : 'remove'}('dark')`)
  await sleep(250)
}
const scrollIntoView = (pageEval, selectorExpr) => pageEval(`
  const el = ${selectorExpr}
  el?.scrollIntoView({ block: 'center' })
  return el ? 'scrolled' : 'null'
`)

// ---- la pagina Plugin: al posto della finestra App e del suo foglio ----
// Fase prove-rilascio (4/12, tappa 2d): la sonda al comportamento DECISO. La
// finestra App e il foglio del server non esistono più, per tre decisioni:
//   • PL7 (fase plugin, 21/11, commit 0e34fab1f): «AppsWindow, SkillsWindow e
//     McpWindow non sono più raggiungibili come finestre. I loro pezzi… si
//     riusano dentro la pagina Plugin» — la riga del server vive in «I tuoi»
//     (PL1) e il suo dettaglio è la scheda del plugin (PL2);
//   • C0 (25/11, commit 16cd3811e): «ServerSheet cancellato… nessuno lo
//     montava più da PL7 (la pagina Plugin è la casa dei server)»;
//   • PP4 (fase plugin-pulita): sulla riga «Un solo segnale di stato: quando
//     tutto va: nessuna parola di stato… l'interruttore resta»; nella scheda
//     «lo stato in parole solo quando non va» e il menu ⋯ con «Rimuovi».
// La pagina si apre dalla voce della barra (PL1: testid sidebar-plugin nella
// barra larga, rail-plugin nella rotaia) e si chiude scegliendo il bot (PL1:
// «lo stesso comportamento di apertura e chiusura» di Libreria e Attività).
const PLUGIN_PAGE = '[data-testid="plugin-page"]'
const PLUGIN_CARD = '[data-testid="plugin-card"]'
/** La riga di un server installato in «I tuoi» (la chiave è `server:<id>`). */
const rowSel = (serverId) => `[data-testid="plugin-row-server:${serverId}"]`

/**
 * Apre la pagina Plugin dalla voce della barra: il clic VERO (pointerdown +
 * click) e l'attesa della pagina — lo stesso passo delle sonde della pagina
 * (fase-plugin-probe e fase-plugin-pulita-probe: clickTestid('sidebar-plugin')).
 * RIPROVA: un re-render del turno in corso può staccare il nodo fra la
 * ricerca e il clic (il clic si perde su un nodo morto).
 */
const openPluginPage = async (r) => {
  for (let attempt = 0; attempt < 6; attempt++) {
    const clicked = await r.pageEval(`
      const el = [...document.querySelectorAll('[data-testid="sidebar-plugin"], [data-testid="rail-plugin"]')].find((b) => b.offsetParent !== null)
      if (!el) return false
      el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 1 }))
      el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerId: 1 }))
      el.click()
      return true
    `)
    if (clicked && (await r.waitDom(`!!document.querySelector('${PLUGIN_PAGE}')`, 4000))) return true
    await sleep(300)
  }
  return false
}

/**
 * Chiude la scheda del plugin col suo «Torna ai plugin» (lo stesso passo di
 * scene.mjs e di fase-plugin-pulita-probe), con VERIFICA.
 */
const closePluginCard = async (r) => {
  for (let attempt = 0; attempt < 3 && (await r.pageEval(`return !!document.querySelector('${PLUGIN_CARD}')`)); attempt++) {
    await r.pageEval(`document.querySelector('${PLUGIN_CARD} button[aria-label*="Torna"]')?.click(); return true`)
    await r.waitDom(`!document.querySelector('${PLUGIN_CARD}')`, 4000)
  }
  return !(await r.pageEval(`return !!document.querySelector('${PLUGIN_CARD}')`))
}

/**
 * Torna alla chat: la pagina si chiude scegliendo il bot nella barra (PL1 —
 * select chiude le viste centrali, regola B1). Lo stesso gesto di
 * clicRigaBarra in lib/sonda.mjs: la riga col titolo o il nome del bot. Con
 * VERIFICA: la pagina è chiusa E il compositore è tornato (il transcript si
 * ricarica: la card della chat torna a essere il modulo).
 */
const closePluginPage = async (r, botName) => {
  for (let attempt = 0; attempt < 6; attempt++) {
    await r.pageEval(`
      const n = ${JSON.stringify(botName)}
      const b = [...document.querySelectorAll('aside button[title], aside [role="button"]')]
        .filter((x) => x.getClientRects().length > 0)
        .find((x) => (x.title ?? '').trim() === n || (x.querySelector('span.truncate')?.textContent ?? '').trim() === n)
      if (b) b.click()
      return !!b
    `)
    if ((await r.waitDom(`!document.querySelector('${PLUGIN_PAGE}')`, 4000)) && (await r.waitDom(`!!document.querySelector('form textarea')`, 10_000))) return true
    await sleep(300)
  }
  return false
}

/**
 * La scheda interna della scheda del plugin (PL2: Panoramica · Autorizzazioni ·
 * Account e bot): il clic sul nome e l'attesa che diventi ATTIVA
 * (aria-selected) — come cardTab in fase-plugin-pulita-probe.
 */
const pluginCardTab = async (r, label) => {
  await clickText(r.pageEval, label, '[data-testid="plugin-card-tabs"] [role="tab"]', true)
  return r.waitDom(`[...document.querySelectorAll('[data-testid="plugin-card-tabs"] [role="tab"]')].some((b) => b.textContent.trim() === ${JSON.stringify(label)} && b.getAttribute('aria-selected') === 'true')`, 4000)
}

/** Il testo della scheda (tutti i pannelli stanno nel DOM, nascosti quando inattivi: lo si legge senza clic). */
const cardText = (r) => r.pageEval(`return document.querySelector('${PLUGIN_CARD}')?.textContent ?? ''`)

/** Porta la scheda in CIMA (la testata dev'essere nella cattura): il corpo che scorre è quello del suo guscio. */
const cardToTop = (r) => r.pageEval(`
  const scroll = document.querySelector('${PLUGIN_CARD} [data-page-shell="scroll"]')
  if (scroll) scroll.scrollTop = 0
  return scroll ? 'top' : 'null'
`)

/**
 * La riga di un server in «I tuoi» (YourRow): il nome, il segnale di stato —
 * la parola con la sua azione SOLO quando non va, `null` quando tutto va
 * (PP4) — l'interruttore «Attivo» (aria-checked; alla riga «da completare»
 * non c'è: al suo posto sta l'azione), la riga grigia «tipo · strada ·
 * origine» (PL1) e il logo: il file dell'app o l'iniziale sulla piastrella
 * tenue (RowLogo → AppLogo), mai ✦.
 */
const readServerRow = (r, serverId) => r.pageEval(`return (() => {
  const row = document.querySelector(${JSON.stringify(rowSel(serverId))})
  if (!row) return { found: false }
  const one = (id) => row.querySelector('[data-testid=' + JSON.stringify(id) + ']')
  const state = one(${JSON.stringify(`plugin-state-server:${serverId}`)})
  const action = one(${JSON.stringify(`plugin-action-server:${serverId}`)})
  const gray = one(${JSON.stringify(`plugin-gray-server:${serverId}`)})
  const toggle = one(${JSON.stringify(`plugin-active-server:${serverId}`)})
  const lead = row.querySelector(':scope > span:first-child')
  const img = lead?.querySelector('img') ?? null
  const tile = lead ? [...lead.querySelectorAll('span')].find((s) => s.className.includes('bg-muted') && s.textContent.trim().length <= 2) : null
  return {
    found: true,
    name: row.querySelector(':scope > span:nth-child(2) > span:first-child')?.textContent.trim() ?? null,
    state: state ? state.textContent.trim() : null,
    action: action ? action.textContent.trim() : null,
    gray: gray ? gray.textContent.trim() : null,
    toggle: toggle ? toggle.getAttribute('aria-checked') : null,
    logo: img ? img.getAttribute('src') : null,
    initial: tile ? tile.textContent.trim() : null,
    text: row.textContent.trim().slice(0, 160)
  }
})()`)

/** L'identità del server Mattermost sulla riga: il suo file di logo (K4) oppure l'iniziale «M» — mai ✦ (R4: «il logo o l'iniziale»). */
const identityOk = (row) => (row.logo !== null ? /mattermost/i.test(row.logo) : row.initial === 'M')

/**
 * Nella tabella «Collegati» (PL3) la cella di una colonna per la riga di un
 * server: la colonna si trova dall'INTESTAZIONE, non dalla posizione.
 */
const connectedCell = (r, serverId, header) => r.pageEval(`return (() => {
  const table = document.querySelector('[data-testid="plugin-connected-table"]')
  const row = document.querySelector('[data-testid=${JSON.stringify(`plugin-connected-row-server:${serverId}`)}]')
  if (!table || !row) return null
  const i = [...table.querySelectorAll('thead th')].map((th) => th.textContent.trim()).indexOf(${JSON.stringify(header)})
  return i < 0 ? null : (row.querySelectorAll('td')[i]?.textContent.trim() ?? null)
})()`)

/** Prepara una corsa: provider finto, bot, modello, 1440. */
const setupBot = async (r) => {
  await r.rpc(`saveProvider(${JSON.stringify({ id: 'finto', name: 'Finto (locale)', kind: 'openai-compatible', baseUrl: `http://127.0.0.1:${providerPort}/v1`, apiKey: 'chiave-finta-di-prova', enabled: true })})`)
  const agents0 = await r.rpc('listAgents()')
  const bot = agents0[0]
  if (!bot) throw new Error('nessun bot (onboarding?)')
  await r.rpc(`updateAgent(${JSON.stringify(bot.id)}, ${JSON.stringify({ providerId: 'finto', model: 'finto' })})`)
  await r.rpc(`settingsSet(${JSON.stringify('models.main')}, ${JSON.stringify({ providerId: 'finto', model: 'finto', thinking: null })})`)
  // la GUIDA del primo avvio si chiude saltando i passi. PR2 (fase prove-rilascio, 4/12): dal 12/11 (OA2, fase onboarding-a, commit 060c89ccb: «Prepariamo Homun») la guida è un flusso a passi che COPRE l'app — sotto non c'è compositore — e la sonda (del 5/11) cadeva al primo invio con «compositore non trovato» (e nel reload l'attesa qui sotto scadeva in silenzio): la guida era ancora al passo «Tu». Il ciclo è quello di closeGuide (lib/primo-avvio.mjs): si usa, non si copia
  if (!(await saltaGuida(r.page))) throw new Error('la guida non si è chiusa: la chat (il compositore) non compare')
  await r.page.send('Page.reload')
  // l'attesa del compositore dopo il reload ora si CONTROLLA: senza, un rosso qui arrivava come «compositore non trovato» al primo invio
  if (!(await r.waitDom(`typeof window.sandbot !== 'undefined' && !!document.querySelector('form textarea')`, 30_000))) {
    throw new Error('la chat (il compositore) non compare dopo il reload')
  }
  await r.setWindowWidth(1440)
  return bot
}

/** Il testo della card server (il primo [data-testid=mcp-server-card] o la card nel transcript). */
const CARD = `(document.querySelector('[data-testid="mcp-server-card"]') ?? [...document.querySelectorAll('div')].find((d) => d.className && String(d.className).includes && String(d.className).includes('rounded') && d.textContent.includes('Aggiungi server MCP')) ?? document.body)`

/**
 * La card CHIUSA dopo il collegamento (M4.3: «✓ <nome> collegato · N
 * strumenti»). K2 (fase conversione-chat, 27/11, commit 06998fec8): le card di
 * proposta sono LOGICA sopra ProposalCard — «Stessi testi, azioni e testid» —
 * e quella chiusa è una ChatCard con testid «mcp-server-card» (prima, nella
 * sonda del 5/11, «mcp-card-connected»). La si riconosce dalla riga d'esito.
 */
const CLOSED_CARD = `[...document.querySelectorAll('[data-testid="mcp-server-card"]')].find((el) => el.textContent.includes('collegato'))`

/**
 * Chiude il pannello del bot se è aperto (i cambi di larghezza possono
 * riaprirlo e su 900 copre la chat: le catture della card devon mostrare la
 * card, non il pannello).
 */
const closeBotPanel = async (r) => {
  for (let i = 0; i < 3; i++) {
    const open = await r.pageEval(`return !![...document.querySelectorAll('button[aria-label="Nascondi il pannello del bot"]')].find((b) => b.offsetParent !== null)`)
    if (!open) return true
    await pointerClick(r.pageEval, `[...document.querySelectorAll('button[aria-label="Nascondi il pannello del bot"]')].find((b) => b.offsetParent !== null)`)
    await sleep(400)
  }
  return false
}

/**
 * R2 (ritocchi): l'interruttore di «Tutti i bot» sta SULLA STESSA RIGA del
 * nome — misurato dal DOM, non dall'aspetto della cattura. Nel foglio di
 * allora la misura era «il top dell'interruttore dentro il box del nome».
 * Oggi (PP4) la riga è un FlatRow — «nome a sinistra, interruttore a destra,
 * sulla stessa riga» — e l'interruttore del catalogo (Switch, C1: alto 32, il
 * controllo piccolo) è più alto della riga di testo e CENTRATO su di lei: il
 * suo top sta sopra quello del nome. La misura di oggi è quella che PP4
 * descrive: i CENTRI verticali di nome e interruttore coincidono (±2 px) e
 * l'interruttore sta a destra del nome. A 1440 e a 900.
 */
const toggleSameRowCheck = async (r, width) => {
  const m = await r.pageEval(`return (() => {
    const list = document.querySelector('[data-testid="plugin-card-bots"]')
    if (!list) return { found: false }
    const name = [...list.querySelectorAll('span')].find((s) => s.textContent.trim() === 'Tutti i bot')
    const toggle = list.querySelector('button[role="switch"][aria-label="Tutti i bot"]')
    if (!name || !toggle) return { found: false }
    const n = name.getBoundingClientRect()
    const t = toggle.getBoundingClientRect()
    return { found: true, nameTop: n.top, nameBottom: n.bottom, nameRight: n.right, toggleTop: t.top, toggleBottom: t.bottom, toggleLeft: t.left,
      centroNome: (n.top + n.bottom) / 2, centroToggle: (t.top + t.bottom) / 2 }
  })()`)
  const ok = m.found === true && Math.abs(m.centroToggle - m.centroNome) <= 2 && m.toggleLeft >= m.nameRight - 1
  check(`oauth: R2 a ${width} l'interruttore di «Tutti i bot» è sulla STESSA riga del nome, a destra (centri ${Math.round(m.centroToggle ?? -1)} e ${Math.round(m.centroNome ?? -1)})`,
    ok, ok ? '' : JSON.stringify(m).slice(0, 200))
  return ok
}

/** Una corsa completa della sonda: OAuth o token, a seconda di `mode`. */
async function corsa(mode, dataDir, debugPort) {
  const main = launchApp(dataDir, debugPort)
  try {
    let r
    try {
      r = await run(debugPort)
    } catch (e) {
      throw new Error('pagina CDP non raggiunta: ' + (e?.message ?? e) + '\nlog app:\n' + main.getLog().slice(-1200))
    }
    if (!(await r.waitDom(`typeof window.sandbot !== 'undefined' && !!window.sandbot.saveProvider`, 40_000))) {
      throw new Error('window.sandbot non disponibile dopo 40s')
    }
    const bot = await setupBot(r)

    // ============ il bot propone il server del registro (M2/M4, prima dell'Aggiungi) ============
    // T2 (fase token, 8/11, 6a3869d45: «Chiamata per nome a un tool di un gruppo
    // non attivo»): la PRIMA add_mcp_server attiva il gruppo `connectors` e NON
    // viene eseguita — il loop risponde «add_mcp_server is in group connectors,
    // now active. Call it again with: …»; il turno vero la richiama. Il bot
    // finto fa lo stesso: DUE chiamate, poi il testo. (Fase prove-rilascio 2d,
    // 4/12: la sonda del 5/11 ne faceva una sola — copione di prima di T2 — e
    // la card non nasceva mai.)
    pushTool('add_mcp_server', { id: `registry:${MATTERMOST_NAME}`, reason: 'per leggere e scrivere su Mattermost' })
    pushTool('add_mcp_server', { id: `registry:${MATTERMOST_NAME}`, reason: 'per leggere e scrivere su Mattermost' })
    pushText(mode === 'oauth' ? 'Ti ho preparato il collegamento a Mattermost.' : 'Ecco Mattermost: servono l\'indirizzo e un token.')
    // lo stesso messaggio corto per le due corse: la bolla lunga a 900 finiva
    // sotto l'intestazione fissa (cattura sporca, non un difetto dell'app)
    await uiSend(r.pageEval, 'Collega mattermost')
    check(`${mode}: la card «Aggiungi server MCP: Mattermost» compare in chat`,
      await r.waitDom(`${CARD}.textContent.includes('Aggiungi server MCP: Mattermost')`, 30_000))
    const cardText1 = await r.pageEval(`return ${CARD}.textContent`)
    check(`${mode}: M2/M4.1 il nome è «Mattermost», il nome tecnico NON è in card`,
      cardText1.includes('Mattermost') && !cardText1.includes(MATTERMOST_NAME), cardText1.slice(0, 120))
    check(`${mode}: M4.1 «Dove gira: sul server Mattermost che indichi tu» (niente graffe)`,
      cardText1.includes('sul server Mattermost che indichi tu') && !cardText1.includes('{mattermost_host}'))
    check(`${mode}: M4.1 «Accesso: con il tuo account (si apre il browser)»`,
      cardText1.includes('Accesso: con il tuo account'))
    check(`${mode}: M4.1 MAI «serve: una chiave» né «Impostazioni» in card`,
      !cardText1.includes('serve:') && !cardText1.includes('Impostazioni'))
    await scrollIntoView(r.pageEval, CARD)
    await sleep(300)
    if (mode === 'oauth') {
      // ritocchi: la matrice COMPLETA della card (chiaro/scuro × 1440/900 — le
      // catture della card a 900 mancavano); il pannello del bot CHIUSO, che
      // sui resize può riaprirsi e coprire la chat
      for (const [w, dark] of [[1440, false], [1440, true], [900, false], [900, true]]) {
        await r.setWindowWidth(w)
        await closeBotPanel(r)
        await setDark(r.pageEval, dark)
        await closeBotPanel(r)
        await scrollIntoView(r.pageEval, CARD)
        await sleep(300)
        await r.shot(`card-prima-${w}-${dark ? 'scuro' : 'chiaro'}.png`)
      }
      await setDark(r.pageEval, false)
      await r.setWindowWidth(1440)
    }

    // ============ «Aggiungi» → la card DIVENTA il modulo (M4.2) ============
    await clickText(r.pageEval, 'Aggiungi', 'button', true)
    check(`${mode}: M4.2 la card diventa il modulo «Ultimo passo: collega Mattermost»`,
      await r.waitDom(`${CARD}.textContent.includes('Ultimo passo: collega Mattermost') && !!document.querySelector('[data-testid="mcp-card-setup"]')`, 20_000))
    check(`${mode}: M3 il campo dell'indirizzo c'è, con la descrizione del registro e il placeholder`,
      await r.waitDom(`!!document.querySelector('[data-testid="setup-field-mattermost_host"][placeholder="chat.example.com"]')`, 8000) &&
      (await r.pageEval(`return ${CARD}.textContent`)).includes('Hostname of your own Mattermost server'))
    check(`${mode}: M3 il bottone «Accedi con Mattermost» c'è ed è DISATTIVO finché l'indirizzo manca`,
      await r.waitDom(`!![...document.querySelectorAll('[data-testid="setup-connect"]')].find((b) => b.textContent.trim() === 'Accedi con Mattermost' && b.disabled)`, 8000))
    if (mode === 'oauth') {
      // R5: l'etichetta di gruppo è «Configurazione» (niente più «Per farlo partire»)
      const moduloText = await r.pageEval(`return ${CARD}.textContent`)
      check('oauth: R5 il gruppo del modulo si chiama «Configurazione» (mai «Per farlo partire»)',
        moduloText.includes('Configurazione') && !moduloText.includes('Per farlo partire'), moduloText.slice(0, 80))
      for (const [w, dark] of [[1440, false], [1440, true], [900, false], [900, true]]) {
        await r.setWindowWidth(w)
        await closeBotPanel(r)
        await setDark(r.pageEval, dark)
        await closeBotPanel(r)
        await scrollIntoView(r.pageEval, CARD)
        await sleep(300)
        await r.shot(`card-modulo-${w}-${dark ? 'scuro' : 'chiaro'}.png`)
      }
      await setDark(r.pageEval, false)
      await r.setWindowWidth(1440)
    }

    // ============ la pagina Plugin: «da completare» PRIMA (M6.1) ============
    // La finestra App non c'è più (PL7, 21/11, 0e34fab1f): la riga del server
    // sta in «I tuoi» nella pagina Plugin (PL1) con lo stato e la sua azione
    // (PP4: «quando qualcosa non va: la parola … con la sua azione (… Completa
    // …)»; per un server da configurare la parola è «da completare»)
    if (mode === 'oauth') {
      const idDa = ((await r.rpc('mcpList()')) ?? []).find((s) => s.name === 'Mattermost')?.id ?? null
      const openedDa = idDa !== null && await openPluginPage(r) && await r.waitDom(`!!document.querySelector('${rowSel(idDa)}')`, 10_000)
      const rowDa = openedDa ? await readServerRow(r, idDa) : { found: false }
      check('oauth: M6.1 la pagina Plugin elenca il server: «da completare · Completa»',
        rowDa.found === true && rowDa.state === 'da completare · Completa' && rowDa.action === 'Completa', JSON.stringify(rowDa).slice(0, 200))
      // R4 (fase mcp-setup-ritocchi): «usa la stessa icona del foglio, cioè il
      // logo o l'iniziale», mai ✦; il badge della riga dice «Server MCP», mai
      // «Diretta: il permesso resta sul tuo Mac». Oggi l'icona è quella di
      // RowLogo (il file dell'app, o l'iniziale sulla piastrella tenue) e al
      // badge c'è la riga grigia «tipo · strada · origine» (PL1), che porta
      // anche il nome tecnico (l'origine: prima stava in «Avanzate»)
      check('oauth: R4 la riga ha il logo di Mattermost o l\'iniziale «M» (mai ✦)',
        rowDa.found === true && identityOk(rowDa) && !rowDa.text.includes('✦'), JSON.stringify(rowDa).slice(0, 200))
      check('oauth: R4 la riga grigia dice «Server MCP · registro MCP · <nome tecnico>» (mai «Diretta: il permesso resta sul tuo Mac»)',
        rowDa.gray === `Server MCP · registro MCP · ${MATTERMOST_NAME}` && !rowDa.text.includes('Diretta'), JSON.stringify(rowDa).slice(0, 200))
      await scrollIntoView(r.pageEval, `document.querySelector('${rowSel(idDa)}')`)
      await sleep(300)
      await r.shot('plugin-riga-da-completare-1440-chiaro.png')

    // ============ la scheda del server «da completare» (M6.2) in chiaro e scuro ============
      // il clic sulla riga apre la scheda (PL2); PP4: testata con logo, nome,
      // riga grigia e — perché non va — lo stato in parole
      await r.pageEval(`document.querySelector('${rowSel(idDa)}')?.click(); return 'riga'`)
      const headDa = await r.waitDom(`!!document.querySelector('${PLUGIN_CARD} [data-testid="plugin-card-head"] h1')`, 8000)
      const nomeDa = headDa ? await r.pageEval(`return document.querySelector('[data-testid="plugin-card-head"] h1')?.textContent.trim() ?? null`) : null
      const grayDa = await r.pageEval(`return document.querySelector('[data-testid="plugin-card-gray"]')?.textContent.trim() ?? null`)
      const stateDa = await r.pageEval(`return document.querySelector('[data-testid="plugin-card-state"]')?.textContent.trim() ?? null`)
      check('oauth: M6.2 la scheda si apre dalla riga: nome umano, riga grigia «Server MCP · registro MCP · <nome tecnico>», stato «da completare»',
        nomeDa === 'Mattermost' && grayDa === `Server MCP · registro MCP · ${MATTERMOST_NAME}` && stateDa === 'da completare', JSON.stringify({ nome: nomeDa, gray: grayDa, state: stateDa }))
      // M6.2, la parte del MODULO: nel foglio il server «da completare» si
      // completava (server-sheet-setup con il campo dell'indirizzo). Riportata
      // al dettaglio di oggi — la scheda del plugin — con il selettore di oggi,
      // questa parte è ROSSA: la scheda non monta il modulo (C0, 16cd3811e, ha
      // cancellato ServerSheet: «il modulo di configurazione — che è VIVO: lo
      // usa la card MCP in chat»; il modulo si prova sulla card: M3, M4.2). Dalla
      // riga «da completare · Completa» si apre «Account e bot», senza il campo
      // dell'indirizzo. Dove si completa un server DALLA PAGINA non lo dice
      // nessuna decisione scritta: tappa 2d (4/12), FERMATA — il controllo
      // resta rosso finché il revisore non decide (difetto da correggere, o
      // controllo da togliere con una decisione)
      check('oauth: M6.2 dalla scheda del server «da completare» si può completare: il modulo col campo dell\'indirizzo',
        await r.waitDom(`!!document.querySelector('${PLUGIN_CARD} [data-testid="setup-field-mattermost_host"]')`, 5000))
      const schedaNoBadge = await cardText(r)
      check('oauth: M6.2 nella scheda niente badge REGISTRY, pallino né «salva cifrato»',
        !/REGISTRY/.test(schedaNoBadge) && !schedaNoBadge.includes('salva cifrato') && !schedaNoBadge.includes('Server del registro pubblico. Chiavi'), schedaNoBadge.slice(0, 120))
      await cardToTop(r)
      await sleep(400)
      await r.shot('scheda-da-completare-1440-chiaro.png')
      await setDark(r.pageEval, true)
      // il tema scuro deve ASSESTARSI (pagina e scheda): 250 ms possono
      // bastare a metà transizione — cattura con la scheda ancora chiara
      await sleep(900)
      await cardToTop(r)
      await r.shot('scheda-da-completare-1440-scuro.png')
      await setDark(r.pageEval, false)
      await closePluginCard(r)
      await closePluginPage(r, bot.name)
      // tornando alla chat il transcript si ricarica: la card già «installata»
      // torna modulo finché il collegamento non riesce (M4.4) — si aspetta il
      // campo, non un tempo
      check('oauth: M4.4 tornando dalla pagina Plugin alla chat, la card è ancora il modulo (il campo dell\'indirizzo c\'è)',
        await r.waitDom(`!!document.querySelector('[data-testid="mcp-card-setup"] [data-testid="setup-field-mattermost_host"]')`, 20_000))
    }

    // ============ l'indirizzo e il collegamento (M3/M4.3) ============
    await setInput(r.pageEval, '[data-testid="setup-field-mattermost_host"]', `127.0.0.1:${mcpPort}`)
    await sleep(300)
    check(`${mode}: M3 il bottone si ATTIVA con l'indirizzo pieno`,
      await r.waitDom(`!![...document.querySelectorAll('[data-testid="setup-connect"]')].find((b) => !b.disabled)`, 8000))

    if (mode === 'token') {
      // M3.2: il token sotto «Avanzate» — l'utente scrive SOLO il valore.
      // R3: il campo ha l'ETICHETTA vista sopra e, appena il token c'è, il
      // pulsante diventa «Collega» (la via OAuth si attenua); svuotandolo si
      // torna ad «Accedi con Mattermost»
      await clickText(r.pageEval, 'Avanzate', '[data-testid="mcp-card-setup"] button')
      await sleep(400)
      check('token: R3 sopra il campo c\'è l\'etichetta VISTA «Token di accesso (facoltativo)»',
        await r.waitDom(`!![...document.querySelectorAll('[data-testid="setup-token-label"]')].find((l) => l.offsetParent !== null && l.textContent.trim() === 'Token di accesso (facoltativo)')`, 6000))
      await setInput(r.pageEval, '[data-testid="setup-token-authorization"]', STATIC_TOKEN)
      await sleep(300)
      const withToken = await r.pageEval(`return (() => {
        const btn = [...document.querySelectorAll('[data-testid="setup-connect"]')].find((b) => b.offsetParent !== null)
        return { label: btn ? btn.textContent.trim() : null }
      })()`)
      check('token: R3 col token scritto il pulsante diventa «Collega»', withToken.label === 'Collega', JSON.stringify(withToken))
      // la riga «Con il tuo account» si attenua: la transizione è breve, si
      // aspetta che l'opacity si ASSETI sotto 1
      const rowOpacityExpr = `(() => {
        const nameSpan = [...document.querySelectorAll('[data-testid="mcp-card-setup"] span')].find((x) => x.textContent.trim() === 'Con il tuo account')
        const row = nameSpan ? nameSpan.closest('div') : null // il div della SettingsRow (muted)
        return row ? getComputedStyle(row).opacity : null
      })()`
      let dimmed = null
      for (let i = 0; i < 20; i++) {
        dimmed = await r.pageEval(`return ${rowOpacityExpr}`)
        if (dimmed !== null && Number(dimmed) < 1) break
        await sleep(150)
      }
      check('token: R3 la via «Con il tuo account» si attenua (opacity < 1)', dimmed !== null && Number(dimmed) < 1, String(dimmed))
      // svuotando il campo si torna ad «Accedi con Mattermost»
      await setInput(r.pageEval, '[data-testid="setup-token-authorization"]', '')
      await sleep(300)
      const noToken = await r.pageEval(`return [...document.querySelectorAll('[data-testid="setup-connect"]')].find((b) => b.offsetParent !== null)?.textContent.trim() ?? null`)
      check('token: R3 svuotando il campo si torna ad «Accedi con Mattermost»', noToken === 'Accedi con Mattermost', String(noToken))
      await setInput(r.pageEval, '[data-testid="setup-token-authorization"]', STATIC_TOKEN)
      await sleep(200)
      for (const [w, dark] of [[1440, false], [1440, true], [900, false], [900, true]]) {
        await r.setWindowWidth(w)
        await closeBotPanel(r)
        await setDark(r.pageEval, dark)
        await closeBotPanel(r)
        await scrollIntoView(r.pageEval, CARD)
        // la bolla del messaggio finiva sotto l'intestazione fissa (a 900 la
        // tocca): si scorre ancora un po', così esce dall'inquadratura e la
        // cattura mostra la card pulita
        await r.pageEval(`
          const card = ${CARD}
          const sc = card?.closest('.overflow-y-auto, .scroll-thin')
          if (sc) sc.scrollTop += 90
          return 'scroll+90'
        `)
        await sleep(300)
        await r.shot(`card-modulo-token-${w}-${dark ? 'scuro' : 'chiaro'}.png`)
      }
      await setDark(r.pageEval, false)
      await r.setWindowWidth(1440)
    }
    const auths0 = mcpState.authorizations.length
    // il pulsante principale: «Accedi con Mattermost» in OAuth, «Collega» col token (R3)
    await (mode === 'token'
      ? clickText(r.pageEval, 'Collega', '[data-testid="setup-connect"]', true)
      : clickText(r.pageEval, 'Accedi con Mattermost', 'button', true))
    // «Provo a collegarmi…» poi l'esito
    check(`${mode}: M3.3 l'esito di mezzo «Provo a collegarmi…»`,
      await r.waitDom(`!!document.querySelector('[data-testid="setup-connecting"]')`, 6000))
    check(`${mode}: M4.3 la card si chiude in «✓ Mattermost collegato · 2 strumenti»`,
      await r.waitDom(`!!(${CLOSED_CARD})`, 40_000))
    const doneText = await r.pageEval(`return (${CLOSED_CARD})?.textContent ?? ''`)
    check(`${mode}: M4.3 la riga dice 2 strumenti`, doneText.includes('2 strumenti'), doneText)
    if (mode === 'oauth') {
      for (const [w, dark] of [[1440, false], [1440, true], [900, false], [900, true]]) {
        await r.setWindowWidth(w)
        await closeBotPanel(r)
        await setDark(r.pageEval, dark)
        await closeBotPanel(r)
        await scrollIntoView(r.pageEval, CLOSED_CARD)
        await sleep(300)
        await r.shot(`card-collegato-${w}-${dark ? 'scuro' : 'chiaro'}.png`)
      }
      await setDark(r.pageEval, false)
      await r.setWindowWidth(1440)
      // l'OAuth è GIRATO davvero: PRM → AS → DCR → authorize → token (PKCE)
      check('oauth: OAuth con DCR: il client finto si è registrato e il token è stato emesso',
        asState.registrations >= 1 && asState.tokens.size >= 1, `DCR: ${asState.registrations}, token: ${asState.tokens.size}`)
    } else {
      // la seconda corsa: l'header che arriva al server finto è ESATTAMENTE «Bearer <token>»
      await sleep(800)
      const seen = mcpState.authorizations.slice(auths0)
      check('token: l\'header arrivato al server finto è ESATTAMENTE «Bearer ' + STATIC_TOKEN + '»',
        seen.some((a) => a === `Bearer ${STATIC_TOKEN}`), JSON.stringify(seen.slice(0, 4)))
    }

    // ============ il bot riceve CONNECTOR_CONNECTED (M5.2) ============
    const gotNotify = await (async () => {
      for (let i = 0; i < 40; i++) {
        const entries = await r.rpc(`getEntries(${JSON.stringify(bot.id)})`)
        const hit = entries.find((e) => e.meta?.initiator === 'CONNECTOR_CONNECTED')
        if (hit) return hit
        await sleep(500)
      }
      return null
    })()
    check(`${mode}: M5.2 il bot riceve CONNECTOR_CONNECTED con i nomi mcp__mattermost__*`,
      Boolean(gotNotify) && /mcp__mattermost__\*/.test(String(gotNotify?.content ?? '')),
      String(gotNotify?.content ?? '').slice(0, 120))

    // ============ la pagina Plugin: il server COLLEGATO (M6) ============
    // PP4 (fase plugin-pulita): «quando tutto va: nessuna parola di stato
    // (niente «attivo» verde); l'interruttore resta» — la riga non dice più
    // «Connessa». Lo stato giusto si legge due volte: in «I tuoi» (nessuna
    // parola, interruttore acceso) e nella tabella «Collegati», dove la colonna
    // «Stato» c'è (PL3: «stato (attivo / non parte / accesso scaduto…)»)
    const idCon = ((await r.rpc('mcpList()')) ?? []).find((s) => s.name === 'Mattermost')?.id ?? null
    const openedCon = idCon !== null && await openPluginPage(r) && await r.waitDom(`!!document.querySelector('${rowSel(idCon)}')`, 10_000)
    const rowCon = openedCon ? await readServerRow(r, idCon) : { found: false }
    check(`${mode}: M6.1 in «I tuoi» la riga del server è senza parole di stato e con l'interruttore ACCESO (PP4: quando tutto va, nessuna parola — è la «Connessa» di prima)`,
      rowCon.found === true && rowCon.state === null && rowCon.action === null && rowCon.toggle === 'true', JSON.stringify(rowCon).slice(0, 200))
    if (mode === 'oauth') {
      await sleep(400)
      // R4 anche sulla riga CONNESSA: logo o iniziale «M» e la riga grigia
      // «Server MCP · …» (mai «Diretta»)
      check('oauth: R4 la riga del server COLLEGATO ha il logo o l\'iniziale «M» e la riga grigia «Server MCP · registro MCP · <nome tecnico>» (mai «Diretta»)',
        rowCon.found === true && identityOk(rowCon) && rowCon.gray === `Server MCP · registro MCP · ${MATTERMOST_NAME}` && !rowCon.text.includes('Diretta'), JSON.stringify(rowCon).slice(0, 200))
      await scrollIntoView(r.pageEval, `document.querySelector('${rowSel(idCon)}')`)
      await sleep(300)
      await r.shot('plugin-riga-collegata-1440-chiaro.png')
      // la scheda del server collegato (PL2), «Account e bot»: «quali bot lo
      // usano, con un interruttore per bot (enabledFor)»; PP4: «prima riga
      // «Tutti i bot» con l'interruttore, poi un bot per riga»
      await r.pageEval(`document.querySelector('${rowSel(idCon)}')?.click(); return 'riga'`)
      const schedaAperta = await r.waitDom(`!!document.querySelector('${PLUGIN_CARD}')`, 8000) && await pluginCardTab(r, 'Account e bot') &&
        await r.waitDom(`!!document.querySelector('${PLUGIN_CARD} [data-testid="plugin-card-bots"] button[role="switch"][aria-label="Tutti i bot"]')`, 8000)
      const accountText = await r.pageEval(`return document.querySelector('${PLUGIN_CARD} [data-testid="plugin-accounts"]')?.textContent ?? ''`)
      check('oauth: M6.2 la scheda del server collegato, «Account e bot»: il gruppo «Bot che lo usano» con «Tutti i bot»',
        schedaAperta === true && accountText.includes('Bot che lo usano') && accountText.includes('Tutti i bot'), JSON.stringify({ schedaAperta, account: accountText.slice(0, 160) }))
      // R5: nella scheda collegata NON c'è «Nessuna configurazione in attesa.»
      // (lo diceva quando era già collegato) — e, com'è la lista, lo stato in
      // parole solo quando non va (PP4)
      const schedaText0 = await cardText(r)
      const statoInParole = await r.pageEval(`return !!document.querySelector('${PLUGIN_CARD} [data-testid="plugin-card-state"], ${PLUGIN_CARD} [data-testid="plugin-card-why"]')`)
      check('oauth: R5 la scheda collegata NON dice «Nessuna configurazione in attesa.» (né altre parole di stato: PP4)',
        !schedaText0.includes('Nessuna configurazione in attesa') && statoInParole === false, schedaText0.slice(0, 80))
      // Ciò che stava in «Avanzate» oggi sono i fatti della Panoramica (PL2:
      // «SOLO i fatti» — la strada «col comando o l'indirizzo», «i segreti
      // stanno cifrati sul tuo Mac»): l'indirizzo RISOLTO, senza graffe; il
      // nome tecnico sta nella riga grigia della testata (controllato sopra)
      await pluginCardTab(r, 'Panoramica')
      const overview = await r.pageEval(`return document.querySelector('${PLUGIN_CARD} [data-testid="plugin-overview"]')?.textContent ?? ''`)
      check('oauth: M6.2 la Panoramica mostra l\'indirizzo RISOLTO senza graffe e «i segreti stanno cifrati sul tuo Mac»',
        overview.includes(`127.0.0.1:${mcpPort}/plugins/mattermost-ai/mcp-server/mcp`) && !overview.includes('{mattermost_host}') &&
        overview.includes('i segreti stanno cifrati sul tuo Mac'), overview.slice(0, 200))
      // «Rimuovi» con conferma (il bottone rosso non disinstalla subito): il
      // menu ⋯ della testata (PP4: «Rimuovi/Scollega con conferma») e, in
      // fondo ad «Account e bot», lo stesso testo rosso (PP2, punto 4)
      const confirmShown = await r.pageEval(`
        const voci = () => [...document.querySelectorAll('[data-testid="plugin-card-menu"] [role="menuitem"]')]
        document.querySelector('[data-testid="plugin-card-menu-trigger"]')?.click()
        await new Promise((res) => setTimeout(res, 250))
        const btn = voci().find((b) => b.textContent.trim() === 'Rimuovi')
        if (!btn) return 'no bottone'
        btn.click(); await new Promise((res) => setTimeout(res, 300))
        const conferma = document.querySelector('[data-testid="plugin-card-remove-confirm"]')?.textContent.trim() === 'Rimuovi davvero'
        const inFondo = document.querySelector('[data-testid="plugin-card-remove-bottom"]')?.textContent.trim() === 'Rimuovi davvero'
        return conferma ? (inFondo ? 'conferma+in fondo' : 'conferma') : 'subito'
      `)
      check('oauth: M6.2 «Rimuovi» chiede conferma («Rimuovi davvero»: nel menu ⋯ e in fondo alla scheda)', confirmShown === 'conferma+in fondo', confirmShown)
      // si annulla (il server resta) e la scheda torna com'era all'apertura
      await r.pageEval(`document.querySelector('[data-testid="plugin-card-remove-cancel"]')?.click(); return 'annullato'`)
      await sleep(300)
      // la matrice della scheda: «Account e bot», chiaro e scuro, 1440 e 900,
      // con la MISURA R2 dell'interruttore (stessa riga del nome) a OGNI
      // larghezza chiara
      await pluginCardTab(r, 'Account e bot')
      for (const [w, dark] of [[1440, false], [1440, true], [900, false], [900, true]]) {
        await r.setWindowWidth(w)
        await setDark(r.pageEval, dark)
        await cardToTop(r)
        await sleep(350)
        await r.shot(`scheda-collegata-${w}-${dark ? 'scuro' : 'chiaro'}.png`)
        if (!dark) await toggleSameRowCheck(r, w)
      }
      await setDark(r.pageEval, false)
      await r.setWindowWidth(1440)
      await closePluginCard(r)
    }
    // la tabella «Collegati» (PL3): la colonna «Stato» del server
    let statoCell = null
    if (openedCon) {
      await r.pageEval(`[...document.querySelectorAll('[data-testid="plugin-segments"] [role="tab"]')].find((x) => x.textContent.trim().startsWith('Collegati'))?.click(); return 'segmento'`)
      if (await r.waitDom(`!!document.querySelector('[data-testid="plugin-connected-row-server:${idCon}"]')`, 8000)) statoCell = await connectedCell(r, idCon, 'Stato')
    }
    check(`${mode}: M6.1 la tabella «Collegati» dice «attivo» nella colonna Stato del server`, statoCell === 'attivo', String(statoCell))
    await closePluginPage(r, bot.name)
    return { r, main, bot }
  } catch (e) {
    failures++
    console.error(`\n[sonda] ERRORE (corsa ${mode}):`, e.message ?? e)
    try { console.error('--- daemon.log ---\n' + readFileSync(join(dataDir, 'data', 'daemon.log'), 'utf8').slice(-2500)) } catch { /* niente log */ }
    console.error(main.getLog().slice(-1200))
    return { r: null, main, error: e }
  }
}

const ONLY = process.env.PROBE_ONLY ?? 'all'
try {
  // ============================ la corsa OAuth ============================
  const TMP1 = mkdtempSync(TMP_BASE + 'sandbot-fase-mcp-setup-')
  const DATA1 = join(TMP1, 'data')
  mkdirSync(DATA1, { recursive: true })
  const c1 = await corsa('oauth', DATA1, 9351)
  c1.main?.stop()
  await sleep(800)
  await stopDaemon(DATA1)

  // ============================ la corsa TOKEN ============================
  if (ONLY === 'all' || ONLY === 'token') {
  const TMP2 = mkdtempSync(TMP_BASE + 'sandbot-fase-mcp-setup-')
  const DATA2 = join(TMP2, 'data')
  mkdirSync(DATA2, { recursive: true })
  const c2 = await corsa('token', DATA2, 9352)
  c2.main?.stop()
  await sleep(800)
  await stopDaemon(DATA2)
  }

  // ==================== la corsa NOTION (ritocchi R1) ====================
  // il Notion del CATALOGO (seedato prima del boot, URL sul server finto SENZA
  // auth) + la voce com.notion/mcp del REGISTRO finto installata dal bot:
  // stessi strumenti, prefissi DIVERSI (notion / notion-2) e callTool che
  // instrada ciascuno sul SUO server (i due endpoint rispondono ok:<endpoint>)
  if (ONLY === 'all' || ONLY === 'notion') {
  const TMPN = mkdtempSync(TMP_BASE + 'sandbot-fase-mcp-setup-')
  const DATAN = join(TMPN, 'data') // la cartella dati del daemon (come la fixture)
  mkdirSync(DATAN, { recursive: true })
  {
    const { DatabaseSync } = await import('node:sqlite')
    const db = new DatabaseSync(join(DATAN, 'sandbot.db'))
    db.exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)')
    db.prepare('INSERT OR REPLACE INTO settings(key, value) VALUES (?, ?)').run('mcp.servers', JSON.stringify([{
      id: 'notion', name: 'Notion', transport: 'http', url: notionCatalogoUrl, enabled: true,
      auth: { kind: 'headers' }, catalogId: 'notion', enabledFor: ['*']
    }]))
    db.close()
  }
  const nApp = launchApp(TMPN, 9354)
  try {
    const n = await run(9354)
    if (!(await n.waitDom(`typeof window.sandbot !== 'undefined' && !!window.sandbot.saveProvider`, 40_000))) {
      throw new Error('window.sandbot non disponibile (notion)')
    }
    const bot = await setupBot(n)
    // il server del catalogo, così come lo registra il catalogo: i suoi
    // strumenti sono mcp__notion__*
    const cat = await n.rpc('mcpTest("notion")')
    check('R1 il Notion del catalogo collega al finto: strumenti mcp__notion__*',
      cat?.ok === true && (cat.tools ?? []).some((t) => t === 'mcp__notion__notion_search'), JSON.stringify(cat?.tools ?? cat).slice(0, 120))
    // la lettura del registro-notion-2 passa da una grant readOnly (il server
    // del registro non ha l'auto-consenso del catalogo)
    await n.rpc('grantServerReads("notion-2")')
    // il bot propone la voce del registro: stessa etichetta «Notion». T2 (fase
    // token, 8/11, 6a3869d45): due chiamate — la prima attiva il gruppo
    // `connectors`, la seconda gira (come in corsa())
    pushTool('add_mcp_server', { id: 'registry:com.notion/mcp', reason: 'per leggere le pagine Notion' })
    pushTool('add_mcp_server', { id: 'registry:com.notion/mcp', reason: 'per leggere le pagine Notion' })
    pushText('Ti ho preparato Notion.')
    await uiSend(n.pageEval, 'Collega notion dal registro')
    check('R1 la card «Aggiungi server MCP: Notion» (dal registro) compare in chat',
      await n.waitDom(`${CARD}.textContent.includes('Aggiungi server MCP: Notion')`, 30_000))
    await clickText(n.pageEval, 'Aggiungi', 'button', true)
    // niente variabili: il server parte SUBITO e la card si chiude collegata
    // (K2, 06998fec8: la card chiusa è `mcp-server-card`)
    check('R1 la voce del registro si installa e collega (card collegata)',
      await n.waitDom(`!!(${CLOSED_CARD})`, 30_000))
    // il bot riceve CONNECTOR_CONNECTED col prefisso notion-2
    const notify = await (async () => {
      for (let i = 0; i < 40; i++) {
        const entries = await n.rpc(`getEntries(${JSON.stringify(bot.id)})`)
        const hit = entries.find((e) => e.meta?.initiator === 'CONNECTOR_CONNECTED')
        if (hit) return hit
        await sleep(500)
      }
      return null
    })()
    check('R1 il bot riceve CONNECTOR_CONNECTED con i nomi mcp__notion-2__* (il titolo è lo stesso «Notion»)',
      Boolean(notify) && /mcp__notion-2__\*/.test(String(notify?.content ?? '')), String(notify?.content ?? '').slice(0, 120))
    // i DUE prefissi, dal vivo: entrambi i server collegati al finto
    const servers = await n.rpc('mcpList()')
    const reg = (servers ?? []).find((s) => s.source?.name === 'com.notion/mcp')
    const catCfg = (servers ?? []).find((s) => s.catalogId === 'notion')
    check('R1 il toolSlug del registro è notion-2 (quello del catalogo resta notion: il nome non gli cambia mai)',
      reg?.toolSlug === 'notion-2' && catCfg?.toolSlug === undefined, JSON.stringify({ reg: reg?.toolSlug, cat: catCfg?.toolSlug }))
    const regTest = reg ? await n.rpc(`mcpTest(${JSON.stringify(reg.id)})`) : null
    check('R1 i due prefissi sono DIVERSI: mcp__notion__* (catalogo) e mcp__notion-2__* (registro)',
      Boolean(regTest?.tools?.some((t) => t === 'mcp__notion-2__notion_search')) && (cat?.tools ?? []).some((t) => t === 'mcp__notion__notion_search'),
        JSON.stringify(regTest?.tools ?? regTest).slice(0, 120))
    // il routing: il modello CHIAMA un tool per prefisso e ogni server risponde
    // col PROPRIO endpoint (ok:/notion-catalogo/mcp vs ok:/notion-registro/mcp)
    pushTool('mcp__notion__notion_search', { query: 'x' })
    pushTool('mcp__notion-2__notion_search', { query: 'x' })
    pushText('fatto')
    const reqs0 = chatRequests.length
    await uiSend(n.pageEval, 'cerca su notion')
    for (let i = 0; i < 40 && chatRequests.length < reqs0 + 3; i++) await sleep(500)
    const toolResults = chatRequests.slice(reqs0).flatMap((rq) => (rq.messages ?? []).filter((m) => m.role === 'tool'))
    check('R1 callTool instrada ciascuno sul SUO server: mcp__notion__→/notion-catalogo/mcp e mcp__notion-2__→/notion-registro/mcp',
      toolResults.some((m) => String(m.content).includes('ok:/notion-catalogo/mcp')) &&
      toolResults.some((m) => String(m.content).includes('ok:/notion-registro/mcp')),
      JSON.stringify(toolResults.map((m) => String(m.content).slice(0, 40))).slice(0, 200))
    // entrambi i prefissi OFFERTI al provider, senza doppioni
    const last = chatRequests.at(-1)
    const offered = (last?.tools ?? []).map((t) => t.function?.name ?? t.name)
    check('R1 al provider arrivano ENTRAMBI i prefissi (nessun nome duplicato)',
      offered.filter((x) => x === 'mcp__notion__notion_search').length === 1 &&
      offered.filter((x) => x === 'mcp__notion-2__notion_search').length === 1,
      JSON.stringify(offered.filter((x) => String(x).includes('notion'))))
  } catch (e) {
    failures++
    console.error('\n[sonda] ERRORE (notion):', e.message ?? e)
    try { console.error('--- daemon.log ---\n' + readFileSync(join(DATAN, 'daemon.log'), 'utf8').slice(-2500)) } catch { /* niente log */ }
  } finally {
    nApp?.stop()
    await sleep(800)
    await stopDaemon(DATAN)
  }
  }

  // ============================ la fixture M7 ============================
  // il server COME LO SALAVANO le versioni di prima: URL con {mattermost_host}
  // letterale e needsAuth key (la prova dell'utente del 2026-11-04)
  const TMP3 = mkdtempSync(TMP_BASE + 'sandbot-fase-mcp-setup-')
  const FIXTURE = join(TMP3, 'fixture')
  mkdirSync(join(FIXTURE, 'data'), { recursive: true })
  const oldServer = {
    id: 'registry-io-github-mattermost-mattermost-plugin-a-7134f7f8',
    name: 'io.github.mattermost/mattermost-plugin-agents',
    transport: 'http',
    url: mcpTemplateUrl,
    enabled: true,
    auth: { kind: 'headers' },
    enabledFor: ['*'],
    source: { kind: 'registry', name: MATTERMOST_NAME, version: '2.12.0' },
    trustLabel: 'GitHub account (mattermost)',
    trustKind: 'github-account',
    needsAuth: { kind: 'key', keys: ['Authorization'] }
  }
  {
    const { DatabaseSync } = await import('node:sqlite')
    const db = new DatabaseSync(join(FIXTURE, 'data', 'sandbot.db'))
    db.exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)')
    db.prepare('INSERT OR REPLACE INTO settings(key, value) VALUES (?, ?)').run('mcp.servers', JSON.stringify([oldServer]))
    db.close()
  }
  if (ONLY !== 'all' && ONLY !== 'fixture') {
    log('fixture saltata (PROBE_ONLY=' + ONLY + ')')
  } else {
  const fxApp = launchApp(FIXTURE, 9353)
  try {
    const f = await run(9353)
    if (!(await f.waitDom(`typeof window.sandbot !== 'undefined' && !!window.sandbot.saveProvider`, 40_000))) {
      throw new Error('window.sandbot non disponibile (fixture)')
    }
    const bot = await setupBot(f)
    check('M7: la migrazione ha trasformato l\'URL col buco in urlTemplate + needsAuth setup',
      await (async () => {
        for (let i = 0; i < 20; i++) {
          const servers = await f.rpc('connectorsInstalled()')
          const s = (servers?.servers ?? []).find((x) => x.id === oldServer.id)
          if (s?.urlTemplate && !s.url) return s.needsAuth?.kind === 'setup'
          await sleep(500)
        }
        return false
      })())
    // la riga della fixture nella pagina Plugin (PL7: la finestra App non c'è
    // più; PL1 «I tuoi»; PP4: la parola con la sua azione quando non va — e
    // quando tutto va nessuna parola, con l'interruttore): «da completare ·
    // Completa», mai una riga collegata
    const openedFx = (await openPluginPage(f)) && await f.waitDom(`!!document.querySelector('${rowSel(oldServer.id)}')`, 10_000)
    const rowFx = openedFx ? await readServerRow(f, oldServer.id) : { found: false }
    check('M7/M6.1 la riga della fixture in «I tuoi» dice «da completare · Completa», non è una riga collegata (PP4)',
      rowFx.found === true && rowFx.state === 'da completare · Completa' && rowFx.action === 'Completa' && rowFx.toggle === null, JSON.stringify(rowFx).slice(0, 200))
    // la fixture DOPO la migrazione, aperta e mostrata (M7): la sua scheda
    // (PL2), com'era prima della connessione — il nome tecnico e lo stato
    // «da completare» — in chiaro e scuro
    await f.pageEval(`document.querySelector('${rowSel(oldServer.id)}')?.click(); return 'riga'`)
    const apertaFx = await f.waitDom(`!!document.querySelector('${PLUGIN_CARD} [data-testid="plugin-card-head"] h1')`, 8000)
    const nomeFx = apertaFx ? await f.pageEval(`return document.querySelector('[data-testid="plugin-card-head"] h1')?.textContent.trim() ?? null`) : null
    const statoFx = await f.pageEval(`return document.querySelector('[data-testid="plugin-card-state"]')?.textContent.trim() ?? null`)
    check('M7 la scheda della fixture si apre dalla riga, com\'era prima della connessione: il nome tecnico e lo stato «da completare»',
      nomeFx === oldServer.name && statoFx === 'da completare', JSON.stringify({ nome: nomeFx, stato: statoFx }))
    await cardToTop(f)
    await sleep(400)
    await f.shot('m7-fixture-scheda-1440-chiaro.png')
    await setDark(f.pageEval, true)
    // il tema scuro deve ASSESTARSI: 250 ms possono bastare a metà transizione
    await sleep(900)
    await cardToTop(f)
    await f.shot('m7-fixture-scheda-1440-scuro.png')
    await setDark(f.pageEval, false)
    await closePluginCard(f)
    // ---- FERMATI QUI (tappa 2d, 4/12). I controlli qui sotto guardavano il FOGLIO
    // del server col suo modulo e sono RIPORTATI al dettaglio di oggi — la scheda
    // del plugin — con i selettori di oggi: per questo sono ROSSI. La scheda non
    // monta il modulo: dalla riga «da completare · Completa» si apre «Account e
    // bot», senza il campo dell'indirizzo; il foglio non c'è più (PL7, 0e34fab1f;
    // C0, 16cd3811e: «il modulo di configurazione — che è VIVO: lo usa la card MCP
    // in chat») e il modulo vive solo nella card in chat. Dove si completa un
    // server DALLA PAGINA non lo dice nessuna decisione scritta: è il revisore a
    // decidere (difetto da correggere, oppure controlli da togliere con una
    // decisione). Fino ad allora restano qui, com'erano nel significato. ----
    // il dettaglio della fixture: le variabili si rileggono dalla voce del registro (descrizione VERA)
    await f.pageEval(`document.querySelector('${rowSel(oldServer.id)}')?.click(); return 'riga'`)
    check('M7/M3 la scheda della fixture rilegge le variabili dal registro (descrizione e placeholder veri)',
      await f.waitDom(`!!document.querySelector('${PLUGIN_CARD} [data-testid="setup-field-mattermost_host"][placeholder="chat.example.com"]')`, 15_000) &&
      (await f.pageEval(`return document.querySelector('${PLUGIN_CARD}').textContent`)).includes('Hostname of your own Mattermost server'))
    // ============ R1 alla prova VIVA: la migrazione congela lo slug di oggi
    // (44 caratteri, NON tagliato) e la rinomina M7.3 (nome tecnico → titolo
    // «Mattermost») NON cambia i nomi degli strumenti ============
    // il gesto dell'utente sul modulo, se la scheda lo mostra: l'indirizzo e il
    // token (il server della fixture aveva scelto il token: auth headers — il
    // modulo lo chiede subito, l'utente scrive SOLO il valore), poi «Collega».
    // L'header si cerca fra quelli arrivati DOPO: nella corsa intera anche la
    // corsa token ne manda uno uguale al finto
    const authsFx = mcpState.authorizations.length
    const moduloFx = await f.pageEval(`return !!document.querySelector('${PLUGIN_CARD} [data-testid="setup-connect"]')`)
    if (moduloFx) {
      await setInput(f.pageEval, `${PLUGIN_CARD} [data-testid="setup-field-mattermost_host"]`, `127.0.0.1:${mcpPort}`)
      await sleep(300)
      await setInput(f.pageEval, `${PLUGIN_CARD} [data-testid="setup-token-authorization"]`, STATIC_TOKEN)
      await sleep(300)
      await clickText(f.pageEval, 'Collega', `${PLUGIN_CARD} [data-testid="setup-connect"]`, true)
    }
    // lo stato «Connessa» di prima, nella scheda di oggi: nessuna parola di stato (PP4: lo stato in parole solo quando non va)
    check('R1/M7 la fixture si collega dalla scheda (nessuna parola di stato, header «Bearer <token>» al finto)',
      moduloFx === true && await f.waitDom(`!!document.querySelector('${PLUGIN_CARD}') && !document.querySelector('${PLUGIN_CARD} [data-testid="plugin-card-state"]')`, 40_000) &&
      mcpState.authorizations.slice(authsFx).some((a) => a === `Bearer ${STATIC_TOKEN}`),
      JSON.stringify({ modulo: moduloFx, header: mcpState.authorizations.slice(authsFx) }).slice(0, 200))
    const afterFix = await (async () => {
      for (let i = 0; i < 20; i++) {
        const servers = await f.rpc('mcpList()')
        const s = (servers ?? []).find((x) => x.id === oldServer.id)
        if (s?.name === 'Mattermost') return s
        await sleep(500)
      }
      return null
    })()
    check('R1/M7.3 il NOME diventa il titolo «Mattermost» alla prima connessione riuscita',
      afterFix?.name === 'Mattermost', JSON.stringify(afterFix?.name))
    const fixTest = afterFix ? await f.rpc(`mcpTest(${JSON.stringify(afterFix.id)})`) : null
    check('R1 ma i nomi degli STRUMENTI non cambiano: lo slug di OGGI resta congelato (mcp__io-github-mattermost-mattermost-plugin-agents__*, non tagliato a 24)',
      Boolean(fixTest?.tools?.some((t) => t === 'mcp__io-github-mattermost-mattermost-plugin-agents__mattermost_search')) &&
      !(fixTest?.tools ?? []).some((t) => t.startsWith('mcp__mattermost__')),
        JSON.stringify(fixTest?.tools ?? fixTest).slice(0, 160))
    await closePluginCard(f)
    await closePluginPage(f, bot.name)
  } catch (e) {
    failures++
    console.error('\n[sonda] ERRORE (fixture):', e.message ?? e)
    try { console.error('--- daemon.log ---\n' + readFileSync(join(FIXTURE, 'data', 'daemon.log'), 'utf8').slice(-2500)) } catch { /* niente log */ }
  } finally {
    fxApp?.stop()
    await sleep(800)
    await stopDaemon(FIXTURE)
  }
  }
  // ================= la cattura di IMPOSTAZIONI › GENERALI (R2) =================
  // R2 tocca solo il foglio della finestra App, non le Impostazioni: questa
  // cattura PRIMA/DOPO (PROBE_TAG) lo PROVA — il confronto è fra la build di
  // base e quella dei ritocchi.
  if (ONLY === 'impostazioni') {
  const TMPI = mkdtempSync(TMP_BASE + 'sandbot-fase-mcp-setup-')
  const DATAI = join(TMPI, 'data')
  mkdirSync(DATAI, { recursive: true })
  const TAG = process.env.PROBE_TAG ?? 'dopo'
  const iApp = launchApp(DATAI, 9355)
  try {
    const i = await run(9355)
    if (!(await i.waitDom(`typeof window.sandbot !== 'undefined' && !!window.sandbot.saveProvider`, 40_000))) {
      throw new Error('window.sandbot non disponibile (impostazioni)')
    }
    await setupBot(i)
    // apertura col «mouse» (menu della barra), poi la sezione Generali
    const viaMenu = await (async () => {
      await pointerClick(i.pageEval, `[...document.querySelectorAll('aside button[aria-haspopup="menu"]')].pop()`)
      if (!(await i.waitDom(`[...document.querySelectorAll('[role="menuitem"]')].some((m) => m.textContent.trim() === 'Impostazioni')`, 5000))) return false
      await clickText(i.pageEval, 'Impostazioni', '[role="menuitem"]', true)
      return i.waitDom(`!!document.querySelector('[role="dialog"] nav button')`, 6000)
    })()
    check('impostazioni: il dialogo si apre dal menu della barra', viaMenu === true)
    await sleep(1200)
    await clickText(i.pageEval, 'Generali', '[role="dialog"] nav button', true)
    await i.pageEval(`document.activeElement?.blur?.(); return 'blur'`)
    await sleep(600)
    await scrollIntoView(i.pageEval, `document.querySelector('[role="dialog"] h1, [role="dialog"] h2')`)
    await sleep(300)
    await i.shot(`ritocchi-impostazioni-generali-${TAG}-1440-chiaro.png`)
  } catch (e) {
    failures++
    console.error('\n[sonda] ERRORE (impostazioni):', e.message ?? e)
  } finally {
    iApp?.stop()
    await sleep(800)
    await stopDaemon(DATAI)
  }
  }
} catch (e) {
  failures++
  console.error('\n[sonda] ERRORE:', e.message ?? e)
} finally {
  // le cartelle temporanee delle corse si puliscono (l'app è già chiusa);
  // PRIMA si chiude ogni daemon ancora vivo: pid da daemon.lock per cartella,
  // poi il controllo K8 condiviso probe-daemons DALL'AMBIENTE dei processi
  // (il filtro pgrep -fl di prima non vedeva la cartella dati negli argv).
  // Le cartelle si cancellano SOLO DOPO che i daemon sono spariti.
  // K8: PRIMA dall'ambiente (l'helper è la fonte sicura: il lock può mancare
  // o avere un pid vecchio), poi il giro del lock per pulizia, poi la verifica
  await stopProbeDaemons('sandbot-fase-mcp-setup')
  for (const entry of readdirSync(TMP_BASE).filter((f) => f.startsWith('sandbot-fase-mcp-setup-'))) {
    await stopDaemon(join(TMP_BASE, entry, 'data')).catch(() => undefined)
  }
  const { found, closed, left } = await stopProbeDaemons('sandbot-fase-mcp-setup')
  if (left > 0) {
    failures++
    console.error('[sonda] daemon rimasti vivi dopo la chiusura (dall\'ambiente):\n' + findProbeDaemons('sandbot-fase-mcp-setup').map((d) => d.line).join('\n'))
  } else {
    console.log(`[sonda] nessun daemon vivo nelle cartelle della sonda (ps eww: ${found} trovati, ${closed} chiusi)`)
  }
  if (left === 0) {
    for (const entry of readdirSync(TMP_BASE).filter((f) => f.startsWith('sandbot-fase-mcp-setup-'))) {
      try { rmSync(TMP_BASE + entry, { recursive: true, force: true }) } catch { /* l'app può essere ancora viva */ }
    }
  }
  console.log(`\n${failures === 0 ? 'TUTTI I CONTROLLI OK' : 'CONTROLLI FALLITI'}: ${checks.filter((c) => c.ok).length}/${checks.length}`)
  console.log(`catture in ${SHOTS}`)
  try { registryServer.closeAllConnections?.(); registryServer.close() } catch { /* già chiusa */ }
  try { asServer.closeAllConnections?.(); asServer.close() } catch { /* già chiusa */ }
  try { mcpServer.closeAllConnections?.(); mcpServer.close() } catch { /* già chiusa */ }
  try { providerServer.closeAllConnections?.(); providerServer.close() } catch { /* già chiusa */ }
  process.exit(failures ? 1 : 0)
}
