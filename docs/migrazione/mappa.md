# La mappa del tetto (fase migrazione-catalogo, M0)

Generata da `scripts/migrazione/mappa.mjs --scrivi` il 2026-12-02 da HEAD `a2dad8aeb`: non si edita a mano, si rigenera. I dati completi — ogni voce con file, riga, tag, classi e forma del className — sono in `mappa.json`, accanto.

Conta con le **stesse regole della guardia** (`src/__tests__/guardie/tetto-regole.ts`, importate): la somma per file coincide con `tetto-ui.json`, e lo script esce con 1 se non coincide.

## Le cifre

- **totale 2235** (= `tetto-ui.json`): 2040 classi visive + 195 tag scritti a mano + 0 occorrenze in un commento (la guardia conta gli elementi veri, con l’AST: da M1+M2 devono essere zero)
- classi visive **statiche 1591 (71.2%)** · **dinamiche 449 (20.1%)**
- 800 voci (elementi con classi visive o con un tag a mano) in 395 combinazioni distinte di classi visive
- **copertura del tetto**: prime 10 combinazioni **8.7%** (194) · prime 20 **14.9%** (332) · prime 40 **26.4%** (590)

## Per area

| area | tetto | quota | classi statiche | classi dinamiche | tag a mano | voci | file |
|---|---:|---:|---:|---:|---:|---:|---:|
| shell | 172 | 7.7% | 105 | 37 | 30 | 71 | 2 |
| squadra | 116 | 5.2% | 85 | 23 | 8 | 40 | 2 |
| impostazioni | 606 | 27.1% | 434 | 127 | 45 | 223 | 18 |
| elenchi | 220 | 9.8% | 164 | 31 | 25 | 89 | 5 |
| chat e card | 1121 | 50.2% | 803 | 231 | 87 | 377 | 28 |
| **totale** | **2235** | 100% | 1591 | 449 | 195 | 800 | 55 |

- **shell**: App.tsx (29), components/Sidebar.tsx (143)
- **squadra**: components/TeamAutonomySheet.tsx (31), components/TeamChat.tsx (85)
- **impostazioni**: components/Settings.tsx (130), components/VaultSettings.tsx (21), components/plugin/ServerSecretRows.tsx (5), components/plugin/app-row.tsx (3), components/plugin/catalog-preview.tsx (48), components/plugin/developers-content.tsx (32), components/plugin/gateway-accounts.tsx (7), components/plugin/import-list.tsx (14), components/plugin/manual-servers.tsx (44), components/plugin/plugin-detail.tsx (15), components/plugin/skill-editor.tsx (103), components/settings/AddProviderSheet.tsx (34), components/settings/ApprovalsPage.tsx (43), components/settings/EngineSection.tsx (5), components/settings/ModelsPage.tsx (77), components/settings/SettingsAdvanced.tsx (5), components/settings/SettingsGroup.tsx (1), components/settings/SettingsRow.tsx (19)
- **elenchi**: components/ActivityPanel.tsx (10), components/ApprovalsCenter.tsx (32), components/LibraryPanel.tsx (68), components/PluginCard.tsx (33), components/PluginPanel.tsx (77)
- **chat e card**: components/BotDialogs.tsx (71), components/BotScreen.tsx (42), components/BoxSetupProgress.tsx (40), components/BriefCard.tsx (5), components/Chat.tsx (100), components/ComposerApproval.tsx (1), components/ComputerActivity.tsx (34), components/ComputerFiles.tsx (41), components/ComputerPanel.tsx (12), components/ComputerPrepRow.tsx (14), components/ComputerTerminal.tsx (11), components/DocumentMarkdown.tsx (64), components/GuideComputerStep.tsx (39), components/GuideModelStep.tsx (180), components/GuideView.tsx (119), components/ImageGalleryCard.tsx (13), components/LibraryCards.tsx (28), components/MemoryEngineNotice.tsx (12), components/MemoryPanel.tsx (90), components/PageView.tsx (35), components/PipView.tsx (17), components/RightPanel.tsx (96), components/ScreenThumb.tsx (28), components/ServerSetup.tsx (5), components/TakeoverCard.tsx (6), components/TaskCard.tsx (5), components/guide-model-pills.tsx (7), components/routine-tz-ask.tsx (6)

