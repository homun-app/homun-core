#!/usr/bin/env node
// F1 (fase fondamenta): LA GALLERIA VISIVA — regressione visiva pixel per
// pixel. Avvia l'app VERA da out/ con lo stesso ambiente delle sonde (dati
// temporanei, HOME finta, modello finto su 127.0.0.1, Composio finto, e da
// fase isolamento-locale l'Ollama FINTO — mai quello del Mac — il
// motore sonda.mjs), apre una lista fissa di SCENE (le pagine della sonda di
// design, in scripts/lib/scene.mjs, più la pagina dei componenti di F2), le
// cattura via CDP e le confronta con le immagini approvate.
//
//   node scripts/galleria.mjs [--solo id1,id2] [--approva id1,id2|tutte] [--esatto] [--riproduci-focus]
//
// Determinismo (la condizione perché il confronto abbia senso):
//   · orologio fermo nel renderer (Date e Date.now fissati a 2026-11-20T10:00:00Z);
//   · animazioni e transizioni spente e cursore di testo nascosto, col foglio
//     di stile iniettato SOLO dalla galleria (foglioGalleria del motore);
//   · attesa di document.fonts.ready e di due requestAnimationFrame (s.cattura);
//   · attesa su condizione, non a tempo (attendiRete, attendiStabile);
//   · la SCENA FERMA prima dello scatto per le scene che leggono (fase
//     cartelle-mac, tappa 7: lib/galleria-ferma.mjs) — la firma della scena
//     uguale per due frame consecutivi, e uguale ancora SUBITO DOPO;
//   · il FOCUS (fase prove-rilascio, tappa 1d): quello della scena passata si
//     toglie a focus FERMO, dopo la chiusura di ciò che aveva aperto e prima
//     di aprire la scena nuova — il fuoco lo decide la scena che si apre; e
//     l'elemento a fuoco entra nella firma di OGNI scena, letta prima e dopo
//     lo scatto; --riproduci-focus dà sempre la corsa che metteva l'anello
//     di focus in chat-chiaro;
//   · la scala del dispositivo forzata a 1 (--force-device-scale-factor=1, in
//     lib/galleria-interruttori.mjs): la cattura non dipende dallo schermo
//     collegato (fase prove-rilascio, tappa 1c);
//   · le barre di scorrimento CLASSICHE sempre (--disable-features=
//     OverlayScrollbar, nella stessa lista), verificate nella pagina prima
//     della prima scena: una textarea senza larghezza riserva alla barra 15 px
//     con le classiche e 16 con quelle a sovrapposizione, e lo stile lo decide
//     macOS dal mouse collegato (fase prove-rilascio, tappa 1e);
//   · se un pezzo resta variabile si MASCHERA (MASCHERE qui sotto) — un
//     selettore coperto da un rettangolo pieno prima del confronto, col
//     motivo scritto accanto; le maschere sono elencate nel REPORT.
//
// Il confronto (fase prove-rilascio, PR1): come un occhio, non come cmp —
// lib/galleria-confronto.mjs (l'algoritmo di pixelmatch, portato a mano): una
// scena passa solo con 0 pixel VERI diversi; i pixel che cambiano per
// l'antialiasing NON contano. Dimensioni diverse = diversa. Per ogni scena
// diversa: galleria/.diff/<nome>.png con tre pannelli (approvata | nuova |
// differenza: i VERI in rosso, l'antialiasing in giallo tenue) e
// .diff/index.html; la riga dice «diversa N px (+M di antialiasing)».
// --esatto: il confronto di prima (magick compare -metric AE -fuzz 1%),
// invariato, per chi lo vuole.
// --riproduci-focus: il RIPRODUTTORE della corsa del focus (lib/galleria-ferma.mjs):
//   in ogni documento nuovo il main si intasa quando la chat monta, così il
//   clic del setup («Chiudi il pannello») cade mentre l'init del renderer sta
//   ancora leggendo ui.rightPanel — e il pannello si riapre sempre (il 4/12,
//   senza: 0 su 24; con: 10 su 10 chat-chiaro diversa, l'anello sul bottone).
//   Col focus tolto dopo la chiusura della scena passata (tappa 1d) lo stesso
//   comando dà 10 su 10 uguali: la corsa c'è ancora, l'anello non entra più.
// Esce con 1 se una scena è diversa, manca, o è nuova senza immagine approvata.
// NON si approva mai in automatico: --approva copia e STAMPA l'elenco delle
// scene, che va in un commit con il motivo.
// Catture PNG alla scala 1 senza metadati (magick -strip). Le approvate stanno
// in galleria/approvate/ (peso totale ≤ 15 MB, controllato a fine corsa).
// K1 (fase conversione-chat): le sezioni «Card in chat» della pagina dei
// componenti (componenti-card-*) sono IL PRIMA di ogni card della chat, prima
// della conversione al catalogo: si approvano qui e non si toccano più finché
// le tappe K2–K5 non le riconvertono. Le scene SEMINATE (GALLERIA_PAGES in
// scene.mjs, oggi chat-squadra-coda) nascono da dati scritti nel DB dell'app
// di prova solo per loro: vedi ricaricaRenderer.
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync, existsSync, copyFileSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { avviaSonda, ROOT, messaggioTentativiLocali } from './lib/sonda.mjs'
import { applicaApprovazione, pianoApprovazione } from './lib/galleria-approva.mjs'
import { INTERRUTTORI_GALLERIA, SPESSORE_BARRA_CLASSICA, controlloBarreClassiche, leggiSpessoreBarra } from './lib/galleria-interruttori.mjs'
import { confrontaPng, scriviPng, testoEsito } from './lib/galleria-confronto.mjs'
import { ENTRO_FERMA, ENTRO_FUOCO, TENTATIVI_SCATTO, attendiFuocoFermo, attendiScenaFerma, azzeraFuoco, esitoFuoco, esitoScatto, leggiFirma, leggiFuoco, riproduttoreFocus } from './lib/galleria-ferma.mjs'
import { PAGES, GALLERIA_PAGES, NOMI, preparaDeterministica, closeOverlays, openPage, openOverlay, ISTANTE_FERMO } from './lib/scene.mjs'
import { modelloFinto } from './lib/modello-finto.mjs'
import { MODELLI_OLLAMA_FINTO, ollamaFinto } from './lib/servizio-locale-finto.mjs'

const MAGICK = '/opt/homebrew/bin/magick'
/** Il carattere delle etichette dei pannelli (un carattere di sistema: magick qui non ne ha uno configurato). */
const CARATTERE = '/System/Library/Fonts/Helvetica.ttc'
const GALLERIA = join(ROOT, 'galleria')
const APPROVATE = join(GALLERIA, 'approvate')
const CATTURE = join(GALLERIA, '.catture')
const DIFF = join(GALLERIA, '.diff')
for (const d of [APPROVATE, CATTURE, DIFF]) mkdirSync(d, { recursive: true })

const argv = process.argv.slice(2)
const argValue = (flag) => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : undefined)
/** --app: l'app da avviare (package.json + out/; default: questo repo) — la prova ROSSA sulla base la passa. */
const APP_DIR = resolve(argValue('--app') ?? ROOT)
const SOLO = argValue('--solo')?.split(',').map((x) => x.trim()).filter(Boolean) ?? null
const APPROVA = argValue('--approva')
const approvaSet = APPROVA === 'tutte' ? 'tutte' : APPROVA?.split(',').map((x) => x.trim()).filter(Boolean) ?? null
// --esatto: il confronto di PRIMA (magick compare -metric AE -fuzz 1%) al posto di quello nuovo
const ESATTO = argv.includes('--esatto')
// il RIPRODUTTORE della corsa del focus (lib/galleria-ferma.mjs): l'init del
// renderer riapre il pannello che il setup ha appena chiuso, sempre
const RIPRODUCI_FOCUS = argv.includes('--riproduci-focus')

