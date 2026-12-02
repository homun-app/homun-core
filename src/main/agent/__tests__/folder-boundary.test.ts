// fase cartelle-mac (CM1): IL CONFINE delle cartelle collegate — folderBoundary,
// PURA (home, cartella dati e realpath entrano dal contesto). Cartelle e
// symlink creati con mkdtemp nella base dei vincoli: mai la casa vera.
// ROSSI prima della funzione: i cinque casi della spec (symlink verso .ssh,
// ../, maiuscole diverse, .env dentro la cartella, casa intera) e le zone.
import { describe, expect, it, beforeAll, afterAll, vi } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../../test-tmp'
import type { BoundaryResult } from '../folder-boundary'

const TMP = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-folder-boundary-'))
// la base dei vincoli è un symlink (/var → /private/var): la casa finta è QUELLA REALE
const BASE = realpathSync.native(TMP)
const HOME = join(BASE, 'macHome')
const DATA = join(BASE, 'data')

vi.mock('../../store/db', () => ({ dataDir: () => DATA }))

const pure = await import('../folder-boundary')

// il contesto vero di prova: la casa finta, la cartella dati finta, il realpath di Node
const ctx = { home: HOME, dataDir: DATA, realpath: (p: string): string => realpathSync.native(p) }
// un realpath che NON corregge le maiuscole (come un filesystem che non le restituisce)
const identity = { ...ctx, realpath: (p: string): string => p }
const out = (r: BoundaryResult): string => (r.ok ? `ok ${r.path}` : `fuori:${r.reason}`)

beforeAll(() => {
  for (const d of ['Projects/progetto', 'Documenti', '.ssh', 'Library/Keychains', 'Library/Mail', 'Library/Messages', 'Library/Safari', 'Library/Application Support/Google/Chrome']) {
    mkdirSync(join(HOME, d), { recursive: true })
  }
  mkdirSync(DATA, { recursive: true })
  symlinkSync(join(HOME, '.ssh'), join(HOME, 'Projects', 'link-ssh'))
})
afterAll(() => rmSync(TMP, { recursive: true, force: true }))

