// fase cartelle-mac, tappa 8: la guardia di rg nell'app impacchettata.
// Il difetto (trovato dal revisore sull'app di release:local): rgPath di
// @vscode/ripgrep punta DENTRO Resources/app.asar e spawn non esegue file
// lì dentro (ENOTDIR); cerca_file e comando_mac non trovavano rg SOLO
// nell'app impacchettata, in sviluppo tutto girava. electron-builder mette il
// binario in app.asar.unpacked (asarUnpack): verify-release lo cerca lì, per
// OGNI pacchetto @vscode/ripgrep-*, e lo vuole eseguibile; altrimenti ROSSO
// col PERCORSO. Cartella finta in mkdtemp, fs vero (nessuna firma, nessuna rete).
import { afterAll, describe, expect, it } from 'vitest'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { TEST_TMP_BASE } from '../../src/test-tmp'
import { dirname, join } from 'node:path'

const { checkRipgrepUnpacked } = (await import('../verify-release.mjs')) as {
  checkRipgrepUnpacked: (o: {
    resourcesPath: string
    isExecutable?: (p: string) => boolean
  }) => { problems: string[]; binaries: string[] }
}

const ROOT = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-verify-release-ripgrep-'))
afterAll(() => rmSync(ROOT, { recursive: true, force: true }))

/**
 * Una cartella Resources finta. exec: il rg unpacked eseguibile (0o755);
 * noexec: presente ma SENZA il bit di esecuzione (0o644); none: niente.
 */
function fakeResources(mode: 'exec' | 'noexec' | 'none'): { resourcesPath: string; rg: string } {
  const resourcesPath = join(ROOT, `Homun-${Math.random().toString(36).slice(2)}.app`, 'Contents', 'Resources')
  const rg = join(resourcesPath, 'app.asar.unpacked', 'node_modules', '@vscode', 'ripgrep-darwin-arm64', 'bin', 'rg')
  mkdirSync(resourcesPath, { recursive: true })
  if (mode !== 'none') {
    mkdirSync(dirname(rg), { recursive: true })
    writeFileSync(rg, 'binario finto')
    chmodSync(rg, mode === 'exec' ? 0o755 : 0o644)
  }
  return { resourcesPath, rg }
}

describe('fase cartelle-mac, tappa 8: verify-release vuole rg fuori dall’asar, eseguibile', () => {
  it('presente ed eseguibile → nessun problema, e il percorso trovato è quello in app.asar.unpacked', () => {
    const { resourcesPath, rg } = fakeResources('exec')
    expect(checkRipgrepUnpacked({ resourcesPath })).toEqual({ problems: [], binaries: [rg] })
    expect(rg).toContain(join('app.asar.unpacked', 'node_modules', '@vscode', 'ripgrep-darwin-arm64', 'bin', 'rg'))
  })

  it('assente (niente app.asar.unpacked) → ROSSO col percorso mancante', () => {
    const { resourcesPath } = fakeResources('none')
    const r = checkRipgrepUnpacked({ resourcesPath })
    expect(r.binaries).toEqual([])
    expect(r.problems).toHaveLength(1)
    expect(r.problems[0]).toContain('rg')
    expect(r.problems[0]).toContain(join(resourcesPath, 'app.asar.unpacked', 'node_modules', '@vscode', 'ripgrep-*', 'bin', 'rg'))
  })

  it('presente ma NON eseguibile (0o644) → ROSSO col percorso del binario', () => {
    const { resourcesPath, rg } = fakeResources('noexec')
    const r = checkRipgrepUnpacked({ resourcesPath })
    expect(r.binaries).toEqual([])
    expect(r.problems).toHaveLength(1)
    expect(r.problems[0]).toContain(rg)
  })

  it('isExecutable iniettabile: falso → ROSSO anche col file a posto (la guardia guarda l’esecuzione, non solo l’esistenza)', () => {
    const { resourcesPath, rg } = fakeResources('exec')
    const r = checkRipgrepUnpacked({ resourcesPath, isExecutable: () => false })
    expect(r.binaries).toEqual([])
    expect(r.problems).toEqual([r.problems[0]])
    expect(r.problems[0]).toContain(rg)
  })
})
