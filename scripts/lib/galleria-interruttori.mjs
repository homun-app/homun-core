// fase prove-rilascio (PR1, tappa 1c): GLI INTERRUTTORI CHROMIUM del rendering
// DETERMINISTICO della galleria — gli stessi a ogni corsa, e INDIPENDENTI dallo
// schermo che è collegato.
//
// La causa delle 172/172 diverse del 4/12 (senza una riga del renderer
// cambiata): la SCALA DELLO SCHERMO. Le approvate del 3/12 erano state catturate
// con uno schermo a scala 1; il 4/12 era collegato il solo Retina (scala 2) e la
// cattura a scala 1 (Emulation.setDeviceMetricsOverride) seguiva lo stesso la
// scala dello schermo vero: il testo scendeva di 1 px, a glifi e riquadri fermi,
// e nelle liste lo scarto si accumulava scendendo (attivita-chiaro 2123 px
// veri, chat-chiaro 10929, chat-squadra-coda-chiaro 13157: rifatto il 4/12,
// tappa 1c, con quegli interruttori e senza quello della scala). Le metriche
// dei font sono ESCLUSE (tappa 1b: gli override CSS non cambiano un pixel).
// Con --force-device-scale-factor=1 le scene tornano uguali alle approvate:
// una galleria non dipende dal monitor.
//
// Perché qui e non in galleria.mjs: la galleria è uno script che parte
// all'import (legge argv e avvia l'app: niente export); la regola sta in un
// modulo e si prova da sola, senza app né cattura
// (scripts/__tests__/galleria-interruttori.test.ts).

/** Gli interruttori che la galleria passa ad avviaSonda (interruttoriChromium), tutti. */
export const INTERRUTTORI_GALLERIA = Object.freeze([
  // rasterizzazione software, niente LCD/subpixel, profilo colore forzato:
  // il testo si rasterizza uguale a ogni corsa
  '--disable-gpu',
  '--disable-gpu-rasterization',
  '--disable-lcd-text',
  '--disable-font-subpixel-positioning',
  '--force-color-profile=srgb',
  '--disable-partial-raster',
  // la scala del dispositivo è 1 SEMPRE, qualunque schermo sia collegato
  '--force-device-scale-factor=1'
])
