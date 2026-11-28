# DESIGN — la fonte unica del design

Le regole visive di Homun stanno in un posto solo: i token in `src/renderer/src/styles.css`, i pezzi in `src/renderer/src/components/ui/`, la guardia in `src/renderer/src/__tests__/design-scan.ts` (le eccezioni in `src/renderer/src/lib/design-exceptions.ts`). Il resto del renderer li usa e non li riscrive. Le misure di fabbrica di Tailwind (taglie di testo, raggi, pesi, interlinee) sono fuori dal tema: restano solo quelle di questa pagina.

## Token

I valori sono i letterali di `styles.css`: quelli dei colori del tema chiaro stanno in `:root`, gli stessi nomi sono ridefiniti nel blocco `.dark` (tabella in fondo); la mappa `--color-*` in `@theme inline` li porta alle utility Tailwind.

**Testo** — sei dimensioni, ognuna con la sua interlinea. Figtree per tutto; Bricolage Grotesque (`font-display`) solo per il titolo di pagina e i titoli dei documenti. La radice resta a 16 px.

| Token | Valore | Quando si usa |
|---|---|---|
| `--text-caption` | 12px | metadati, orari, badge, intestazioni di tabella, contatori |
| `--text-caption--line-height` | 16px | l'interlinea che accompagna text-caption |
| `--text-small` | 13px | seconde righe grigie, descrizioni, celle secondarie, aiuti sotto i campi |
| `--text-small--line-height` | 18px | l'interlinea che accompagna text-small |
| `--text-body` | 14px | il default dell'interfaccia (sta sul body): righe, bottoni, campi, menu, celle |
| `--text-body--line-height` | 20px | l'interlinea che accompagna text-body |
| `--text-reading` | 16px | i messaggi della chat e il testo dei documenti |
| `--text-reading--line-height` | 26px | l'interlinea che accompagna text-reading |
| `--text-title` | 20px | titoli di dialoghi, schede, pannelli; titoli di sezione grandi |
| `--text-title--line-height` | 28px | l'interlinea che accompagna text-title |
| `--text-page` | 28px | il titolo di pagina (con font-display) |
| `--text-page--line-height` | 34px | l'interlinea che accompagna text-page |

**Pesi e caratteri**

| Token | Valore | Quando si usa |
|---|---|---|
| `--font-weight-normal` | 400 | il testo |
| `--font-weight-medium` | 500 | etichette e titoli di riga |
| `--font-weight-semibold` | 600 | titoli |
| `--font-display` | "Bricolage Grotesque Variable", "Bricolage Grotesque", system-ui, sans-serif | solo il titolo di pagina e i titoli dei documenti |
| `--font-sans` | "Figtree Variable", "Figtree", system-ui, sans-serif | tutto il resto dell'interfaccia (sta sul body) |

**Spaziature** — la scala di Tailwind per il resto: 0.5 1 1.5 2 3 4 5 6 8 10 12 16.

| Token | Valore | Quando si usa |
|---|---|---|
| `--spacing-page-margin` | 32px | il margine laterale della pagina |
| `--spacing-page-margin-narrow` | 24px | lo stesso margine sotto i 900 px di area |
| `--spacing-section` | 32px | fra le sezioni |
| `--spacing-section-head` | 12px | dal titolo di sezione al contenuto |
| `--spacing-block` | 16px | fra i blocchi |
| `--spacing-row` | 52px | la riga delle liste nelle pagine (con logo) |
| `--spacing-row-text` | 40px | la riga di lista di solo testo |
| `--spacing-row-nav` | 36px | la voce della barra di navigazione (R3: i 52 valgono per le liste, non per una barra) |
| `--spacing-row-pad` | 12px | il respiro verticale della riga di elenco |
| `--spacing-row-gap` | 12px | icona→testo nella riga di elenco |
| `--spacing-control` | 36px | controlli: default (bottoni, campi, ricerca) |
| `--spacing-control-sm` | 32px | controlli piccoli (toolbar, menu, icone delle testate) |
| `--spacing-col-head` | 52px | la riga in cima a ogni colonna: la fascia di trascinamento |

**Raggi**

| Token | Valore | Quando si usa |
|---|---|---|
| `--radius-control` | 8px | bottoni rettangolari, campi, menu, celle selezionate |
| `--radius-surface` | 14px | schede, bolle della chat, popover, dialoghi |

**Larghezze del contenuto** — due, non di più (C2, fase linguaggio): sotto quella larghezza il contenuto occupa l'area meno i margini.

| Token | Valore | Quando si usa |
|---|---|---|
| `--w-reading` | 720px | chat, documenti |
| `--w-wide` | 1120px | OGNI elenco, scheda e impostazione: una larghezza sola, che non cambia con la scheda |
| `--container-reading` | var(--w-reading) | la stessa misura come contenitore (max-w-reading) |
| `--container-wide` | var(--w-wide) | la stessa misura come contenitore (max-w-wide) |

**Ombra**

| Token | Valore | Quando si usa |
|---|---|---|
| `--shadow-soft` | 0 20px 50px -25px oklch(0.2 0.02 80 / 0.25) | l'ombra morbida degli elenchi sospesi (per esempio l'elenco del ModelPicker) |

**Colori — la mappa delle utility (`@theme inline`)** — ogni riga porta la variabile del tema all'utility Tailwind (`bg-primary`, `text-muted-foreground`, `border-border`…).

