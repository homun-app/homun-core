// fase cartelle-mac (CM6): comando_mac — i comandi veri sul Mac DENTRO la
// sandbox. SandboxManager (la libreria come libreria) e il lancio del processo
// sono INIETTATI: qui sono finti e registrano profilo, argv e ambiente; mai
// un comando vero sotto sandbox sulla casa (la prova vera è del revisore).
// ROSSI prima (la spec): il profilo contiene le zone segrete e le cartelle in
// scrittura di QUESTO bot e non di un altro; una pipeline di sola lettura
// passa senza approvazione dopo la concessione; `echo x > file` chiede;
// `mdfind` chiede; sandbox che non parte → nessuno spawn fuori.
import { describe, expect, it, beforeAll, afterAll, beforeEach, vi } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../../test-tmp'
import type { MacSpawner } from '../mac-command'
import { setDataDir } from '../../store/db'
import { addAgentFolder } from '../../store/agent-folders'

const TMP = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-mac-command-'))
// la base dei vincoli è un symlink (/var → /private/var): la casa finta è QUELLA REALE
const BASE = realpathSync.native(TMP)
const HOME = join(BASE, 'macHome')
const DATA = join(BASE, 'data')
const SCARTIRAPIDE = join(BASE, 'tmp-comandi')
const A = join(HOME, 'Projects', 'alpha') // di bot-a, in scrittura
const R = join(HOME, 'Documenti') // di bot-a, in lettura
const B = join(HOME, 'Projects', 'beta') // di bot-b, in scrittura
const IDRA = join(HOME, 'Projects', 'competitoor', 'idra') // il caso eBay: di nessuno
const IDRA_SPAZIO = join(HOME, 'Projects', 'competitoor', 'idra ebay') // con uno spazio nel nome
const ctx = { home: HOME, dataDir: DATA, realpath: (p: string): string => realpathSync.native(p) }

const mac = await import('../mac-command')
const { analyzeCommand } = await import('../shell-ast')
const { folderToProposeOf } = await import('../folder-ask')
const { macSandboxEngine, hostSandboxEngine, MacSandboxUnavailableError, argvRunsSandboxExec } = await import('../host-engines')

/** Come shell-quote della libreria (macos-sandbox-utils.js: quote): la parola tra apici singoli, un apice dentro diventa '"'"' */
const quoteOne = (s: string): string => `'${s.replace(/'/g, `'"'"'`)}'`

/** Il SandboxManager finto: registra initialize e wrapWithSandboxArgv; può rifiutare. La riga avvolta è quella VERA della libreria: env … /usr/bin/sandbox-exec -p <profilo> <shell> -c <comando> */
interface FakeManager {
  initialized: unknown[]
  wraps: Array<{ command: string; config: unknown; cwd: string | undefined; commandId: string | undefined }>
  failInitialize?: Error
  failWrap?: Error
  supported?: boolean
  wrapWithSandboxArgv?: (command: string, shell: unknown, config: unknown, signal: unknown, cwd: string | undefined, options: { commandId?: string } | undefined) => Promise<{ argv: string[]; env: NodeJS.ProcessEnv }>
}
const fakeManager = (): FakeManager => {
  const fake = { initialized: [], wraps: [], supported: true } as FakeManager & Record<string, unknown>
  fake.initialize = async (cfg: unknown) => { if (fake.failInitialize) throw fake.failInitialize; fake.initialized.push(cfg) }
  fake.isSupportedPlatform = () => fake.supported !== false
  fake.wrapWithSandboxArgv = async (command: string, _shell: unknown, config: unknown, _signal: unknown, cwd: string | undefined, options: { commandId?: string } | undefined) => {
    if (fake.failWrap) throw fake.failWrap
    fake.wraps.push({ command, config, cwd, commandId: options?.commandId })
    return { argv: ['/bin/bash', '-c', `env /usr/bin/sandbox-exec -p '(profilo)' /bin/bash -c ${quoteOne(command)}`], env: { PATH: '/usr/bin:/bin' } }
  }
  return fake
}
interface Spawned { argv: string[]; env: NodeJS.ProcessEnv; cwd?: string; timeoutMs: number }
const SPAWNED: Spawned[] = []
let answer: { stdout: string; stderr: string; exitCode: number; timedOut?: boolean } = { stdout: '', stderr: '', exitCode: 0 }
const fakeSpawn: MacSpawner = async (argv, opts) => {
  SPAWNED.push({ argv, ...opts })
  return answer
}
const isDir = (p: string): boolean => existsSync(p) && !p.includes('.')
const sandboxWith = (m: FakeManager) => macSandboxEngine({ manager: m as never, sandboxExecExists: () => true })
const deps = (m: FakeManager, extra: Record<string, unknown> = {}) => ({ ctx, sandbox: sandboxWith(m), spawn: fakeSpawn, tmpBase: SCARTIRAPIDE, isDir, ...extra })

