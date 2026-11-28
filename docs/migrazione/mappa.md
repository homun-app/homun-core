# La mappa del tetto (fase migrazione-catalogo, M0)

Generata da `scripts/migrazione/mappa.mjs --scrivi` il 2026-11-28 da HEAD `ec3af6683`: non si edita a mano, si rigenera. I dati completi — ogni voce con file, riga, tag, classi e forma del className — sono in `mappa.json`, accanto.

Conta con le **stesse regole della guardia** (`src/__tests__/guardie/tetto-regole.ts`, importate): la somma per file coincide con `tetto-ui.json`, e lo script esce con 1 se non coincide.

## Le cifre

- **totale 2988** (= `tetto-ui.json`): 2775 classi visive + 203 tag scritti a mano + 10 occorrenze in un commento (un `<button` scritto in un commento: il tetto lo conta, un elemento non c'è)
- classi visive **statiche 2401 (80.4%)** · **dinamiche 374 (12.5%)**
- 1230 voci (elementi con classi visive o con un tag a mano) in 401 combinazioni distinte di classi visive
- **copertura del tetto**: prime 10 combinazioni **25.4%** (758) · prime 20 **31.2%** (933) · prime 40 **40.2%** (1200)

## Per area

| area | tetto | quota | classi statiche | classi dinamiche | tag a mano | voci | file |
|---|---:|---:|---:|---:|---:|---:|---:|
| shell | 186 | 6.2% | 127 | 25 | 34 | 81 | 2 |
| squadra | 166 | 5.6% | 135 | 22 | 9 | 69 | 2 |
| impostazioni | 927 | 31.0% | 760 | 119 | 46 | 396 | 19 |
| elenchi | 312 | 10.4% | 259 | 25 | 25 | 141 | 5 |
| chat e card | 1397 | 46.8% | 1120 | 183 | 89 | 543 | 29 |
| **totale** | **2988** | 100% | 2401 | 374 | 203 | 1230 | 57 |

- **shell**: App.tsx (33), components/Sidebar.tsx (153)
- **squadra**: components/TeamAutonomySheet.tsx (49), components/TeamChat.tsx (117)
- **impostazioni**: components/Settings.tsx (185), components/VaultSettings.tsx (41), components/plugin/ServerSecretRows.tsx (10), components/plugin/app-row.tsx (12), components/plugin/catalog-preview.tsx (62), components/plugin/developers-content.tsx (82), components/plugin/gateway-accounts.tsx (11), components/plugin/import-list.tsx (30), components/plugin/manual-servers.tsx (49), components/plugin/plugin-detail.tsx (17), components/plugin/skill-editor.tsx (128), components/settings/AddProviderSheet.tsx (61), components/settings/ApprovalsPage.tsx (64), components/settings/DiskSpaceSection.tsx (4), components/settings/EngineSection.tsx (15), components/settings/ModelsPage.tsx (123), components/settings/SettingsAdvanced.tsx (5), components/settings/SettingsGroup.tsx (6), components/settings/SettingsRow.tsx (22)
- **elenchi**: components/ActivityPanel.tsx (20), components/ApprovalsCenter.tsx (60), components/LibraryPanel.tsx (84), components/PluginCard.tsx (35), components/PluginPanel.tsx (113)
- **chat e card**: components/BotDialogs.tsx (75), components/BotScreen.tsx (49), components/BoxSetupProgress.tsx (42), components/BriefCard.tsx (7), components/Chat.tsx (130), components/ComposerApproval.tsx (1), components/ComputerActivity.tsx (50), components/ComputerFiles.tsx (47), components/ComputerPanel.tsx (12), components/ComputerPrepRow.tsx (17), components/ComputerTerminal.tsx (13), components/DocumentMarkdown.tsx (67), components/GuideComputerStep.tsx (43), components/GuideModelStep.tsx (218), components/GuideView.tsx (132), components/ImageGalleryCard.tsx (15), components/LibraryCards.tsx (56), components/MemoryEngineNotice.tsx (12), components/MemoryPanel.tsx (117), components/PageView.tsx (41), components/PipView.tsx (21), components/RightPanel.tsx (151), components/RoutineCreatedRow.tsx (1), components/ScreenThumb.tsx (23), components/ServerSetup.tsx (23), components/TakeoverCard.tsx (13), components/TaskCard.tsx (10), components/guide-model-pills.tsx (5), components/routine-tz-ask.tsx (6)

## Le 40 combinazioni più frequenti

`n` è quante voci hanno quell’insieme di classi visive; `tetto` quanto pesano nel totale; `tag` i tre tag più frequenti fra quelle voci. In **catalogo** l’oggetto di `components/ui/` che già rende lo stesso tag con quelle classi, **identico** (quante voci su n); se nessuno è identico, «manca» — e *quasi* l’oggetto che rende le stesse classi visive sullo stesso tag ma porta in più solo classi di disposizione (in parentesi: quali, e su quante voci).

| # | classi visive | n | tetto | file | tag | esempio | catalogo |
|---:|---|---:|---:|---:|---|---|---|
| 1 | `text-muted-foreground text-small` | 173 | 348 | 37 | <p> 105 · <span> 54 · <label> 6 | components/ActivityPanel.tsx:111 · <span> | **Text size="small" tone="muted"** (2/173) |
| 2 | `text-caption text-muted-foreground` | 51 | 103 | 24 | <span> 29 · <p> 15 · <div> 5 | App.tsx:337 · <p> | **DropdownMenuShortcut** (1/51) · **Text size="caption" tone="muted"** (1/51) |
| 3 | `text-muted-foreground` | 47 | 50 | 15 | <span> 16 · <button> 3 · <ShieldCheck> 2 | components/ApprovalsCenter.tsx:453 · <ShieldCheck> | «manca» |
| 4 | `text-destructive text-small` | 37 | 74 | 18 | <p> 30 · <span> 6 · <figcaption> 1 | components/Chat.tsx:1144 · <p> | **Text size="small" tone="destructive"** (1/37) |
| 5 | `font-medium text-body` | 29 | 59 | 19 | <span> 16 · <p> 9 · <PageColumn> 1 | components/ActivityPanel.tsx:110 · <span> | «manca» — quasi: Text weight="medium" (+min-w-0) (9) |
| 6 | `text-body` | 29 | 30 | 18 | <p> 12 · <span> 7 · <div> 2 | components/ActivityPanel.tsx:117 · <span> | **Text** (2/29) |
| 7 | `font-mono` | 14 | 14 | 5 | <span> 10 · <Input> 4 | components/ComputerActivity.tsx:193 · <span> | «manca» |
| 8 | `bg-muted` | 13 | 19 | 6 | <span> 5 · <button> 4 · <div> 2 | components/BotDialogs.tsx:214 · <button> | «manca» |
| 9 | `font-display font-semibold text-page` | 12 | 36 | 5 | <h1> 11 · <h2> 1 | components/GuideComputerStep.tsx:52 · <h1> | «manca» |
| 10 | `text-body text-muted-foreground` | 12 | 25 | 10 | <p> 8 · <span> 3 · <button> 1 | components/ApprovalsCenter.tsx:324 · <span> | «manca» — quasi: Text tone="muted" (+min-w-0) (8) |
| 11 | `font-semibold text-body` | 12 | 24 | 4 | <span> 5 · <label> 5 · <p> 2 | components/BotDialogs.tsx:242 · <span> | «manca» — quasi: Text weight="semibold" (+min-w-0) (2) |
| 12 | `font-mono text-muted-foreground text-small` | 10 | 30 | 7 | <p> 6 · <span> 2 · <code> 1 | components/Chat.tsx:1551 · <p> | «manca» |
| 13 | `font-semibold text-title` | 10 | 20 | 8 | <h2> 3 · <strong> 3 · <span> 2 | components/Chat.tsx:1408 · <h2> | «manca» — quasi: Text size="title" weight="semibold" (+min-w-0) (1) |
| 14 | `text-destructive` | 10 | 10 | 6 | <Button> 8 · <XCircle> 1 · <span> 1 | components/ComputerActivity.tsx:156 · <XCircle> | «manca» |
| 15 | `text-muted-foreground text-reading` | 9 | 18 | 3 | <p> 9 | components/GuideComputerStep.tsx:53 · <p> | «manca» — quasi: Text size="reading" tone="muted" (+min-w-0) (9) |
| 16 | `pt-1` | 9 | 9 | 8 | <div> 9 | App.tsx:343 · <div> | «manca» |
| 17 | `bg-card` | 8 | 14 | 3 | <input> 6 · <span> 1 · <Button> 1 | components/LibraryCards.tsx:238 · <input> | «manca» |
| 18 | `font-medium` | 8 | 8 | 5 | <span> 8 | components/ApprovalsCenter.tsx:156 · <span> | «manca» |
| 19 | `bg-muted p-4 rounded-surface` | 7 | 21 | 4 | <div> 7 | components/PluginPanel.tsx:447 · <div> | «manca» |
| 20 | `font-medium text-caption text-muted-foreground` | 7 | 21 | 7 | <h3> 4 · <p> 3 | components/ApprovalsCenter.tsx:527 · <h3> | **Text size="caption" tone="muted" weight="medium"** (1/7) |
| 21 | `text-body text-destructive` | 7 | 14 | 5 | <p> 5 · <div> 1 · <span> 1 | components/GuideComputerStep.tsx:105 · <p> | «manca» — quasi: Text tone="destructive" (+min-w-0) (5) |
| 22 | `[scrollbar-gutter:stable_both-edges]` | 7 | 7 | 5 | <div> 7 | components/Chat.tsx:689 · <div> | «manca» |
| 23 | `text-small` | 7 | 7 | 7 | <span> 3 · <DialogDescription> 2 · <p> 1 | components/GuideView.tsx:312 · <span> | **Text size="small"** (1/7) |
| 24 | `bg-destructive/10 px-3 py-2 rounded-control` | 6 | 24 | 5 | <div> 4 · <WarnRow> 1 · <Notice> 1 | components/LibraryCards.tsx:230 · <WarnRow> | «manca» |
| 25 | `bg-muted/60 p-4 rounded-surface` | 6 | 18 | 4 | <div> 5 · <nav> 1 | components/PageView.tsx:268 · <nav> | «manca» |
| 26 | `font-medium text-body text-foreground` | 6 | 18 | 4 | <p> 3 · <h2> 1 · <h3> 1 | components/BriefCard.tsx:42 · <p> | «manca» |
| 27 | `accent-foreground` | 6 | 12 | 4 | <input> 6 | components/PluginPanel.tsx:460 · <input> | «manca» |
| 28 | `bg-foreground/10 rounded-full` | 6 | 12 | 5 | <span> 6 | components/BotDialogs.tsx:164 · <span> | «manca» |
| 29 | `px-4 py-row-pad` | 6 | 12 | 2 | <div> 6 | components/settings/ApprovalsPage.tsx:154 · <div> | «manca» |
| 30 | `rounded-full` | 6 | 9 | 6 | <button> 3 · <span> 2 · <Select> 1 | App.tsx:80 · <button> | **BotDot** (1/6) · **Switch** (1/6) |
| 31 | `font-semibold` | 6 | 6 | 3 | <span> 2 · <h4> 1 · <h5> 1 | components/DocumentMarkdown.tsx:71 · <h4> | «manca» |
| 32 | `px-4 text-body text-muted-foreground` | 5 | 15 | 3 | <div> 5 | components/Settings.tsx:563 · <div> | «manca» |
| 33 | `bg-foreground/20 p-4` | 5 | 10 | 4 | <div> 5 | components/PluginPanel.tsx:892 · <div> | «manca» |
| 34 | `border-border/50 px-1.5` | 5 | 10 | 3 | <div> 5 | components/ComputerActivity.tsx:163 · <div> | «manca» |
| 35 | `px-4 py-3` | 5 | 10 | 3 | <div> 5 | components/ServerSetup.tsx:284 · <div> | «manca» |
| 36 | `px-1.5` | 5 | 5 | 5 | <div> 5 | components/Chat.tsx:745 · <div> | «manca» |
| 37 | `text-chart-2` | 5 | 5 | 3 | <Check> 2 · <span> 2 · <p> 1 | components/ComputerActivity.tsx:146 · <Check> | «manca» |
| 38 | `text-foreground` | 5 | 5 | 4 | <Button> 2 · <Check> 1 · <span> 1 | components/BotDialogs.tsx:245 · <Check> | «manca» |
| 39 | `bg-background font-medium outline-none px-4 py-3 rounded-surface text-foreground text-reading` | 4 | 36 | 1 | <input> 4 | components/GuideModelStep.tsx:322 · <input> | «manca» |
| 40 | `font-semibold min-h-[44px] px-1.5 py-2 rounded-control text-body text-muted-foreground` | 4 | 32 | 1 | <button> 4 | components/GuideModelStep.tsx:308 · <button> | «manca» |

Le combinazioni sono 401: dalla quarantunesima ogni insieme pesa 12 punti al massimo; le prime 40 sono 619 voci su 1122.

Sull’intero tetto le voci con classi visive **identiche** a un oggetto del catalogo sono 12 su 1122 (0.7% del tetto, 20 punti); quelle a cui manca solo la disposizione («quasi») 208 (13.8%, 412 punti); «manca» 902.

## I tag a mano

<button> **141** · <input> **50** · <textarea> **8** · <select> **4** — 203 in tutto, in 104 combinazioni di tag e classi.

Raggruppati come le combinazioni, per tag e classi visive (le prime 40). Senza classi visive resta il solo tag.

| # | tag | classi visive | n | file | esempio | catalogo |
|---:|---|---|---:|---:|---|---|
| 1 | `button` | — | 18 | 13 | components/BotScreen.tsx:231 · <button> | «manca» — il nudo <button>: ogni oggetto ci mette le sue classi |
| 2 | `input` | — | 12 | 7 | components/LibraryPanel.tsx:850 · <input> | «manca» — il nudo <input>: ogni oggetto ci mette le sue classi |
| 3 | `button` | `px-3 py-2 rounded-control text-body` | 9 | 2 | components/PluginCard.tsx:329 · <button> | «manca» |
| 4 | `input` | `bg-card outline-none px-3 rounded-control text-body` | 7 | 4 | components/plugin/ServerSecretRows.tsx:67 · <input> | «manca» |
| 5 | `button` | `rounded-full text-muted-foreground` | 7 | 1 | components/Sidebar.tsx:80 · <button> | «manca» |
| 6 | `input` | `accent-foreground` | 6 | 4 | components/PluginPanel.tsx:460 · <input> | «manca» |
| 7 | `input` | `bg-card` | 6 | 1 | components/LibraryCards.tsx:238 · <input> | «manca» |
| 8 | `button` | `bg-muted` | 5 | 4 | components/BotDialogs.tsx:214 · <button> | «manca» |
| 9 | `input` | `bg-background font-medium outline-none px-4 py-3 rounded-surface text-foreground text-reading` | 4 | 1 | components/GuideModelStep.tsx:322 · <input> | «manca» |
| 10 | `button` | `bg-muted text-foreground` | 4 | 1 | components/Sidebar.tsx:977 · <button> | «manca» |
| 11 | `button` | `bg-muted text-foreground text-muted-foreground` | 4 | 1 | components/Sidebar.tsx:267 · <button> | «manca» |
| 12 | `button` | `font-semibold min-h-[44px] px-1.5 py-2 rounded-control text-body text-muted-foreground` | 4 | 1 | components/GuideModelStep.tsx:308 · <button> | «manca» |
| 13 | `button` | `text-body` | 4 | 2 | components/Sidebar.tsx:610 · <button> | «manca» |
| 14 | `input` | `bg-muted outline-none px-3 rounded-control text-body` | 3 | 3 | components/BotScreen.tsx:290 · <input> | «manca» |
| 15 | `button` | `bg-muted/60 rounded-full text-muted-foreground` | 3 | 3 | components/Chat.tsx:611 · <button> | «manca» |
| 16 | `button` | `px-1.5 py-1 rounded-control text-muted-foreground text-small` | 3 | 2 | components/settings/AddProviderSheet.tsx:252 · <button> | «manca» |
| 17 | `button` | `rounded-full` | 3 | 3 | App.tsx:80 · <button> | **Switch** (1/3) |
| 18 | `button` | `text-muted-foreground` | 3 | 2 | components/ComputerFiles.tsx:285 · <button> | «manca» |
| 19 | `textarea` | — | 2 | 1 | components/RightPanel.tsx:449 · <textarea> | «manca» — il nudo <textarea>: ogni oggetto ci mette le sue classi |
| 20 | `input` | `bg-card outline-none px-2 rounded-control text-body` | 2 | 1 | components/plugin/gateway-accounts.tsx:74 · <input> | «manca» |
| 21 | `button` | `bg-foreground font-semibold min-h-[44px] px-4 py-2 rounded-surface text-background text-body` | 2 | 1 | components/GuideModelStep.tsx:504 · <button> | «manca» |
| 22 | `button` | `bg-foreground font-semibold min-h-[44px] px-5 py-2 rounded-full text-background text-body` | 2 | 1 | components/GuideComputerStep.tsx:106 · <button> | «manca» |
| 23 | `input` | `bg-muted` | 2 | 1 | components/plugin/manual-servers.tsx:270 · <input> | «manca» |
| 24 | `textarea` | `bg-transparent outline-none pl-3 pr-5 py-2 text-body` | 2 | 2 | components/Chat.tsx:809 · <textarea> | «manca» |
| 25 | `button` | `px-1.5 py-1 rounded-control text-body text-primary` | 2 | 2 | components/Settings.tsx:1043 · <button> | «manca» |
| 26 | `button` | `px-2 rounded-control text-body text-muted-foreground` | 2 | 1 | components/Sidebar.tsx:683 · <button> | «manca» |
| 27 | `button` | `ring-foreground ring-offset-2 ring-offset-background rounded-full` | 2 | 1 | components/BotDialogs.tsx:73 · <button> | «manca» |
| 28 | `button` | `rounded-control` | 2 | 1 | components/LibraryPanel.tsx:523 · <button> | «manca» |
| 29 | `button` | `text-background` | 2 | 1 | components/BotDialogs.tsx:217 · <button> | «manca» |
| 30 | `button` | `text-muted-foreground text-small` | 2 | 1 | components/plugin/skill-editor.tsx:174 · <button> | «manca» |
| 31 | `button` | `[&:not(:first-child)]:border-border/40 [&:not(:first-child)]:border-t min-h-[44px] px-4 py-3` | 1 | 1 | components/GuideModelStep.tsx:554 · <button> | «manca» |
| 32 | `input` | `accent-primary` | 1 | 1 | components/LibraryPanel.tsx:566 · <input> | «manca» |
| 33 | `button` | `bg-background bg-foreground text-background text-foreground` | 1 | 1 | components/guide-model-pills.tsx:23 · <button> | «manca» |
| 34 | `input` | `bg-background border-border outline-none px-3 py-2 rounded-surface text-reading` | 1 | 1 | components/BotDialogs.tsx:192 · <input> | «manca» |
| 35 | `textarea` | `bg-background font-mono outline-none px-3 py-2 rounded-control text-small` | 1 | 1 | components/plugin/skill-editor.tsx:183 · <textarea> | «manca» |
| 36 | `button` | `bg-background min-h-[44px] px-4 py-2 rounded-surface shadow-[inset_0_0_0_2px_var(--foreground)]` | 1 | 1 | components/GuideModelStep.tsx:452 · <button> | «manca» |
| 37 | `textarea` | `bg-background outline-none px-3 py-2 rounded-control text-body` | 1 | 1 | components/plugin/skill-editor.tsx:164 · <textarea> | «manca» |
| 38 | `input` | `bg-background outline-none px-3 rounded-control text-body` | 1 | 1 | components/plugin/skill-editor.tsx:155 · <input> | «manca» |
| 39 | `button` | `bg-background/15 font-medium px-3 rounded-full text-body` | 1 | 1 | components/Sidebar.tsx:944 · <button> | «manca» |
| 40 | `button` | `bg-black/50 rounded-full text-white` | 1 | 1 | components/ScreenThumb.tsx:155 · <button> | «manca» |

## Fuori dal conteggio della guardia

L’AST vede altre 89 classi visive che la guardia non conta dentro un className o una cn() (espressioni senza cn, stringhe dopo una parentesi interna), e fino a 210 scritte fuori da className e cn — costanti, tabelle di varianti, clsx, e qualche selettore CSS che sembra una classe: una stima per eccesso. Il tetto non vedrà scendere né le une né le altre.

File con qualcosa fuori dal conteggio (classi non contate in className/cn · non viste · in commento): components/ActivityPanel.tsx (0 · 5 · 1), components/ApprovalCard.tsx (0 · 1 · 0), components/ApprovalsCenter.tsx (0 · 0 · 1), components/BotDialogs.tsx (5 · 4 · 0), components/BotScreen.tsx (3 · 0 · 0), components/BoxSetupProgress.tsx (10 · 0 · 0), components/Chat.tsx (3 · 6 · 0), components/ComputerActivity.tsx (0 · 0 · 1), components/ComputerFiles.tsx (0 · 0 · 1), components/ComputerPanel.tsx (3 · 0 · 0), components/DocumentMarkdown.tsx (1 · 6 · 0), components/GuideModelStep.tsx (3 · 0 · 0), components/GuideView.tsx (10 · 1 · 0), components/LibraryCards.tsx (0 · 4 · 0), components/LibraryPanel.tsx (2 · 20 · 1), components/MemoryEngineNotice.tsx (0 · 6 · 0), components/MemoryPanel.tsx (1 · 10 · 1), components/PageView.tsx (1 · 4 · 0), components/PluginCard.tsx (2 · 7 · 0), components/PluginPanel.tsx (4 · 14 · 0), components/RightPanel.tsx (5 · 11 · 2), components/ScreenThumb.tsx (5 · 0 · 0), components/ServerSetup.tsx (0 · 5 · 0), components/Settings.tsx (5 · 6 · 0), components/Sidebar.tsx (14 · 24 · 0), components/TaskCard.tsx (0 · 5 · 0), components/TeamAutonomySheet.tsx (1 · 4 · 0), components/TeamChat.tsx (0 · 6 · 0), components/guide-model-pills.tsx (2 · 6 · 0), components/plugin/ServerSecretRows.tsx (0 · 5 · 0), components/plugin/app-row.tsx (0 · 1 · 0), components/plugin/developers-content.tsx (0 · 8 · 0), components/plugin/gateway-accounts.tsx (0 · 6 · 0), components/plugin/manual-servers.tsx (7 · 5 · 0), components/plugin/skill-editor.tsx (0 · 6 · 0), components/settings/AddProviderSheet.tsx (0 · 4 · 0), components/settings/ModelsPage.tsx (2 · 4 · 1), components/settings/SettingsRow.tsx (0 · 16 · 1).

## Come si legge

- **voce**: un elemento JSX con classi visive (o con un tag scritto a mano), oppure una `cn(…)` che non sta nel className di nessun elemento. Ha il tag, la riga, le classi visive (l’insieme ordinato: è la combinazione), quelle di disposizione e le altre a parte.
- **statico**: `className="…"`, un template senza espressioni, o `cn(…)` di sole stringhe fisse. **dinamico**: tutto il resto (condizioni, variabili, il className del chiamante).
- **catalogo**: **identico** = l’oggetto rende lo stesso tag e tutte le sue classi ci sono già sull’elemento: sostituirlo lascia lo stesso DOM (le classi visive escono dal className, quelle di disposizione restano). Il tag conta: `Text` rende un `<p>`, non copre `<span>` e `<div>` con le stesse classi. *quasi* = stesse classi visive sullo stesso tag, ma l’oggetto porta in più solo classi di disposizione (le legge in parentesi): la regola «stesse classi» non è rispettata, decide il revisore. «manca» = nessun oggetto produce quelle classi visive col suo tag. Le classi degli oggetti sono quelle vere, valutate dal sorgente di `components/ui/` con `cn` e `cva` reali: mai indovinate.
- **aree**: i lotti di M3. «chat e card» è ciò che non è elencato altrove (compresi pannello destro, guida, computer, memoria); l’elenco dei file di ogni area sta sopra e in `AREE` dentro `scripts/migrazione/mappa.mjs`.

**Il catalogo letto**: 53 oggetti, 431 prodotti (oggetto × varianti): ModelPicker (1), ModelSelect (1), BotDot (1), Button (46), Card (2), ChatSurface (3), ChatCard (1), CardBlock (2), ChoiceRow (3), ColumnHead (1), Cell (1), CellStack (1), DialogDescription (1), DialogFooter (1), DialogHeader (1), DialogOverlay (1), DialogTitle (1), Disclosure (1), DisclosureSummary (1), DropdownMenuCheckboxItem (1), DropdownMenuItem (1), DropdownMenuLabel (1), DropdownMenuRadioItem (1), DropdownMenuSeparator (1), DropdownMenuShortcut (1), DropdownMenuSubContent (1), DropdownMenuSubTrigger (1), EmptyState (1), Field (1), FilterChipsScelta (1), FilterChipsInterruttore (1), FlatList (1), Grid (16), Icon (2), Input (2), ListGroup (1), Notice (36), PageHeader (1), PageColumn (1), PageToolbar (1), ProposalCard (1), Row (40), SearchField (1), Section (1), Segmented (2), Select (1), Stack (12), Switch (2), Tag (4), TechDetails (1), Text (216), Textarea (6), UnderlineTabs (1).

**Non letti** (4): AppLogo — restituisce 2 elementi, non uno; Code — restituisce 3 elementi, non uno; DataTable — restituisce 2 elementi, non uno; FlatRow — restituisce 2 elementi, non uno.

Senza className sull’elemento che rendono (18): Avatar, DetailPage, Dialog, DialogClose, DialogContent, DialogPortal, DialogTrigger, DocumentPage, DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuRadioGroup, DropdownMenuSub, DropdownMenuTrigger, FilterChipsMenu, ListPage, ListRow, PageShell.