| Token | Valore | Quando si usa |
|---|---|---|
| `--color-background` | var(--background) | il fondo dell'interfaccia |
| `--color-foreground` | var(--foreground) | il testo in primo piano |
| `--color-card` | var(--card) | il fondo delle schede e del pannello destro |
| `--color-card-foreground` | var(--card-foreground) | il testo sulle schede |
| `--color-popover` | var(--popover) | il fondo dei menu e dei popover |
| `--color-popover-foreground` | var(--popover-foreground) | il testo dei menu |
| `--color-primary` | var(--primary) | il colore primario (il bottone primary) |
| `--color-primary-foreground` | var(--primary-foreground) | il testo sul primario |
| `--color-secondary` | var(--secondary) | il fondo secondario |
| `--color-secondary-foreground` | var(--secondary-foreground) | il testo sul secondario |
| `--color-muted` | var(--muted) | il fondo tenue (hover, secondario) |
| `--color-muted-foreground` | var(--muted-foreground) | il grigio delle seconde righe |
| `--color-accent` | var(--accent) | la voce di menu evidenziata (focus) |
| `--color-accent-foreground` | var(--accent-foreground) | il testo sulla voce evidenziata |
| `--color-destructive` | var(--destructive) | le azioni distruttive (Rifiuta) |
| `--color-destructive-foreground` | var(--destructive-foreground) | il testo sulle azioni distruttive |
| `--color-border` | var(--border) | i filetti |
| `--color-waiting` | var(--waiting) | l'ambra dei «ti aspetta» e delle card di rischio |
| `--color-input` | var(--input) | il bordo dei campi |
| `--color-ring` | var(--ring) | l'anello del fuoco da tastiera |
| `--color-ring-offset-background` | var(--background) | lo sfondo sotto l'anello del fuoco |
| `--color-chart-1` | var(--chart-1) | il primo colore dei grafici e dei pallini di stato |
| `--color-chart-2` | var(--chart-2) | il secondo colore dei grafici |
| `--color-guide-good` | var(--guide-good) | il verde dei testi della guida (G7) |
| `--color-chart-3` | var(--chart-3) | il terzo colore dei grafici |
| `--color-chart-4` | var(--chart-4) | il quarto colore dei grafici |
| `--color-chart-5` | var(--chart-5) | il quinto colore dei grafici |
| `--color-sidebar` | var(--sidebar) | il fondo della barra di sinistra |
| `--color-sidebar-foreground` | var(--sidebar-foreground) | il testo della barra |
| `--color-sidebar-primary` | var(--sidebar-primary) | il primario dentro la barra |
| `--color-sidebar-primary-foreground` | var(--sidebar-primary-foreground) | il testo sul primario della barra |
| `--color-sidebar-accent` | var(--sidebar-accent) | la voce evidenziata della barra |
| `--color-sidebar-accent-foreground` | var(--sidebar-accent-foreground) | il testo sulla voce evidenziata della barra |
| `--color-sidebar-border` | var(--sidebar-border) | i filetti della barra |
| `--color-sidebar-ring` | var(--sidebar-ring) | l'anello del fuoco nella barra |
| `--shadow-soft` | var(--shadow-soft) | l'utility Tailwind `shadow-soft` |

**Colori — tema chiaro (`:root`)**

| Token | Valore | Quando si usa |
|---|---|---|
| `--background` | oklch(0.975 0.006 85) | il fondo dell'app (e del velo della testata) |
| `--card` | oklch(0.995 0.003 85) | il fondo delle schede e del pannello destro |
| `--muted` | oklch(0.94 0.008 85) | il fondo tenue |
| `--muted-foreground` | oklch(0.5 0.01 80) | il grigio delle seconde righe |
| `--foreground` | oklch(0.18 0.01 80) | il testo in primo piano |
| `--border` | oklch(0.9 0.01 85) | i filetti |
| `--card-foreground` | oklch(0.129 0.042 264.695) | il testo sulle schede |
| `--popover` | oklch(1 0 0) | il fondo dei menu |
| `--popover-foreground` | oklch(0.129 0.042 264.695) | il testo dei menu |
| `--primary` | oklch(0.208 0.042 265.755) | il primario |
| `--primary-foreground` | oklch(0.984 0.003 247.858) | il testo sul primario |
| `--secondary` | oklch(0.968 0.007 247.896) | il fondo secondario |
| `--secondary-foreground` | oklch(0.208 0.042 265.755) | il testo sul secondario |
| `--accent` | oklch(0.968 0.007 247.896) | la voce di menu evidenziata |
| `--accent-foreground` | oklch(0.208 0.042 265.755) | il testo sulla voce evidenziata |
| `--destructive` | oklch(0.577 0.245 27.325) | le azioni distruttive |
| `--destructive-foreground` | oklch(0.984 0.003 247.858) | il testo sulle azioni distruttive |
| `--input` | oklch(0.929 0.013 255.508) | il bordo dei campi |
| `--ring` | oklch(0.704 0.04 256.788) | l'anello del fuoco |
| `--chart-1` | oklch(0.646 0.222 41.116) | grafici e pallini di stato |
| `--chart-2` | oklch(0.6 0.118 184.704) | grafici |
| `--guide-good` | oklch(0.48 0.11 175) | il verde dei testi della guida |
| `--chart-3` | oklch(0.398 0.07 227.392) | grafici |
| `--chart-4` | oklch(0.828 0.189 84.429) | grafici |
| `--chart-5` | oklch(0.769 0.188 70.08) | grafici |
| `--sidebar` | oklch(0.984 0.003 247.858) | la barra di sinistra |
| `--sidebar-foreground` | oklch(0.129 0.042 264.695) | il testo della barra |
| `--sidebar-primary` | oklch(0.208 0.042 265.755) | il primario della barra |
| `--sidebar-primary-foreground` | oklch(0.984 0.003 247.858) | il testo sul primario della barra |
| `--sidebar-accent` | oklch(0.968 0.007 247.896) | la voce evidenziata della barra |
| `--sidebar-accent-foreground` | oklch(0.208 0.042 265.755) | il testo sulla voce evidenziata |
| `--sidebar-border` | oklch(0.929 0.013 255.508) | i filetti della barra |
| `--sidebar-ring` | oklch(0.704 0.04 256.788) | l'anello del fuoco nella barra |
| `--waiting` | oklch(0.55 0.12 80) | l'ambra dei «ti aspetta» e delle card di rischio |
| `--bubble-user` | oklch(0.208 0.042 265.755) | la bolla dei messaggi dell'utente (stessi valori di --primary) |
| `--bubble-user-foreground` | oklch(0.984 0.003 247.858) | il testo nella bolla dell'utente |
| `--bot-ink` | oklch(0.16 0.01 80) | la mascotte: l'inchiostro |
| `--bot-screen` | oklch(0.2 0.01 80) | la mascotte: lo schermo |
| `--bot-blush` | oklch(0.75 0.15 15) | la mascotte: il blush |
| `--bot-c1` | oklch(0.68 0.2 45) | la palette della mascotte (forme grandi) |
| `--bot-c2` | oklch(0.65 0.24 355) | la palette della mascotte |
| `--bot-c3` | oklch(0.72 0.17 155) | la palette della mascotte |
| `--bot-c4` | oklch(0.62 0.19 255) | la palette della mascotte |
| `--bot-c5` | oklch(0.82 0.16 90) | la palette della mascotte |
| `--bot-c6` | oklch(0.7 0.12 195) | la palette della mascotte |
| `--bot-c7` | oklch(0.25 0.01 80) | la palette della mascotte |
| `--bot-dot-c1` | oklch(0.51 0.2 45) | i puntini di stato dei bot (R5: tinta del bot, contrasto ≥ 3:1) |
| `--bot-dot-c2` | oklch(0.59 0.24 355) | i puntini di stato dei bot |
| `--bot-dot-c3` | oklch(0.39 0.17 155) | i puntini di stato dei bot |
| `--bot-dot-c4` | oklch(0.44 0.19 255) | i puntini di stato dei bot |
| `--bot-dot-c5` | oklch(0.4 0.16 90) | i puntini di stato dei bot |
| `--bot-dot-c6` | oklch(0.39 0.12 195) | i puntini di stato dei bot |
| `--bot-dot-c7` | oklch(0.25 0.01 80) | i puntini di stato dei bot |
| `--shadow-soft` | 0 20px 50px -25px oklch(0.2 0.02 80 / 0.25) | l'ombra morbida |