beforeAll(() => {
  setDataDir(DATA)
  for (const d of [A, R, B, IDRA, IDRA_SPAZIO, join(HOME, '.ssh'), join(HOME, 'Library', 'Keychains'), SCARTIRAPIDE]) mkdirSync(d, { recursive: true })
  writeFileSync(join(A, 'vecchio.txt'), 'vecchio')
})
afterAll(() => rmSync(TMP, { recursive: true, force: true }))
beforeEach(() => {
  SPAWNED.length = 0
  answer = { stdout: '', stderr: '', exitCode: 0 }
})

describe('CM6: il profilo della sandbox — le zone segrete e le cartelle in scrittura di QUESTO bot', () => {
  it('denyRead viene da sensitiveZones di CM1 (la lista unica, non una copia): la cartella dati, .ssh, i portachiavi, più i file .env', async () => {
    const { sensitiveZones } = await import('../folder-boundary')
    const p = mac.macSandboxProfile({ ctx, writeFolders: [A], tmpDir: '/x/tmp' })
    const deny = p.filesystem.denyRead.map((e) => String(e))
    for (const z of sensitiveZones(ctx)) expect(deny, z).toContain(z)
    expect(deny).toEqual(expect.arrayContaining([DATA, join(HOME, '.ssh'), join(HOME, 'Library', 'Keychains'), '**/.env', '**/.env.*']))
    // la validazione della libreria accetta il profilo
    const { SandboxRuntimeConfigSchema } = await import('@anthropic-ai/sandbox-runtime')
    expect(() => SandboxRuntimeConfigSchema.parse(p)).not.toThrow()
  })

  it('scrittura SOLO nelle cartelle in write del bot e nella temporanea del comando; la rete nessuna e i socket nessuno', () => {
    const p = mac.macSandboxProfile({ ctx, writeFolders: [A], tmpDir: '/x/tmp' })
    expect(p.filesystem.allowWrite).toEqual([A, '/x/tmp'])
    expect(p.network).toMatchObject({ allowedDomains: [], deniedDomains: [], allowUnixSockets: [], allowLocalBinding: false })
    // le scritture di cortesia della libreria (/tmp/claude, i log) sono chiuse
    expect(p.filesystem.denyWrite).toEqual(expect.arrayContaining(['/tmp/claude', '~/.npm/_logs']))
  })

  it('dal bot: il profilo porta le cartelle in SCRITTURA di questo bot (non quelle in lettura, non quelle di un altro bot)', async () => {
    addAgentFolder('bot-a', A, 'write')
    addAgentFolder('bot-a', R, 'read')
    addAgentFolder('bot-b', B, 'write')
    const m = fakeManager()
    await mac.runMacCommand('bot-a', { command: 'ls ~' }, deps(m))
    const cfg = m.wraps[0]!.config as { filesystem: { allowWrite: string[] } }
    const allow = cfg.filesystem.allowWrite.map((p) => (String(p).startsWith(SCARTIRAPIDE) ? '<tmp>' : String(p)))
    expect(allow).toEqual([A, '<tmp>'])
    expect(cfg.filesystem.allowWrite).not.toContain(R)
    expect(cfg.filesystem.allowWrite).not.toContain(B)
  })
})

