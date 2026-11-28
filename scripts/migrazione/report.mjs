// Fase migrazione-catalogo (M0): la pagina docs/migrazione/mappa.md a partire
// dai dati della mappa. Solo presentazione: i numeri sono quelli di mappa.mjs.
/** Il nome dell'oggetto del catalogo com'è scritto nel sorgente: `Text size="small" tone="muted"`. */
const nomeDi = (oggetto, etichetta) => [oggetto, etichetta].filter(Boolean).join(' ') || '(senza nome)'

export function report(mappa) {
  const c = mappa.cifre
  const pct = (n) => `${((100 * n) / mappa.totale).toFixed(1)}%`
  const righe = []
  const r = (s = '') => righe.push(s)
  const esempio = (e, tag) => (tag ? `${e} · <${tag}>` : e)
  const tags = (g) => Object.entries(g.tag).sort((a, b) => b[1] - a[1]).map(([t, n]) => `${t === '—' ? t : `<${t}>`} ${n}`).slice(0, 3).join(' · ')
  /** La colonna «catalogo»: gli oggetti identici (su quante voci); se non c'è nessuno, il vicino («quasi»: stesse classi visive, porta in più solo disposizione), altrimenti «manca». */
  const catalogo = (g) => {
    const { coperte, identiche, vicine } = g.catalogo
    if (coperte) {
      const mostrati = identiche.slice(0, 2)
      const copertiDaiMostrati = mostrati.reduce((s, [, n]) => s + n, 0)
      return `${mostrati.map(([nome, n]) => `**${nome}** (${n}/${g.numero})`).join(' · ')}${coperte > copertiDaiMostrati ? ` · ${coperte} in tutto` : ''}`
    }
    const nudo = 'visive' in g && !g.visive.length
    if (nudo) return `«manca» — il nudo <${g.tag}>: ogni oggetto ci mette le sue classi`
    return `«manca»${vicine.length ? ` — quasi: ${vicine.slice(0, 1).map(([nome, n]) => `${nome} (${n})`).join('')}` : ''}`
  }

  r('# La mappa del tetto (fase migrazione-catalogo, M0)')
  r()
  r(`Generata da \`scripts/migrazione/mappa.mjs --scrivi\` il ${mappa.generata.data.slice(0, 10)} da HEAD \`${mappa.generata.commit}\`: non si edita a mano, si rigenera. I dati completi — ogni voce con file, riga, tag, classi e forma del className — sono in \`mappa.json\`, accanto.`)
  r()
  r('Conta con le **stesse regole della guardia** (`src/__tests__/guardie/tetto-regole.ts`, importate): la somma per file coincide con `tetto-ui.json`, e lo script esce con 1 se non coincide.')
  r()
  r('## Le cifre')
  r()
  r(`- **totale ${mappa.totale}** (= \`tetto-ui.json\`): ${c.classiVisive} classi visive + ${c.tagAMano} tag scritti a mano + ${c.inCommento} occorrenze in un commento (la guardia conta gli elementi veri, con l’AST: da M1+M2 devono essere zero)`)
  r(`- classi visive **statiche ${c.classiStatiche} (${pct(c.classiStatiche)})** · **dinamiche ${c.classiDinamiche} (${pct(c.classiDinamiche)})**`)
  r(`- ${c.elementi} voci (elementi con classi visive o con un tag a mano) in ${c.combinazioni} combinazioni distinte di classi visive`)
  r(`- **copertura del tetto**: prime 10 combinazioni **${pct(c.copertura[10])}** (${c.copertura[10]}) · prime 20 **${pct(c.copertura[20])}** (${c.copertura[20]}) · prime 40 **${pct(c.copertura[40])}** (${c.copertura[40]})`)
  r()
  r('## Per area')
  r()
  r('| area | tetto | quota | classi statiche | classi dinamiche | tag a mano | voci | file |')
  r('|---|---:|---:|---:|---:|---:|---:|---:|')
  for (const a of mappa.aree) r(`| ${a.nome} | ${a.tetto} | ${pct(a.tetto)} | ${a.statiche} | ${a.dinamiche} | ${a.tagAMano} | ${a.voci} | ${a.file} |`)
  r(`| **totale** | **${mappa.aree.reduce((s, a) => s + a.tetto, 0)}** | 100% | ${mappa.aree.reduce((s, a) => s + a.statiche, 0)} | ${mappa.aree.reduce((s, a) => s + a.dinamiche, 0)} | ${mappa.aree.reduce((s, a) => s + a.tagAMano, 0)} | ${mappa.aree.reduce((s, a) => s + a.voci, 0)} | ${mappa.aree.reduce((s, a) => s + a.file, 0)} |`)
  r()
  for (const a of mappa.aree) r(`- **${a.nome}**: ${a.files.map((f) => `${f.file} (${f.tetto})`).join(', ')}`)
  r()
  r('## Le 40 combinazioni più frequenti')
  r()
  r('`n` è quante voci hanno quell’insieme di classi visive; `tetto` quanto pesano nel totale; `tag` i tre tag più frequenti fra quelle voci. In **catalogo** l’oggetto di `components/ui/` che già rende lo stesso tag con quelle classi, **identico** (quante voci su n); se nessuno è identico, «manca» — e *quasi* l’oggetto che rende le stesse classi visive sullo stesso tag ma porta in più solo classi di disposizione (in parentesi: quali, e su quante voci).')
  r()
  r('| # | classi visive | n | tetto | file | tag | esempio | catalogo |')
  r('|---:|---|---:|---:|---:|---|---|---|')
  mappa.combinazioni.slice(0, 40).forEach((g, i) => r(`| ${i + 1} | \`${g.chiave}\` | ${g.numero} | ${g.peso} | ${g.file.length} | ${tags(g)} | ${esempio(g.esempio, g.esempioTag)} | ${catalogo(g)} |`))
  const oltre = mappa.combinazioni[40]?.peso ?? 0
  r()
  const somma = (f) => mappa.combinazioni.reduce((s, g) => s + f(g), 0)
  const vociConClassi = somma((g) => g.numero)
  r(`Le combinazioni sono ${c.combinazioni}: dalla quarantunesima ogni insieme pesa ${oltre} punti al massimo; le prime 40 sono ${mappa.combinazioni.slice(0, 40).reduce((s, g) => s + g.numero, 0)} voci su ${vociConClassi}.`)
  r()
  r(`Sull’intero tetto le voci con classi visive **identiche** a un oggetto del catalogo sono ${somma((g) => g.catalogo.coperte)} su ${vociConClassi} (${pct(somma((g) => g.catalogo.pesoCoperte))} del tetto, ${somma((g) => g.catalogo.pesoCoperte)} punti); quelle a cui manca solo la disposizione («quasi») ${somma((g) => g.catalogo.quasi)} (${pct(somma((g) => g.catalogo.pesoQuasi))}, ${somma((g) => g.catalogo.pesoQuasi)} punti); «manca» ${somma((g) => g.catalogo.mancano)}.`)
  r()
  r('## I tag a mano')
  r()
  const perTag = {}
  for (const g of mappa.tagAMano) perTag[g.tag] = (perTag[g.tag] ?? 0) + g.numero
  r(`${Object.entries(perTag).sort((a, b) => b[1] - a[1]).map(([t, n]) => `<${t}> **${n}**`).join(' · ')} — ${c.tagAMano} in tutto, in ${mappa.tagAMano.length} combinazioni di tag e classi.`)
  r()
  r('Raggruppati come le combinazioni, per tag e classi visive (le prime 40). Senza classi visive resta il solo tag.')
  r()
  r('| # | tag | classi visive | n | file | esempio | catalogo |')
  r('|---:|---|---|---:|---:|---|---|')
  mappa.tagAMano.slice(0, 40).forEach((g, i) => r(`| ${i + 1} | \`${g.tag}\` | ${g.visive.length ? `\`${g.chiave}\`` : '—'} | ${g.numero} | ${g.file.length} | ${esempio(g.esempio, g.tag)} | ${catalogo(g)} |`))
  r()
  r('## Fuori dal conteggio della guardia')
  r()
  r(`Dentro un className o una cn() la guardia conta tutto (da M1+M2 legge l’AST: anche le classi scritte come espressioni): ${c.nonContate} classi visive restano fuori da lì, e devono essere zero. Fuori da className e cn restano fino a ${c.nonViste} classi — costanti, tabelle di varianti, clsx, e qualche selettore CSS che sembra una classe: una stima per eccesso. Non entrano in questa fase: il tetto non le vedrà scendere.`)
  r()
  r(`File con qualcosa fuori dal conteggio (classi non contate in className/cn · non viste · in commento): ${mappa.fuori.perFile.map((f) => `${f.file} (${f.nonContate} · ${f.nonViste} · ${f.inCommento})`).join(', ')}.`)
  r()
  r('## Come si legge')
  r()
  r('- **voce**: un elemento JSX con classi visive (o con un tag scritto a mano), oppure una `cn(…)` che non sta nel className di nessun elemento. Ha il tag, la riga, le classi visive (l’insieme ordinato: è la combinazione), quelle di disposizione e le altre a parte.')
  r('- **statico**: `className="…"`, un template senza espressioni, o `cn(…)` di sole stringhe fisse. **dinamico**: tutto il resto (condizioni, variabili, il className del chiamante).')
  r('- **catalogo**: **identico** = l’oggetto rende lo stesso tag e tutte le sue classi ci sono già sull’elemento: sostituirlo lascia lo stesso DOM (le classi visive escono dal className, quelle di disposizione restano). Il tag conta: l’oggetto deve renderlo — col suo tag di default o con una prop che lo sceglie (`Text` dal M1 con `as`: il nome dice `as="span"`). *quasi* = stesse classi visive sullo stesso tag, ma l’oggetto porta in più solo classi di disposizione (le legge in parentesi): la regola «stesse classi» non è rispettata, decide il revisore. «manca» = nessun oggetto produce quelle classi visive col suo tag. Le classi degli oggetti sono quelle vere, valutate dal sorgente di `components/ui/` con `cn` e `cva` reali: mai indovinate.')
  r('- **aree**: i lotti di M3. «chat e card» è ciò che non è elencato altrove (compresi pannello destro, guida, computer, memoria); l’elenco dei file di ogni area sta sopra e in `AREE` dentro `scripts/migrazione/mappa.mjs`.')
  r()
  const letti = mappa.catalogo.filter((o) => o.prodotti.length)
  r(`**Il catalogo letto**: ${letti.length} oggetti, ${letti.reduce((s, o) => s + o.prodotti.length, 0)} prodotti (oggetto × varianti): ${letti.map((o) => `${o.nome} (${o.prodotti.length})`).join(', ')}.`)
  r()
  const nonLetti = mappa.catalogo.filter((o) => o.stato === 'non letto' || o.stato === 'parziale')
  r(`**Non letti** (${nonLetti.length}): ${nonLetti.map((o) => `${o.nome} — ${o.motivo}`).join('; ') || 'nessuno'}.`)
  r()
  const senza = mappa.catalogo.filter((o) => !o.prodotti.length && o.stato !== 'non letto')
  r(`Senza className sull’elemento che rendono (${senza.length}): ${senza.map((o) => o.nome).join(', ')}.`)
  r()
  return `${righe.join('\n')}\n`
}