**Colori — tema scuro (`.dark`)** — gli stessi nomi del tema chiaro, con i valori che il blocco `.dark` ridefinisce.

| Token | Valore | Quando si usa |
|---|---|---|
| `--background` | oklch(0.129 0.042 264.695) | il fondo dell'app in scuro |
| `--foreground` | oklch(0.984 0.003 247.858) | il testo in scuro |
| `--card` | oklch(0.208 0.042 265.755) | le schede in scuro |
| `--card-foreground` | oklch(0.984 0.003 247.858) | il testo sulle schede |
| `--popover` | oklch(0.208 0.042 265.755) | i menu in scuro |
| `--popover-foreground` | oklch(0.984 0.003 247.858) | il testo dei menu |
| `--primary` | oklch(0.929 0.013 255.508) | il primario in scuro |
| `--primary-foreground` | oklch(0.208 0.042 265.755) | il testo sul primario |
| `--secondary` | oklch(0.279 0.041 260.031) | il fondo secondario |
| `--secondary-foreground` | oklch(0.984 0.003 247.858) | il testo sul secondario |
| `--muted` | oklch(0.279 0.041 260.031) | il fondo tenue |
| `--muted-foreground` | oklch(0.704 0.04 256.788) | il grigio delle seconde righe |
| `--accent` | oklch(0.279 0.041 260.031) | la voce di menu evidenziata |
| `--accent-foreground` | oklch(0.984 0.003 247.858) | il testo sulla voce evidenziata |
| `--destructive` | oklch(0.704 0.191 22.216) | le azioni distruttive |
| `--destructive-foreground` | oklch(0.984 0.003 247.858) | il testo sulle azioni distruttive |
| `--border` | oklch(1 0 0 / 10%) | i filetti in scuro |
| `--input` | oklch(1 0 0 / 15%) | il bordo dei campi |
| `--ring` | oklch(0.551 0.027 264.364) | l'anello del fuoco |
| `--waiting` | oklch(0.78 0.11 80) | l'ambra dei «ti aspetta» |
| `--bubble-user` | oklch(0.929 0.013 255.508) | la bolla dell'utente (come --primary) |
| `--bubble-user-foreground` | oklch(0.208 0.042 265.755) | il testo nella bolla |
| `--chart-1` | oklch(0.488 0.243 264.376) | grafici e pallini di stato |
| `--chart-2` | oklch(0.696 0.17 162.48) | grafici |
| `--guide-good` | oklch(0.696 0.17 162.48) | il verde dei testi della guida |
| `--chart-3` | oklch(0.769 0.188 70.08) | grafici |
| `--chart-4` | oklch(0.627 0.265 303.9) | grafici |
| `--chart-5` | oklch(0.645 0.246 16.439) | grafici |
| `--sidebar` | oklch(0.208 0.042 265.755) | la barra di sinistra |
| `--sidebar-foreground` | oklch(0.984 0.003 247.858) | il testo della barra |
| `--sidebar-primary` | oklch(0.488 0.243 264.376) | il primario della barra |
| `--sidebar-primary-foreground` | oklch(0.984 0.003 247.858) | il testo sul primario della barra |
| `--sidebar-accent` | oklch(0.279 0.041 260.031) | la voce evidenziata della barra |
| `--sidebar-accent-foreground` | oklch(0.984 0.003 247.858) | il testo sulla voce evidenziata |
| `--sidebar-border` | oklch(1 0 0 / 10%) | i filetti della barra |
| `--sidebar-ring` | oklch(0.551 0.027 264.364) | l'anello del fuoco nella barra |
| `--bot-dot-c1` | oklch(0.76 0.2 45) | i puntini in scuro: luminosità che si vede (≥ 3:1) |
| `--bot-dot-c2` | oklch(0.81 0.24 355) | i puntini in scuro |
| `--bot-dot-c3` | oklch(0.72 0.17 155) | i puntini in scuro |
| `--bot-dot-c4` | oklch(0.71 0.19 255) | i puntini in scuro |
| `--bot-dot-c5` | oklch(0.82 0.16 90) | i puntini in scuro |
| `--bot-dot-c6` | oklch(0.71 0.12 195) | i puntini in scuro |
| `--bot-dot-c7` | oklch(0.67 0.01 80) | i puntini in scuro (il c7 era nero su nero) |

## Componenti