## Le 40 combinazioni più frequenti

`n` è quante voci hanno quell’insieme di classi visive; `tetto` quanto pesano nel totale; `tag` i tre tag più frequenti fra quelle voci. In **catalogo** l’oggetto di `components/ui/` che già rende lo stesso tag con quelle classi, **identico** (quante voci su n); se nessuno è identico, «manca» — e *quasi* l’oggetto che rende le stesse classi visive sullo stesso tag ma porta in più solo classi di disposizione (in parentesi: quali, e su quante voci).

| # | classi visive | n | tetto | file | tag | esempio | catalogo |
|---:|---|---:|---:|---:|---|---|---|
| 1 | `text-muted-foreground` | 29 | 32 | 14 | <button> 3 · <ShieldCheck> 2 · <main> 2 | components/ApprovalsCenter.tsx:454 · <ShieldCheck> | «manca» |
| 2 | `bg-muted` | 14 | 21 | 6 | <button> 5 · <span> 5 · <div> 2 | components/BotDialogs.tsx:215 · <button> | «manca» |
| 3 | `font-mono` | 14 | 14 | 5 | <span> 10 · <Input> 4 | components/ComputerActivity.tsx:194 · <span> | «manca» |
| 4 | `font-display font-semibold text-page` | 12 | 36 | 5 | <h1> 11 · <h2> 1 | components/GuideComputerStep.tsx:53 · <h1> | «manca» |
| 5 | `font-mono text-muted-foreground text-small` | 10 | 30 | 7 | <p> 6 · <span> 2 · <code> 1 | components/Chat.tsx:1535 · <p> | «manca» |
| 6 | `pt-1` | 9 | 9 | 8 | <div> 9 | App.tsx:344 · <div> | «manca» |
| 7 | `text-destructive` | 9 | 9 | 5 | <Button> 8 · <XCircle> 1 | components/ComputerActivity.tsx:157 · <XCircle> | «manca» |
| 8 | `bg-card` | 8 | 14 | 3 | <input> 6 · <span> 1 · <Button> 1 | components/LibraryCards.tsx:239 · <input> | «manca» |
| 9 | `bg-muted p-4 rounded-surface` | 7 | 21 | 4 | <div> 7 | components/PluginPanel.tsx:448 · <div> | «manca» |
| 10 | `text-body` | 7 | 8 | 6 | <RowLogo> 2 · <span> 2 · <nav> 1 | components/ComputerFiles.tsx:285 · <nav> | **Text as="span" shrink={false}** (2/7) |
| 11 | `[scrollbar-gutter:stable_both-edges]` | 7 | 7 | 5 | <div> 7 | components/Chat.tsx:684 · <div> | «manca» |
| 12 | `bg-destructive/10 px-3 py-2 rounded-control` | 6 | 24 | 5 | <div> 4 · <WarnRow> 1 · <Notice> 1 | components/LibraryCards.tsx:231 · <WarnRow> | «manca» |
| 13 | `bg-muted/60 p-4 rounded-surface` | 6 | 18 | 4 | <div> 5 · <nav> 1 | components/PageView.tsx:269 · <nav> | «manca» |
| 14 | `font-medium text-body text-foreground` | 6 | 18 | 4 | <p> 3 · <h2> 1 · <h3> 1 | components/BriefCard.tsx:43 · <p> | «manca» |
| 15 | `accent-foreground` | 6 | 12 | 4 | <input> 6 | components/PluginPanel.tsx:461 · <input> | «manca» |
| 16 | `bg-foreground/10 rounded-full` | 6 | 12 | 5 | <span> 6 | components/BotDialogs.tsx:165 · <span> | «manca» |
| 17 | `px-4 py-row-pad` | 6 | 12 | 2 | <div> 6 | components/settings/ApprovalsPage.tsx:155 · <div> | «manca» |
| 18 | `text-foreground` | 6 | 6 | 5 | <Button> 2 · <Check> 1 · <div> 1 | components/BotDialogs.tsx:246 · <Check> | «manca» |
| 19 | `px-4 text-body text-muted-foreground` | 5 | 15 | 3 | <div> 5 | components/Settings.tsx:549 · <div> | «manca» |
| 20 | `bg-muted text-foreground` | 5 | 14 | 1 | <button> 4 · <Button> 1 | components/Sidebar.tsx:979 · <button> | «manca» |
| 21 | `bg-foreground/20 p-4` | 5 | 10 | 4 | <div> 5 | components/PluginPanel.tsx:893 · <div> | «manca» |
| 22 | `border-border/50 px-1.5` | 5 | 10 | 3 | <div> 5 | components/ComputerActivity.tsx:164 · <div> | «manca» |
| 23 | `px-4 py-3` | 5 | 10 | 3 | <div> 5 | components/ServerSetup.tsx:285 · <div> | «manca» |
| 24 | `rounded-full` | 5 | 7 | 5 | <button> 2 · <span> 2 · <Select> 1 | App.tsx:81 · <button> | **BotDot** (1/5) |
| 25 | `px-1.5` | 5 | 5 | 5 | <div> 5 | components/Chat.tsx:740 · <div> | «manca» |
| 26 | `bg-background font-medium outline-none px-4 py-3 rounded-surface text-foreground text-reading` | 4 | 36 | 1 | <input> 4 | components/GuideModelStep.tsx:323 · <input> | «manca» |
| 27 | `font-semibold min-h-[44px] px-1.5 py-2 rounded-control text-body text-muted-foreground` | 4 | 32 | 1 | <button> 4 | components/GuideModelStep.tsx:309 · <button> | «manca» |
| 28 | `bg-muted text-foreground text-muted-foreground` | 4 | 16 | 1 | <button> 4 | components/Sidebar.tsx:269 · <button> | «manca» |
| 29 | `border-border/50 px-1.5 py-1` | 4 | 12 | 2 | <div> 4 | components/ComputerFiles.tsx:347 · <div> | «manca» |
| 30 | `font-normal text-caption text-muted-foreground` | 4 | 12 | 3 | <span> 4 | components/GuideModelStep.tsx:341 · <span> | «manca» |
| 31 | `font-mono text-caption` | 4 | 8 | 2 | <code> 3 · <pre> 1 | components/ComputerActivity.tsx:218 · <pre> | «manca» |
| 32 | `text-body text-foreground` | 4 | 8 | 2 | <p> 4 | components/ImageGalleryCard.tsx:28 · <p> | «manca» |
| 33 | `py-row-pad` | 4 | 5 | 4 | <label> 2 · <button> 1 · <div> 1 | components/ActivityPanel.tsx:98 · <button> | «manca» |
| 34 | `font-semibold` | 4 | 4 | 1 | <h4> 1 · <h5> 1 · <h6> 1 | components/DocumentMarkdown.tsx:72 · <h4> | **Text as="strong" size="inherit" weight="semibold" shrink={false}** (1/4) |
| 35 | `px-4` | 4 | 4 | 4 | <div> 3 · <FlatRow> 1 | components/Chat.tsx:590 · <div> | «manca» |
| 36 | `text-primary` | 4 | 4 | 2 | <a> 4 | components/Settings.tsx:650 · <a> | «manca» |
| 37 | `bg-destructive/10 px-3 py-2 rounded-control text-destructive text-small` | 3 | 24 | 3 | <p> 3 | components/LibraryPanel.tsx:492 · <p> | «manca» |
| 38 | `bg-muted px-2 py-0.5 rounded-full text-caption text-muted-foreground` | 3 | 18 | 2 | <span> 3 | components/plugin/manual-servers.tsx:191 · <span> | «manca» |
| 39 | `bg-muted/60 px-3 py-2 rounded-surface text-muted-foreground text-small` | 3 | 18 | 2 | <p> 2 · <pre> 1 | components/plugin/catalog-preview.tsx:94 · <p> | «manca» |
| 40 | `bg-card max-h-[85vh] p-6 rounded-surface shadow-soft` | 3 | 15 | 2 | <div> 3 | components/PluginPanel.tsx:894 · <div> | «manca» |

