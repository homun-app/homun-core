#!/usr/bin/env node
// Fase migrazione-catalogo (M4a): I RITAGLI VERI. Ogni voce di
// docs/migrazione/ruoli.json fotografata nella sua schermata, col suo
// contenuto: l'elemento VERO dell'app, non un campione ridisegnato.
//
//   node scripts/migrazione/ritagli.mjs [--app <cartella>] [--fogli <cartella>] [--tieni-app] [--solo id1,id2]
//
// 1. compila l'app in una cartella temporanea (mktemp -d in T/): tutto ciò che
//    sta nella radice del repo vi è collegato, out/ è il build di adesso, con
//    il plugin babel (babel-plugin-voci.mjs) nella pipeline del renderer che
//    mette `data-voce="file:riga"` sugli elementi delle voci. MAI in out/ del
//    repo: --app è una cartella già pronta (package.json + out/).
// 2. apre TUTTE le scene (PAGES e GALLERIA_PAGES di lib/scene.mjs) con il
//    motore della galleria (lib/sonda.mjs: dati temporanei, HOME finta,
//    modello e Ollama finti, orologio fermo) e non confronta niente.
// 3. per ogni [data-voce] visibile, con area > 0 e dentro la finestra: legge
//    le misure da getComputedStyle (altezza, larghezza, padding, font-size,
//    border-radius, background-color) e ritaglia il rettangolo con 8 px di
//    margine. La finestra è alla scala 2 (viewport({ scala: 2 }): il CDP della
//    sonda non espone il clip), il PNG intero si ritaglia con magick in pixel
//    del dispositivo, poi -strip. Una voce vista in più scene: tiene il primo
//    ritaglio e conta le scene.
// 4. scrive i FOGLI PER RUOLO (fogli.mjs) in una cartella di T/ che RESTA.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { avviaSonda, ROOT, TMP_BASE } from '../lib/sonda.mjs'
import { PAGES, GALLERIA_PAGES, closeOverlays, openOverlay, openPage, preparaDeterministica, ISTANTE_FERMO } from '../lib/scene.mjs'
import { modelloFinto } from '../lib/modello-finto.mjs'
import { ollamaFinto } from '../lib/servizio-locale-finto.mjs'
import { ruoloPieno } from './ruoli.mjs'
import { pagineDeiFogli } from './fogli.mjs'

export const MAGICK = '/opt/homebrew/bin/magick'
export const MARGINE = 8
export const SCALA = 2
/** le scene aperte a 900 di larghezza oltre che a 1280, come la galleria */
export const LARGHEZZE_EXTRA = ['chat', 'plugin-lista', 'libreria-griglia']
const altezzaDi = (w) => (w === 900 ? 640 : 800)

/** Il rettangolo con 8 px di margine, in pixel del dispositivo, ritagliato ai bordi della finestra. */
export function clipDi([l, t, w, h], finestra, margine = MARGINE, scala = SCALA) {
  const x = Math.round(Math.max(0, l - margine) * scala)
  const y = Math.round(Math.max(0, t - margine) * scala)
  return { x, y, width: Math.round(Math.min(finestra[0], l + w + margine) * scala) - x, height: Math.round(Math.min(finestra[1], t + h + margine) * scala) - y }
}

/**
 * L'app dei ritagli: una cartella temporanea con dentro, per nome, tutto ciò
 * che sta nella radice del repo (collegato: vendor, build, resources,
 * node_modules… l'app li trova dove li trova di solito) e un out/ NUOVO,
 * compilato col config dei ritagli. La cartella va rimossa a fine corsa.
 */