describe('CM6: i due livelli di approvazione (macCommandClass e macCommandVerdict, PURI)', () => {
  const cls = async (command: string) => mac.macCommandClass(await analyzeCommand(command))

  it('una pipeline di sola lettura (ls | grep) è di sola lettura; senza concessione chiede con le chiavi, con le concessioni passa', async () => {
    const c = await cls('ls -la ~/Projects | grep -i idra')
    expect(c.readOnly).toBe(true)
    expect(c.keys).toEqual(['ls', 'grep'])
    const a = await analyzeCommand('ls -la ~/Projects | grep -i idra')
    expect(mac.macCommandVerdict(a, [])).toMatchObject({ kind: 'ask', keys: ['ls', 'grep'], readOnly: true })
    expect(mac.macCommandVerdict(a, ['ls'])).toMatchObject({ kind: 'ask' }) // manca grep
    expect(mac.macCommandVerdict(a, ['ls', 'grep'])).toMatchObject({ kind: 'allow', via: 'grant' })
  })

  it('`echo x > file` NON è di sola lettura (scrive): chiede, e senza chiavi (nessuna concessione possibile)', async () => {
    const a = await analyzeCommand('echo x > file')
    expect((await cls('echo x > file')).readOnly).toBe(false)
    const d = mac.macCommandVerdict(a, ['echo', 'ls'])
    expect(d).toMatchObject({ kind: 'ask', keys: [], readOnly: false })
    expect(d.reasons.join(' ')).toMatch(/writes to a file|not in the read-only list/)
  })

  it('`ls > elenco.txt` (redirezione in scrittura su un comando dell’elenco) chiede; `ls 2>/dev/null` è di sola lettura', async () => {
    expect((await cls('ls > elenco.txt')).readOnly).toBe(false)
    expect((await cls('ls 2>/dev/null')).readOnly).toBe(true)
  })

  it('mdfind NON è nell’elenco: chiede sempre', async () => {
    const c = await cls('mdfind -onlyin ~/Projects idra')
    expect(c.readOnly).toBe(false)
    expect(c.reasons[0]).toMatch(/mdfind is not in the read-only list/)
    expect(c.uis[0]).toMatchObject({ id: 'approval.macNotReadOnly', values: { key: 'mdfind' } })
  })

  it('nell’elenco ma con un’opzione che scrive o esegue (sort -o, rg --pre, find -exec) NON è sola lettura; le sostituzioni di comando nemmeno', async () => {
    for (const cmd of ['sort -o out.txt elenco.txt', 'sort --output=out.txt elenco.txt', 'rg --pre ./converti x ~/Projects', 'find ~/Projects -name x -exec rm {} \\;', 'ls $(echo ~)', 'cat ~/x | mdfind idra']) {
      expect((await cls(cmd)).readOnly, cmd).toBe(false)
    }
    expect((await cls('sort elenco.txt | uniq -c | head -5')).readOnly).toBe(true)
  })
})

