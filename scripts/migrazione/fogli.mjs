// Fase migrazione-catalogo (M4a): I FOGLI PER RUOLO, da guardare nel browser.
// Solo presentazione: i numeri sono quelli di ritagli.mjs (le voci di
// ruoli.json, coi ritagli e le misure letti dal DOM). Una pagina per ruolo,
// con tutti i ritagli in griglia; in testa la tabella delle misure DIVERSE
// dentro quel ruolo, con quante voci per valore.
import { RUOLI } from './ruoli.mjs'

/** Che cosa intende la spec per ogni ruolo (l'elenco chiuso di M4a). */
export const DESCRIZIONI = {
  'azione-principale': "l'azione da fare adesso: piena, in tinta",
  'azione-secondaria': 'le altre azioni: testo con un bordo o un fondo',
  'azione-discreta': 'testo grigio, anche con ← o ›',
  link: 'un testo che porta altrove',
  icona: 'solo icona, con aria-label; anche acceso/spento',
  scelta: 'pillole o segmenti con aria-pressed, role=radio o stato attivo; chip filtro',
  riga: 'la riga intera cliccabile di elenco, menu, navigazione o indice; anche espandi/chiudi una sezione',
  tessera: 'grande, selezionabile, con mascotte, logo o titolo e descrizione',
  area: 'avvolge una mascotte, una card o un\'immagine, senza aspetto proprio',
  sospesa: 'menu, popover, finestra, avviso flottante, campo di scrittura sospeso',
  card: 'una card',
  incasso: 'un riquadro grigio dentro la pagina',
  codice: 'codice, in linea o a blocco',
  etichetta: 'un’etichetta (Tag)',
  avviso: 'un avviso: errore, attesa, riuscito',
  indicatore: 'pallino di stato, contatore, barra di avanzamento, passi, segnaposto di caricamento',
  interruttore: 'un interruttore',
  separatore: 'un filetto, una testata o un piede con la linea',
  'a-mano': 'resta scritto a mano: documento, fondale, bolla, colore del bot, guida, altro'
}
const ORDINE = [...RUOLI.pulsanti, ...RUOLI.riquadri, ...RUOLI['a-mano'].map((m) => `a-mano/${m}`), 'a-mano/altro']

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const slug = (ruolo) => ruolo.replace(/\//g, '-')
const pagina = (titolo, corpo) => `<!doctype html><html lang="it"><meta charset="utf-8"><title>${esc(titolo)}</title><style>${CSS}</style><body>${corpo}</body></html>`
const CSS = 'body{margin:24px;max-width:1500px;background:#fafafa;color:#1c1c1f;font:14px -apple-system,Helvetica,sans-serif}h1{font-size:22px;margin:0 0 4px}p{margin:4px 0}.nota{color:#555}table{border-collapse:collapse;margin:8px 0 16px}td,th{border:1px solid #d9d9de;padding:4px 10px;text-align:left;font-size:13px;vertical-align:top}th{background:#f0f0f3}.griglia{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:14px}.voce{background:#fff;border:1px solid #d9d9de;border-radius:8px;padding:10px}.voce.letta{border-color:#8ab4f8}.voce img{display:block;max-width:100%;height:auto;background:repeating-conic-gradient(#eee 0 25%,#fff 0 50%) 0 0/16px 16px;border:1px solid #e4e4e8}.voce small{display:block;color:#333;margin-top:6px;font:12px ui-monospace,monospace;line-height:1.45}.pillola{display:inline-block;border-radius:999px;padding:0 8px;font-size:12px;border:1px solid #c9c9d0;background:#f0f0f3}'

/** Le misure di una voce: «h 32 · pad 6px 12px · r 8px · font 13px · fondo #fff». */
export const rigaMisure = (m) => (m ? `h ${m.altezza} · pad ${m.padding} · r ${m.raggio} · font ${m.font} · fondo ${m.fondo}` : 'mai vista in una scena')

/** Le misure DIVERSE dentro un gruppo di voci: per ciascuna, i valori con quante voci (dal più usato). */
export function misureDiverse(voci) {
  const campi = [['altezza', 'Altezze'], ['padding', 'Padding'], ['raggio', 'Raggi'], ['font', 'Font'], ['fondo', 'Fondi']]
  return campi.map(([campo, nome]) => {
    const conteggio = new Map()
    for (const v of voci) { const x = v.misure?.[campo] ?? '—'; conteggio.set(x, (conteggio.get(x) ?? 0) + 1) }
    return { misura: nome, valori: [...conteggio].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])) }
  }).filter((m) => m.valori.length)
}