// --foglio: il FOGLIO DI CONTROLLO delle approvate — tutte in miniatura a
// gruppi (coi nomi), il click apre l'immagine intera. Serve a GUARDARSELE
// davvero, una per una: niente «nessun difetto» per gruppi interi.
if (argv.includes('--foglio')) {
  const idDi = (nome) => nome.replace(/\.png$/, '').replace(/-(chiaro|scuro)(-900)?$/, '')
  const gruppoDi = (id) => id === 'guida' ? 'Guida' : id.startsWith('componenti-') ? 'Componenti' : [...PAGES, ...GALLERIA_PAGES].find((p) => p.id === id)?.group ?? 'Altre'
  const ordine = ['Guida', 'Chat', 'Menu', 'Dialoghi', 'Barra', 'Plugin', 'Libreria', 'Approvazioni', 'Attività', 'Impostazioni', 'Componenti', 'Altre']
  const gruppi = new Map()
  for (const f of readdirSync(APPROVATE).filter((f) => f.endsWith('.png')).sort()) {
    const g = gruppoDi(idDi(f))
    if (!gruppi.has(g)) gruppi.set(g, [])
    gruppi.get(g).push(f)
  }
  writeFileSync(join(DIFF, 'foglio.html'), [
    '<!doctype html><meta charset="utf-8"><title>galleria — il foglio di controllo delle approvate</title>',
    '<style>body{background:#141419;color:#eee;font:14px -apple-system,Helvetica,sans-serif;margin:24px}h1{font-size:20px}h2{margin:28px 0 8px;font-size:16px}a{display:inline-block;margin:6px;vertical-align:top}img{display:block;width:240px;border:1px solid #444;border-radius:4px}span{display:block;font:11px ui-monospace,monospace;color:#aaa;padding:2px 0 6px}</style>',
    '<h1>Le approvate, un gruppo per volta — il click apre l\'immagine intera</h1>',
    ...[...gruppi.keys()].sort((a, b) => (ordine.indexOf(a) < 0 ? ordine.length : ordine.indexOf(a)) - (ordine.indexOf(b) < 0 ? ordine.length : ordine.indexOf(b)) || a.localeCompare(b)).map((g) => `<h2>${g} (${gruppi.get(g).length})</h2>` + gruppi.get(g).map((f) => `<a href="../approvate/${f}" target="_blank"><img loading="lazy" src="../approvate/${f}" alt="${f}"><span>${f.replace(/\.png$/, '')}</span></a>`).join('')),
    ''
  ].join('\n'))
  console.log('[galleria] foglio di controllo:', join(DIFF, 'foglio.html'))
  process.exit(0)
}

/** Le dimensioni della galleria: ogni scena a 1280×800 in chiaro e in scuro; anche 900×640 per queste. */
const LARGHEZZE_EXTRA = ['chat', 'plugin-lista', 'libreria-griglia']
// fase linguaggio-ritocchi (R3): il controllo «niente tagliato» vale a 900
// per OGNI scena — le altre ci arrivano con una passata SOLO CONTROLLO (niente
// cattura, niente confronto: la 900 delle tre scene qui sopra si controlla
// già durante la cattura)
const combinazioni = (page) => [
  [1280, 'chiaro'], [1280, 'scuro'],
  ...(LARGHEZZE_EXTRA.includes(page.id) ? [[900, 'chiaro'], [900, 'scuro']] : [[900, 'solo-controllo']])
]

/**
 * LE MASCHERE: l'eccezione al determinismo. Un selettore coperto da un
 * rettangolo pieno PRIMA del confronto, col motivo scritto accanto. Ogni
 * maschera va elencata nel REPORT della fase. Vuota alla prima corsa: si
 * aggiunge una maschera solo per una differenza che resta tra due corse di
 * fila identiche (mai per nascondere una differenza reale).
 *
 * G1 (fase fondamenta-galleria): le maschere delle ORE (registro, documento,
 * chat, chat-avvisi, chat-bot, chat-team) sono state TOLTE: da G0 i dati sono
 * seminati all'istante fermo e nessuna riga è più a orologio reale — il
 * controllo a ogni cattura le dichiarava MORTE (0 elementi coperti), erano
 * codice morto. Resta la mascotte del dialogo: il colore è hash dell'id del
 * bot che verrà creato, casuale per definizione.
 */
const MASCHERE = {
  'dialogo-nuovo': [
    { espr: `(() => [...document.querySelectorAll('[role="dialog"] svg')].filter((sv) => { const r = sv.getBoundingClientRect(); return r.width >= 60 && r.height >= 60 }))()`,
      motivo: 'l\'anteprima della mascotte del nuovo bot: il colore è hash dell\'id casuale del bot che verrà creato — diverso a ogni corsa per definizione' }
  ]
  // K3, difetto (b): la maschera di chat-squadra-coda è TOLTA. Copriva il
  // titolo di «messaggi tra bot del team» (Fatto da soli), che diceva chi con
  // gli ID dei bot — casuali a ogni corsa. Il prodotto ora mostra i nomi
  // (squadActivityCounters: nomeDi) e la riga è ferma come le altre.
}
/**
 * fase linguaggio-ritocchi: I TRE CONTROLLI che la macchina fa a OGNI scena,
 * oltre al confronto coi pixel. Nessuno dei tre difetti della fase era stato
 * preso da un controllo automatico: ora li prende la galleria.
 *
 * R1 — le TRADUZIONI MANCANTI raccolte dal vivo: il renderer (con
 * SANDBOT_TEST_*, solo nelle corse di prova) accumula gli id che Lingui
 * dichiara mancanti; la galleria svuota l'elenco a ogni scena. Prende anche
 * un messaggio costruito a runtime, che l'estrazione statica non vede
 * (l'allineamento del catalogo al codice lo copre la guardia della suite,
 * src/__tests__/guardie/lingui-catalogo.test.ts).
 *
 * R2 — UN CONTROLLO UNA VOLTA SOLA: due controlli interattivi VISIBILI con
 * lo stesso nome accessibile e lo stesso ruolo (gruppo, bottone, scheda)
 * nella stessa pagina sono ROSSI. Unica eccezione, dichiarata per ruolo e
 * contenitore: i controlli ripetuti UNA PER RIGA («Apri», «⋯», l'interruttore
 * di ogni riga) — ognuno sta in una riga o card DIVERSA di una lista o
 * tabella; due nomi uguali nella STESSA riga restano rossi.
 *
 * R3 — NIENTE TAGLIATO: il rettangolo di ogni controllo visibile (scheda,
 * pillola, bottone, campo) deve stare dentro quello del contenitore che
 * ritaglia più vicino (overflow hidden/auto/scroll — chi scorre in orizzontale
 * a riposo sta tagliando) e dentro la finestra in orizzontale. In verticale
 * contano solo i ritagli DURI (hidden/clip): un controllo oltre il bordo di
 * un corpo che scorre è lo scorrimento, non un difetto. In più la BARRA
 * delle pagine di elenco non scorre in orizzontale (scrollWidth ≤ clientWidth).
 */
const VISIBILE_JS = `
  const visibile = (el) => {
    if (!el.getClientRects().length) return false
    const r = el.getBoundingClientRect()
    if (r.width === 0 || r.height === 0) return false
    // VISIBILE = interseca la finestra: il popover «Chiedi al volo» sta nel
    // DOM già posizionato SOPRA lo schermo quando è chiuso (e chi sta oltre
    // la piega di un corpo che scorre non è nella cattura) — né l'uno né
    // l'altro si vedono
    if (r.bottom <= 0 || r.top >= window.innerHeight || r.right <= 0 || r.left >= window.innerWidth) return false
    // le azioni al passaggio (opacity-0 fino all'hover) non sono visibili
    for (let n = el; n instanceof Element; n = n.parentElement) {
      const st = getComputedStyle(n)
      if (st.visibility === 'hidden' || Number(st.opacity) === 0) return false
    }
    return true
  }`

/** R2: i controlli duplicati (nome accessibile + ruolo), con l'eccezione per riga. */
const CONTROLLO_DOPPIONI = `return (() => {
  ${VISIBILE_JS}
  const nomeDi = (el) => {
    const aria = el.getAttribute('aria-label') ?? el.getAttribute('title')
    return String(aria ?? el.textContent ?? '').replace(/\\s+/g, ' ').trim()
  }
  const ruoloDi = (el) => el.getAttribute('role') ?? el.tagName.toLowerCase()
  // la riga (o card) del controllo ripetuto: dentro una lista o una tabella
  // (una voce di un listbox è una riga anche lei: ogni opzione la sua azione)
  const rigaDi = (el) =>
    el.closest('tr, li, [role="row"], [role="listitem"], [role="option"], [data-testid*="-row"], [data-testid*="-card"], [data-testid*="-item"]')
    ?? (el.closest('.divide-y') ? el.closest('.divide-y > *') : null)
  const perChiave = new Map()
  for (const el of document.querySelectorAll('button, [role="button"], [role="tab"], [role="group"]')) {
    if (!visibile(el)) continue
    const nome = nomeDi(el)
    if (!nome) continue
    const chiave = ruoloDi(el) + '::' + nome
    if (!perChiave.has(chiave)) perChiave.set(chiave, [])
    perChiave.get(chiave).push(el)
  }
  const doppi = []
  for (const [chiave, els] of perChiave) {
    if (els.length < 2) continue
    const righe = els.map(rigaDi)
    if (righe.every(Boolean) && new Set(righe).size === els.length) continue
    doppi.push('«' + chiave.split('::')[1] + '» (' + chiave.split('::')[0] + ') ×' + els.length)
  }
  return doppi
})()`