Le combinazioni sono 395: dalla quarantunesima ogni insieme pesa 12 punti al massimo; le prime 40 sono 259 voci su 705.

Sull’intero tetto le voci con classi visive **identiche** a un oggetto del catalogo sono 15 su 705 (1.0% del tetto, 22 punti); quelle a cui manca solo la disposizione («quasi») 5 (0.7%, 15 punti); «manca» 685.

## I tag a mano

<button> **135** · <input> **48** · <textarea> **8** · <select> **4** — 195 in tutto, in 101 combinazioni di tag e classi.

Raggruppati come le combinazioni, per tag e classi visive (le prime 40). Senza classi visive resta il solo tag.

| # | tag | classi visive | n | file | esempio | catalogo |
|---:|---|---|---:|---:|---|---|
| 1 | `button` | — | 18 | 13 | components/BotScreen.tsx:232 · <button> | «manca» — il nudo <button>: ogni oggetto ci mette le sue classi |
| 2 | `input` | — | 12 | 7 | components/LibraryPanel.tsx:851 · <input> | «manca» — il nudo <input>: ogni oggetto ci mette le sue classi |
| 3 | `button` | `px-3 py-2 rounded-control text-body` | 9 | 2 | components/PluginCard.tsx:329 · <button> | «manca» |
| 4 | `input` | `bg-card outline-none px-3 rounded-control text-body` | 7 | 4 | components/plugin/ServerSecretRows.tsx:68 · <input> | «manca» |
| 5 | `input` | `accent-foreground` | 6 | 4 | components/PluginPanel.tsx:461 · <input> | «manca» |
| 6 | `input` | `bg-card` | 6 | 1 | components/LibraryCards.tsx:239 · <input> | «manca» |
| 7 | `button` | `rounded-full text-muted-foreground` | 6 | 1 | components/Sidebar.tsx:82 · <button> | «manca» |
| 8 | `button` | `bg-muted` | 5 | 4 | components/BotDialogs.tsx:215 · <button> | «manca» |
| 9 | `input` | `bg-background font-medium outline-none px-4 py-3 rounded-surface text-foreground text-reading` | 4 | 1 | components/GuideModelStep.tsx:323 · <input> | «manca» |
| 10 | `button` | `bg-muted text-foreground` | 4 | 1 | components/Sidebar.tsx:979 · <button> | «manca» |
| 11 | `button` | `bg-muted text-foreground text-muted-foreground` | 4 | 1 | components/Sidebar.tsx:269 · <button> | «manca» |
| 12 | `button` | `font-semibold min-h-[44px] px-1.5 py-2 rounded-control text-body text-muted-foreground` | 4 | 1 | components/GuideModelStep.tsx:309 · <button> | «manca» |
| 13 | `button` | `text-body` | 4 | 2 | components/Sidebar.tsx:612 · <button> | «manca» |
| 14 | `button` | `px-1.5 py-1 rounded-control text-muted-foreground text-small` | 3 | 2 | components/settings/AddProviderSheet.tsx:253 · <button> | «manca» |
| 15 | `button` | `text-muted-foreground` | 3 | 2 | components/ComputerFiles.tsx:286 · <button> | «manca» |
| 16 | `textarea` | — | 2 | 1 | components/RightPanel.tsx:453 · <textarea> | «manca» — il nudo <textarea>: ogni oggetto ci mette le sue classi |
| 17 | `input` | `bg-card outline-none px-2 rounded-control text-body` | 2 | 1 | components/plugin/gateway-accounts.tsx:75 · <input> | «manca» |
| 18 | `button` | `bg-foreground font-semibold min-h-[44px] px-5 py-2 rounded-full text-background text-body` | 2 | 1 | components/GuideComputerStep.tsx:107 · <button> | «manca» |
| 19 | `input` | `bg-muted` | 2 | 1 | components/plugin/manual-servers.tsx:271 · <input> | «manca» |
| 20 | `input` | `bg-muted outline-none px-3 rounded-control text-body` | 2 | 2 | components/BotScreen.tsx:291 · <input> | «manca» |
| 21 | `button` | `bg-primary font-semibold min-h-[44px] px-4 py-2 rounded-surface text-body text-primary-foreground` | 2 | 1 | components/GuideModelStep.tsx:505 · <button> | «manca» |
| 22 | `textarea` | `bg-transparent outline-none pl-3 pr-5 py-2 text-body` | 2 | 2 | components/Chat.tsx:804 · <textarea> | «manca» |
| 23 | `button` | `px-1.5 py-1 rounded-control text-body text-primary` | 2 | 2 | components/Settings.tsx:1029 · <button> | «manca» |
| 24 | `button` | `px-2 rounded-control text-body text-muted-foreground` | 2 | 1 | components/Sidebar.tsx:685 · <button> | «manca» |
| 25 | `button` | `ring-foreground ring-offset-2 ring-offset-background rounded-full` | 2 | 1 | components/BotDialogs.tsx:74 · <button> | «manca» |
| 26 | `button` | `rounded-control` | 2 | 1 | components/LibraryPanel.tsx:524 · <button> | «manca» |
| 27 | `button` | `rounded-full` | 2 | 2 | App.tsx:81 · <button> | «manca» |
| 28 | `button` | `text-background` | 2 | 1 | components/BotDialogs.tsx:218 · <button> | «manca» |
| 29 | `button` | `text-muted-foreground text-small` | 2 | 1 | components/plugin/skill-editor.tsx:175 · <button> | «manca» |
| 30 | `button` | `[&:not(:first-child)]:border-border/40 [&:not(:first-child)]:border-t min-h-[44px] px-4 py-3` | 1 | 1 | components/GuideModelStep.tsx:555 · <button> | «manca» |
| 31 | `input` | `accent-primary` | 1 | 1 | components/LibraryPanel.tsx:567 · <input> | «manca» |
| 32 | `button` | `bg-background bg-foreground text-background text-foreground` | 1 | 1 | components/guide-model-pills.tsx:23 · <button> | «manca» |
| 33 | `input` | `bg-background border-border outline-none px-3 py-2 rounded-surface text-reading` | 1 | 1 | components/BotDialogs.tsx:193 · <input> | «manca» |
| 34 | `textarea` | `bg-background font-mono outline-none px-3 py-2 rounded-control text-small` | 1 | 1 | components/plugin/skill-editor.tsx:184 · <textarea> | «manca» |
| 35 | `button` | `bg-background min-h-[44px] px-4 py-2 rounded-surface shadow-[inset_0_0_0_2px_var(--foreground)]` | 1 | 1 | components/GuideModelStep.tsx:453 · <button> | «manca» |
| 36 | `textarea` | `bg-background outline-none px-3 py-2 rounded-control text-body` | 1 | 1 | components/plugin/skill-editor.tsx:165 · <textarea> | «manca» |
| 37 | `input` | `bg-background outline-none px-3 rounded-control text-body` | 1 | 1 | components/plugin/skill-editor.tsx:156 · <input> | «manca» |
| 38 | `button` | `bg-background/15 font-medium px-3 rounded-full text-body` | 1 | 1 | components/Sidebar.tsx:946 · <button> | «manca» |
| 39 | `button` | `bg-black/50 rounded-full text-white` | 1 | 1 | components/ScreenThumb.tsx:155 · <button> | «manca» |
| 40 | `button` | `bg-card bg-card/55 min-h-[44px] px-6 py-5 rounded-surface shadow-[0_0_0_2px_var(--foreground)]` | 1 | 1 | components/GuideView.tsx:302 · <button> | «manca» |