const celle = (valori) => valori.map(([x, n]) => `<td>${esc(x)}<br><small>${n}</small></td>`).join('')
/** La descrizione del ruolo; per «a-mano/<motivo>» quella di a-mano. */
export const descrizione = (ruolo) => DESCRIZIONI[ruolo.startsWith('a-mano/') ? 'a-mano' : ruolo] ?? ''
const tabellaMisure = (voci) => {
  const righe = misureDiverse(voci)
  if (!righe.length) return ''
  const colonne = Math.max(...righe.map((r) => r.valori.length))
  return `<table><tr><th>misura</th>${Array.from({ length: colonne }, (_, i) => `<th>valore · voci</th>`).join('')}</tr>${righe.map((r) => `<tr><th>${r.misura}</th>${celle(r.valori)}</tr>`).join('')}</table>`
}
const scheda = (v) => `<figure class="voce ${v.certezza}">${v.png ? `<a href="ritagli/${esc(v.png)}" target="_blank"><img loading="lazy" src="ritagli/${esc(v.png)}" alt="${esc(v.file)}:${v.riga}"></a>` : '<p class="nota">mai vista in una scena: niente ritaglio</p>'}<small><b>${esc(v.file)}:${v.riga}</b> · &lt;${esc(v.tag)}&gt; · ${esc(v.ruoloPieno)} · <span class="pillola">${esc(v.certezza)}</span><br>${esc(rigaMisure(v.misure))}<br>${esc(v.motivo)}<br>${v.scene.length} ${v.scene.length === 1 ? 'scena' : 'scene'}: ${esc(v.scene.join(', '))}</small></figure>`

/**
 * Le pagine: `index.html` con l'elenco dei ruoli (voci, punti, quante viste e
 * le misure diverse), una per ruolo, e `non-viste.html` per le voci mai viste
 * in una scena. `dati.voci` hanno file, riga, tag, ruoloPieno, certezza,
 * motivo, punti, scene, misure, png.
 */
export function pagineDeiFogli(dati) {
  const perRuolo = new Map()
  for (const v of dati.voci) { const k = v.ruoloPieno ?? v.ruolo; if (!perRuolo.has(k)) perRuolo.set(k, []); perRuolo.get(k).push(v) }
  const ruoli = [...perRuolo.keys()].sort((a, b) => ORDINE.indexOf(a) - ORDINE.indexOf(b))
  const nonViste = dati.voci.filter((v) => v.scene.length === 0)
  const pagine = {}
  for (const ruolo of ruoli) {
    const voci = perRuolo.get(ruolo).sort((a, b) => a.file.localeCompare(b.file) || a.riga - b.riga)
    pagine[`ruolo-${slug(ruolo)}.html`] = pagina(`M4a · ${ruolo}`, [
      `<h1>${esc(ruolo)} — ${voci.length} voci · ${voci.reduce((s, v) => s + v.punti, 0)} punti di tetto · viste in una scena ${voci.length - voci.filter((v) => !v.scene.length).length}</h1>`,
      `<p class="nota">${esc(descrizione(ruolo))}. Ogni ritaglio è l'elemento vero nella sua scena (margine 8 px, scala 2): il click apre il PNG intero.</p>`,
      `<h2>Le misure diverse dentro il ruolo</h2>${tabellaMisure(voci.filter((v) => v.misure)) || '<p class="nota">nessuna voce vista: niente misure.</p>'}`,
      `<h2>I ritagli</h2><div class="griglia">${voci.map(scheda).join('')}</div>`
    ].join(''))
  }
  const totale = dati.voci.reduce((s, v) => s + v.punti, 0)
  pagine['index.html'] = pagina('M4a · i fogli per ruolo', [
    `<h1>I ritagli veri, per ruolo — ${dati.voci.length} voci, ${totale} punti di tetto</h1>`,
    `<p class="nota">Generati da <code>scripts/migrazione/ritagli.mjs</code> il ${esc(dati.quando)}. Viste in almeno una scena: <b>${dati.voci.length - nonViste.length}</b> voci (${totale - nonViste.reduce((s, v) => s + v.punti, 0)} punti) · mai viste: <a href="non-viste.html">${nonViste.length}</a>.</p>`,
    `<table><tr><th>ruolo</th><th>voci</th><th>punti</th><th>viste</th><th>misure diverse (valore · voci)</th></tr>${ruoli.map((r) => {
      const voci = perRuolo.get(r), viste = voci.filter((v) => v.misure)
      const misure = misureDiverse(viste).map((m) => `<b>${m.misura}</b> ${m.valori.slice(0, 6).map(([x, n]) => `${esc(x)} <small>(${n})</small>`).join(' · ')}${m.valori.length > 6 ? ` · +${m.valori.length - 6}` : ''}`).join('<br>')
      return `<tr><td><a href="ruolo-${slug(r)}.html">${esc(r)}</a><br><small>${esc(descrizione(r))}</small></td><td>${voci.length}</td><td>${voci.reduce((s, v) => s + v.punti, 0)}</td><td>${viste.length}</td><td>${misure || '—'}</td></tr>`
    }).join('')}</table>`
  ].join(''))
  pagine['non-viste.html'] = pagina('M4a · le voci mai viste', [
    `<h1>Le voci mai viste in una scena — ${nonViste.length}</h1>`,
    `<p class="nota">Non compaiono in nessuna delle scene aperte (stati che la galleria non mostra: menu chiusi, errori, larghezze altre), oppure stanno fuori dalla finestra. Per il ridisegno si guardano nel codice.</p>`,
    `<table><tr><th>voce</th><th>ruolo</th><th>punti</th><th>perché</th></tr>${nonViste.sort((a, b) => a.file.localeCompare(b.file) || a.riga - b.riga).map((v) => `<tr><td>${esc(v.file)}:${v.riga} &lt;${esc(v.tag)}&gt;</td><td><a href="ruolo-${slug(v.ruoloPieno ?? v.ruolo)}.html">${esc(v.ruoloPieno ?? v.ruolo)}</a></td><td>${v.punti}</td><td>${esc(v.motivo)}</td></tr>`).join('')}</table>`
  ].join(''))
  return pagine
}
