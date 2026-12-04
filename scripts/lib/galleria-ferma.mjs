// La SCENA FERMA prima dello scatto della galleria (scripts/galleria.mjs),
// PURA: la firma di una scena, l'attesa su condizione e l'esito di uno scatto.
// Sta in un modulo suo perché galleria.mjs all'import AVVIA la galleria: un
// test non può importarlo (come galleria-approva.mjs).
//
// Il difetto (fase cartelle-mac, tappa 6, nella galleria intera): la cattura
// di card-scrivi-file-scuro è uscita una volta ~9 px più in basso — la card
// colta mentre si assestava; da sola la scena era sempre uguale. Prima dello
// scatto si aspettava la rete quieta e il rettangolo del CORPO fermo per due
// frame: il corpo non si muove mai (è la finestra), e una scena che si
// assesta DOPO — un contenuto che cresce, lo scroll che si ri-ancora —
// cadeva tra quell'attesa e lo scatto. Le animazioni CSS nella galleria sono
// già spente (il foglio del motore): ciò che si muove è il LAYOUT, a passi.
//
// LA REGOLA. Vale per le scene che leggono (scroll: 'reading' in
// lib/scene.mjs): chat, chat-bot, chat-team, chat-avvisi, documento e le due
// card di questa fase. Prima dello scatto la FIRMA della scena deve restare
// uguale per due frame consecutivi (requestAnimationFrame), con un tempo
// massimo; e lo scatto VALE solo se la firma letta SUBITO DOPO è la stessa.
// Due letture uguali possono cadere in una pausa tra due passi del layout
// (è il punto debole dei due frame da soli): la lettura dopo lo scatto lo
// chiude — se la scena si è mossa, si ripete (maschere comprese: i loro
// rettangoli sono fissi), fino a tre volte; poi la scena è ROSSA col motivo.
// Non si nasconde niente: una scena che non si ferma viene catturata com'è e
// dichiarata ROSSA.
//
// LA FIRMA è una stringa sola: il rettangolo della radice; per ogni
// contenitore che scorre dentro la radice il suo rettangolo, scrollTop,
// scrollLeft, scrollHeight e clientHeight, e il rettangolo del primo e
// dell'ultimo elemento del suo contenuto; il rettangolo dell'ANCORA della
// scena (il suo `focus`: per le due card è la card stessa). Cosa NON vede: uno
// spostamento dentro il viewport che lascia uguali altezza, scroll ed estremi
// del contenuto — il confronto dei pixel con l'approvata resta l'arbitro.
//
// Le due funzioni che girano NELLA PAGINA (firmaFerma, attendiFermaInPagina)
// vi entrano con toString(): non chiamano niente di questo modulo.

// ---- IL RIPRODUTTORE della corsa del focus (fase prove-rilascio, tappa 1d) ----
//
// Il difetto, intermittente nella galleria intera (171 uguali · 1 diversa:
// chat-chiaro con l'anello di :focus-visible sul bottone «Mostra il pannello
// del bot»), lo dà una CORSA tra il setup deterministico e l'init del
// renderer, non il focus azzerato troppo presto. All'avvio il pannello del
// bot è APERTO (ui.rightPanel non è mai stato scritto: vale il default true)
// e l'init lo RILEGGE dal main (store.ts, init: settingsGet('ui.rightPanel')
// → set) poco DOPO che la chat è montata. Il setup, appena il compositore
// compare, clicca «Chiudi il pannello»: se il clic cade mentre quella lettura
// è in volo, l'init riapplica il valore vecchio e il pannello si RIAPRE. La
// scena dopo lo trova aperto: lo chiude closeOverlays, DOPO l'azzero del
// focus, e requestPanelFocusRestore mette il fuoco sul suo bottone — l'anello
// entra nella cattura. Con un main ozioso la finestra dura meno di un
// millisecondo (0 su 24 il 4/12: 20 con --solo attivita,chat e 4 con --solo
// chat); col Mac carico si allarga e la corsa si perde una volta su pochi.
//
// Con --riproduci-focus questo foglio entra in OGNI documento nuovo: quando la
// chat monta, manda al main quattromila letture degli agenti tutte in volo.
// Ristrette in quell'istante, le risposte del main arrivano così: la lettura
// di ui.rightPanel è partita (dietro le quattromila) PRIMA del clic del setup,
// e la sua risposta arriva DOPO. L'init riapre il pannello sempre: il 4/12,
// `node scripts/galleria.mjs --solo chat --riproduci-focus` ha dato chat-chiaro
// diversa 10 volte su 10 (l'anello, 233 px veri) prima della correzione.
export function riproduttoreFocus() {
  const o = new MutationObserver(() => {
    if (!document.querySelector('form textarea')) return
    o.disconnect()
    for (let i = 0; i < 4000; i++) window.sandbot?.listAgents?.()?.catch(() => {})
  })
  o.observe(document, { childList: true, subtree: true })
}

export const ENTRO_FERMA = 4_000
export const TENTATIVI_SCATTO = 3