## Fuori dal conteggio della guardia

Dentro un className o una cn() la guardia conta tutto (da M1+M2 legge l’AST: anche le classi scritte come espressioni): 0 classi visive restano fuori da lì, e devono essere zero. Fuori da className e cn restano fino a 209 classi — costanti, tabelle di varianti, clsx, e qualche selettore CSS che sembra una classe: una stima per eccesso. Non entrano in questa fase: il tetto non le vedrà scendere.

File con qualcosa fuori dal conteggio (classi non contate in className/cn · non viste · in commento): components/ActivityPanel.tsx (0 · 5 · 0), components/ApprovalCard.tsx (0 · 1 · 0), components/BotDialogs.tsx (0 · 4 · 0), components/Chat.tsx (0 · 5 · 0), components/DocumentMarkdown.tsx (0 · 6 · 0), components/GuideView.tsx (0 · 1 · 0), components/LibraryCards.tsx (0 · 4 · 0), components/LibraryPanel.tsx (0 · 20 · 0), components/MemoryEngineNotice.tsx (0 · 6 · 0), components/MemoryPanel.tsx (0 · 10 · 0), components/PageView.tsx (0 · 4 · 0), components/PluginCard.tsx (0 · 7 · 0), components/PluginPanel.tsx (0 · 14 · 0), components/RightPanel.tsx (0 · 11 · 0), components/ServerSetup.tsx (0 · 5 · 0), components/Settings.tsx (0 · 6 · 0), components/Sidebar.tsx (0 · 24 · 0), components/TaskCard.tsx (0 · 5 · 0), components/TeamAutonomySheet.tsx (0 · 4 · 0), components/TeamChat.tsx (0 · 6 · 0), components/guide-model-pills.tsx (0 · 6 · 0), components/plugin/ServerSecretRows.tsx (0 · 5 · 0), components/plugin/app-row.tsx (0 · 1 · 0), components/plugin/developers-content.tsx (0 · 8 · 0), components/plugin/gateway-accounts.tsx (0 · 6 · 0), components/plugin/manual-servers.tsx (0 · 5 · 0), components/plugin/skill-editor.tsx (0 · 6 · 0), components/settings/AddProviderSheet.tsx (0 · 4 · 0), components/settings/ModelsPage.tsx (0 · 4 · 0), components/settings/SettingsRow.tsx (0 · 16 · 0).

