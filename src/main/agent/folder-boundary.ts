// fase cartelle-mac (CM1): IL CONFINE delle cartelle collegate — PURO.
// Riceve un percorso scritto dal modello (lo strumento cerca_file, un
// risultato di rg o di Spotlight) oppure scelto dall'utente, e risponde
// DENTRO / FUORI col motivo:
//   · espande ~ (expandTilde di file-exchange);
//   · fa realpath del tratto che esiste (resolveMacPath): un symlink che
//     esce dalla cartella si risolve e si valuta dove PUNTA;
//   · non accetta «..»: si guarda il percorso così com'è scritto, PRIMA di
//     normalizzarlo;
//   · confronta i prefissi senza distinguere le maiuscole (APFS), e solo per
//     segmenti interi (/a/bc non sta dentro /a/b);
//   · applica le ZONE SEGRETE, che restano chiuse anche dentro una cartella
//     collegata, e i file .env e .env.*.
// La lista delle zone è UNA, esportata (sensitiveZones): la usano CM2–CM6.
// Niente effetti qui sotto, prima di realBoundaryContext: home, cartella
// dati e realpath entrano da `ctx` (nei test una casa finta).
import { realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { SENSITIVE_MAC_DIRS, expandTilde, resolveMacPath } from './file-exchange'
import { dataDir } from '../store/db'

/** Le zone segrete della casa, relative a ~: quelle di sempre (file-exchange) e quelle della fase. */
export const SENSITIVE_HOME_DIRS: readonly string[] = [
  ...SENSITIVE_MAC_DIRS, // .ssh, Library/Keychains, .aws, .config/gcloud, .gnupg
  'Library/Application Support/Google/Chrome',
  'Library/Application Support/BraveSoftware',
  'Library/Application Support/Firefox',
  'Library/Safari',
  'Library/Mail',
  'Library/Messages'
]

/** Le cartelle di sistema che non si collegano (la casa intera si rifiuta da sé, con il suo motivo). */
export const PROTECTED_ROOTS: readonly string[] = ['/', '/Users', '/System', '/Library', '/Applications']

/** I file che restano chiusi in qualunque cartella stiano: .env e .env.* (environment.md e .envrc non lo sono). */
const SECRET_FILE_RE = /^\.env(\..*)?$/i

/** Il percorso è un file .env o .env.*, o sta sotto uno di nome così. */
export function isSecretFile(path: string): boolean {
  return path.split('/').some((piece) => SECRET_FILE_RE.test(piece))
}

/**
 * LA lista unica delle zone segrete, assolute: la cartella dati di Homun
 * (il DB e i token cifrati) e le cartelle della casa. `home` e `dataDir`
 * arrivano già reali da folderBoundary; qui si sola aggiungono i prefissi.
 */
export function sensitiveZones(ctx: { home: string; dataDir: string }): string[] {
  return [ctx.dataDir, ...SENSITIVE_HOME_DIRS.map((rel) => join(ctx.home, rel))]
}

/** Senza maiuscole e senza le barre in coda (la radice resta «/»). */
const folded = (p: string): string => {
  const t = p.replace(/\/+$/, '')
  return (t === '' ? '/' : t).toLowerCase()
}

/** `path` sta dentro `root` (o è `root`), per segmenti interi e senza distinguere le maiuscole (APFS). */
export function isUnder(path: string, root: string): boolean {
  const p = folded(path)
  const r = folded(root)
  return r === '/' || p === r || p.startsWith(r + '/')
}

/** La prima cartella dell'elenco che contiene `path` (null se nessuna). */
export function withinFolders(path: string, folders: readonly string[]): string | null {
  for (const f of folders) if (isUnder(path, f)) return f
  return null
}

/** Il percorso abbreviato per l'interfaccia: la casa diventa ~; fuori dalla casa resta com'è. */
export function shortenHomePath(path: string, home: string): string {
  if (!isUnder(path, home)) return path
  const h = home.replace(/\/+$/, '')
  return path === h ? '~' : '~' + path.slice(h.length)
}

export interface BoundaryContext {
  /** la casa dell'utente */
  home: string
  /** la cartella dati di Homun */
  dataDir: string
  /** il realpath (iniettabile: nei test una casa finta) */
  realpath(p: string): string
}

export type BoundaryReason = 'empty' | 'dotdot' | 'protected-root' | 'home' | 'sensitive' | 'secret-file'

export type BoundaryResult =
  | { ok: true; path: string }
  | { ok: false; reason: BoundaryReason; path: string }

/**
 * Il confine, PURO: dentro → il percorso REALE e canonico; fuori → il motivo.
 */
export function folderBoundary(raw: string, ctx: BoundaryContext): BoundaryResult {
  const no = (reason: BoundaryReason, path: string): BoundaryResult => ({ ok: false, reason, path })
  const written = String(raw ?? '').trim()
  if (!written) return no('empty', '')
  // «..» si cerca nei pezzi così come sono scritti, PRIMA di espandere ~ (join
  // lo normalizzerebbe) e di risolvere
  if (written.split('/').includes('..')) return no('dotdot', written)
  const expanded = expandTilde(written, ctx.home)
  // il realpath del tratto che esiste (i symlink si risolvono); la coda nuova resta com'è
  const real = resolveMacPath(expanded, ctx.home, ctx.realpath)
  // anche la casa e la cartella dati si risolvono allo stesso modo
  const realOf = (p: string): string => {
    try {
      return ctx.realpath(p)
    } catch {
      return p
    }
  }
  const realHome = realOf(ctx.home)
  const zones = sensitiveZones({ home: realHome, dataDir: realOf(ctx.dataDir) })
  const foldedPath = folded(real)
  if (PROTECTED_ROOTS.some((r) => folded(r) === foldedPath)) return no('protected-root', real)
  if (foldedPath === folded(realHome)) return no('home', real)
  // i file .env: nel percorso scritto E in quello reale (anche un link chiamato .env è chiuso)
  if (isSecretFile(expanded) || isSecretFile(real)) return no('secret-file', real)
  if (zones.some((z) => isUnder(real, z))) return no('sensitive', real)
  return { ok: true, path: real }
}

/**
 * Il contesto VERO: la casa e la cartella dati reali, il realpath di Node (segue
 * i symlink e, su macOS, restituisce le maiuscole canoniche). L'unico punto
 * con effetti del modulo: lo chiamano le RPC e gli strumenti, i test no.
 */
export function realBoundaryContext(): BoundaryContext {
  const real = (p: string): string => {
    try {
      return realpathSync.native(p)
    } catch {
      return p
    }
  }
  return { home: real(homedir()), dataDir: real(dataDir()), realpath: realpathSync.native }
}