### stack
La colonna dell'impaginazione: i figli uno sotto l'altro alla distanza di una variante chiusa delle token — `gap` tight 8 · block 16 (default, fra i blocchi) · section 32 · none. È il pezzo che toglie i `className` di disposizione dalle pagine: fuori da `components/ui/` non si decide più la distanza fra i blocchi. Non usarlo per righe (quella è Row) né per contenere ciò che deve scorrere (lo decide il guscio della pagina).
Galleria: impaginazione.

### row
La riga dell'impaginazione (NON la riga di elenco: quella è ListRow): figli uno accanto all'altro, allineati una volta per tutti (`align` start · center · baseline · stretch) e alla distanza di una variante chiusa — `gap` tight 8 · item 12 (default) · block 16 · section 32 · none; `wrap` per mandare a capo. Chi scrive «flex items-center gap-3» fuori da ui/ sta riscrivendo questo pezzo.
Galleria: impaginazione.

### text
Il testo del catalogo: le sei taglie dei token (page 28 · title 20 · body 14, il default · small 13 · caption 12 · reading 16), ognuna con la sua interlinea; `tone` normale · grigio (le seconde righe) · errore · riuscito · attesa · l'inchiostro dell'app (`primary`: chi lavora — «al lavoro» nella card dell'aiutante, K4a); `weight` i tre pesi del tema (400 · 500 etichette e titoli di riga · 600 titoli); `truncate` per la riga che si taglia. Fuori da ui/ non si sceglie più la taglia di un testo col className. Il tag è quello che il testo è davvero — `as`: p (il default) · span · div · label (con `htmlFor`) · h2 · h3 · strong · li · figcaption · legend; `size="inherit"` quando la taglia viene dal padre; `shrink={false}` quando non deve stringersi (niente `min-w-0`): con le prop di prima le classi sono quelle di prima.
Galleria: testo.

### app-logo
Il logo di un'app del catalogo: il file del repo (o un data: URL), e quando manca l'iniziale su una piastrella tenue — mai un'emoji. La misura la dà chi lo rende con `className` (size-8 nelle righe, size-10 nelle testate di scheda); il raggio e il fondo del tema scuro stanno in lib/app-logos, in un posto solo.
Galleria: identita.

### avatar
La mascotte del bot: il disegno VERO di bot/Bot (le cinque famiglie h-creature · h-robo · h-device · jelly · pixel, la palette della mascotte --bot-c*), alle misure chiuse `size` sm 20 · md 32 (default, le righe) · lg 40 (le testate) · xl 64; `state` cambia occhi e antenne, `label` la rende un'immagine col nome accessibile. Non ridisegnare la mascotte fuori da qui e non confondere la palette: il PUNTINO di stato è BotDot.
Galleria: identita.

### bot-dot
Il puntino del colore di un bot: 8 px, tinta dalla palette `--bot-dot-c1…c7` (R5: contrasto ≥ 3:1 sul fondo della riga, in chiaro e in scuro) — NON dalla palette della mascotte. Il nome del bot resta nel colore del testo: il colore del bot sta qui.
Galleria: identita.

### icon
L'icona del catalogo: SOLO Lucide, con la misura scritta dal pezzo — `size` sm 16 (default: il testo e i bottoni) · lg 20 (le testate). Senza misura lucide disegna 24, e la regola del tema è che la misura si scrive sempre: fuori da ui/ non si scrive più, la scrive questa. aria-hidden di default: l'etichetta accessibile sta nel controllo che la porta.
Galleria: testo.

### grid
La griglia dell'impaginazione: figli in colonne uguali (2 di default, oppure 3 · 4 · 6) alla distanza dei token (`gap` tight 8 · item 12 · block 16 default · section 32). Le card della Libreria e i riquadri a colonne si compongono con questa, non con una griglia scritta in pagina.
Galleria: impaginazione.

### ModelPicker
Il combobox con ricerca per scegliere un modello a mano: ogni riga mostra id, finestra di contesto, le etichette visione/ragionamento/niente tool e il prezzo $/M; si può scrivere un id libero e confermare con Invio; `pillTrigger` lo riduce a una pillola che apre l'elenco. Non usarlo dove i modelli arrivano da provider da collegare (quello è ModelSelect, che offre «Collega»), né come campo di testo qualunque.
Galleria: impostazioni-routine.

### ModelSelect
Il selettore del modello per provider: riga chiusa col nome e il provider grigio, popover con ricerca in cima, modelli raggruppati per provider con le capacità come icone e sotto i provider da collegare; il livello di ragionamento sta nel «⋯» della riga chiusa. Non usarlo per elenchi fuori dai provider collegati (lì ModelPicker), né come select generica (ui/select).
Galleria: impostazioni-modelli, chat-pannello.

### button
Il bottone unico dell'interfaccia: primary/secondary/ghost/destructive, altezze md 36 e sm 32, forma pill per le azioni principali e per il ghost solo-icona (tondo), control per il resto; `icon` per i bottoni con la sola icona (con aria-label); `asChild` per vestire un link. `link` è il bottone di PAROLE: un'azione dentro una frase («— chiudi», «· Vedi perché») o un link nel testo («repository») — niente riquadro, altezza e respiro; la taglia e il peso sono quelli del testo in cui sta, il colore quello dei link, la sottolineatura al passaggio (con `asChild` veste un `<a>`). `destructive` è per le azioni che rifiutano o tolgono (Rifiuta, Elimina): in un'approvazione è SEMPRE rosso pieno, nella card in chat come nel centro e nella coda della squadra (K3: una regola sola). `surface="card"` (K4a) è la variante chiusa del secondario DENTRO una card in chat: sulla pagina il secondary è un passo più scuro del fondo, sulla card tenue (già `bg-muted`) ci sparirebbe dentro, così si fa un passo più chiaro (fondo card); si aggiunge a `variant="secondary"` e non tocca le altre varianti. Le classi da sole si chiamavano `SU_CARD` (K3) e si aggiungevano a mano: sono via. Non usarlo per le righe cliccabili di un elenco (FlatRow), le voci di menu (dropdown-menu) o per scrivere pillole a mano.
Galleria: da-approvare (Consenti pillola, Rifiuta destructive), dialogo-nuovo, card-in-chat (link), scelta (il secondario sulla card: surface="card").

### column-head
La riga di 52 px in cima a OGNI colonna (barra, chat, squadra, pannello destro, pagine): è la fascia di trascinamento della finestra, marcata `data-col-head` perché la sonda la riconosca. Non usarlo per righe di contenuto né fuori dalla cima di una colonna; ogni controllo dentro porta `no-drag`, e il contenuto va in una PageColumn perché titolo e azioni stiano alla larghezza del contenuto.
Galleria: chat, barra.

### data-table
La tabella unica («Collegati», «Uso e costi», «Attività», Registro): intestazioni `text-caption` grigie, celle `text-body`, seconde righe `text-small`, righe da 52, filetti, niente a capo (`table-fixed` con la `<col>` per colonna e `truncate` col titolo intero al passaggio), scorrimento orizzontale DENTRO la tabella. `Cell` per la cella a una riga, `CellStack` per le due righe volute. Non usarlo per elenchi senza colonne (FlatList) né per contenuti che devono andare a capo.
Galleria: plugin-collegati, impostazioni-uso.

### dialog
Il dialogo modale (Radix): titolo `text-title`, descrizione `text-small`, mai più alto della finestra (scorre dentro), ✕ in alto a destra; il default di larghezza min(32rem, 100%-2rem) si sostituisce davvero con il max-w del chiamante. Non usarlo per pagine a tutta area (PageShell) né per menu agganciati a un bottone (dropdown-menu); il dialogo, il suo velo e i menu bucano le fasce di trascinamento.
Galleria: dialogo-nuovo, impostazioni-generali.

### dropdown-menu
Il menu a comparsa (Radix): voci `text-body` con icone a 16, variante destructive, checkbox e radio col segno disegnato, etichette `text-caption`, scorciatoie; resta dentro la finestra (collisionPadding 12). Non usarlo per scegliere un modello (ModelSelect), per azioni sempre visibili (button) o per schede (UnderlineTabs).
Galleria: menu-account, chat (menu «Ragiona»).

### card
La superficie del catalogo: UNA forma sola — rounded-surface, bordo del tema, fondo card, NESSUNA ombra — per le card in chat e le schede della griglia. Il respiro interno è una variante chiusa (`padding` block 16 di default · none per chi lo decide da sé); il ritmo del contenuto lo decide chi la riempie (Stack). Non usarla per gli elenchi (righe a filo: ListGroup) né per i menu (popover).
Galleria: superfici.

### filter-chips
Le pillole di filtro della barra, in TRE varianti chiuse: `Scelta` (la scelta singola col conteggio, accesa piena) · `Menu` (la pillola-menu «Bot: tutti ▾», che prende il posto dei `<select>` di filtro di Libreria) · `Interruttore` (la pillola che accende un filtro, «Archiviati»). Prendono il posto di FilterPill e dei Button shape="pill" usati come filtro. Sono FILTRI: la scelta di un'impostazione è Segmented; i conteggi li porta chi le usa.
Galleria: ricerca.

### chat-card
IL GUSCIO DI OGNI CARD IN CHAT. La superficie è una sola: raggio di superficie, respiro di 16, nessun bordo, larga al massimo l'85% della colonna, il testo lungo va a capo DENTRO; `tone` decide il fondo (tenue, il default · attesa · errore). Dentro il ritmo è chiuso: avviso in cima · testata (il segno da 32 — `logo` (il file), `nome` (l'iniziale) o `icona` (un'icona lucide), in quest'ordine di precedenza — · `titolo` in peso medio · `sottotitolo` grigio che si tronca · `nota` contro il bordo destro) · il corpo, i blocchi a 8 px (Text, Stack) · `azioni` in fondo, a 16, i bottoni in fila. Le card portano solo il corpo e i clic: chi scrive margini, testate o righe di bottoni fuori da ui/ sta riscrivendo questo pezzo. Le proposte stanno sopra di lui (ProposalCard). K3: `titoloGrande` fa del titolo la FRASE che si legge prima di decidere (le card di approvazione: text-title, peso 600, che va a capo da sé); `CardBlock` è l'incavo dentro la card (fondo card, raggio di controllo, respiro 12: gli argomenti di un'azione, i dettagli di una routine — le righe con Text; K4a: `tone="waiting"` lo fa FASCIA D'ATTESA, lo stesso ambra del tono della card al posto del fondo card — la richiesta di chi aspetta te); `ChatSurface` è la superficie da sola, e la usano solo i gusci di prima non ancora convertiti (K4, K5). Non usarla per le superfici con bordo delle pagine (quella è card).
Galleria: card-in-chat, card-corpo, scelta (l'incavo d'attesa).