/** R3: i controlli tagliati dal contenitore o dalla finestra, e la barra che scorre in orizzontale. */
const CONTROLLO_TAGLI = `return (() => {
  ${VISIBILE_JS}
  const TOL = 0.5
  const problemi = []
  const CONTROLLI = 'button, [role="button"], [role="tab"], a[href], input, select, textarea, [role="switch"], [role="menuitem"], [role="option"], [role="radio"], [role="checkbox"]'
  const clippa = (el, assi) => {
    for (let n = el.parentElement; n instanceof Element; n = n.parentElement) {
      const st = getComputedStyle(n)
      // in X il primo che ritaglia (hidden/clip/auto/scroll) è il contenitore
      // del controllo; in Y il primo che ritaglia in QUALSIASI modo decide:
      // se scorre (auto/scroll) è lo scorrimento di sempre — non un difetto —
      // e si smette di cercare, altrimenti un ritaglio duro più lontano
      // prenderebbe le righe a metà del bordo di una lista che scorre
      if (st.overflowX !== 'visible' || st.overflowY !== 'visible') {
        if (assi === 'x' && ['hidden', 'clip', 'auto', 'scroll'].includes(st.overflowX)) return { n, asse: st.overflowX }
        if (assi === 'y') return ['hidden', 'clip'].includes(st.overflowY) ? { n, asse: st.overflowY } : null
      }
    }
    return null
  }
  const descrizione = (el) => {
    const nome = el.getAttribute('aria-label') ?? el.getAttribute('title') ?? (el.textContent ?? '').replace(/\\s+/g, ' ').trim()
    const ruolo = el.getAttribute('role') ?? el.tagName.toLowerCase()
    return '«' + String(nome).slice(0, 40) + '» (' + ruolo + ')'
  }
  for (const el of document.querySelectorAll(CONTROLLI)) {
    if (!visibile(el)) continue
    const r = el.getBoundingClientRect()
    const fuori = (v, min, max) => v < min - TOL || v > max + TOL
    const clipX = clippa(el, 'x')
    if (clipX) {
      const c = clipX.n.getBoundingClientRect()
      if (fuori(r.left, c.left, c.right) || fuori(r.right, c.left, c.right)) {
        problemi.push(descrizione(el) + ' tagliato in orizzontale dal contenitore (left ' + Math.round(r.left) + ', right ' + Math.round(r.right) + ' su ' + Math.round(c.left) + '–' + Math.round(c.right) + ')')
        continue
      }
    } else if (r.left < -TOL || r.right > window.innerWidth + TOL) {
      problemi.push(descrizione(el) + ' esce dalla finestra (left ' + Math.round(r.left) + ', right ' + Math.round(r.right) + ' su ' + window.innerWidth + ')')
      continue
    }
    const clipY = clippa(el, 'y')
    if (clipY) {
      const c = clipY.n.getBoundingClientRect()
      if (fuori(r.top, c.top, c.bottom) || fuori(r.bottom, c.top, c.bottom)) {
        problemi.push(descrizione(el) + ' tagliato in verticale da un ritaglio duro (top ' + Math.round(r.top) + ', bottom ' + Math.round(r.bottom) + ' su ' + Math.round(c.top) + '–' + Math.round(c.bottom) + ')')
      }
    }
  }
  // niente di cui sopra su elementi invisibili: il popover «Chiedi al volo»
  // chiuso sta nel DOM sopra lo schermo, e le voci scorse fuori da una lista
  // non si vedono — un controllo che non si vede non è tagliato
  // la barra delle pagine di elenco non scorre in orizzontale
  for (const barra of document.querySelectorAll('[data-page-shell="toolbar"]')) {
    const riga = barra.querySelector(':scope > div') ?? barra
    for (const el of [barra, riga]) {
      if (el.scrollWidth > el.clientWidth + TOL) {
        problemi.push('la barra della pagina scorre in orizzontale (scrollWidth ' + el.scrollWidth + ' > clientWidth ' + el.clientWidth + ')')
        break
      }
    }
  }
  return problemi
})()`

/** R1: svuota il raccoglitore e torna quanti id ha scartato (vedasi dove si chiama, in cattura). */
const scartaTraduzioni = (s) => s.eval('return window.__sandbotTraduzioniMancanti ? window.__sandbotTraduzioniMancanti.drain().length : 0')

/**
 * I1 (fase isolamento-locale): la riga «Ollama (locale)» di Impostazioni ›
 * Modelli è quella del servizio FINTO della galleria — un testo FISSO. Fino
 * alla fase linguaggio-ritocchi la riga era dell'Ollama VERO del Mac (o non
 * c'era, se era spento): l'approvata diceva «… modelli» con i puntini in
 * coda, cioè la cattura era caduta a metà di una richiesta che poteva durare
 * quanto voleva. Qui si legge la riga dal DOM: null se dice il numero FISSO
 * dei modelli del servizio finto (MODELLI_OLLAMA_FINTO, lo stesso elenco che
 * serve /api/tags) ed è «Collegato», altrimenti cosa dice.
 */
const RIGA_OLLAMA = `(() => {
  const nome = [...document.querySelectorAll('span[title="Ollama (locale)"]')].find((s) => s.getClientRects().length)
  if (!nome) return 'la riga «Ollama (locale)» non c\\'è'
  const riga = nome.closest('[role="button"]')
  if (!riga) return 'la riga «Ollama (locale)» non è una riga di provider'
  // il sottotitolo è la riga che inizia con «Sul tuo Mac»: si cerca nella riga, non per posizione
  const sotto = [...riga.querySelectorAll('span')].map((s) => (s.textContent ?? '').replace(/\\s+/g, ' ').trim()).find((t) => t.startsWith('Sul tuo Mac')) ?? '(senza sottotitolo)'
  const stato = riga.lastElementChild ? (riga.lastElementChild.textContent ?? '').replace(/\\s+/g, ' ').trim() : '(senza stato)'
  return sotto === 'Sul tuo Mac · ${MODELLI_OLLAMA_FINTO.length} modelli · gratis e privato' && stato === 'Collegato'
    ? null
    : 'sottotitolo «' + sotto + '», stato «' + stato + '» (atteso: «Sul tuo Mac · ${MODELLI_OLLAMA_FINTO.length} modelli · gratis e privato» e «Collegato», dal servizio finto)'
})()`

/**
 * I tre controlli di una scena (R1/R2/R3): riempiono `errori` — una scena
 * col vaso rotto è ROSSA, non catturata.
 */
const controlliScena = async (s, errori) => {
  // R1: le traduzioni mancanti raccolte dal renderer da quando si è svuotato l'ultima volta
  const mancanti = await s.eval('return (window.__sandbotTraduzioniMancanti ? window.__sandbotTraduzioniMancanti.drain() : null)')
  if (mancanti === null) {
    errori.push('il raccoglitore delle traduzioni mancanti non è nel renderer (SANDBOT_TEST_USER_DATA attivo?)')
  } else {
    const unici = [...new Map(mancanti.map((m) => [`${m.locale}:${m.id}`, m])).values()]
    for (const m of unici) errori.push(`traduzione mancante (${m.locale}): ${m.id}`)
  }
  // R2: un controllo una volta sola
  for (const d of await s.eval(CONTROLLO_DOPPIONI)) errori.push(`controllo duplicato: ${d}`)
  // R3: niente tagliato
  for (const p of await s.eval(CONTROLLO_TAGLI)) errori.push(`controllo tagliato: ${p}`)
}

/**
 * Le scene dei COMPONENTI (F2/G2): UNA PER SEZIONE della pagina, in chiaro e
 * in scuro — come Storybook/Chromatic, una cattura per storia, non una
 * pagina lunga in una foto sola. L'elenco delle sezioni lo dà la pagina
 * stessa (__galleriaComponenti.sezioni()): le scene nascono a runtime.
 */
const sceneComponenti = (sezioni) => sezioni.map((id) => ({
  id: `componenti-${id}`, label: `Componenti › ${id}`, group: 'Componenti',
  root: `document.querySelector('[data-testid="galleria-componenti"]')`,
  scene: true, withSidebar: true, open: 'componenti', sezione: id, focus: null
}))

const nomeCattura = (page, tema, w) => `${page.id}-${tema}${w !== 1280 ? `-${w}` : ''}.png`

/**
 * K1 (fase conversione-chat): il renderer si RICARICA dopo una scena seminata
 * (GALLERIA_PAGES: seed e unseed). Lo stato del renderer nasce dal DB — la
 * coda della squadra, i numeri sulla barra — e nessuna scena di prima vede i
 * dati seminati. Dopo il reload si rifà quel che fa il setup deterministico
 * (scene.mjs): la pagina torna, il pannello del bot si chiude.
 */
const ricaricaRenderer = async (s) => {
  await s.eval(`location.reload(); return true`)
  await s.attendi(`!!document.querySelector('form textarea')`, { entro: 30_000, motivo: 'la pagina sia tornata dopo il reload (scena seminata)' })
  await s.eval(`document.querySelector('button[aria-label="Chiudi il pannello"]')?.click(); return true`)
}

const T0 = Date.now()
const log = (...a) => console.log('[galleria]', `+${((Date.now() - T0) / 1000).toFixed(1)}s`, ...a)

/**
 * La cattura di UNA combinazione: viewport; nella passata delle foto, tema e
 * CHIUSURA di ciò che la scena passata aveva aperto; il focus azzerato
 * (variante A, dentro cattura: a focus fermo, dopo la chiusura, prima di
 * aprire); apertura della scena, preparazione, maschere, screenshot + strip.
 * I controlli delle maschere e i tre controlli di fase linguaggio-ritocchi
 * (controlliScena) riempiono `errori`: una scena col vaso rotto è ROSSA, non
 * catturata.
 * Con tema 'solo-controllo' (R3, la passata a 900 delle scene senza cattura):
 * apre la scena, fa i controlli e basta — niente tema, maschere né foto.
 */
