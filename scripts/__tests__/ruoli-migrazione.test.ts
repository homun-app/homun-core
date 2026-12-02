// Fase migrazione-catalogo (M4a): la prova dei RUOLI (scripts/migrazione/
// ruoli.mjs) su un file d'esempio — una voce per regola — più la regola dei
// cerchi, la CLI sul repo vero e il file docs/migrazione/ruoli.json: ruoli
// dell'elenco chiuso, i 14 casi di controllo letti dal revisore, e almeno 1
// su 5 delle voci certe letta davvero.
import { describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { MOTIVI_A_MANO, RUOLI, aggiungiButtonIcon, cerchiDi, contestoDi, ruoloDi, ruoloPieno, segnaliDi, vociDi } from '../migrazione/ruoli.mjs'

const ROOT = join(import.meta.dirname, '..', '..')
const SCRIPT = join(ROOT, 'scripts', 'migrazione', 'ruoli.mjs')
const DOC = join(ROOT, 'docs', 'migrazione', 'ruoli.json')
const TUTTI = new Set([...RUOLI.pulsanti, ...RUOLI.riquadri, 'a-mano'])

// Il file d'esempio: la riga di ogni voce è fissa (la dice il commento in coda).
const ESEMPIO = [
  "import { ChevronRight, Search } from 'lucide-react'",
  "import { cn } from '@/lib/utils'",
  '',
  'export function Esempio({ attiva, on, aperto, codice }: { attiva: boolean; on: boolean; aperto: boolean; codice: string }) {',
  '  return (',
  '    <div>',
  '      <button className="flex size-7 items-center justify-center rounded-full text-muted-foreground" aria-label="Cerca" onClick={() => {}}><Search /></button>',
  '      <button role="menuitem" className="rounded-control px-2 py-1 hover:bg-sidebar-accent" onClick={() => {}}>Apri</button>',
  "      <button aria-pressed={attiva} className={cn('rounded-full border px-3 py-1 text-small', attiva && 'bg-primary text-white')}>Skill</button>",
  '      <button aria-label="Espandi" aria-expanded={aperto} className="flex size-6 items-center justify-center" onClick={() => {}}><ChevronRight /></button>',
  '      <button aria-expanded={aperto} className="w-full px-2 py-1 text-left text-muted-foreground" onClick={() => {}}>Avanzate</button>',
  '      <button className="rounded-full bg-primary px-4 py-2 text-white">Salva</button>',
  '      <button className="h-control-sm rounded-full border px-3">Annulla</button>',
  '      <button className="h-control-sm text-muted-foreground">Salta</button>',
  '      <a href="/x" className="text-primary underline">Vai</a>',
  '      <button className="flex size-8 items-center justify-center rounded-full bg-card" onClick={() => {}}>Apri</button>',
  '      <hr className="border-t border-border" />',
  '      <code className="rounded-control bg-muted px-1 font-mono">{codice}</code>',
  '      <span className="rounded-full bg-card font-mono text-muted-foreground">cron: 9:00</span>',
  '      <button role="switch" aria-checked={on} className="h-6 w-10 rounded-full bg-muted" onClick={() => {}} />',
  '      <div className="fixed inset-0 z-40 bg-black/50" />',
  '      <h2 className="rounded-surface bg-card p-2">Titolo</h2>',
  '      <div className="absolute z-50 w-64 rounded-surface bg-card shadow-soft"><RigaMenu /></div>',
  '      <span className="animate-spin" />',
  '      <span className="size-2 rounded-full bg-chart-2" />',
  '      <header className="border-b border-border bg-card p-2">testata</header>',
  '      <div className="h-px bg-border" />',
  '      <span className="rounded-full border px-2 text-caption">nuovo</span>',
  '      <div className="rounded-surface bg-muted p-2"><p>nota</p></div>',
  '      <div className="rounded-surface border bg-card p-2 shadow-soft"><p>card</p></div>',
  '      <div className="h-1 w-1/3 rounded-full bg-primary" />',
  '      <img className="rounded-surface" src="x" alt="" />',
  '      <input className="w-full rounded-control bg-muted" placeholder="Nome" />',
  '      <button aria-pressed={attiva} className="flex rounded-surface bg-card p-3" onClick={() => {}}><span>Titolo</span><span>Descrizione</span></button>',
  '      <button aria-pressed={attiva} aria-label="Rosso" className="flex size-8 items-center justify-center rounded-full" onClick={() => {}}><span className="size-5 rounded-full bg-red-500" /></button>',
  '    </div>',
  '  )',
  '}',
  ''
].join('\n')

/** La voce d'esempio alla riga n: le classi sono quelle del className, come le raccoglie mappa.json. */
const classeDi = (n: number) => (ESEMPIO.split('\n')[n - 1].match(/className="([^"]*)"/)?.[1] ?? ESEMPIO.split('\n')[n - 1].match(/cn\('([^']*)'/)?.[1] ?? '').split(/\s+/).filter(Boolean)
const voceDi = (n: number) => {
  const riga = ESEMPIO.split('\n')[n - 1]
  return { file: 'components/Esempio.tsx', riga: n, tag: riga.match(/<([a-z0-9]+)/)?.[1] ?? '', visive: classeDi(n), disposizione: [], altre: [], peso: 1, tagAMano: false }
}
const ctx = contestoDi(ESEMPIO)
const ruoloAlla = (n: number) => ruoloDi(segnaliDi(ctx, voceDi(n)))

// riga → [ruolo (pieno), certa?]
const ATTESE: Array<[number, string, boolean]> = [
  [7, 'icona', true], [8, 'riga', true], [9, 'scelta', true], [10, 'icona', true], [11, 'riga', true],
  [12, 'azione-principale', false], [13, 'azione-secondaria', false], [14, 'azione-discreta', false], [15, 'link', true],
  [17, 'separatore', true], [18, 'codice', true], [19, 'codice', true], [20, 'interruttore', true], [21, 'a-mano/fondale', true],
  [22, 'a-mano/documento', true], [23, 'sospesa', true], [24, 'indicatore', true], [25, 'indicatore', true], [26, 'separatore', true],
  [27, 'separatore', true], [28, 'etichetta', true], [29, 'incasso', true], [30, 'card', true], [31, 'indicatore', true],
  [32, 'area', false], [33, 'incasso', false], [34, 'tessera', false], [35, 'scelta', true]
]

describe('M4a — il ruolo di ogni voce (ruoli.mjs)', () => {
  it('i segnali danno il ruolo atteso, certo solo dove non lasciano dubbi', () => {
    for (const [riga, ruolo, certa] of ATTESE) {
      const esito = ruoloAlla(riga)
      expect([riga, ruoloPieno({ ruolo: esito.ruolo, 'a-mano': esito.mano })]).toEqual([riga, ruolo])
      expect([riga, esito.certa]).toEqual([riga, certa])
    }
  })

  it('solo icona è solo icona: un figlio autochiudente vale come uno con la chiusura, <Trans> è testo', () => {
    const s = segnaliDi(ctx, voceDi(7))
    expect(s.soloIcona).toBe(true)
    expect(s.icona).toBe('Search')
    const testo = contestoDi("import { Trans } from '@lingui/react/macro'\nconst x = <button className=\"flex rounded-full border\"><Trans>Salva</Trans></button>\nconst y = <button className=\"flex rounded-full border\"><Trans id=\"x\">Salva</Trans></button>\n")
    for (const n of [2, 3]) { const v = { file: 'x.tsx', riga: n, tag: 'button', visive: ['rounded-full', 'border'], disposizione: [], altre: [] }; expect(segnaliDi(testo, v).soloTesto, `riga ${n}`).toBe(true) }
  })

  it('l’elenco è chiuso: fuori dai ruoli non si esce, e a-mano vuole uno dei motivi', () => {
    for (const [riga] of ATTESE) expect(TUTTI.has(ruoloAlla(riga).ruolo ?? ''), `riga ${riga}`).toBe(true)
    expect(ruoloAlla(12).ruolo).toBe('azione-principale')
    expect(MOTIVI_A_MANO).toEqual(['documento', 'fondale', 'bolla', 'colore-bot', 'guida', 'altro'])
  })

  it('le voci: i <button> a mano, più i nativi con classi di superficie — e nient’altro', () => {
    const v = (tag: string, visive: string[], extra: Record<string, unknown> = {}) => ({ tipo: 'elemento', file: 'x.tsx', riga: 1, tag, tagAMano: ['button', 'input', 'select', 'textarea'].includes(tag), visive, disposizione: [], altre: [], ...extra })
    const voci = vociDi({ voci: [
      v('button', ['text-small']),              // il bottone a mano senza superficie: entra
      v('div', [], { disposizione: ['border'] }), // il nativo con il solo bordo: entra
      v('span', ['bg-muted', 'rounded-full']),  // entra
      v('div', ['flex']),                       // nativo senza superficie: fuori
      v('Card', ['bg-card']),                   // componente: fuori
      v('input', ['h-control']),                // input a mano senza superficie: fuori
      { ...v('div', ['bg-card']), tipo: 'cn' }  // una cn() fuori da un elemento: fuori
    ] })
    expect(voci.map((x) => x.tag)).toEqual(['button', 'div', 'span'])
  })

  it('la regola dei cerchi: nessun tondo a misura fissa con testo dentro', () => {
    const cerchi = cerchiDi([7, 16].map((n) => ({ v: voceDi(n), s: segnaliDi(ctx, voceDi(n)) })), null)
    expect(cerchi.tondi).toEqual(['components/Esempio.tsx:7', 'components/Esempio.tsx:16'])
    expect(cerchi.conTesto).toEqual(['components/Esempio.tsx:16'])
    const conButton = aggiungiButtonIcon([
      "import { Button } from '@/components/ui/button'",
      "import { X } from 'lucide-react'",
      'const a = <Button icon aria-label="Chiudi" onClick={() => {}}><X /></Button>',
      'const b = <Button icon aria-label="Apri" onClick={() => {}}>Apri</Button>',
      'const c = <Button icon aria-label="x" onClick={() => {}}>{label}</Button>',
      'const d = <Button variant="primary" onClick={() => {}}>Salva</Button>',
      ''
    ].join('\n'), 'B.tsx', { tondi: [], buttonIcon: [], conTesto: [], conEspressione: [] })
    expect(conButton.buttonIcon).toEqual(['B.tsx:3', 'B.tsx:4', 'B.tsx:5'])
    expect(conButton.conTesto).toEqual(['B.tsx:4'])
    expect(conButton.conEspressione).toEqual(['B.tsx:5'])
  })
})

describe('M4a — ruoli.json sul repo vero', () => {
  const file = readFileSync(DOC, 'utf8')
  const dati = JSON.parse(file)

  it('ruoli dell’elenco chiuso, certezza «alta» o «letta», a-mano col suo motivo', () => {
    expect(dati.voci.length).toBeGreaterThan(300)
    for (const x of dati.voci) {
      expect(TUTTI.has(x.ruolo), `${x.file}:${x.riga}`).toBe(true)
      expect(['alta', 'letta'], `${x.file}:${x.riga}`).toContain(x.certezza)
      if (x.ruolo === 'a-mano') expect(MOTIVI_A_MANO, `${x.file}:${x.riga}`).toContain(x['a-mano'])
      else expect(x['a-mano'], `${x.file}:${x.riga}`).toBeUndefined()
      expect(x.motivo.length, `${x.file}:${x.riga}`).toBeGreaterThan(8)
    }
    expect(dati.cerchi.conTesto).toEqual([])
  })

  it('i 14 casi di controllo letti dal revisore', () => {
    const casi: Array<[string, string]> = [
      ['components/Sidebar.tsx:1177', 'icona'], ['App.tsx:81', 'icona'], ['components/RightPanel.tsx:1137', 'area'],
      ['guide-model-pills.tsx:23', 'scelta'], ['settings/SettingsRow.tsx:210', 'scelta'], ['components/PluginCard.tsx:329', 'riga'],
      // Chat.tsx:750 (era 749: l'import di FolderAskCard, fase cartelle-mac CM5, ha spostato di una riga la stessa voce)
      ['GuideView.tsx:216', 'tessera'], ['BotDialogs.tsx:74', 'a-mano/colore-bot'], ['Chat.tsx:750', 'sospesa'],
      ['DocumentMarkdown.tsx:100', 'codice'], ['components/Sidebar.tsx:338', 'indicatore'], ['components/RightPanel.tsx:438', 'interruttore'],
      ['GuideComputerStep.tsx:105', 'avviso']
    ]
    for (const [dove, ruolo] of casi) {
      const v = dati.voci.find((x) => `${x.file}:${x.riga}`.endsWith(dove) || `${x.file}:${x.riga}` === dove)
      expect(v, dove).toBeDefined()
      expect([dove, ruoloPieno(v!)], `${dove}`).toEqual([dove, ruolo])
    }
  })

  it('almeno 1 su 5 delle voci certe è stato letto davvero', () => {
    const { alta, letteTraLeCerte } = dati.cifre.certezza
    expect(letteTraLeCerte).toBeGreaterThanOrEqual(Math.ceil((alta + letteTraLeCerte) / 5))
    expect(dati.cifre.certezza.daLeggere).toBe(0)
  })

  it('la CLI sul repo vero coincide col file e non scrive', () => {
    const impronta = () => createHash('sha256').update(readFileSync(DOC)).digest('hex')
    const prima = impronta()
    const esito = spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8', cwd: ROOT })
    expect(esito.stderr, esito.stderr).toBe('')
    expect(esito.status, esito.stderr).toBe(0)
    expect(esito.stdout).toContain('— coincidono')
    expect(esito.stdout).toContain('niente scritto')
    expect(impronta()).toEqual(prima)
  })
})