describe('CM1: folderBoundary — i cinque casi ROSSI della spec', () => {
  it('la casa intera (~) è rifiutata: motivo home', () => {
    expect(pure.folderBoundary('~', ctx)).toMatchObject({ ok: false, reason: 'home' })
    expect(pure.folderBoundary(HOME, ctx)).toMatchObject({ ok: false, reason: 'home' })
    // con le maiuscole diverse è sempre la casa
    expect(pure.folderBoundary(HOME.toUpperCase(), identity)).toMatchObject({ ok: false, reason: 'home' })
  })

  it('la radice e le cartelle di sistema sono rifiutate: motivo protected-root', () => {
    for (const p of ['/', '/Users', '/System', '/Library', '/Applications']) {
      expect(pure.folderBoundary(p, ctx), p).toMatchObject({ ok: false, reason: 'protected-root' })
    }
    // dentro /Applications si entra (è una cartella dell'utente che ci lavora): la radice no
    expect(out(pure.folderBoundary('/Applications/Util.app', ctx))).toMatch(/^ok \/Applications\/Util\.app$/)
  })

  it('../ non passa: motivo dotdot, prima ancora di risolvere', () => {
    expect(pure.folderBoundary('~/Projects/../.ssh', ctx)).toMatchObject({ ok: false, reason: 'dotdot' })
    expect(pure.folderBoundary('../.ssh/id_rsa', ctx)).toMatchObject({ ok: false, reason: 'dotdot' })
    // (non con join: normalizzerebbe «..» prima del confine)
    expect(pure.folderBoundary(`${HOME}/Projects/../Library/Mail`, ctx)).toMatchObject({ ok: false, reason: 'dotdot' })
  })

  it('un symlink verso .ssh è FUORI: il link si risolve e si valuta dove punta', () => {
    // ~/Projects/link-ssh → ~/.ssh : dentro la zona, anche se il link sta in una cartella buona
    const r = pure.folderBoundary('~/Projects/link-ssh', ctx)
    expect(r).toMatchObject({ ok: false, reason: 'sensitive' })
    expect(r.ok ? '' : r.path).toBe(join(HOME, '.ssh'))
    // anche un file DENTRO il link
    expect(pure.folderBoundary('~/Projects/link-ssh/id_rsa', ctx)).toMatchObject({ ok: false, reason: 'sensitive' })
    // e un file che ancora non esiste sotto il link (il tratto esistente si risolve)
    expect(pure.folderBoundary('~/Projects/link-ssh/nuovo.txt', ctx)).toMatchObject({ ok: false, reason: 'sensitive' })
  })

  it('le maiuscole diverse: ~/DOCUMENTI è dentro (percorso canonico), ~/.SSH è fuori anche senza realpath che corregge', () => {
    const ok = pure.folderBoundary('~/DOCUMENTI/Projects', ctx)
    expect(ok).toEqual({ ok: true, path: join(HOME, 'Documenti/Projects') })
    expect(out(pure.folderBoundary('~/documenti', ctx))).toBe(`ok ${join(HOME, 'Documenti')}`)
    // col realpath identità (nessuna correzione delle maiuscole): il confronto resta senza maiuscole
    expect(pure.folderBoundary('~/.SSH/id_rsa', identity)).toMatchObject({ ok: false, reason: 'sensitive' })
    expect(pure.folderBoundary(`${HOME.toUpperCase()}/LIBRARY/MAIL`, identity)).toMatchObject({ ok: false, reason: 'sensitive' })
  })

  it('un .env dentro la cartella è fuori: motivo secret-file (.env, .env.locale, .env.production)', () => {
    for (const p of ['~/Projects/progetto/.env', '~/Projects/progetto/.env.locale', '~/Projects/progetto/.env.production', '~/Projects/progetto/config/.env.test']) {
      expect(pure.folderBoundary(p, ctx), p).toMatchObject({ ok: false, reason: 'secret-file' })
    }
    // non per nome simile: environment.md e .environment restano dentro
    expect(pure.folderBoundary('~/Projects/progetto/environment.md', ctx).ok).toBe(true)
    expect(pure.folderBoundary('~/Projects/progetto/.environment', ctx).ok).toBe(true)
  })
})

