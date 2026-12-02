// fase cartelle-mac (CM5): senza cartelle il bot CHIEDE, non fallisce — la
// proposta della cartella per la card di permesso (PURO: folderBoundary con
// una casa finta). Mai una zona segreta, la casa intera o la radice; la
// cartella che il bot propone se vale, altrimenti la prima tra Documenti,
// Scrivania e Download che esiste. «Solo questa volta» vale per il turno e
// non scrive nel DB: qui si prova che dal loop la concessione di turno passa
// agli strumenti (toolTurnFolders), senza toccare lo store.
import { describe, expect, it, beforeAll, afterAll, vi } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, realpathSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../../test-tmp'

const TMP = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-folder-ask-'))
const BASE = realpathSync.native(TMP)
const HOME = join(BASE, 'macHome')
const DATA = join(BASE, 'data')
const DOCUMENTI = join(HOME, 'Documents')
const SCRIVANIA = join(HOME, 'Desktop')
const DOWNLOAD = join(HOME, 'Downloads')
const PROGETTO = join(HOME, 'Projects', 'competitoor', 'idra')

vi.mock('../../store/db', () => ({ dataDir: () => DATA }))

const pure = await import('../folder-ask')
const ctx = { home: HOME, dataDir: DATA, realpath: (p: string): string => realpathSync.native(p) }

beforeAll(() => {
  for (const d of [DOCUMENTI, SCRIVANIA, DOWNLOAD, PROGETTO, join(HOME, 'Library', 'Mail'), join(HOME, '.ssh'), DATA]) mkdirSync(d, { recursive: true })
  symlinkSync(join(HOME, 'Library', 'Mail'), join(HOME, 'Documenti-Link'))
  writeFileSync(join(DOWNLOAD, 'fattura.pdf'), 'x')
})
afterAll(() => rmSync(TMP, { recursive: true, force: true }))

describe('CM5: la cartella proposta dalla card di permesso (passa da folderBoundary anche la proposta)', () => {
  it('senza una proposta: la prima tra Documenti, Scrivania e Download che esiste, IN PAROLE', () => {
    expect(pure.proposeFolder(null, 'cerca', ctx)).toEqual({ path: DOCUMENTI, name: 'Documents', shortPath: '~/Documents', wellKnown: 'documents', purpose: 'cerca' })
    rmSync(DOCUMENTI, { recursive: true, force: true })
    try {
      expect(pure.proposeFolder(undefined, 'leggi', ctx)).toMatchObject({ path: SCRIVANIA, wellKnown: 'desktop', purpose: 'leggi' })
    } finally {
      mkdirSync(DOCUMENTI)
    }
  })

  it('la cartella che il bot propone (il caso eBay): quella, se vale', () => {
    expect(pure.proposeFolder('~/Projects/competitoor/idra', 'cerca', ctx)).toEqual({ path: PROGETTO, name: 'idra', shortPath: '~/Projects/competitoor/idra', wellKnown: null, purpose: 'cerca' })
  })

  it('MAI una zona segreta, la casa intera, la radice, «..», un file o una cartella che non c\'è', () => {
    for (const raw of ['~', '/', '/Users', '~/Library/Mail', '~/Documenti-Link', '~/../.ssh', '~/Downloads/fattura.pdf', '~/Projects/manca', '~/.ssh']) {
      expect(pure.proposeFolder(raw, 'cerca', ctx), raw).toBeNull()
    }
  })

  it('se nessuna delle tre cartelle c\'è, niente card (null)', () => {
    const vuota = { home: join(BASE, 'casa-vuota'), dataDir: DATA, realpath: (p: string): string => realpathSync.native(p) }
    expect(pure.proposeFolder(null, 'cerca', vuota)).toBeNull()
  })

  it('le frasi per il modello: il rifiuto in parole, e la concessione di turno', () => {
    expect(pure.folderRefusedOutput('~/Documenti', 'cerca')).toMatch(/did not allow/)
    expect(pure.folderRefusedOutput('~/Documents', 'cerca')).toContain('~/Documents')
    expect(pure.folderRefusedOutput('~/Documenti', 'leggi', false)).toMatch(/did not answer/)
    expect(pure.NO_FOLDER_PROPOSAL_OUTPUT).toMatch(/cannot be linked/)
  })

  it('toolTurnFolders: le cartelle del turno passano a cerca_file e leggi_file come deps.turnFolders (mai nel DB)', async () => {
    expect(pure.toolTurnFolders({ turnFolders: [DOCUMENTI] })).toEqual({ turnFolders: [DOCUMENTI] })
    expect(pure.toolTurnFolders({})).toEqual({ turnFolders: [] })
  })
})