describe('CM6: l’esecuzione — dentro la sandbox, con il profilo del bot', () => {
  it('il comando parte con l’argv della libreria, dalla home, con la temporanea del comando come TMPDIR (in scrittura nel profilo) e rg nel PATH; la temporanea si cancella', async () => {
    const m = fakeManager()
    answer = { stdout: 'alpha\nbeta\n', stderr: '', exitCode: 0 }
    const r = await mac.runMacCommand('bot-a', { command: 'ls ~/Projects' }, deps(m))
    expect(m.initialized).toHaveLength(1)
    expect(m.wraps[0]).toMatchObject({ command: 'ls ~/Projects', cwd: HOME })
    expect(SPAWNED).toHaveLength(1)
    expect(SPAWNED[0]!.argv[0]).toBe('/bin/bash')
    expect(SPAWNED[0]!.cwd).toBe(HOME)
    const { TMPDIR } = SPAWNED[0]!.env // la temporanea del comando, come la riceve il processo
    const tmp = String(TMPDIR)
    expect(tmp.startsWith(realpathSync.native(SCARTIRAPIDE))).toBe(true)
    expect(existsSync(tmp)).toBe(false)
    expect((m.wraps[0]!.config as { filesystem: { allowWrite: string[] } }).filesystem.allowWrite).toContain(tmp)
    expect(SPAWNED[0]!.env.PATH!.startsWith('/usr/bin:/bin')).toBe(false) // rg (il binario di @vscode/ripgrep) viene prima
    expect(SPAWNED[0]!.timeoutMs).toBe(mac.MAC_COMMAND_TIMEOUT_MS)
    expect(r.ok).toBe(true)
    expect(r.output).toContain('<dato_esterno origine="comando" comando="ls ~/Projects">')
    expect(r.output).toMatch(/alpha\nbeta/)
    expect(r.output).toContain('</dato_esterno>')
    expect(r.output).toContain('Exit code: 0.')
    expect(r.meta).toMatchObject({ macCommand: true, readOnly: true, exitCode: 0 })
  })

  it('ogni invocazione ha il suo commandId (mai lo stesso due volte) e la libreria si inizializza UNA volta', async () => {
    const m = fakeManager()
    const engine = sandboxWith(m)
    await mac.runMacCommand('bot-a', { command: 'ls ~' }, { ctx, sandbox: engine, spawn: fakeSpawn, tmpBase: SCARTIRAPIDE, isDir })
    await mac.runMacCommand('bot-a', { command: 'ls ~' }, { ctx, sandbox: engine, spawn: fakeSpawn, tmpBase: SCARTIRAPIDE, isDir })
    expect(m.initialized).toHaveLength(1)
    expect(new Set(m.wraps.map((w) => w.commandId)).size).toBe(2)
  })

  it('l’uscita oltre 30.000 caratteri si taglia e lo dice; il tempo scaduto lo dice', async () => {
    const m = fakeManager()
    answer = { stdout: 'x'.repeat(40_000), stderr: '', exitCode: 0 }
    const r = await mac.runMacCommand('bot-a', { command: 'cat ~/grande.txt' }, deps(m))
    expect(r.output).toContain('cut at 30000 characters')
    expect(r.meta).toMatchObject({ truncated: true })
    answer = { stdout: 'inizio', stderr: '', exitCode: -1, timedOut: true }
    const t = await mac.runMacCommand('bot-a', { command: 'tail -f ~/log.txt' }, deps(m))
    expect(t.output).toMatch(/did not finish within 120 s and was stopped/)
    expect(t.meta).toMatchObject({ timedOut: true })
  })

  it('la sandbox NON parte (errore della libreria, sandbox-exec mancante, piattaforma senza): NESSUN spawn, l’errore in parole dice di usare cerca_file e leggi_file', async () => {
    const m = fakeManager()
    m.failWrap = new Error('proxy did not start')
    const r = await mac.runMacCommand('bot-a', { command: 'ls ~' }, deps(m))
    expect(SPAWNED).toEqual([])
    expect(r.ok).toBe(false)
    expect(r.output).toMatch(/commands on the Mac are not available/)
    expect(r.output).toMatch(/cerca_file and leggi_file/)
    expect(r.meta).toMatchObject({ unavailable: true, error: true })

    const m2 = fakeManager()
    m2.failInitialize = new Error('boom')
    expect((await mac.runMacCommand('bot-a', { command: 'ls ~' }, deps(m2))).ok).toBe(false)
    const noExec = macSandboxEngine({ manager: fakeManager() as never, sandboxExecExists: () => false })
    expect((await mac.runMacCommand('bot-a', { command: 'ls ~' }, { ctx, sandbox: noExec, spawn: fakeSpawn, tmpBase: SCARTIRAPIDE })).ok).toBe(false)
    expect((await mac.runMacCommand('bot-a', { command: 'ls ~' }, { ctx, sandbox: null, spawn: fakeSpawn, tmpBase: SCARTIRAPIDE })).output).toMatch(/not available/)
    expect(SPAWNED).toEqual([])
    expect(readdirSync(SCARTIRAPIDE)).toEqual([]) // nemmeno la temporanea resta
  })

  it('la libreria restituisce il comando NUDO (profilo senza restrizioni: `return command`): l’argv non passa da sandbox-exec → NESSUNO spawn, l’errore in parole', async () => {
    const m = fakeManager()
    m.wrapWithSandboxArgv = async (command: string) => ({ argv: ['/bin/bash', '-c', command], env: { PATH: '/usr/bin:/bin' } }) // nudo, come `return command`
    const r = await mac.runMacCommand('bot-a', { command: 'ls ~' }, deps(m))
    expect(SPAWNED).toEqual([])
    expect(r.ok).toBe(false)
    expect(r.output).toMatch(/commands on the Mac are not available/)
    expect(r.output).toMatch(/cerca_file and leggi_file/)
    expect(r.meta).toMatchObject({ unavailable: true, error: true })
    expect(readdirSync(SCARTIRAPIDE)).toEqual([]) // nemmeno la temporanea resta

    // PURA: passa da sandbox-exec solo con le forme della libreria
    const f = argvRunsSandboxExec
    // [shell, -c, "env … /usr/bin/sandbox-exec -p <profilo> <shell> -c <comando>"], le parole di shell-quote (nude o tra apici)
    expect(f(['/bin/bash', '-c', "env HTTP_PROXY=http://127.0.0.1:1 /usr/bin/sandbox-exec -p '(version 1) (allow default)' /bin/bash -c 'ls ~'"], 'ls ~')).toBe(true)
    expect(f(['/bin/bash', '-c', `env -u AWS_SECRET_ACCESS_KEY /usr/bin/sandbox-exec -p '(profilo)' /bin/bash -c 'echo '"'"'ciao'"'"''`], "echo 'ciao'")).toBe(true)
    expect(f(['/bin/bash', '-c', 'env /usr/bin/sandbox-exec -p \'(profilo)\' /bin/bash -c ls'], 'ls')).toBe(true)
    // sandbox-exec in testa (profilo non vuoto)
    expect(f(['/usr/bin/sandbox-exec', '-p', '(profilo)', '/bin/bash', '-c', 'ls'], 'ls')).toBe(true)
    expect(f(['/usr/bin/sandbox-exec', '-p', '', '/bin/bash', '-c', 'ls'], 'ls')).toBe(false)
    // il comando NUDO, anche quando nomina sandbox-exec
    expect(f(['/bin/bash', '-c', 'ls ~'], 'ls ~')).toBe(false)
    expect(f(['/bin/bash', '-c', 'ls'], 'ls')).toBe(false)
    expect(f(['/bin/bash', '-c', '/usr/bin/sandbox-exec -p p ls'], '/usr/bin/sandbox-exec -p p ls')).toBe(false)
    // un’avvolgimento senza sandbox-exec, o con un profilo vuoto, o un’altra forma
    expect(f(['/bin/bash', '-c', 'env X=1 /bin/bash -c ls'], 'ls')).toBe(false)
    expect(f(['/bin/bash', '-c', `env /usr/bin/sandbox-exec -p '' /bin/bash -c 'ls'`], 'ls')).toBe(false)
    expect(f(['/bin/bash', '-c', `env /usr/bin/sandbox-exec -p '(profilo)' /bin/bash -c 'altro'`], 'ls')).toBe(false)
    expect(f([], 'ls')).toBe(false)
    expect(f(['/bin/bash', '-c', ''], '')).toBe(false)
  })

  it('l’interfaccia per OS: su macOS c’è la sandbox, sugli altri OS no (null); il motore è uno per processo', () => {
    expect(hostSandboxEngine('darwin', { manager: fakeManager() as never, sandboxExecExists: () => true })?.os).toBe('macos')
    expect(hostSandboxEngine('linux')).toBeNull()
    expect(hostSandboxEngine('win32')).toBeNull()
    expect(new MacSandboxUnavailableError('x').code).toBe('mac_sandbox_unavailable')
  })

  it('senza la libreria iniettata il motore rifiuta una piattaforma non supportata PRIMA di inizializzare', async () => {
    const m = fakeManager()
    m.supported = false
    await expect(sandboxWith(m).wrap('ls', mac.macSandboxProfile({ ctx, writeFolders: [], tmpDir: '/x' }), { commandId: 'c1' })).rejects.toBeInstanceOf(MacSandboxUnavailableError)
    expect(m.initialized).toEqual([])
  })
})