## Come si legge

- **voce**: un elemento JSX con classi visive (o con un tag scritto a mano), oppure una `cn(…)` che non sta nel className di nessun elemento. Ha il tag, la riga, le classi visive (l’insieme ordinato: è la combinazione), quelle di disposizione e le altre a parte.
- **statico**: `className="…"`, un template senza espressioni, o `cn(…)` di sole stringhe fisse. **dinamico**: tutto il resto (condizioni, variabili, il className del chiamante).
- **catalogo**: **identico** = l’oggetto rende lo stesso tag e tutte le sue classi ci sono già sull’elemento: sostituirlo lascia lo stesso DOM (le classi visive escono dal className, quelle di disposizione restano). Il tag conta: l’oggetto deve renderlo — col suo tag di default o con una prop che lo sceglie (`Text` dal M1 con `as`: il nome dice `as="span"`). *quasi* = stesse classi visive sullo stesso tag, ma l’oggetto porta in più solo classi di disposizione (le legge in parentesi): la regola «stesse classi» non è rispettata, decide il revisore. «manca» = nessun oggetto produce quelle classi visive col suo tag. Le classi degli oggetti sono quelle vere, valutate dal sorgente di `components/ui/` con `cn` e `cva` reali: mai indovinate.
- **aree**: i lotti di M3. «chat e card» è ciò che non è elencato altrove (compresi pannello destro, guida, computer, memoria); l’elenco dei file di ogni area sta sopra e in `AREE` dentro `scripts/migrazione/mappa.mjs`.