export function preparaApp(radice = ROOT) {
  const app = mkdtempSync(join(TMP_BASE, 'sandbot-ritagli-app-'))
  for (const nome of readdirSync(radice)) {
    if (nome.startsWith('.') || nome === 'out') continue
    symlinkSync(join(radice, nome), join(app, nome), statSync(join(radice, nome)).isDirectory() ? 'dir' : 'file')
  }
  mkdirSync(join(app, 'out'))
  let esito
  try {
    esito = spawnSync(join(radice, 'node_modules', '.bin', 'electron-vite'), ['build', '--config', join(radice, 'scripts', 'migrazione', 'ritagli.config.mjs'), '--outDir', join(app, 'out')], { cwd: radice, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  } catch (e) { rmSync(app, { recursive: true, force: true }); throw e }
  if (esito.status !== 0) {
    rmSync(app, { recursive: true, force: true }) // la corsa non è cominciata: della cartella non resta nulla
    // la coda dice dove, la testa dice perché
    const stderr = String(esito.stderr ?? '')
    throw new Error(`compilazione dei ritagli fallita (${esito.status}): ${stderr.slice(0, 900)}\n…\n${stderr.slice(-900)}`)
  }
  return app
}

/** Quanti marcatori data-voce ci sono nel build del renderer (attributo `data-voce="…"` o chiave `"data-voce":"…"`): 0 significa che il plugin non è entrato. */
export function marcatoriNelBuild(cartella) {
  const renderer = join(cartella, 'out', 'renderer')
  let n = 0
  const visita = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) visita(p); else if (/\.(js|mjs|cjs|html)$/.test(f)) n += (readFileSync(p, 'utf8').match(/data-voce["']?\s*[:=]\s*["'][^"']+["']/g) ?? []).length } }
  visita(renderer)
  return n
}

/** Quante voci ha marcato il plugin nel build: i marcatori sono «file:riga», un valore per voce. */
export const vociMarcatriciNelBuild = (cartella) => {
  const mappa = JSON.parse(readFileSync(join(ROOT, 'docs/migrazione/ruoli.json'), 'utf8')).voci.length
  return { marcatori: marcatoriNelBuild(cartella), voci: mappa }
}

// nel renderer: le voci visibili (area > 0, dentro la finestra) col rettangolo e le misure
export const LETTURA = `const W = window.innerWidth, H = window.innerHeight
  const px = (v) => Math.round(parseFloat(v) * 2) / 2
  const colore = (c) => { const m = c.match(/rgba?\\(([^)]+)\\)/); if (!m) return c; const [r, g, b, a = 1] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return a === 0 ? 'trasparente' : '#' + [r, g, b].map((n) => Math.round(n).toString(16).padStart(2, '0')).join('') + (a !== 1 ? ' al ' + Math.round(a * 100) + '%' : '') }
  const quattro = (a, b, c, d) => String(a === b && b === c ? a : a === c && b === d ? a + ' ' + b : [a, b, c, d].join(' '))
  const bordi = (f) => quattro(f('Top'), f('Right'), f('Bottom'), f('Left')).split(' ').map((x) => x + 'px').join(' ')
  return [...document.querySelectorAll('[data-voce]')].flatMap((el) => {
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el)
    if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) < 0.05) return []
    if (!(r.width > 0 && r.height > 0)) return []
    if (r.left < -0.5 || r.top < -0.5 || r.right > W + 0.5 || r.bottom > H + 0.5) return []
    return [{ voce: el.dataset.voce, rettangolo: [r.left, r.top, r.width, r.height].map(px), misure: {
      altezza: px(r.height) + 'px', larghezza: px(r.width) + 'px',
      padding: bordi((l) => px(cs['padding' + l])),
      raggio: [cs.borderTopLeftRadius, cs.borderTopRightRadius, cs.borderBottomRightRadius, cs.borderBottomLeftRadius].map((x) => (parseFloat(x) >= 999 ? 'pieno' : px(x) + 'px')).join(' ').replace(/^(\\S+) \\1 \\1 \\1$/, '$1').replace(/^(\\S+) \\1 (\\S+) \\2$/, '$1 $2'), // rounded-full vale calc(infinity * 1px): il browser lo blocca a un numero enorme
      font: cs.fontSize, fondo: colore(cs.backgroundColor) } }]
  })`

const T0 = Date.now()
const log = (...a) => console.log('[ritagli]', `+${((Date.now() - T0) / 1000).toFixed(1)}s`, ...a)

/** Come la galleria: dopo il reload di una scena seminata la pagina torna e il pannello del bot si chiude. */
const ricaricaRenderer = async (s) => {
  await s.eval(`location.reload(); return true`)
  await s.attendi(`!!document.querySelector('form textarea')`, { entro: 30_000, motivo: 'la pagina sia tornata dopo il reload (scena seminata)' })
  await s.eval(`document.querySelector('button[aria-label="Chiudi il pannello"]')?.click(); return true`)
}

async function main() {
  const argv = process.argv.slice(2)
  const arg = (flag) => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : undefined)
  const SOLO = arg('--solo')?.split(',').map((x) => x.trim()).filter(Boolean) ?? null
  // la cartella dei fogli (mktemp -d) nasce quando l'app è pronta: una corsa caduta prima non lascia una cartella vuota
  const dataFogli = arg('--fogli') ?? null
  let fogliDir = dataFogli
  const creaFogli = () => { fogliDir ??= mkdtempSync(join(TMP_BASE, 'sandbot-fogli-')); mkdirSync(join(fogliDir, 'ritagli'), { recursive: true }) }
  const ritagliDir = () => join(fogliDir, 'ritagli')

  // 1. l'app
  let app = arg('--app') ?? null
  const appNostra = !app
  if (!app) app = preparaApp()
  creaFogli()
  if (!existsSync(join(app, 'out', 'renderer', 'index.html'))) throw new Error(`in ${app} non c'è out/renderer/index.html: l'app non è compilata`)
  const { marcatori, voci: quanteVoci } = vociMarcatriciNelBuild(app)
  log(`app: ${app}${appNostra ? ' (compilata adesso)' : ''} · marcatori data-voce nel renderer: ${marcatori} su ${quanteVoci} voci`)
  if (marcatori === 0) throw new Error('nessun marcatore nel build: il plugin non è entrato nella pipeline babel del renderer')

  // le voci di ruoli.json: a ognuna il suo ritaglio
  const ruoli = JSON.parse(readFileSync(join(ROOT, 'docs/migrazione/ruoli.json'), 'utf8'))
  const perVoce = new Map(ruoli.voci.map((v) => [`${v.file}:${v.riga}`, { file: v.file, riga: v.riga, tag: v.tag, ruolo: v.ruolo, ruoloPieno: ruoloPieno(v), motivo: v.motivo, certezza: v.certezza, punti: v.punti, scene: [], misure: null, png: null }]))

  const modello = modelloFinto()
  const servizio = ollamaFinto()
  let s = null
  let esito = 0
  try {
    const porta = await modello.avvia()
    const urlServizio = await servizio.avvia()
    s = await avviaSonda({
      prefix: 'sandbot-ritagli', appDir: app,
      envExtra: { SANDBOT_TEST_LOCAL_LLM_URLS: `ollama=${urlServizio}` },
      orologioFermo: new Date(ISTANTE_FERMO).toISOString(),
      interruttoriChromium: ['--disable-gpu', '--disable-gpu-rasterization', '--disable-lcd-text', '--disable-font-subpixel-positioning', '--force-color-profile=srgb', '--disable-partial-raster'],
      foglioGalleria: true,
      log
    })
    await s.avvia()
    log('pagina su; orologio fermo, animazioni spente')

    /** Le voci visibili in questa scena: misure e, per chi non ha ancora un ritaglio, il PNG. */
    const ritaglia = async (nome, finestra) => {
      await s.eval(`await document.fonts.ready; return true`)
      await s.assesta()
      await s.puntatoreNeutro()
      const trovate = await s.eval(LETTURA)
      const intera = join(ritagliDir(), `.scena-${nome.replace(/[^a-z0-9-]/gi, '_')}.png`)
      writeFileSync(intera, await s.screenshotRaw())
      let nuove = 0, ignote = 0
      for (const t of trovate) {
        const voce = perVoce.get(t.voce)
        if (!voce) { ignote++; continue }
        if (!voce.scene.includes(nome)) voce.scene.push(nome)
        if (voce.png) continue // vista in più scene: tiene il primo ritaglio
        const { x, y, width, height } = clipDi(t.rettangolo, finestra)
        if (!(width > 0 && height > 0)) continue
        voce.png = `${basename(voce.file, '.tsx')}-${voce.riga}.png`
        const r = spawnSync(MAGICK, [intera, '-crop', `${width}x${height}+${x}+${y}`, '+repage', '-strip', join(ritagliDir(), voce.png)], { encoding: 'utf8' })
        if (r.status !== 0) { voce.png = null; throw new Error(`magick -crop fallito su ${voce.png}: ${String(r.stderr).slice(0, 300)}`) }
        voce.misure = t.misure
        nuove++
      }
      rmSync(intera)
      log(`scena ${nome}: ${trovate.length} voci visibili · ${nuove} ritagli nuovi${ignote ? ` · ${ignote} marcatori senza voce` : ''}`)
    }

    const pages = [...PAGES, ...GALLERIA_PAGES].filter((p) => !SOLO || SOLO.includes(p.id))
    let ctx = null
    for (const page of pages) {
      for (const w of [1280, ...(LARGHEZZE_EXTRA.includes(page.id) ? [900] : [])]) {
        const nome = `${page.id}${w !== 1280 ? `-${w}` : ''}`
        const finestra = [w, altezzaDi(w)]
        await s.scena(`${page.id} ${w}/chiaro`)
        await s.viewport(w, altezzaDi(w), { scala: SCALA })
        await s.tema('chiaro')
        await closeOverlays(s)
        if (page.when === 'prima-del-setup') {
          // la guida iniziale: prima del setup, come nella galleria; la fila dei passi deve essere ferma
          await s.attendi(`!!document.querySelector('[data-testid="guide-view"]')`, { entro: 25_000, motivo: 'la guida iniziale compaia' })
          const railTesto = `(() => { const r = document.querySelector('[data-testid="guide-rail"]'); return r ? (r.textContent ?? '').trim() : null })()`
          let prima = await s.eval(`return ${railTesto}`).catch(() => null)
          for (let i = 0; i < 20; i++) {
            await s.attendi(`(() => { return true })()`, { entro: 700, passo: 700 }).catch(() => undefined)
            const seconda = await s.eval(`return ${railTesto}`).catch(() => null)
            if (prima !== null && seconda === prima) break
            prima = seconda
          }
        } else {
          if (!ctx) { const pronto = await preparaDeterministica(s, { providerPort: porta }); ctx = pronto.ctx; log('setup deterministico fatto') }
          if (page.seed) { await page.seed(s, ctx); await ricaricaRenderer(s) }
          await openPage(s, page, ctx)
          if (page.overlay) await openOverlay(s, page)
          if (page.prepare === 'chat-fondo') await s.eval(`const sc = document.querySelector('main .overflow-y-auto'); const n = document.querySelector('[data-notice]'); if (sc && n) sc.scrollTop = Math.max(0, n.getBoundingClientRect().top - sc.getBoundingClientRect().top - 60); else if (sc) sc.scrollTop = sc.scrollHeight; return true`)
          if (page.prepare === 'chat-md') await s.eval(`const sc = document.querySelector('main .overflow-y-auto'); if (sc) sc.scrollTop = sc.scrollHeight; return true`)
          // le sezioni ASINCRONE: si aspetta la condizione, non un tempo (come nella galleria)
          if (page.id === 'impostazioni-generali') await s.attendi(`(() => { const d = [...document.querySelectorAll('[role="dialog"]')].find((x) => x.querySelector('nav')); if (!d) return false; const t = d.textContent ?? ''; return !t.includes('Sto guardando') && !!d.querySelector('[data-testid="disk-space-section"]') && t.includes('Spazio libero sul Mac') })()`, { entro: 10_000, motivo: 'le sezioni asincrone delle Impostazioni Generali siano caricate' }).catch(() => undefined)
          if (page.id === 'plugin-autorizzazioni') await s.attendi(`!!document.querySelector('[data-testid="plugin-permissions"] [data-testid^="plugin-group-"]')`, { entro: 15_000, motivo: 'gli strumenti del plugin siano a schermo' }).catch(() => undefined)
        }
        await s.attendiRete({ quieta: 300, entro: 8_000 }).catch(() => undefined)
        await s.attendiStabile('body', { entro: 4_000 }).catch(() => undefined)
        try { await ritaglia(nome, finestra) } catch (e) { esito = 1; log('✗', nome, e?.message ?? e) }
        if (page.unseed) { await page.unseed(s, ctx); await ricaricaRenderer(s) }
      }
    }
  } catch (e) {
    esito = 1
    log('FATAL:', e?.stack ?? e)
  } finally {
    modello.chiudi()
    if (s) { const fine = await s.fine().catch((e) => ({ cartelleRimaste: [String(e?.message ?? e)] })); if (fine.cartelleRimaste?.length) { esito = 1; log('ERRORE DI PULIZIA della sonda:', fine.cartelleRimaste.join(', ')) } }
    await servizio.chiudi().catch(() => undefined)
  }

  // 4. i fogli (restano)
  const voci = [...perVoce.values()]
  const pagine = pagineDeiFogli({ voci, quando: new Date().toISOString() })
  for (const [nome, html] of Object.entries(pagine)) writeFileSync(join(fogliDir, nome), html)
  writeFileSync(join(fogliDir, 'ritagli.json'), `${JSON.stringify({ quando: new Date().toISOString(), voci }, null, 1)}\n`)
  const viste = voci.filter((v) => v.png)
  const punti = (l) => l.reduce((s, v) => s + v.punti, 0)
  log(`voci ${voci.length} (${punti(voci)} punti) · viste in almeno una scena ${viste.length} (${punti(viste)} punti) · mai viste ${voci.length - viste.length} (${punti(voci) - punti(viste)} punti)`)
  log(`fogli: ${join(fogliDir, 'index.html')} (${Object.keys(pagine).length} pagine, ${viste.length} PNG)`)
  if (appNostra) {
    if (argv.includes('--tieni-app')) log(`--tieni-app: l'app compilata resta in ${app}`)
    else { rmSync(app, { recursive: true, force: true }); log('app temporanea rimossa') }
  }
  process.exit(esito)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main()