/**
 * Il LAYOUT ASSESTATO dopo un cambio di misura. L'app ricalcola il layout con
 * un resize DEBOUNCED (App.tsx, RESIZE_DEBOUNCE_MS), e fino a quel momento la
 * pagina è com'era: a 900 la barra laterale resta LARGA e l'area della pagina
 * è 636 invece di 824. La stabilità a due frame del motore (attendiStabile) ci
 * casca, perché nel transitorio i rettangoli sono fermi. Qui si chiede che
 * barra e colonna tengano lo stesso rettangolo per più del debounce: se dopo
 * di esso cambiano, quello non era il layout della finestra, e si ripete.
 * Torna false (senza lanciare) se non si assesta mai: la scena è ROSSA col
 * motivo, la corsa non muore.
 */
const attendiLayout = (s) => s.attendi(`(() => new Promise((ok) => {
  const leggi = () => ['aside', 'main'].map((q) => { const el = document.querySelector(q); if (!el) return 'x'; const r = el.getBoundingClientRect(); return Math.round(r.left) + ',' + Math.round(r.width) }).join('|')
  const prima = leggi()
  setTimeout(() => ok(leggi() === prima), 180)
}))()`, { entro: 6_000, motivo: 'il layout della finestra nuova sia applicato (il resize dell\'app è debounced)' })

/**
 * Il FOCUS tolto prima di aprire la scena (azzeraFuoco, lib/galleria-ferma.mjs):
 * il log dice quale; se non si è fermato nel tempo massimo lo si toglie
 * com'è e lo si dice; ciò che resta dopo il blur → la scena è ROSSA.
 */
const focusTolto = (page, w, tema, { ferma, mosse, ms, perso, errore, prima, resta }, errori) => {
  if (!ferma) log(`il focus non si è fermato prima di ${page.id} ${w}/${tema} (${perso ? `attesa persa: ${errore}` : `${mosse} letture diverse in ${ms} ms`}): lo si toglie com'è`)
  if (prima) log(`focus tolto prima di ${page.id} ${w}/${tema}: ${prima}`)
  if (resta) errori.push(`il focus non si è azzerato prima della scena: ${resta}`)
}

