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
// scena (il suo `focus`: per le due card è la card stessa); in coda
// (fase prove-rilascio, tappa 1d) L'ELEMENTO A FUOCO, o «nessuno». Cosa NON
// vede: uno spostamento dentro il viewport che lascia uguali altezza, scroll
// ed estremi del contenuto — il confronto dei pixel con l'approvata resta
// l'arbitro.
//
// Le funzioni che girano NELLA PAGINA (firmaFerma, fuocoFerma,
// attendiFermaInPagina, azzeraFuocoInPagina) vi entrano con toString(): non
// chiamano niente di questo modulo.
//
// ---- IL FOCUS (fase prove-rilascio, tappa 1d) ----
//
// LA REGOLA. Il fuoco lo decide la scena che SI APRE (variante A di Fabio,
// 2/12): quello della scena passata si toglie. DOVE: dopo la chiusura di ciò
// che la scena passata aveva aperto e prima di aprire la scena nuova. Il
// ripristino del pannello (requestPanelFocusRestore: ✕, Esc e velo passano
// tutti da close) mette il fuoco sul bottone «Mostra il pannello del bot»
// nello stesso compito in cui il pannello sparisce dal DOM: chiuso PRIMA, il
// fuoco è già lì quando lo si toglie. Azzerato prima della chiusura (com'era),
// un fuoco che arrivava dopo restava nella cattura — l'anello su chat-chiaro
// (intermittente: la corsa è quella del riproduttore qui sotto). Il fuoco che
// la scena nuova dà da sé — un dialogo che mette il fuoco sul suo campo —
// resta la verità della scena: viene DOPO.
//
// PRIMA di toglierlo il fuoco dev'esser FERMO: lo stesso elemento per due
// frame consecutivi (requestAnimationFrame), al massimo ENTRO_FUOCO ms. Il
// renderer non espone un segnale per un ripristino in coda (panelFocusRestore
// sta nello store, non su window) e non si aggiunge: basta la stabilità. Al
// tempo massimo si toglie com'è, e lo dice il log; dopo, il controllo di
// prima: un elemento ancora a fuoco, o un anello di :focus-visible rimasto →
// scena ROSSA.
//
// NELLA FIRMA, per OGNI scena (non solo quelle che leggono): l'elemento a
// fuoco si legge subito prima e SUBITO DOPO lo scatto. Un focus arrivato
// durante lo scatto fa ripetere lo scatto, come la geometria, fino a
// TENTATIVI_SCATTO; poi la scena è ROSSA col nome dell'elemento. Non si
// nasconde niente: uno scatto che si ripete per il focus è contato e loggato.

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
// diversa 10 volte su 10 (l'anello, 233 px veri) prima della correzione, e
// 10 volte su 10 uguali dopo — col log che dice il focus tolto al bottone
// DOPO la chiusura del pannello.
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
 * Il MOTIVO di uno scatto da ripetere: la firma prima (quella dell'attesa) e
 * quella dopo. Se a cambiare è solo la coda «| fuoco …» è il FOCUS (`fuoco:
 * true`); altrimenti è la scena che si è mossa.
 */
const cambio = (prima, dopo) => {
  const taglio = (firma) => { const i = firma.lastIndexOf(' | fuoco '); return i === -1 ? [firma, null] : [firma.slice(0, i), firma.slice(i + ' | fuoco '.length)] }
  const [gPrima, fPrima] = taglio(prima)
  const [gDopo, fDopo] = taglio(dopo)
  if (gPrima === gDopo) return { fuoco: true, motivo: `il focus è cambiato tra l'attesa e lo scatto: ${fPrima} → ${fDopo}` }
  return { fuoco: false, motivo: `la scena si è mossa tra l'attesa e lo scatto: ${prima} → ${dopo}` }
}

/**
 * L'ESITO di uno scatto. `ferma` è l'esito dell'attesa, `dopo` la firma letta
 * subito dopo lo screenshot, `scatto` il numero dello scatto (da 1): 'ok'
 * (ferma prima e ferma dopo), 'riprova' (mossa tra l'attesa e lo scatto) o
 * 'rossa' (l'attesa è scaduta, o la scena si è mossa per TENTATIVI_SCATTO
 * volte di fila), col motivo. `fuoco` dice se a cambiare, tra l'attesa e lo
 * scatto, è stato solo l'elemento a fuoco.
 */
export const esitoScatto = ({ ferma, dopo, scatto, tentativi = TENTATIVI_SCATTO }) => {
  if (!ferma.ferma) return { esito: 'rossa', motivo: `la scena non resta ferma per due frame consecutivi entro ${ferma.entro} ms (${ferma.mosse} letture diverse in ${ferma.frame} frame): ${ferma.firma ?? 'la radice della scena non c\'è'}` }
  if (dopo === ferma.firma) return { esito: 'ok' }
  const { fuoco, motivo } = cambio(ferma.firma, dopo)
  return scatto < tentativi ? { esito: 'riprova', motivo, fuoco } : { esito: 'rossa', motivo: `${motivo} (${tentativi} scatti di fila)`, fuoco }
}

/**
 * L'ESITO di uno scatto per le scene che NON leggono, dove della firma si
 * legge solo l'elemento a fuoco: `prima` quello letto subito prima dello
 * scatto, `dopo` quello letto subito dopo. Stesso elemento → 'ok'; un focus
 * arrivato durante lo scatto → 'riprova', fino a TENTATIVI_SCATTO; poi
 * 'rossa' col nome dell'elemento.
 */
export const esitoFuoco = ({ prima, dopo, scatto, tentativi = TENTATIVI_SCATTO }) => {
  if (dopo === prima) return { esito: 'ok' }
  const motivo = `il focus è cambiato tra l'attesa e lo scatto: ${prima} → ${dopo}`
  return scatto < tentativi ? { esito: 'riprova', motivo, fuoco: true } : { esito: 'rossa', motivo: `${motivo} (${tentativi} scatti di fila)`, fuoco: true }
}

// ---- la pagina vera: la radice e l'ancora sono le ESPRESSIONI della scena (lib/scene.mjs) ----
/** Il lettore della FIRMA nella pagina: la geometria della scena e, in coda, l'elemento a fuoco; null se la radice manca. */
const lettoreDi = (page) => `(() => {
  const geometria = (${firmaFerma.toString()})(() => (${page.root}), ${page.focus ? `() => (${page.focus})` : 'null'})()
  return geometria === null ? null : geometria + ' | fuoco ' + (${fuocoFerma.toString()})()
})`

/** La firma della scena, letta ADESSO (null se la radice manca). */
export const leggiFirma = (s, page) => s.eval(`return (${lettoreDi(page)})()`)

/** L'attesa sulla scena: due frame consecutivi con la stessa firma, al massimo `entro` ms. */
export const attendiScenaFerma = (s, page, { entro = ENTRO_FERMA } = {}) =>
  s.eval(`return (${attendiFermaInPagina.toString()})({ leggi: ${lettoreDi(page)}, entro: ${entro} })`).then((esito) => ({ ...esito, entro }))

/** Il tempo massimo dell'attesa che il FOCUS sia fermo prima di toglierlo. */
export const ENTRO_FUOCO = 2_000

/**
 * L'ELEMENTO A FUOCO, dentro la pagina: «nessuno» (nessun elemento, o il
 * corpo), oppure il tag con il data-testid, o con l'aria-label; senza nessuno
 * dei due, il POSTO tra gli elementi che possono prendere il fuoco — due campi
 * senza nome sono due elementi diversi. NON dice se l'anello di
 * :focus-visible si vede: quello dipende anche da come il fuoco è arrivato.
 */
export const fuocoFerma = () => {
  const el = document.activeElement
  if (!el || el === document.body) return 'nessuno'
  const nome = el.tagName.toLowerCase()
  const testid = el.getAttribute('data-testid')
  const etichetta = el.getAttribute('aria-label')
  if (testid || etichetta) return `${nome}[${testid ?? etichetta}]`
  const posti = document.querySelectorAll('a[href],button,input,select,textarea,[tabindex]')
  return `${nome}#${Array.prototype.indexOf.call(posti, el)}`
}

/** L'elemento a fuoco ADESSO, nella pagina. */
export const leggiFuoco = (s) => s.eval(`return (${fuocoFerma.toString()})()`)

/** L'attesa che il focus sia fermo: lo stesso elemento per due frame consecutivi, al massimo `entro` ms. */
export const attendiFuocoFermo = (s, { entro = ENTRO_FUOCO } = {}) =>
  s.eval(`return (${attendiFermaInPagina.toString()})({ leggi: ${fuocoFerma.toString()}, entro: ${entro} })`).then((esito) => ({ ...esito, entro }))

/**
 * L'AZZERO, dentro la pagina: toglie il fuoco all'elemento che lo ha e fa il
 * controllo — `prima` l'elemento che lo aveva, `resta` ciò che resta dopo il
 * blur (null: niente; un elemento ancora a fuoco, o un anello di
 * :focus-visible rimasto → la scena è ROSSA). `leggi` è fuocoFerma.
 */
export const azzeraFuocoInPagina = (leggi) => {
  const a = document.activeElement
  const prima = a && a !== document.body ? leggi() : null
  if (prima && typeof a.blur === 'function') a.blur()
  const ancora = leggi()
  const anelli = document.querySelectorAll(':focus-visible').length
  if (ancora === 'nessuno' && anelli === 0) return { prima, resta: null }
  return { prima, resta: (ancora === 'nessuno' ? 'nessun elemento a fuoco' : ancora) + (anelli ? ' · :focus-visible × ' + anelli : '') }
}

/**
 * L'AZZERO nella scena: PRIMA aspetta che il focus sia fermo (non più di
 * `entro` ms: scaduto, si va avanti con `ferma` false), POI lo toglie e fa il
 * controllo. Torna { ferma, mosse, ms, perso, errore, prima, resta }: `prima`
 * l'elemento che lo aveva, `resta` ciò che resta dopo il blur.
 */
export const azzeraFuoco = async (s, { entro = ENTRO_FUOCO } = {}) => {
  // l'attesa non deve mai fermare la corsa: se la pagina non risponde, si va avanti e `perso` dice perché
  const attesa = await attendiFuocoFermo(s, { entro }).catch((e) => ({ ferma: false, mosse: 0, ms: entro, perso: true, errore: String(e?.message ?? e).slice(0, 300) }))
  const { prima, resta } = await s.eval(`return (${azzeraFuocoInPagina.toString()})((${fuocoFerma.toString()}))`)
  const { ferma, mosse, ms, perso, errore } = attesa
  return { ferma, mosse, ms, perso, errore, prima, resta }
}