describe('CM6: il caso eBay — una cartella fuori da quelle collegate nell’uscita', () => {
  it('le cartelle fuori da quelle del bot si segnalano SOLO se passano da folderBoundary (mai una zona segreta, la casa, un file, una cartella del bot)', () => {
    const out = [
      IDRA,
      join(HOME, '.ssh', 'id_rsa'), // zona segreta
      '~', // la casa
      join(A, 'vecchio.txt'), // un file
      A, // cartella del bot
      B, // di un altro bot: fuori da quelle collegate a bot-a → si segnala
      join(HOME, 'Projects', 'competitoor', 'idra', 'ebay') // dentro la prima: un'altra cartella
    ].join('\n')
    const found = mac.foldersOutsideOf(out, { ctx, linked: [A, R], isDir })
    expect(found.map((f) => f.path)).toEqual([IDRA, B])
    expect(found[0]!.shortPath).toBe('~/Projects/competitoor/idra')
  })

  it('i nomi con spazi si leggono (ls li stampa con «\\ »); fuori dalla casa non si propone', () => {
    const found = mac.foldersOutsideOf([`${IDRA_SPAZIO.replace(/ /g, '\\ ')}:`, '/opt/homebrew/bin', '/usr/bin'].join('\n'), { ctx, linked: [], isDir: (p) => p === IDRA_SPAZIO || p === '/opt/homebrew/bin' })
    expect(found.map((f) => f.path)).toEqual([IDRA_SPAZIO])
  })

  it('dal comando: una sola cartella fuori → meta.foldersOutside con quella e la nota; folderToProposeOf la dà al loop (mai con error o con più di una)', async () => {
    const m = fakeManager()
    answer = { stdout: `${IDRA}\n${A}\n`, stderr: '', exitCode: 0 }
    const r = await mac.runMacCommand('bot-a', { command: `find ~/Projects -type d -name idra` }, deps(m, { folders: [{ path: A, mode: 'read' }] }))
    expect(r.meta.foldersOutside).toEqual([{ path: IDRA, shortPath: '~/Projects/competitoor/idra' }])
    expect(r.output).toMatch(/1 folder in this output is outside the folders linked to this bot: ~\/Projects\/competitoor\/idra/)
    expect(folderToProposeOf(r.meta)).toMatchObject({ path: IDRA, shortPath: '~/Projects/competitoor/idra', purpose: 'cerca' })
    expect(folderToProposeOf({ foldersOutside: [{ path: IDRA }, { path: B }] })).toBeNull()
    expect(folderToProposeOf({ foldersOutside: [{ path: IDRA }], error: true })).toBeNull()
    expect(folderToProposeOf({})).toBeNull()
  })

  it('più di una: la nota elenca (prime 5) e dice di chiedere all’utente; nessuna: niente nota', async () => {
    const m = fakeManager()
    answer = { stdout: `${IDRA}\n${B}\n`, stderr: '', exitCode: 0 }
    const r = await mac.runMacCommand('bot-a', { command: 'find ~/Projects -maxdepth 2 -type d' }, deps(m, { folders: [] }))
    expect(r.output).toMatch(/2 folders in this output are outside/)
    expect(folderToProposeOf(r.meta)).toBeNull()
    answer = { stdout: `${A}\n`, stderr: '', exitCode: 0 }
    const none = await mac.runMacCommand('bot-a', { command: 'ls ~/Projects/alpha' }, deps(m, { folders: [{ path: A, mode: 'read' }] }))
    expect(none.output).not.toMatch(/outside the folders/)
    expect(none.meta).not.toMatchObject({ foldersOutside: true })
  })
})