const cattura = async (s, page, ctx, w, tema, errori = []) => {
  const solo = tema === 'solo-controllo'
  // I1: la scena corrente, per il registro delle connessioni verso i servizi locali veri — un rosso dice QUALE scena li ha toccati
  await s.scena(`${page.id} ${w}/${tema}`)
  await s.viewport(w, 800 - 800 + (w === 900 ? 640 : 800))
  // fase cartelle-mac (tappa 5, variante A scelta da Fabio): il FOCUS si
  // azzera prima di OGNI scena. I clic della sonda sono `el.click()`: non
  // spostano il fuoco e non contano come interazione, così un fuoco dato dallo
  // SCRIPT resta da una scena all'altra con l'anello di :focus-visible. Lo
  // dà il setup deterministico (apre e chiude il pannello: l'app rimette il
  // fuoco sul suo bottone, requestPanelFocusRestore) e lo ridà il renderer
  // dopo il reload di una scena seminata — e finiva nelle approvate di scene
  // che quel bottone non toccano (chat, chat-avvisi, chat-bot,
  // card-cartella-permesso). Il fuoco lo decide la scena che SI APRE, non
  // quella passata (un dialogo che mette il fuoco sul suo campo resta la
  // verità della scena); il log dice quale. Un elemento ancora a fuoco dopo il
  // blur, o un :focus-visible rimasto → scena ROSSA.
  // fase prove-rilascio (tappa 1d): DOVE si toglie — dopo la CHIUSURA di ciò
  // che la scena passata aveva aperto, prima di aprire quella nuova, e solo
  // quando il focus è FERMO (azzeraFuoco in lib/galleria-ferma.mjs). Prima
  // si toglieva per primo: il pannello del bot lo chiudeva closeOverlays
  // DOPO, e il fuoco che l'app rimette al suo bottone arrivava tardi —
  // l'anello su chat-chiaro (--riproduci-focus lo dà sempre).
  if (solo) {
    // R3: la passata di SOLO CONTROLLO a 900. Le PAGINE restano aperte al
    // cambio di misura (le aveva aperte la cattura a 1280): riaprirle
    // significherebbe cliccare di nuovo quel che la scena ha già cliccato, e
    // certi clic non sono idempotenti — la riga di una squadra GIÀ attiva la
    // CHIUDE, e la barra cambierebbe secondo il NUMERO di passate, non secondo
    // l'app. Si riapre solo quel che il cambio di misura chiude da sé: i
    // dialoghi, i menu, i fogli (openOverlay rifà lui le sue condizioni)
    if (!(await attendiLayout(s).catch(() => false))) errori.push('il layout non si è assestato dopo il cambio di misura')
    // la stessa regola: si chiude ciò che era aperto, si toglie il fuoco, si riapre
    if (page.overlay) await closeOverlays(s)
    focusTolto(page, w, tema, await azzeraFuoco(s), errori)
    if (page.overlay) await openOverlay(s, page)
    await s.attendiRete({ quieta: 300, entro: 8_000 }).catch(() => undefined)
    await s.attendiStabile('body', { entro: 4_000 }).catch(() => undefined)
    await controlliScena(s, errori)
    return null
  }
  await s.tema(tema)
  await closeOverlays(s)
  focusTolto(page, w, tema, await azzeraFuoco(s), errori)
  // R1: le traduzioni mancanti si contano da QUI in poi. La scena di prima,
  // ri-renderizzata dal cambio di misura, ha potuto rendere di nuovo i suoi id
  // (l'evento «missing» scatta a ogni chiamata): senza questo scarto finivano
  // nella scena NUOVA — «V_pNa0», che è di Collegati, attribuito alla scena
  // dopo. Nella passata di solo controllo non si scarta: lì la pagina è
  // quella della scena stessa, e il suo ri-render al cambio di misura conta
  await scartaTraduzioni(s)
  // la pagina dei componenti (F2/G2): UNA SEZIONE per scena, la apre il suo
  // API (apri(sezione)), la chiude closeOverlays
  if (page.open === 'componenti') {
    const api = await s.eval(`return typeof window.__galleriaComponenti === 'object' && typeof window.__galleriaComponenti?.apri === 'function'`).catch(() => false)
    if (!api) {
      // l'import di App.tsx è silenzioso: qui lo rifacciamo per VEDERE l'errore
      const errore = await s.eval(`try { await import(window.__galleriaUrl); return 'import ok' } catch (e) { return 'import KO: ' + (e?.message ?? e) }`).catch((e) => 'eval KO: ' + e.message)
      log('ERRORE: l\'API della pagina componenti non è montata —', errore, '· url:', await s.eval(`return window.__galleriaUrl ?? null`).catch(() => '?'))
    }
    // un REMOUNT pulito a ogni combinazione (apri chiude e rimonta: come le
    // altre pagine si riaprono)
    await s.eval(`window.__galleriaComponenti?.apri(${JSON.stringify(page.sezione)}); return true`)
    await s.attendi(`(() => { const el = document.querySelector('[data-testid="galleria-componenti-contenuto"]'); return !!el })()`, { entro: 10_000, motivo: `la sezione ${page.sezione} della pagina componenti si apra col suo contenuto` })
    // G2: la radice della sezione deve stare INTERA nel viewport — una
    // cattura che taglia il fondo in silenzio non è una prova (se la sezione
    // non ci sta, si divide in due scene: chi sta fuori non si vede).
    // Solo alle CATTURE (800 di altezza): la passata di controllo a 900 è
    // 640 di altezza e le sezioni lunghe non c'entrano per costruzione
    const fuori = solo ? null : await s.eval(`return (() => {
      const el = document.querySelector('[data-testid="galleria-componenti-contenuto"]')
      if (!el) return 'il contenuto della pagina componenti non è nel DOM'
      const sezione = el.dataset.sezione ?? null
      if (sezione !== null && sezione !== ${JSON.stringify(page.sezione)}) return 'la sezione aperta è «' + sezione + '», non «' + ${JSON.stringify(page.sezione)} + '»'
      const r = el.getBoundingClientRect()
      if (r.height === 0) return 'la sezione è alta 0'
      if (r.top < -0.5 || r.bottom > window.innerHeight + 0.5) {
        // K1 (fase conversione-chat): le sezioni a CAMPIONI (data-card) dicono anche quanto è alto ognuno: si vede cosa togliere o dove dividere, senza tirare a indovinare
        const campioni = [...el.querySelectorAll('[data-card]')].map((c) => (c.dataset.card ?? '?') + '/' + (c.dataset.stato ?? '') + ' ' + Math.round(c.getBoundingClientRect().height))
        return 'la sezione ' + (sezione ?? '(pagina intera)') + ' esce dal viewport: top ' + Math.round(r.top) + ', bottom ' + Math.round(r.bottom) + ' su ' + window.innerHeight + (campioni.length ? ' · campioni (altezza): ' + campioni.join(' · ') : '')
      }
      return null
    })()`)
    if (fuori) errori.push(fuori)
    // K1 (fase conversione-chat): le sezioni a CAMPIONI dicono quanto sono alti, a 1280: si sa dove dividere prima che una esca dal viewport
    if (w === 1280 && !fuori) {
      const misure = await s.eval(`return (() => { const el = document.querySelector('[data-testid="galleria-componenti-contenuto"]'); if (!el) return null; const c = [...el.querySelectorAll('[data-card]')]; return c.length ? c.map((x) => (x.dataset.card ?? '?') + ' ' + Math.round(x.getBoundingClientRect().height)).join(' · ') + ' · sezione ' + Math.round(el.getBoundingClientRect().height) : null })()`)
      if (misure) log('campioni (altezza):', misure)
    }
  } else {
    await openPage(s, page, ctx)
  }
  if (page.overlay && page.open !== 'componenti') await openOverlay(s, page)
  if (page.prepare === 'chat-fondo') await s.eval(`
    const sc = document.querySelector('main .overflow-y-auto')
    const n = document.querySelector('[data-notice]')
    if (sc && n) sc.scrollTop = Math.max(0, n.getBoundingClientRect().top - sc.getBoundingClientRect().top - 60)
    else if (sc) sc.scrollTop = sc.scrollHeight
    return true`)
  // la chat col messaggio lungo: lo scroll dichiara il FONDO, lo stato a cui
  // l'app converge comunque (stick-to-bottom: le notizie raggruppate fanno
  // un secondo passo di rendering e l'app riscorre). L'ancora al TITOLO di
  // prima faceva la CORSA con l'app: in una corsa su sei (la terza di
  // stabilità, dentro fatto.mjs con la macchina che aveva appena lavorato)
  // vinceva lei e la scena finiva col messaggio in CIMA, rossa (1,6e9
  // livelli). Con entrambi gli scrittori d'accordo sul fondo la corsa è
  // innocua; il ri-ancoraggio per ULTIMO (qui sotto, in cattura) chiude il
  // caso del contenuto che cresce DOPO il prepare.
  if (page.prepare === 'chat-md') await s.eval(`
    const sc = document.querySelector('main .overflow-y-auto')
    if (sc) sc.scrollTop = sc.scrollHeight
    return true`)
  // le sezioni ASINCRONE delle Impostazioni › Generali (Spazio su disco, il
  // motore del computer dei bot) si riempiono da RPC che NON passano dalla
  // rete del renderer: la cattura poteva cadere a metà (righe e filetta
  // assenti, e la colonna che da corta diventava lunga faceva apparire e
  // sparire la barra di scorrimento — il rettangolo 6×17 che differiva tra
  // due corse). Si aspetta la CONDIZIONE, non un tempo
  if (page.id === 'impostazioni-generali') {
    await s.attendi(`(() => {
      const d = [...document.querySelectorAll('[role="dialog"]')].find((x) => x.querySelector('nav'))
      if (!d) return false
      const t = d.textContent ?? ''
      if (t.includes('Sto guardando')) return false
      return !!d.querySelector('[data-testid="disk-space-section"]') && t.includes('Spazio libero sul Mac')
    })()`, { entro: 10_000, motivo: 'le sezioni asincrone delle Impostazioni Generali (spazio su disco, motore) siano caricate' })
  }
  // la scheda del plugin › Autorizzazioni: gli strumenti del server arrivano
  // da una RPC (mcpTools) che NON passa dalla rete del renderer. Sotto carico
  // la cattura li precedeva — «caricamento…» al posto delle 24 righe, con la
  // squadra ancora aperta nella barra (trovato COSÌ nella corsa di fatto, in
  // una combinazione su 118; da sola la scena non lo fa mai). Si aspetta la
  // CONDIZIONE: i gruppi di strumenti. Se non arrivano, la cattura resta
  // com'è e la scena è DIVERSA: non si nasconde niente
  if (page.id === 'plugin-autorizzazioni') {
    await s.attendi(`!!document.querySelector('[data-testid="plugin-permissions"] [data-testid^="plugin-group-"]')`, { entro: 15_000, motivo: 'gli strumenti del plugin siano arrivati nella scheda Autorizzazioni' }).catch(() => undefined)
  }
  // I1 (fase isolamento-locale): la riga «Ollama (locale)» si aspetta — il
  // numero dei modelli arriva da una RPC che NON passa dalla rete del
  // renderer, e la cattura la precedeva. Si aspetta la CONDIZIONE (il testo
  // FISSO del servizio finto e «Collegato»); se non arriva, la cattura resta
  // com'è e la scena è ROSSA col testo che la riga dice davvero
  if (page.id === 'impostazioni-modelli') {
    await s.attendi(`(() => { return ${RIGA_OLLAMA} === null })()`, { entro: 15_000, motivo: 'la riga di Ollama (locale) dica il numero fisso dei modelli del servizio finto e sia «Collegato»' }).catch(() => undefined)
    const riga = await s.eval(`return ${RIGA_OLLAMA}`)
    if (riga !== null) errori.push(`la riga «Ollama (locale)» non è quella del servizio finto: ${riga}`)
  }
  // le maschere della scena PRECEDENTE si tolgono: i rettangoli sono fissi
  // allo schermo e coprirebbero le scene successive. UNA funzione sola del
  // motore (sonda.mjs), con lo stesso attributo della creazione — la copia
  // che stava qui cercava «data-galleriaMaschera» e non toglieva mai nulla
  await s.togliMaschere()
  // il POPOVER ⌘K si chiude da solo entro ~1 s dall'apertura (già nell'originale):
  // la cattura parte SUBITO dopo l'apertura, prima delle attese di stabilità
  const catturaPrima = !solo && page.id === 'popover-chiedi'
  if (!catturaPrima) {
    await s.attendiRete({ quieta: 300, entro: 8_000 }).catch(() => undefined)
    await s.attendiStabile('body', { entro: 4_000 }).catch(() => undefined)
  }
  // fase linguaggio-ritocchi: i tre controlli (R1/R2/R3) a OGNI passata,
  // prima delle maschere di questa scena — PRIMA delle attese erano già tutti
  // i render della scena, e il confronto dei pixel non li vede
  await controlliScena(s, errori)
  if (solo) return null
  // fase cartelle-mac (tappa 7): LA SCENA FERMA prima dello scatto
  // (lib/galleria-ferma.mjs). Nella galleria intera card-scrivi-file-scuro è
  // uscita una volta ~9 px più in basso — la card colta mentre si assestava;
  // da sola la scena è sempre uguale. Le attese di sopra (rete quieta, il
  // rettangolo del CORPO per due frame) non la vedevano: il corpo è la
  // finestra e non si muove. Per le scene che LEGGONO (scroll: 'reading') si
  // aspetta la CONDIZIONE — la firma della scena uguale per due frame
  // consecutivi, al massimo ENTRO_FERMA ms — e lo scatto vale solo se la
  // firma letta SUBITO DOPO è la stessa; se la scena si è mossa, si ripete
  // (maschere comprese: i loro rettangoli sono fissi). Niente ritardo fisso:
  // una scena ferma costa due frame. Non si nasconde niente: chi non si ferma
  // viene catturato com'è ed è ROSSA col motivo
  const lettura = page.scroll === 'reading'
  const percorso = join(CATTURE, nomeCattura(page, tema, w))
  // lo scroll della chat si RI-ANCORA al fondo: il fondo è lo stato che la
  // scena dichiara (chat-md), e l'attesa parte da lì
  const riAncora = () => s.eval(`const sc = document.querySelector('main .overflow-y-auto'); if (sc) sc.scrollTop = sc.scrollHeight; return true`)
  if (page.prepare === 'chat-md') await riAncora()
  for (let scatto = 1; ; scatto++) {
    let ferma = null
    if (lettura) {
      ferma = await attendiScenaFerma(s, page)
      attese.letture++
      if (ferma.mosse || !ferma.ferma) {
        attese.mosse++
        log(`si assesta ${page.id} ${w}/${tema}: ${ferma.mosse} letture diverse in ${ferma.ms} ms (${ferma.frame} frame)${ferma.ferma ? '' : ' — NON si ferma'}`)
        // i controlli di sopra guardavano un layout che si è mosso: si rifanno sullo stato che si fotografa
        if (ferma.ferma) await controlliScena(s, errori)
      }
    } else if (scatto > 1) {
      // fase prove-rilascio (tappa 1d): si riprende perché il FOCUS è cambiato
      // durante lo scatto — si scatta di nuovo solo a focus fermo
      const fermo = await attendiFuocoFermo(s).catch(() => null)
      if (fermo && !fermo.fermo) log(`il focus non si ferma prima di riprendere ${page.id} ${w}/${tema}: ${fermo.mosse} letture diverse in ${fermo.ms} ms — si scatta com'è`)
    }
    if (scatto > 1) await s.togliMaschere()
    // G1: il CONTROLLO a ogni cattura — PRIMA delle maschere di questa scena,
    // nel DOM non può esserci NESSUN rettangolo (con qualunque ortografia
    // dell'attributo: un rettangolo che la pulizia non toglie è una maschera
    // avanzata, e la scena sotto resta mezza invisibile al confronto)
    const avanzano = await s.contaMaschere()
    if (avanzano !== 0) errori.push(`avanzano ${avanzano} rettangoli di maschera dalla scena precedente`)
    let coperti = 0
    for (const m of MASCHERE[page.id] ?? []) {
      const n = await s.mascheraEspr(m.espr)
      coperti += n
      log(`maschera ${page.id} ${w}/${tema}: ${n} elementi — ${m.motivo}`)
      // una maschera dichiarata che copre 0 elementi è MORTA: o l'ora non è
      // più a orologio reale (va tolta dalla configurazione) o l'espressione
      // è sbagliata (va corretta) — non può passare in silenzio
      if (n === 0) errori.push(`maschera morta (0 elementi coperti): ${m.motivo}`)
    }
    // il numero di rettangoli presenti dev'essere il numero di elementi coperti
    // dalle maschere di QUESTA scena (per le scene senza maschere: 0)
    const presenti = await s.contaMaschere()
    if (presenti !== coperti) errori.push(`rettagli di maschera nel DOM ${presenti} ≠ elementi coperti ${coperti}`)
    // lo scroll della chat si RI-ANCORA al fondo per ULTIMO, dopo tutte le
    // attese e i controlli: se il contenuto è cresciuto dopo il prepare (il
    // secondo passo delle notizie raggruppate), lo scrollTop assoluto messo
    // allora non è più il fondo — e l'ancora dev'essere l'ULTIMO scrittore
    // prima dello screenshot
    if (page.prepare === 'chat-md') await riAncora()
    // fase prove-rilascio (tappa 1d): l'elemento a fuoco si legge per ULTIMO
    // prima dello scatto e per PRIMO dopo — per OGNI scena (le scene che
    // leggono lo hanno già nella firma dell'attesa). Un focus arrivato nel
    // frattempo fa ripetere lo scatto, poi la scena è ROSSA col suo nome
    const fuocoPrima = lettura ? null : await leggiFuoco(s)
    await s.cattura(percorso)
    const esito = ferma ? esitoScatto({ ferma, dopo: await leggiFirma(s, page), scatto }) : esitoFuoco({ prima: fuocoPrima, dopo: await leggiFuoco(s), scatto })
    if (esito.esito === 'riprova') {
      attese.riprese++
      if (esito.fuoco) { attese.fuoco++; attese.perFuoco.add(`${page.id} ${w}/${tema}`) }
      log(`${esito.fuoco ? 'focus cambiato' : 'mossa'} tra l'attesa e lo scatto ${page.id} ${w}/${tema} (scatto ${scatto} di ${TENTATIVI_SCATTO}): ${esito.motivo}`)
      continue
    }
    if (esito.esito === 'rossa') errori.push(esito.motivo)
    break
  }
  // PNG senza metadati: strip subito dopo la cattura
  const r = spawnSync(MAGICK, [percorso, '-strip', percorso])
  if (r.status !== 0) throw new Error('magick -strip è fallito su ' + percorso)
  return percorso
}