### proposal-card
LA card di proposta in chat — un oggetto solo per «il bot propone, tu clicchi», nelle varianti app Composio · server MCP · plugin da accendere · plugin da installare. Sta sopra ChatCard (il guscio: superficie, testata con `logo`/`nome`/`icona`, `titolo`, `sottotitolo`, `nota`, `avviso`, `azioni`) e ne prende il `tone`. Gli slot della proposta sono delimitati: `righe` (la COSA: fiducia, dove gira, accesso — testo small grigio, a 4 px l'una dall'altra) · `perché` (la frase del bot, in corpo) · `configurazione` (il modulo quando manca qualcosa, a 12) · `stato` (gli esiti finali: Collegata, Non riuscito — a 12). Le righe si scrivono con Text; gli esiti con i toni `ok`, `waiting` e `destructive` di Text; le azioni dentro una frase con il bottone `link`. ConnectorCard.tsx e ConnectorCards13.tsx restano LOGICA — i dati e i clic — sopra questa card.
Galleria: proposta.

### tag
L'etichetta piccola di stato, accanto a un titolo («token scaduto», «in attesa di conferma»): testo didascalia su un fondo tenue del suo tono (`tone`: neutro, il default · attesa · errore · riuscito), col raggio dei controlli. Si legge e basta: non è un bottone (Button), non è un filtro (FilterChips).
Galleria: tag.