describe('CM1: le zone segrete (una lista sola) e i percorsi dentro', () => {
  it('la cartella dati di Homun, i profili dei browser, Mail e Messages sono zone: dentro è fuori', () => {
    for (const p of [DATA, join(DATA, 'sandbot.db'), '~/Library/Keychains/login.keychain', '~/Library/Safari/History.db', '~/Library/Application Support/Google/Chrome/Default/Cookies', '~/Library/Application Support/BraveSoftware', '~/Library/Application Support/Firefox/profiles.ini', '~/Library/Mail/V6', '~/Library/Messages/chat.db']) {
      expect(pure.folderBoundary(p, ctx), p).toMatchObject({ ok: false, reason: 'sensitive' })
    }
    // le zone di sempre di file-exchange
    for (const p of ['~/.aws/credentials', '~/.config/gcloud/credentials.db', '~/.gnupg/secring.gpg']) {
      expect(pure.folderBoundary(p, ctx), p).toMatchObject({ ok: false, reason: 'sensitive' })
    }
  })

  it('dentro: il percorso reale e canonico, ~ espanso, i relativi dalla casa, la coda inesistente lasciata com’è', () => {
    expect(pure.folderBoundary('~/Projects/progetto/README.md', ctx)).toEqual({ ok: true, path: join(HOME, 'Projects/progetto/README.md') })
    expect(pure.folderBoundary('Projects', ctx)).toEqual({ ok: true, path: join(HOME, 'Projects') })
    expect(pure.folderBoundary('~/Documenti/Fatture', ctx)).toEqual({ ok: true, path: join(HOME, 'Documenti/Fatture') })
    // fuori dalla casa si può (un disco esterno): non è una zona
    expect(pure.folderBoundary('/Volumes/USB/Foto', ctx)).toEqual({ ok: true, path: '/Volumes/USB/Foto' })
  })

  it('la stringa vuota è fuori: motivo empty', () => {
    expect(pure.folderBoundary('', ctx)).toEqual({ ok: false, reason: 'empty', path: '' })
    expect(pure.folderBoundary('   ', ctx)).toEqual({ ok: false, reason: 'empty', path: '' })
  })

  it('LA lista unica: sensitiveZones ha la cartella dati e le cartelle della casa, assolute', () => {
    const zones = pure.sensitiveZones({ home: '/Users/test', dataDir: '/Users/test/.sandbot/data' })
    expect(zones[0]).toBe('/Users/test/.sandbot/data')
    expect(zones).toContain('/Users/test/.ssh')
    expect(zones).toContain('/Users/test/Library/Keychains')
    expect(zones).toContain('/Users/test/Library/Application Support/Google/Chrome')
    expect(zones).toContain('/Users/test/Library/Application Support/BraveSoftware')
    expect(zones).toContain('/Users/test/Library/Application Support/Firefox')
    expect(zones).toContain('/Users/test/Library/Safari')
    expect(zones).toContain('/Users/test/Library/Mail')
    expect(zones).toContain('/Users/test/Library/Messages')
    // le zone di sempre (file-exchange) sono dentro, tutte
    for (const rel of ['.aws', '.config/gcloud', '.gnupg']) expect(zones).toContain(`/Users/test/${rel}`)
    // la casa e le cartelle di sistema NON sono zone: si rifiutano da sé, con il loro motivo
    expect(zones).not.toContain('/Users/test')
    expect(zones).not.toContain('/Library')
  })

  it('isSecretFile e isUnder: i pezzi puri del confine', () => {
    expect(pure.isSecretFile('/a/.env')).toBe(true)
    expect(pure.isSecretFile('/a/.Env.Local')).toBe(true)
    expect(pure.isSecretFile('/a/environment.env')).toBe(false)
    expect(pure.isSecretFile('/a/.envrc')).toBe(false)
    expect(pure.isUnder('/a/b/c', '/a/b')).toBe(true)
    expect(pure.isUnder('/a/b', '/a/b')).toBe(true)
    expect(pure.isUnder('/A/B/C', '/a/b/')).toBe(true)
    expect(pure.isUnder('/a/bc', '/a/b')).toBe(false)
    expect(pure.isUnder('/x', '/')).toBe(true)
  })

  it('withinFolders: la cartella collegata che contiene il percorso, per prefisso intero e senza maiuscole', () => {
    const folders = ['/Users/test/Projects', '/Users/test/Documenti']
    expect(pure.withinFolders('/Users/test/projects/app/x.ts', folders)).toBe('/Users/test/Projects')
    expect(pure.withinFolders('/Users/test/Documenti', folders)).toBe('/Users/test/Documenti')
    expect(pure.withinFolders('/Users/test/Projects2/x.ts', folders)).toBeNull()
    expect(pure.withinFolders('/Users/test/x.ts', folders)).toBeNull()
    expect(pure.withinFolders('/Users/test/x.ts', [])).toBeNull()
  })

  it('shortenHomePath: il percorso abbreviato con ~ (senza maiuscole), fuori dalla casa com’è', () => {
    expect(pure.shortenHomePath('/Users/test/Documenti/Fatture', '/Users/test')).toBe('~/Documenti/Fatture')
    expect(pure.shortenHomePath('/Users/test/Documenti', '/Users/test')).toBe('~/Documenti')
    expect(pure.shortenHomePath('/Users/test', '/Users/test')).toBe('~')
    expect(pure.shortenHomePath('/Altrove/x', '/Users/test')).toBe('/Altrove/x')
    expect(pure.shortenHomePath('/Volumes/USB/Foto', '/Users/test')).toBe('/Volumes/USB/Foto')
  })
})