/**
 * Il confronto di UNA cattura con l'approvata — come un occhio
 * (lib/galleria-confronto.mjs): una scena passa solo con 0 pixel VERI diversi.
 * --esatto: AE con fuzz 1%, com'era. Per una scena diversa i tre pannelli in
 * .diff/<nome>.png (approvata | nuova | differenza); per una uguale la figura
 * di una corsa precedente si toglie, così .diff/ racconta QUESTA corsa.
 */
const confronta = (page, tema, w) => {
  const nome = nomeCattura(page, tema, w)
  const approvata = join(APPROVATE, nome)
  if (!existsSync(approvata)) return { nome, scena: page.id, esito: 'nuova' }
  const nuova = join(CATTURE, nome)
  const diff = join(DIFF, nome)
  try {
    if (ESATTO) {
      const r = spawnSync(MAGICK, ['compare', '-metric', 'AE', '-fuzz', '1%', approvata, nuova, diff], { encoding: 'utf8' })
      const ae = Number(String(r.stderr ?? '').trim().split(/\s/)[0])
      if (Number.isNaN(ae)) return { nome, scena: page.id, esito: 'errore', dettaglio: String(r.stderr ?? r.error).slice(0, 200) }
      if (ae === 0) return { nome, scena: page.id, esito: 'uguale', esatto: true }
      const esatta = { nome, scena: page.id, esito: 'diversa', esatto: true, ae }
      pannelli(approvata, nuova, diff, esatta)
      return esatta
    }
    const r = confrontaPng(approvata, nuova)
    if (r.esito === 'uguale') {
      rmSync(diff, { force: true })
      return { nome, scena: page.id, esito: 'uguale', diversi: 0, antialiasing: r.antialiasing }
    }
    scriviPng(r.figura, r.larghezza, r.altezza, diff)
    const e = { nome, scena: page.id, esito: 'diversa', diversi: r.diversi, antialiasing: r.antialiasing, ...(r.dettaglio ? { dettaglio: r.dettaglio } : {}) }
    pannelli(approvata, nuova, diff, e)
    return e
  } catch (err) {
    return { nome, scena: page.id, esito: 'errore', dettaglio: String(err?.message ?? err).slice(0, 200) }
  }
}

/**
 * I tre pannelli di una scena diversa: approvata | nuova | differenza, con
 * l'etichetta del riepilogo sotto. Il carattere va detto (magick -list font è
 * vuoto su questa installazione) e -label viene PRIMA delle immagini: senza
 * l'uno e l'altro l'etichetta non si disegnava mai — montage usciva con 1 e
 * nessuno lo guardava.
 */
const pannelli = (approvata, nuova, diff, e) =>
  spawnSync(MAGICK, ['montage', '-font', CARATTERE, '-pointsize', '16', '-fill', '#fff', '-background', '#26262b', '-label', `${e.nome} · ${testoEsito(e)}`, approvata, nuova, diff, '-tile', '3x1', '-geometry', '+2+2', diff])

