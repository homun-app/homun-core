// fase cartelle-mac (CM1): la sezione «Cartelle» del foglio «Impostazioni del
// bot» — il CONTRATTO reso in node (componente VERO, props iniettate). Cosa
// mostra (nome, percorso abbreviato, permesso), come si toglie (un bottone
// solo icona, con l'aria-label che nomina la cartella), lo stato vuoto e il
// rifiuto del daemon; e SOLO catalogo ui/: in BotFolders.tsx il tetto è zero
// (nessun tag a mano, nessuna classe visiva).
import './render-helper-install'
import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { renderHtml, parseHtml, findAll, textOf, accessibleName, type HtmlNode } from './render-helper'
import { violazioniDi } from '../../../__tests__/guardie/tetto-regole'
import type { BotFoldersProps } from '../components/BotFolders'

const { BotFoldersSection } = await import('../components/BotFolders')

const FOLDERS: NonNullable<BotFoldersProps['folders']> = [
  { path: '/Users/test/Documenti/Fatture', name: 'Fatture', shortPath: '~/Documenti/Fatture', mode: 'read', addedAt: 1 },
  { path: '/Users/test/Projects/competitoor', name: 'competitoor', shortPath: '~/Projects/competitoor', mode: 'write', addedAt: 2 }
]
const noop = (): void => undefined
const render = (props: Partial<BotFoldersProps>): HtmlNode => parseHtml(renderHtml(createElement(BotFoldersSection, { folders: null, onLink: noop, onRemove: noop, onMode: noop, ...props })))
const byTestid = (root: HtmlNode, id: string): HtmlNode[] => findAll(root, (n) => n.attrs['data-testid'] === id)
/** Il testo delle <option> scelte (React segna il selected del <select value>). */
const selectedOf = (select: HtmlNode): string[] => findAll(select, (n) => n.tag === 'option' && 'selected' in n.attrs).map(textOf)

describe('CM1: la sezione «Cartelle» del foglio «Impostazioni del bot»', () => {
  it('due cartelle: due righe con nome, percorso abbreviato e il permesso scelto (una in lettura, una in scrittura)', () => {
    const tree = render({ folders: FOLDERS })
    const rows = byTestid(tree, 'bot-folder')
    expect(rows).toHaveLength(2)
    for (const [i, f] of FOLDERS.entries()) {
      const t = textOf(rows[i]!)
      for (const piece of [f.name, f.shortPath, 'Solo lettura', 'Lettura e scrittura']) expect(t, piece).toContain(piece)
    }
    const modes = byTestid(tree, 'bot-folder-mode')
    expect(modes.map((m) => m.tag)).toEqual(['select', 'select'])
    expect(selectedOf(modes[0]!)).toEqual(['Solo lettura'])
    expect(selectedOf(modes[1]!)).toEqual(['Lettura e scrittura'])
    // il nome accessibile del permesso dice a quale cartella si riferisce
    expect(accessibleName(modes[0]!)).toBe('Il permesso su Fatture')
  })

  it('«togli» è un bottone SOLO ICONA, con l’aria-label che nomina la cartella', () => {
    const tree = render({ folders: FOLDERS })
    const removes = byTestid(tree, 'bot-folder-remove')
    expect(removes).toHaveLength(2)
    for (const [i, r] of removes.entries()) {
      expect(r.tag).toBe('button')
      expect(textOf(r)).toBe('') // nessun testo: solo l'icona
      expect(findAll(r, (n) => n.tag === 'svg')).toHaveLength(1)
      expect(accessibleName(r)).toBe(`Togli ${FOLDERS[i]!.name}`)
    }
  })

  it('«Collega una cartella» è il bottone dell’intestazione, sempre presente (anche a sezione vuota)', () => {
    const con = byTestid(render({ folders: FOLDERS }), 'bot-folder-add')
    const senza = byTestid(render({ folders: [] }), 'bot-folder-add')
    for (const b of [con[0]!, senza[0]!]) {
      expect(b.tag).toBe('button')
      expect(textOf(b)).toBe('Collega una cartella')
    }
    // sta nella riga del titolo «Cartelle»
    const section = byTestid(render({ folders: [] }), 'bot-sheet-folders')[0]!
    expect(findAll(section, (n) => n.tag === 'h2').map(textOf)).toEqual(['Cartelle'])
  })

  it('senza cartelle: lo stato vuoto in parole, niente righe né permessi', () => {
    const tree = render({ folders: [] })
    expect(byTestid(tree, 'bot-folder')).toEqual([])
    expect(byTestid(tree, 'bot-folder-mode')).toEqual([])
    expect(textOf(byTestid(tree, 'bot-folders-empty')[0]!)).toBe('Nessuna cartella: il bot non cerca né legge i file del Mac.')
  })

  it('null = sta caricando; il rifiuto del daemon si mostra com’è, in rosso', () => {
    expect(byTestid(render({ folders: null }), 'bot-folders-empty')).toEqual([])
    expect(textOf(render({ folders: null }))).toContain('caricamento…')
    const tree = render({ folders: [], error: '«~/.ssh» è una zona privata (chiavi, password, profili del browser, posta): resta chiusa anche dentro una cartella collegata.' })
    const err = byTestid(tree, 'bot-folder-error')[0]!
    expect(textOf(err)).toMatch(/^«~\/\.ssh» è una zona privata/)
    expect((err.attrs.class ?? '').split(/\s+/)).toContain('text-destructive')
    // senza rifiuto niente riga d’errore
    expect(byTestid(render({ folders: FOLDERS }), 'bot-folder-error')).toEqual([])
  })

  it('SOLO catalogo ui/: in BotFolders.tsx nessun tag a mano e nessuna classe visiva (il tetto non sale)', () => {
    const src = readFileSync(fileURLToPath(new URL('../components/BotFolders.tsx', import.meta.url)), 'utf8')
    expect(violazioniDi(src)).toBe(0)
    // i pezzi con cui è composta: del catalogo, nessuna icona lucide scritta a mano con la sua misura
    expect(src).toMatch(/from '\.\/ui\/section'/)
    expect(src).toMatch(/from '\.\/ui\/flat-list'/)
    expect(src).toMatch(/from '\.\/ui\/button'/)
    expect(src).not.toMatch(/className="[^"]*size-/)
  })
})