### disclosure
LA RIGA DI SISTEMA CHE SI APRE della chat: compatta (text-small, peso normale — si legge come una riga, non come un'etichetta), larga quanto la colonna, con il segno da 16 · il testo che si tronca · il metadato ai didascalie (l'ora) · la freccia quando c'è qualcosa da aprire. `Disclosure` è il bottone (ghost, 32) di chi gestisce lo stato: `aperto` va in aria-expanded, `apribile` mostra la freccia, `tone` colora il segno (normale · riuscito · grigio); senza metadato né freccia è la riga che porta il fuoco altrove. `DisclosureSummary` è la riga `<summary>` di un `<details>` nativo: dentro Notice (icona · testo grigio · freccia), senza il triangolo del browser. È la riga che resta dopo una decisione («Consentito una volta · … · 10:44»), quella che apre il testo per il modello. Non usarla per i messaggi (quello è il testo reso) né per le righe di elenco (ListRow).
Galleria: card-corpo.

### code
IL CODICE della chat, in monospacio alla taglia delle seconde righe: la riga che non va a capo e scorre in orizzontale (un `<code>` a blocco: il comando da approvare, il file da scrivere), il blocco che va a capo e scorre dentro se stesso (`aCapo`, un `<pre>`: il testo per il modello, i dettagli tecnici), il pezzo dentro una frase (`inline`: la schedule tra parentesi). `tone` decide il fondo: su fondo card dentro una card (la cosa da approvare si distingue dal fondo ambra) · su fondo tenue, col testo grigio. Raggio di controllo e respiro di 12; i margini e quanto è alto al più li decide chi lo mette (ChatCard, Stack, `className`). Non usarlo per le celle di una tabella (DataTable) né per i campi in monospazio (Input).
Galleria: card-corpo.

### tech-details
I DETTAGLI TECNICI, chiusi: la card parla in parole, il nome tecnico (lo strumento, l'azione, il MOTIVO dell'errore com'è arrivato dal daemon) sta qui — una riga che si apre («Dettagli tecnici», grigio in didascalia) e sotto il blocco di codice (Code). Il testo è sempre com'è, mai tradotto; all'utente la frase del catalogo. `etichetta` cambia la riga che si apre, `aperto` mostra i dettagli senza clic. È l'unico posto dove l'interfaccia mostra un testo tecnico grezzo.
Galleria: card-corpo.

### choice-row
LA RIGA-SCELTA di una domanda in chat (la card della domanda): una risposta possibile, alta 36 (h-control), col raggio di controllo, su fondo card, la LETTERA (o il segno) nel quadratino da 20 davanti. Tre stati chiusi: normale (al passaggio un filetto leggero) · `scelta` (le domande a più risposte: il filetto fermo, e `aria-pressed` lo dice alla tastiera) · `primaria` (la risposta che il bot raccomanda: piena, foreground — solo nelle domande a risposta sola). È un `<button>`: l'anello del fuoco solo da tastiera, quello del sistema. Non è ListRow (la riga che si apre), Segmented (la scelta in una pillola) né Button (un'azione). La risposta LIBERA sotto le scelte è Input `dashed` con accanto Button secondary `surface="card"`, e le righe stanno nella colonna di ChatCard a 8 px l'una dall'altra.
Galleria: scelta.

### page-toolbar
La barra degli strumenti della pagina, FERMA sopra il corpo: `ricerca` (SearchField) a sinistra · `pillole` (FilterChips) accanto · `vista` a destra (le schede, il cambio di rappresentazione — ml-auto). Riga alta almeno 40 (min-h-10). La pagina la riempie, non la disegna: l'involupcro col margine lo dà PageShell, la barra la dà questo.
Galleria: ricerca.

### search-field
L'UNICA ricerca dell'app: la lente e il campo in una casa da 36 (h-control), fondo tenue, raggio dei controlli, larghezza 72 di default (chi la usa la allarga con className). Il valore è controllato; il testid va sul CAMPO (lo cercano le sonde); il segnaposto e il nome accessibile li porta chi la usa. Vietato scrivere un campo di ricerca fuori da qui (guardia di C4).
Galleria: ricerca.

### segmented
La scelta ESCLUSIVA in una pillola, alta 36 (h-control): la scelta di un'impostazione («Sistema · Chiaro · Scuro»), NON un filtro (quelli sono FilterChips). Radiogroup col nome accessibile, la voce attiva piena, le altre grigie, ognuna raggiungibile col Tab; `fill` divide la larghezza. Porta al catalogo il pezzo che le Impostazioni chiamavano SettingsSegments.
Galleria: campi.

### switch
L'interruttore, SOLO per acceso/spento (le scelte esclusive sono Segmented): role switch col nome accessibile, bersaglio alto 32 (h-control-sm), pista 24 dentro e pallina 20 — le misure dell'interruttore che le Impostazioni già disegnavano (Toggle), passate al catalogo. In una riga è l'azione di destra insieme a Button secondary sm.
Galleria: campi.

### textarea
L'area di testo, gemella dell'Input: le stesse classi del campo (FIELD_CLASS), e l'altezza NON è fissa — cresce col testo. L'altezza minima è una variante chiusa: `min` sm 64 (default, la descrizione) · md 96 (il messaggio da confermare) · lg 160 (le istruzioni lunghe). resize-y, mai in orizzontale. `surface="card"` (K4a) dice che sta DENTRO una card in chat (la bozza in modifica di DraftCard): l'incavo del catalogo (fondo card, nessun bordo visibile — lo stesso blocco di CardBlock) che si fa modificabile, con l'anello del fuoco del sistema; senza, sulla pagina il campo ha il suo bordo d'ingresso.
Galleria: campi, scelta (dentro la card), card-in-corso (la bozza in modifica).

### field
L'etichetta col suo campo: `label` (text-small grigia, collegata con htmlFor) · il controllo nei `children` (Input, Select, Textarea…) · `aiuto` (la frase che spiega, sotto, grigia) · `errore` (in parole sotto, nel colore del distruttivo con role alert — e quando c'è lui, l'aiuto si fa da parte). Le pagine non scrivono più la coppia etichetta-campo a mano.
Galleria: campi.

### empty-state
Lo stato vuoto: l'icona grande grigia, il titolo, la FRASE che dice cosa fare (la descrizione che non sta più sotto il titolo di pagina va qui, o nell'aiuto del campo) e l'azione facoltativa che risolve. Centrato e arioso (py-10), la frase larga al più quanto un documento.
Galleria: superfici.