**Il catalogo letto**: 53 oggetti, 719 prodotti (oggetto × varianti): ModelPicker (1), ModelSelect (1), BotDot (1), Button (46), Card (2), ChatSurface (3), ChatCard (1), CardBlock (2), ChoiceRow (3), ColumnHead (1), Cell (1), CellStack (1), DialogDescription (1), DialogFooter (1), DialogHeader (1), DialogOverlay (1), DialogTitle (1), Disclosure (1), DisclosureSummary (1), DropdownMenuCheckboxItem (1), DropdownMenuItem (1), DropdownMenuLabel (1), DropdownMenuRadioItem (1), DropdownMenuSeparator (1), DropdownMenuShortcut (1), DropdownMenuSubContent (1), DropdownMenuSubTrigger (1), EmptyState (1), Field (1), FilterChipsScelta (1), FilterChipsInterruttore (1), FlatList (1), Grid (16), Icon (2), Input (2), ListGroup (1), Notice (36), PageHeader (1), PageColumn (1), PageToolbar (1), ProposalCard (1), Row (40), SearchField (1), Section (1), Segmented (2), Select (1), Stack (12), Switch (2), Tag (4), TechDetails (1), Text (504), Textarea (6), UnderlineTabs (1).

**Non letti** (4): AppLogo — restituisce 2 elementi, non uno; Code — restituisce 3 elementi, non uno; DataTable — restituisce 2 elementi, non uno; FlatRow — restituisce 2 elementi, non uno.

Senza className sull’elemento che rendono (18): Avatar, DetailPage, Dialog, DialogClose, DialogContent, DialogPortal, DialogTrigger, DocumentPage, DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuRadioGroup, DropdownMenuSub, DropdownMenuTrigger, FilterChipsMenu, ListPage, ListRow, PageShell.