/**
 * Il lettore della FIRMA, dentro la pagina. `radice` e `ancora` sono funzioni
 * che tornano un elemento (o null). Torna null se la radice manca o non ha
 * rettangolo: una scena senza radice non è mai «ferma».
 */
export const firmaFerma = (radice, ancora) => () => {
  const decimi = (v) => Math.round(v * 10) / 10
  const rettangolo = (el) => { const r = el.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(decimi).join(',') }
  const visibile = (el) => el.getClientRects().length > 0
  // il primo e l'ultimo elemento con un rettangolo, seguendo i figli degli estremi
  const estremi = (el) => {
    let primo = el
    let ultimo = el
    for (let c; (c = [...primo.children].find(visibile));) primo = c
    for (let c; (c = [...ultimo.children].reverse().find(visibile));) ultimo = c
    return [primo, ultimo]
  }
  const root = radice()
  if (!root || !visibile(root)) return null
  const parti = ['radice ' + rettangolo(root)]
  for (const el of [root, ...root.querySelectorAll('*')]) {
    // solo chi scorre DAVVERO: il contenuto esce e overflow-y è auto o scroll
    if (!(el.scrollHeight > el.clientHeight + 1)) continue
    const oy = globalThis.getComputedStyle(el).overflowY
    if (oy !== 'auto' && oy !== 'scroll') continue
    const [primo, ultimo] = estremi(el)
    parti.push(`scorre ${rettangolo(el)} ${decimi(el.scrollTop)},${decimi(el.scrollLeft)}/${el.scrollHeight}/${el.clientHeight} da ${rettangolo(primo)} a ${rettangolo(ultimo)}`)
  }
  const a = ancora ? ancora() : null
  if (a && visibile(a)) parti.push('ancora ' + rettangolo(a))
  return parti.join(' | ')
}

/**
 * L'ATTESA SU CONDIZIONE, dentro la pagina: la lettura di adesso uguale a
 * quella del frame prima (due frame consecutivi), al massimo `entro` ms. Se
 * il frame non arriva (requestAnimationFrame in pausa) vince la guardia a
 * tempo: l'attesa finisce comunque. Non lancia mai: torna l'esito.
 */
export async function attendiFermaInPagina({ leggi, entro, frame, ora }) {
  const adesso = ora ?? (() => performance.now())
  const prossimo = frame ?? ((ok) => { const t = setTimeout(ok, 250); requestAnimationFrame(() => { clearTimeout(t); ok() }) })
  const inizio = adesso()
  let prima = leggi()
  let mosse = 0
  for (let n = 1; ; n++) {
    await new Promise(prossimo)
    const firma = leggi()
    if (firma !== null && firma === prima) return { ferma: true, firma, frame: n, mosse, ms: Math.round(adesso() - inizio) }
    if (firma !== prima) mosse++
    prima = firma
    if (adesso() - inizio >= entro) return { ferma: false, firma, frame: n, mosse, ms: Math.round(adesso() - inizio) }
  }
}

/**
 * L'ESITO di uno scatto. `ferma` è l'esito dell'attesa, `dopo` la firma letta
 * subito dopo lo screenshot, `scatto` il numero dello scatto (da 1): 'ok'
 * (ferma prima e ferma dopo), 'riprova' (mossa tra l'attesa e lo scatto) o
 * 'rossa' (l'attesa è scaduta, o la scena si è mossa per TENTATIVI_SCATTO
 * volte di fila), col motivo.
 */
export const esitoScatto = ({ ferma, dopo, scatto, tentativi = TENTATIVI_SCATTO }) => {
  if (!ferma.ferma) return { esito: 'rossa', motivo: `la scena non resta ferma per due frame consecutivi entro ${ferma.entro} ms (${ferma.mosse} letture diverse in ${ferma.frame} frame): ${ferma.firma ?? 'la radice della scena non c\'è'}` }
  if (dopo === ferma.firma) return { esito: 'ok' }
  const motivo = `la scena si è mossa tra l'attesa e lo scatto: ${ferma.firma} → ${dopo}`
  return scatto < tentativi ? { esito: 'riprova', motivo } : { esito: 'rossa', motivo: `${motivo} (${tentativi} scatti di fila)` }
}

// ---- la pagina vera: la radice e l'ancora sono le ESPRESSIONI della scena (lib/scene.mjs) ----
const lettoreDi = (page) => `(${firmaFerma.toString()})(() => (${page.root}), ${page.focus ? `() => (${page.focus})` : 'null'})`

/** La firma della scena, letta ADESSO (null se la radice manca). */
export const leggiFirma = (s, page) => s.eval(`return (${lettoreDi(page)})()`)

/** L'attesa sulla scena: due frame consecutivi con la stessa firma, al massimo `entro` ms. */
export const attendiScenaFerma = (s, page, { entro = ENTRO_FERMA } = {}) =>
  s.eval(`return (${attendiFermaInPagina.toString()})({ leggi: ${lettoreDi(page)}, entro: ${entro} })`).then((esito) => ({ ...esito, entro }))