### list-group
Il gruppo di righe a filo: il titolo di sezione (text-caption grigio, peso 500) con l'azione a destra, e sotto le righe divise da un filetto (divide-border/50) — NESSUN riquadro grigio attorno alle righe, né nelle pagine né nelle Impostazioni. La distanza dal titolo alle righe è gap-section-head (12); fra un gruppo e l'altro la decide chi li elenca (Stack gap-section). Prende il posto di SettingsGroup e FlatList.
Galleria: elenchi.

### list-row
LA riga di elenco dell'app, un solo oggetto per ogni elenco: `segno` (icona, logo, puntino o mascotte nella casa da 32) · `titolo` (text-body 500, si tronca) · `sottotitolo` (la riga grigia) · `metadato` (il dato grigio ai caption, a destra) · `azione` (a destra: in una riga è sempre Button secondary sm; Switch solo per acceso/spento; i link di testo spariscono) · `below` (ciò che sta sotto, all'ascissa del titolo). Misure fisse: min-h-row 52 col segno, 40 senza; respiro py-row-pad. `clickable` fa della riga un bottone con hover tenue solo dove si clicca. Prende il posto di SettingsRow, AppRow, YourRow e delle righe scritte a mano.
Galleria: elenchi.

### flat-list
Le righe a filo: `FlatList` è l'elenco col filetto tra le righe, `FlatRow` la riga (leading nello slot da 32, title `text-body` peso 500, subtitle grigia `text-small`, trailing a destra; min-h-row 52 con leading, 40 senza). Nessun fondo, nessun riquadro: l'hover solo dove si clicca. Non usarlo dove servono colonne (DataTable) o vere card (`rounded-surface bg-card`).
Galleria: impostazioni-cassaforte-plugin, plugin-server.

### input
Il campo di testo dell'interfaccia: 36 px (`h-control`), raggio dei controlli, testo body, anello del fuoco solo da tastiera; FIELD_CLASS è condivisa con Select così su una riga hanno la stessa altezza. Non usarlo per scegliere modelli (ModelPicker/ModelSelect) né per scrivere stile locale di campo: al più la misura (`h-control-sm`) e la larghezza. `dashed` (K4a) è il bordo tratteggiato: la risposta LIBERA sotto le scelte di una domanda in chat («Scrivi tu…»), un campo che non è una delle scelte — stesso campo, stesso anello del fuoco.
Galleria: impostazioni-approvazioni, impostazioni-modelli (foglio di collegamento), scelta (la risposta libera).

