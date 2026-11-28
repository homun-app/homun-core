# Per il ridisegno: gli elementi che restano come sono

Fase migrazione-catalogo (M3). Le voci che il codemod avrebbe sostituito —
stesso DOM, prova per costruzione verde — e che invece restano scritte a mano,
con il loro punto di tetto. Ogni voce dice **perché**: il ridisegno le riprende
da lì. Non si approva niente e non si cambia nessun test.

Dopo una voce rimessa a mano `--applica` non si lancia più su quel file: la
regola la sostituirebbe di nuovo. Il tetto si ricalcola con
`node scripts/migrazione/mappa.mjs --tetto`.

**Conteggio: 2 voci** (4 punti di tetto).

## Lotto 1 · impostazioni

| file:riga | l'elemento | motivo |
|---|---|---|
| `src/renderer/src/components/plugin/plugin-detail.tsx:25` | `<span className="block truncate text-title font-semibold">{humanizeSkillName(name)}</span>` | Un test cerca le classi scritte nel sorgente: `src/renderer/src/__tests__/skills-window-ritocchi.test.ts:125` (fase design, DS4) fa `toContain('text-title font-semibold">{humanizeSkillName(name)}')`. Sarebbe `<Text as="span" size="title" weight="semibold" truncate shrink={false} className="block">` (2 punti). |
| `src/renderer/src/components/plugin/catalog-preview.tsx:81` | `<span className="block truncate text-title font-semibold" data-testid="skills-catalog-preview-title">{humanizeSkillName(entry.id)}</span>` | Lo stesso test, riga 126: `toContain('text-title font-semibold" data-testid="skills-catalog-preview-title">{humanizeSkillName(entry.id)}')`. Sarebbe `<Text as="span" size="title" weight="semibold" truncate shrink={false} className="block" data-testid="skills-catalog-preview-title">` (2 punti). |

La guardia controlla un fatto di disegno (il nome della skill è il titolo del
foglio) leggendo il testo del sorgente: al ridisegno si sposta sul DOM reso.