// ---- la corsa ----
const esiti = []
// fase cartelle-mac (tappa 7): le attese sulla scena ferma, contate per il riepilogo
const attese = { letture: 0, mosse: 0, riprese: 0, fuoco: 0, perFuoco: new Set() }
// I1: il servizio locale FINTO — fuori dal try, così la via FATAL lo spegne lo stesso
let servizio = null
try {
  const modello = modelloFinto()
  const porta = await modello.avvia()
  // I1 (fase isolamento-locale): l'Ollama FINTO, su 127.0.0.1 con porta 0
  // scelta dal sistema. L'indirizzo si INIETTA all'app in prova
  // (SANDBOT_TEST_LOCAL_LLM_URLS) al posto di quello vero: la galleria non
  // tocca più l'Ollama del Mac, e la riga «Ollama (locale)» di Impostazioni ›
  // Modelli c'è SEMPRE, con un numero fisso di modelli. LM Studio resta
  // ASSENTE (non si inietta): la scena non ha mai avuto la sua riga
  servizio = ollamaFinto()
  const urlServizio = await servizio.avvia()
  log('servizio locale finto: Ollama su', urlServizio, '· LM Studio assente')
  // la pagina dei COMPONENTI (F2): compilata FUORI dal build dell'app (il
  // marcatore non entra in out/), copiata accanto a index.html e caricata dal
  // renderer con un import() dinamico dietro SANDBOT_TEST_GALLERIA=1
  log('compilo il modulo della pagina dei componenti…')
  const compilo = spawnSync('node', ['node_modules/vite/bin/vite.js', 'build', '--config', 'scripts/galleria-modulo.config.mjs'], { cwd: ROOT, encoding: 'utf8' })
  if (compilo.status !== 0) throw new Error('la compilazione del modulo è fallita: ' + String(compilo.stderr ?? compilo.stdout).slice(-800))
  const MODULO = 'galleria-componenti.js' // l'estensione .js: il protocol homun:// non conosce .mjs (MIME_TYPES) e l'import fallirebbe
  const MODULO_CSS = 'galleria-componenti.css'
  copyFileSync(join(GALLERIA, '.modulo', MODULO), join(ROOT, 'out', 'renderer', MODULO))
  const cssModulo = existsSync(join(GALLERIA, '.modulo', MODULO_CSS)) ? readFileSync(join(GALLERIA, '.modulo', MODULO_CSS), 'utf8') : null
  log('modulo compilato:', MODULO + (cssModulo ? ` + css (${Math.round(cssModulo.length / 1024)} KB)` : ''))

  const s = await avviaSonda({
    prefix: 'sandbot-galleria',
    appDir: APP_DIR,
    envExtra: { SANDBOT_TEST_GALLERIA: '1', SANDBOT_TEST_LOCAL_LLM_URLS: `ollama=${urlServizio}` },
    // l'orologio fermo è a SETTE GIORNI dall'avvio della corsa e i dati finti nascono
    // a ora reale (≈ l'avvio): OGNI tempo relativo mostrato è «7 giorni fa» — la stringa
    // non cambia né col jitter di secondi del setup né tra una corsa e l'altra. Un
    // orologio fermo a offset 0 rendeva i tempi relativi dipendenti dal tempo di setup
    // («adesso» vs «1 minuto») e un istante costante nel passato li faceva crescere a
    // ogni corsa (la distanza dal main, a orologio reale, non si congela).
    // l'orologio fermo ALL'ISTANTE FERMO dei dati (2026-11-20T10:00:00Z): le date
    // mostrate («20/11/2026») e i tempi relativi («adesso») sono COSTANTI per sempre,
    // a qualsiasi ora e giorno girino le corse
    orologioFermo: new Date(ISTANTE_FERMO).toISOString(),
    // il rendering DETERMINISTICO: rasterizzazione software, niente LCD/subpixel,
    // profilo colore forzato — il testo si rasterizza uguale a ogni corsa. La
    // lista sta in lib/galleria-interruttori.mjs, con la causa del 4/12 (la scala
    // dello SCHERMO collegato: 172/172 diverse col solo Retina) e la sua guardia
    interruttoriChromium: INTERRUTTORI_GALLERIA,
    foglioGalleria: true,
    // il nome del modulo lo sa SOLO chi avvia la galleria: il bundle resta senza marcatore
    scriptAvvio: [...(RIPRODUCI_FOCUS ? [`(${riproduttoreFocus.toString()})()`] : []), `window.__galleriaUrl = 'homun://app/${MODULO}'`],
    log
  })
  await s.avvia()
  if (cssModulo) {
    await s.eval(`(() => { if (document.getElementById('galleria-modulo-css')) return true; const st = document.createElement('style'); st.id = 'galleria-modulo-css'; st.textContent = ${JSON.stringify('CSS_PLACEHOLDER')}; document.head.appendChild(st); return true })()`)
  }
  log('pagina su; orologio fermo, animazioni spente' + (RIPRODUCI_FOCUS ? ' · RIPRODUTTORE della corsa del focus ACCESO (--riproduci-focus)' : ''))
  // fase prove-rilascio (tappa 1e): le barre di scorrimento CLASSICHE, verificate
  // NELLA PAGINA prima della prima scena. Il 4/12 componenti-modulo è uscita
  // diversa con lo stesso codice e la stessa build: alle 13:11:27 il mouse si è
  // scollegato e macOS è passato dalle barre classiche a quelle a
  // sovrapposizione — Blink riserva alla barra, nella larghezza che dà a una
  // textarea dai cols, 15 px con le classiche e 16 con le altre (181 → 182).
  // L'interruttore è in lib/galleria-interruttori.mjs; qui si VERIFICA che
  // abbia fatto effetto (la lista può restare giusta mentre un Electron nuovo
  // smette di onorarla): con le barre sbagliate non si cattura niente
  {
    const barre = controlloBarreClassiche(await leggiSpessoreBarra(s))
    if (barre) throw new Error(barre)
    log(`barre di scorrimento classiche: verificate nella pagina (una barra vera occupa ${SPESSORE_BARRA_CLASSICA} px)`)
  }

  // I1: da qui in poi OGNI momento della corsa ha un nome — il registro dell'app
  // lo allega a una connessione verso i servizi locali veri
  await s.scena('avvio (guida)')
  // la GUIDA prima del setup (poi non si vede più)
  await s.viewport(1280, 800)
  const guida = PAGES.find((p) => p.id === 'guida')
  await s.attendi(`!!document.querySelector('[data-testid="guide-view"]')`, { entro: 25_000, motivo: 'la guida iniziale compaia' })
  // la STEPPER della guida: il passo «Computer» compare solo quando la sonda
  // del motore Apple del daemon risponde (asincrona: una corsa catturava tre
  // etichette, l'altra quattro). Si aspetta che la fila sia FERMA su due
  // letture distanti — una CONDIZIONE, non un tempo fisso.
  {
    const railTesto = `(() => { const r = document.querySelector('[data-testid="guide-rail"]'); return r ? (r.textContent ?? '').trim() : null })()`
    let prima = await s.eval(`return ${railTesto}`).catch(() => null)
    for (let i = 0; i < 20; i++) {
      await s.attendi(`(() => { return true })()`, { entro: 700, passo: 700 }).catch(() => undefined)
      const seconda = await s.eval(`return ${railTesto}`).catch(() => null)
      if (prima !== null && seconda === prima) break
      prima = seconda
    }
  }
  for (const tema of ['chiaro', 'scuro']) {
    await s.scena(`guida 1280/${tema}`)
    await s.tema(tema)
    await s.attendiRete({ quieta: 300, entro: 8_000 }).catch(() => undefined)
    // fase linguaggio-ritocchi: i tre controlli valgono per la guida pure
    const erroriGuida = []
    await controlliScena(s, erroriGuida)
    if (erroriGuida.length) esiti.push({ nome: nomeCattura(guida, tema, 1280), scena: guida.id, esito: 'rossa', dettaglio: erroriGuida.join(' · ') })
    for (const m of MASCHERE.guida ?? []) await s.mascheraEspr(m.espr)
    const percorso = join(CATTURE, nomeCattura(guida, tema, 1280))
    await s.cattura(percorso)
    spawnSync(MAGICK, [percorso, '-strip', percorso])
    log('cattura', nomeCattura(guida, tema, 1280), erroriGuida.length ? `ROSSA (${erroriGuida.join(' · ')})` : '')
  }

  await s.scena('setup deterministico')
  const { ctx } = await preparaDeterministica(s, { providerPort: porta })
  log('setup deterministico fatto (timeline e Libreria seminati all\'istante fermo)')
  // R1: si svuota il raccoglitore DOPO il setup — un id mancante reso prima
  // delle scene (la chat nuda) non deve tingere la prima scena
  await s.eval('return window.__sandbotTraduzioniMancanti ? window.__sandbotTraduzioniMancanti.drain().length : 0').then((n) => { if (n) log('svuotati', n, 'id mancanti resi prima delle scene') }).catch(() => undefined)

  // K1 (fase conversione-chat): le IMMAGINI FISSE della galleria di immagini (sezione card-presa della pagina dei componenti). La card legge homun://app/media/<sha256>.png e il protocollo lo serve dalla cartella delle immagini della chat dei dati di prova: i tre file stanno nel repo (galleria/immagini-card/) e si copiano qui. Nessun processo vero
  {
    const cartella = join(s.data, 'data', 'chat-images')
    mkdirSync(cartella, { recursive: true })
    for (const f of readdirSync(join(GALLERIA, 'immagini-card'))) copyFileSync(join(GALLERIA, 'immagini-card', f), join(cartella, f))
  }

  // le sezioni della pagina dei componenti le dichiara la PAGINA (componenti.tsx):
  // la galleria non tiene una lista sua da far driftare
  const sezioni = await s.attendi(`(() => { const a = window.__galleriaComponenti?.sezioni?.(); return Array.isArray(a) && a.length > 0 ? a : null })()`, { entro: 15_000, motivo: 'la pagina dei componenti dia le sue sezioni' })
  log('le sezioni dei componenti:', sezioni.join(', '))
  const pages = [...PAGES.filter((p) => p.when !== 'prima-del-setup'), ...sceneComponenti(sezioni), ...GALLERIA_PAGES]
  const vuole = (p) => !SOLO || SOLO.includes(p.id)
  for (const page of pages.filter(vuole)) {
    // K1 (fase conversione-chat): le scene SEMINATE (GALLERIA_PAGES). I loro dati nascono nel DB dell'app di prova subito prima e spariscono subito dopo; il renderer si ricarica dopo l'uno e dopo l'altro, così lo stato nasce dal DB e nessuna scena di prima (la chat di squadra approvata) li vede. Stanno in FONDO alla corsa per la stessa ragione
    if (page.seed) { await page.seed(s, ctx); await ricaricaRenderer(s) }
    for (const [w, tema] of combinazioni(page)) {
      const errori = []
      await cattura(s, page, ctx, w, tema, errori)
      if (errori.length) {
        // la scena è ROSSA col motivo: i controlli delle maschere non sono
        // un test a parte, valgono a OGNI cattura
        esiti.push({ nome: nomeCattura(page, tema, w), scena: page.id, esito: 'rossa', dettaglio: errori.join(' · ') })
        continue
      }
      // la passata a 900 di SOLO CONTROLLO non entra negli esiti (niente
      // cattura, niente confronto): i suoi errori, semmai, sono già sopra
      if (tema !== 'solo-controllo') esiti.push(confronta(page, tema, w))
    }
    if (page.unseed) { await page.unseed(s, ctx); await ricaricaRenderer(s) }
    log(page.id, '→', esiti.filter((e) => e.scena === page.id).map(testoEsito).join(', '))
  }

  // index.html delle differenze (da aprire nel browser)
  const diverse = esiti.filter((e) => e.esito === 'diversa')
  const rosse = esiti.filter((e) => e.esito === 'rossa')
  // G0: NESSUN TURNO DAL VIVO. Il modello finto registra ogni chiamata a
  // /chat/completions: il setup deterministico non ne fa nessuna e nessuna
  // scena deve farne partire uno. Se il registro non è vuoto la corsa è
  // ROSSA col testo del turno (niente soglie, niente maschere: la causa si
  // corregge — erano le presentazioni dei bot alla creazione).
  const turniDalVivo = modello.requests.length
  if (turniDalVivo) for (const r of modello.requests) log('  ✗ TURNO DAL VIVO: +' + ((r.at - T0) / 1000).toFixed(1) + 's', String(r.lastUser).replace(/\s+/g, ' ').slice(0, 100))
  writeFileSync(join(DIFF, 'index.html'), [
    '<!doctype html><meta charset="utf-8"><title>galleria — le scene diverse</title>',
    '<style>body{background:#141419;color:#eee;font:14px -apple-system,Helvetica,sans-serif;margin:24px}img{display:block;max-width:100%;margin:8px 0 32px;border:1px solid #444}h2{margin:32px 0 8px}</style>',
    '<h1>Le scene diverse (' + diverse.length + ')</h1>',
    ...(diverse.length === 0 ? ['<p>Nessuna differenza: le catture sono identiche alle approvate.</p>'] : diverse.map((e) => `<h2>${e.nome} — ${testoEsito(e)}</h2><img src="./${e.nome}">`)),
    ''
  ].join('\n'))

  // --approva: copia le catture in approvate/, SOPRASCRIVENDO quelle vecchie
  // (G3: «rigenera tutte» deve poterle rifare) e togliendo le ORFANE — le
  // approvate di scene che non esistono più. MAI in automatico: l'elenco va
  // nel commit col motivo.
  if (approvaSet) {
    // la decisione è PURA e sta in lib/galleria-approva.mjs, col suo test su
    // cartelle finte. fase cartelle-mac (tappa 6): con --solo --approva tocca
    // SOLO le scene dell'elenco — prima la guida d'apertura (catturata
    // sempre) si approvava anche fuori dall'elenco
    const cattureDi = (page) => [...new Set(combinazioni(page).concat([[1280, 'chiaro'], [1280, 'scuro']]).filter(([_, tema]) => tema !== 'solo-controllo').map(([w, tema]) => nomeCattura(page, tema, w)))]
    const sceneDi = (page) => ({ id: page.id, catture: cattureDi(page).filter((nome) => existsSync(join(CATTURE, nome))) })
    const { copiate, rimosse } = applicaApprovazione({
      piano: pianoApprovazione({ pages: pages.map(sceneDi), guida: sceneDi(guida), solo: SOLO, approva: approvaSet }),
      catture: CATTURE,
      approvate: APPROVATE,
      // K1: con --solo le approvate delle ALTRE scene non sono orfane (non hanno corso): si tolgono solo dalla corsa intera. Con --solo si cancellavano tutte — 118 approvate in una corsa di sola approvazione
      togliOrfane: !SOLO
    })
    if (copiate.length) log('APPROVATE (da committare con elenco e motivo):', copiate.join(', '))
    else log('--approva: nessuna cattura da copiare per le scene richieste')
    if (rimosse.length) log('APPROVATE ORFANE RIMOSSE (scene che non esistono più):', rimosse.join(', '))
  }

  const nuove = esiti.filter((e) => e.esito === 'nuova')
  const errs = esiti.filter((e) => e.esito === 'errore')
  const peso = readdirSync(APPROVATE).reduce((a, f) => a + statSync(join(APPROVATE, f)).size, 0)
  // quanto antialiasing il confronto ha assorbito in questa corsa (NON contato): si stampa, così non si nasconde
  const antialiasingAssorbito = esiti.reduce((somma, e) => somma + (e.antialiasing ?? 0), 0)
  log(`scene: ${esiti.length} · uguali ${esiti.length - diverse.length - nuove.length - errs.length - rosse.length} · diverse ${diverse.length} · ROSSE ${rosse.length} · nuove senza approvata ${nuove.length} · errori ${errs.length}${ESATTO ? ' · CONFRONTO ESATTO (magick compare -metric AE -fuzz 1%)' : ` · antialiasing non contato ${antialiasingAssorbito} px`}${turniDalVivo ? ` · TURNI DAL VIVO ${turniDalVivo}` : ''}`)
  log(`peso di galleria/approvate/: ${(peso / 1024 / 1024).toFixed(1)} MB (limite 15 MB)`)
  log(`scena ferma (attesa su condizione, scene che leggono): ${attese.letture} attese · ${attese.mosse} scene che si sono mosse prima dello scatto · ${attese.riprese} riprese (mossa tra l'attesa e lo scatto) · massimo ${ENTRO_FERMA} ms, ${TENTATIVI_SCATTO} scatti · il focus: ${attese.fuoco} riprese (l'elemento a fuoco si legge prima e dopo OGNI scatto)${attese.perFuoco.size ? ` — ${[...attese.perFuoco].join(', ')}` : ''} · massimo ${ENTRO_FUOCO} ms perché sia fermo prima di toglierlo`)
  if (rosse.length) for (const e of rosse) log('  ✗', e.nome, 'ROSSA —', e.dettaglio ?? '')
  if (diverse.length || nuove.length || errs.length) {
    for (const e of [...errs, ...nuove, ...diverse]) log('  ✗', e.nome, testoEsito(e))
    log('le differenze sono in', DIFF, '(apri index.html)')
  }
  modello.chiudi()
  const fine = await s.fine()
  if (fine.cartelleRimaste.length) log('ERRORE DI PULIZIA:', fine.cartelleRimaste.join(', '))
  // I1 (fase isolamento-locale): IL REGISTRO delle connessioni verso i
  // servizi LLM locali VERI del Mac. In prova l'app non deve toccarli: i
  // servizi locali sono finti o assenti. Una connessione registrata = corsa
  // ROSSA, con l'URL e la scena che l'ha fatta partire (una riga per scena
  // toccata). Il registro sta nella cartella dati della prova: si legge in
  // s.fine(), prima che la cartella sparisca
  const toccate = new Map()
  for (const r of fine.tentativiLocali) {
    const scena = r.scena ?? '(prima delle scene)'
    if (!toccate.has(scena)) toccate.set(scena, [])
    toccate.get(scena).push(r)
  }
  for (const [scena, rs] of toccate) esiti.push({ nome: `registro-servizi-locali · ${scena}`, scena, esito: 'rossa', dettaglio: messaggioTentativiLocali(rs) })
  const tentativiLocali = fine.tentativiLocali.length
  if (tentativiLocali) log(`✗ I1 registro-servizi-locali: ${tentativiLocali} connession${tentativiLocali === 1 ? 'e' : 'i'} verso i servizi locali veri in ${toccate.size} scen${toccate.size === 1 ? 'a' : 'e'}`)
  // I1 (fase isolamento-locale): l'app in prova ha parlato col servizio
  // FINTO, e solo come l'app parla a Ollama per scoprirlo ed elencare i
  // modelli. Zero letture di /api/tags = l'indirizzo iniettato non è arrivato
  // all'app (e la riga «Ollama (locale)» non può essere quella del servizio
  // finto); una richiesta fuori da /api/tags e /api/show è un turno dal vivo
  // o una chiamata che la galleria non conosce: ROSSA, non si nasconde
  const rFinte = servizio.richieste
  const letture = rFinte.filter((r) => r.metodo === 'GET' && r.url === '/api/tags')
  const inattese = rFinte.filter((r) => !((r.metodo === 'GET' && r.url === '/api/tags') || (r.metodo === 'POST' && r.url === '/api/show')))
  if (letture.length === 0) {
    esiti.push({ nome: 'servizio-locale-finto · /api/tags', scena: 'servizio-locale-finto', esito: 'rossa', dettaglio: 'l\'app in prova non ha mai chiesto l\'elenco dei modelli al servizio finto (0 richieste)' })
    log('✗ I1 servizio-locale-finto: l\'app in prova non ha mai chiesto /api/tags al servizio finto')
  }
  for (const r of inattese) {
    esiti.push({ nome: `servizio-locale-finto · ${r.metodo} ${r.url}`, scena: 'servizio-locale-finto', esito: 'rossa', dettaglio: `richiesta inattesa n. ${r.n}${r.modello ? ` (modello ${r.modello})` : ''}` })
    log(`✗ I1 servizio-locale-finto: richiesta inattesa al servizio finto — ${r.metodo} ${r.url}${r.modello ? ` (${r.modello})` : ''}`)
  }
  log(`servizio locale finto: ${rFinte.length} richieste — ${letture.length} /api/tags, ${rFinte.length - letture.length - inattese.length} /api/show, ${inattese.length} inattese`)
  await servizio.chiudi()
  // il modulo della pagina componenti si TIRA GIÙ da out/: il build deve restare
  // senza il marcatore (la guardia componenti.test.ts lo verifica a ogni corsa)
  try {
    rmSync(join(ROOT, 'out', 'renderer', 'galleria-componenti.js'))
    rmSync(join(ROOT, 'out', 'renderer', 'galleria-componenti.mjs')) // il nome della prima era: nessuna copia vecchia resta in out/
  } catch { /* già via */ }
  process.exit(diverse.length || rosse.length || nuove.length || errs.length || turniDalVivo || tentativiLocali || letture.length === 0 || inattese.length || fine.cartelleRimaste.length ? 1 : 0)
} catch (e) {
  log('FATAL:', e?.stack ?? e)
  try { await servizio?.chiudi() } catch { /* già chiuso */ }
  try { rmSync(join(ROOT, 'out', 'renderer', 'galleria-componenti.js')) } catch { /* già via */ }
  process.exit(1)
}