### notice
La riga di sistema compatta della chat: icona · testo grigio `text-small` (va a capo, non tronca) · «· N volte» · azione a destra; tono neutral, warning o destructive; `fill` è la stessa riga RIEMPITA del suo tono (la fascia d'avviso in cima a una card); K3: `size` small (il default) · body e `weight` 400 · 500 · 600 — il riquadro in cima alle chat è in corpo e in peso 600, perché è un invito a decidere. È solo la vista: raggruppare e contare gli avvisi sta in lib/notice-rows.ts. Non usarlo per i messaggi di bot o le bolle (quello è il testo reso), né per blocchi: è una riga.
Galleria: chat-avvisi, card-in-chat (fill).

### page-header
La testata di una pagina a tutta area: indietro · icona (20, grigia) o logo (40) · titolo `text-page` in font-display · azioni a destra; la descrizione sta sotto, in una riga sua, mai dentro la riga dei 52. Le misure le decide la testata, non chi la usa. Non usarlo per le testate di colonna di chat, barra e pannelli (lì ColumnHead senza PageHeader); i controlli nelle azioni portano `no-drag`.
Galleria: plugin-lista, documento.

### document-page
Il MODELLO del documento della Libreria: guscio a larghezza `reading` (720 — il documento si LEGGE), titolo `text-page` in font-display, «indietro» tondo e logo da 40, livello 30 sopra la lista. L'indice può stare nella barra ferma; il corpo è il documento reso.
Galleria: gusci.

### detail-page
Il MODELLO della scheda di una cosa (plugin, server): la testata della pagina di elenco con «indietro» tondo, icona o logo, titolo e azioni; la STESSA larghezza wide (la scheda non è più stretta dell'elenco che l'ha aperta); le schede sue nella barra; il corpo con le sezioni ListGroup. Sta a livello 30 sopra la pagina (20).
Galleria: gusci.

### list-page
Il MODELLO della pagina di elenco (Plugin, Attività, Libreria, Da approvare, Registro): testata col titolo e l'azione principale → UNA barra di 40 con le schede (UnderlineTabs, UN livello) a sinistra — o la ricerca quando le schede non ci sono — più pillole e vista a destra → il corpo che scorre con ListGroup/ListRow o DataTable. Larghezza UNA, wide. Niente descrizione sotto il titolo (la frase va nell'EmptyState o nell'aiuto), mai due file di barra. La pagina si riempie, non si ridisegna.
Galleria: gusci.

### page-shell
Il guscio di ogni pagina a tutta area: `PageShell` (radice inchiodata all'area, testata/descrizione/toolbar ferme, corpo che scorre figlio diretto della radice, barra di scorrimento sul bordo) e `PageColumn` (gutter col margine della pagina, contenuto centrato a reading/page/wide; margine 32, 24 sotto i 900 px di area — container query, non media query; K3: `sottoTestata` fa cominciare la colonna sotto la testata sospesa della chat, 64 px — la testata 52 più il respiro di 12 — per il primo del flusso). Non usarlo per la chat a colonne e i pannelli laterali, né centrare il corpo a mano: la larghezza la dà il guscio.
Galleria: plugin-lista, libreria-griglia.

### section
La sezione: titolo · azione a destra · blocchi a 16 px (`gap-block`); dal titolo al contenuto 12 px (`gap-section-head`); titolo in tre misure — caption (default, l'etichetta di gruppo), body, title. Nessun margine esterno: la distanza fra le sezioni la decide chi le elenca (`gap-section`). Non usarlo come card (il `className` serve a quello: `rounded-surface bg-card p-4`) né per elenchi di righe a filo.
Galleria: plugin-scheda, da-approvare.

### select
La `<select>` nativa comune, gemella dell'Input: stessa altezza (36), stesso padding e corpo del testo, così su una riga coincidono. Non usarla per scegliere un modello (ModelSelect), dove serve ricerca o righe ricche, e non scrivere select con stile locale.
Galleria: impostazioni-approvazioni, impostazioni-generali.

### underline-tabs
Le schede come TESTO: l'attiva in primo piano con la sottolineatura di 2 px, le altre grigie; UNA riga sola, mai a capo — se non ci sta, scorre in orizzontale senza barra e le sfumature ai lati dicono che c'è altro; tastiera a frecce con tablist a scacchi. Non usarlo per navigazione di pagina (quella è la barra) né dove servono segmenti in pillola; il filetto di base sta sull'involucro, non sulla tablist.
Galleria: plugin-connettori, impostazioni-cassaforte.

## Modelli di pagina

Ogni pagina è un MODELLO: un componente di `components/ui/` che si riempie, non si ridisegna. Fuori dal catalogo non si disegna una pagina: si scelge il modello e gli si passano i pezzi (righe, sezioni, toolbar). Le larghezze sono DUE — `wide` per ogni elenco e impostazione, `reading` per i documenti — e non cambiano con la scheda.

```
┌───────────────────────────── wide 1120 ─────────────────────────────┐
│ testata  (PageHeader sulla riga data-col-head di 52, FERMA)         │
│ schede   (UnderlineTabs, UN livello — opzionali)                    │
│ barra    (PageToolbar: ricerca · pillole · vista, FERMA da 40)      │
│ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─  │
│ corpo che scorre: ListGroup/ListRow, oppure DataTable               │
└─────────────────────────────────────────────────────────────────────┘
```

- **ListPage** (pagina elenco: Plugin in ogni scheda, Attività, Libreria › lista, Da approvare, Registro): testata (titolo + azione principale) → schede opzionali (UN livello) → `PageToolbar` → corpo con `ListGroup`/`DataTable`. Larghezza **una sola**, `wide`, che non cambia con la scheda. Niente descrizione sotto il titolo: la frase va nello stato vuoto (EmptyState) o nell'aiuto del campo. Nella barra, **oltre tre scelte, la pillola-menu**: i filtri che hanno più di tre valori possibili (le strade, le categorie) stanno in UNA `FilterChipsMenu` che mostra il valore scelto («Strada: tutte ▾»), non in una fila di pillole — la barra è una riga sola con le schede a sinistra, la ricerca e poche pillole; il filtro che non è una scelta ma un modo di vedere («Da sistemare», «Archiviati») è la pillola-interruttore col conteggio.
- **DetailPage** (la scheda di un plugin, di un server): stessa testata (con «indietro»), stessa larghezza `wide`, schede, sezioni `ListGroup`. Sta a livello 30 sopra la pagina (20).
- **DocumentPage** (il documento della Libreria): `PageShell` a larghezza `reading` (720), titolo `text-page` in font-display, «indietro» tondo da 32 e logo da 40.
- **SettingsDialog**: navigazione a sinistra, titolo di sezione, corpo con `ListGroup` — le stesse righe e le stesse azioni delle pagine, niente riquadri grigi. Un dialogo che non scorre per intero: la navigazione è ferma, sotto la colonna scorre col margine dentro; contenuto a larghezza `wide`; Cassaforte a `UnderlineTabs`, «Uso e costi» in `DataTable`.
- **ChatColumn** e le card in chat: le misure di oggi — barra di sinistra (voci `row-nav` 36) · colonna di lettura `reading` 720 centrata (messaggi `text-reading`, bolla utente `--bubble-user`, card all'85%) · squadra · pannello destro. Ogni colonna ha la sua riga `data-col-head` a 52, ferma col velo `.col-head-velo` (R2): il transcript scorre SOTTO. La conversione della chat è una fase successiva.

`PageShell` accetta solo `width="wide" | "reading"`.

## Regole

- Icone: solo lucide, 16 px (`size-4`) nel testo e nei bottoni, 20 px (`size-5`) nelle testate; loghi 32 (`size-8`) nelle righe, 40 (`size-10`) nelle testate di scheda — la misura si scrive sempre: senza, lucide fa 24.
- Nessuna emoji nell'interfaccia — le figure sono le icone lucide: coerenti col resto, vettoriali, misurabili dalla guardia.
- L'anello del fuoco solo su `:focus-visible` — dopo un clic del mouse non deve comparire (`data-focus-from: pointer` in styles.css); una classe `focus:` scatterebbe su ogni fuoco.
- Contrasti: testo ≥ 4,5:1; i puntini di stato dei bot ≥ 3:1 sul fondo della riga, in chiaro e in scuro (palette `--bot-dot-*`, R5).
- Errori permanenti con «Come si risolve» (apre la scheda dell'app, dove stanno configurazione e alternative); «Riprova» resta per i temporanei — riprovare una causa permanente non serve (R6).
- Nessun px arbitrario nelle classi: vietati `text-[…]`, `p-[…] gap-[…]`, `rounded-[…]`, `w-[…px]`, le taglie e i raggi di fabbrica — le misure le decidono i token (guardia design-guard; le eccezioni, una sola, in design-exceptions.ts).
- I colori stanno in styles.css — nel tema chiaro e scuro, con la mappa `--color-*`: nessun colore nuovo scritto nel renderer.
- L'interlinea è legata alla dimensione del testo: ogni taglia ha la sua (12/16 … 28/34), `leading-` non si scrive.
- Pesi 400/500/600 — testo, etichette e titoli di riga, titoli; bold e light sono fuori dal tema.
- La scala di spaziatura è quella di Tailwind (0.5 1 1.5 2 3 4 5 6 8 10 12 16) più le distanze con un nome (`--spacing-*`) — multipli di 4 px, con la radice a 16.
- Nessun maiuscoletto, nessuna spaziatura delle lettere scritta a mano (`uppercase`, `tracking-` vietati) — le etichette si leggono per misura e peso, non per maiuscole.
