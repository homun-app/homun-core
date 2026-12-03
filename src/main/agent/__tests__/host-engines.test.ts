// fase cartelle-mac, tappa 8: rg FUORI dall'asar nell'app impacchettata.
// Il difetto (trovato dal revisore sull'app di release:local): rgPath di
// @vscode/ripgrep punta DENTRO Resources/app.asar/node_modules/… e `spawn`
// non esegue un file dentro l'asar («rg failed for …: spawn ENOTDIR»);
// comando_mac, col PATH che punta alla stessa cartella, «rg: command not
// found». In sviluppo non si vede: lì node_modules è una cartella vera. Il
// binario vero sta nel doppio app.asar.unpacked (electron-builder,
// asarUnpack). Qui un Homun.app finto: app.asar è un FILE (come l'asar
// vero: spawn dentro dà ENOTDIR) e il rg finto — che stampa il suo argv —
// sta SOLO in app.asar.unpacked; rgPath (un @vscode/ripgrep finto) è il
// percorso dentro l'asar, come nell'app vera.
import { afterAll, describe, expect, it, vi } from 'vitest'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { TEST_TMP_BASE } from '../../../test-tmp'

// rgPath lo legge @vscode/ripgrep all'import di host-engines: il finto gli si mette PRIMA che quel modulo si carichi
const fake = vi.hoisted(() => ({ rgPath: '' }))
vi.mock('@vscode/ripgrep', () => ({ rgPath: fake.rgPath }))

const ROOT = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-host-engines-rg-'))
afterAll(() => rmSync(ROOT, { recursive: true, force: true }))

const RESOURCES = join(ROOT, 'Homun.app', 'Contents', 'Resources')
const RG_REL = join('node_modules', '@vscode', 'ripgrep-darwin-arm64', 'bin', 'rg')
const RG_UNPACKED = join(RESOURCES, 'app.asar.unpacked', RG_REL)
mkdirSync(dirname(RG_UNPACKED), { recursive: true })
writeFileSync(join(RESOURCES, 'app.asar'), 'asar finto: un file, non una cartella')
writeFileSync(RG_UNPACKED, '#!/bin/sh\nprintf \'%s\\n\' "$@"\n')
chmodSync(RG_UNPACKED, 0o755)
fake.rgPath = join(RESOURCES, 'app.asar', RG_REL)

// host-engines si importa DOPO il finto (le righe sopra), non con gli import in testa; file-search lo importa: anche quello
const { spawnRunner } = await import('../file-search')
const { asarUnpackedPath, hostSearchEngine, defaultRunnersOf } = await import('../host-engines')

const ASAR = '/Applications/Homun.app/Contents/Resources/app.asar'
const INSIDE = `${ASAR}/node_modules/@vscode/ripgrep-darwin-arm64/bin/rg`
const OPTS = { timeoutMs: 5000 }

describe('tappa 8: asarUnpackedPath (PURA) porta dentro app.asar → app.asar.unpacked', () => {
  it('un percorso dentro l’asar va al suo doppio in app.asar.unpacked (solo il segmento app.asar cambia)', () => {
    expect(asarUnpackedPath(INSIDE)).toBe(
      '/Applications/Homun.app/Contents/Resources/app.asar.unpacked/node_modules/@vscode/ripgrep-darwin-arm64/bin/rg'
    )
  })

  it('già in app.asar.unpacked → invariato', () => {
    const p = INSIDE.replace('/app.asar/', '/app.asar.unpacked/')
    expect(asarUnpackedPath(p)).toBe(p)
  })

  it('fuori dall’asar (lo sviluppo: node_modules è una cartella vera) → invariato', () => {
    const p = '/Users/test/proj/node_modules/@vscode/ripgrep-darwin-arm64/bin/rg'
    expect(asarUnpackedPath(p)).toBe(p)
    expect(asarUnpackedPath('/Applications/Homun.app/Contents/Resources/app.asar')).toBe('/Applications/Homun.app/Contents/Resources/app.asar')
  })

  it('un nome che contiene app.asar senza esserlo (/x/app.asarfoo/) → invariato', () => {
    expect(asarUnpackedPath('/x/app.asarfoo/bin/rg')).toBe('/x/app.asarfoo/bin/rg')
    expect(asarUnpackedPath('/x/my-app.asar/bin/rg')).toBe('/x/my-app.asar/bin/rg')
  })
})

describe('tappa 8: i motori di ricerca lanciano il rg di app.asar.unpacked, mai quello dentro l’asar', () => {
  it('il finto si comporta come l’asar vero: spawn dentro app.asar non riesce (ENOTDIR)', async () => {
    await expect(spawnRunner(fake.rgPath)(['--version'], OPTS)).rejects.toThrow(/ENOTDIR/)
  })

  it('ripgrepDir (la cartella che comando_mac mette nel PATH) è quella del rg unpacked', () => {
    expect(hostSearchEngine('darwin')!.ripgrepDir()).toBe(join(RESOURCES, 'app.asar.unpacked', dirname(RG_REL)))
  })

  it('il runner rg di searchEngine (macOS) esegue il binario unpacked, con l’argv intatto', async () => {
    const r = await hostSearchEngine('darwin')!.runners().rg(['--files', '-g', '*.pdf'], OPTS)
    expect(r.exitCode).toBe(0)
    expect(r.stdout).toBe('--files\n-g\n*.pdf\n')
  })

  it('anche senza motore (OS senza Spotlight) il runner rg è quello unpacked', async () => {
    const r = await defaultRunnersOf(null).rg(['-l', 'ebay'], OPTS)
    expect(r.exitCode).toBe(0)
    expect(r.stdout).toBe('-l\nebay\n')
  })
})
