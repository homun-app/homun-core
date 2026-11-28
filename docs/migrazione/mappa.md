# La mappa del tetto (fase migrazione-catalogo, M0)

Generata da `scripts/migrazione/mappa.mjs --scrivi` il 2026-11-28 da HEAD `05ba068c5`: non si edita a mano, si rigenera. I dati completi — ogni voce con file, riga, tag, classi e forma del className — sono in `mappa.json`, accanto.

Conta con le **stesse regole della guardia** (`src/__tests__/guardie/tetto-regole.ts`, importate): la somma per file coincide con `tetto-ui.json`, e lo script esce con 1 se non coincide.

## Le cifre

- **totale 3064** (= `tetto-ui.json`): 2861 classi visive + 203 tag scritti a mano + 0 occorrenze in un commento (la guardia conta gli elementi veri, con l’AST: da M1+M2 devono essere zero)
- classi visive **statiche 2403 (78.4%)** · **dinamiche 458 (14.9%)**
- 1230 voci (elementi con classi visive o con un tag a mano) in 410 combinazioni distinte di classi visive
- **copertura del tetto**: prime 10 combinazioni **24.8%** (760) · prime 20 **30.5%** (936) · prime 40 **39.3%** (1204)

## Per area

| area | tetto | quota | classi statiche | classi dinamiche | tag a mano | voci | file |
|---|---:|---:|---:|---:|---:|---:|---:|
| shell | 200 | 6.5% | 127 | 39 | 34 | 81 | 2 |
| squadra | 167 | 5.5% | 135 | 23 | 9 | 69 | 2 |
| impostazioni | 939 | 30.6% | 760 | 133 | 46 | 396 | 19 |
| elenchi | 317 | 10.3% | 261 | 31 | 25 | 141 | 5 |
| chat e card | 1441 | 47.0% | 1120 | 232 | 89 | 543 | 29 |
| **totale** | **3064** | 100% | 2403 | 458 | 203 | 1230 | 57 |

- **shell**: App.tsx (33), components/Sidebar.tsx (167)
- **squadra**: components/TeamAutonomySheet.tsx (50), components/TeamChat.tsx (117)
- **impostazioni**: components/Settings.tsx (190), components/VaultSettings.tsx (41), components/plugin/ServerSecretRows.tsx (10), components/plugin/app-row.tsx (12), components/plugin/catalog-preview.tsx (62), components/plugin/developers-content.tsx (82), components/plugin/gateway-accounts.tsx (11), components/plugin/import-list.tsx (30), components/plugin/manual-servers.tsx (56), components/plugin/plugin-detail.tsx (17), components/plugin/skill-editor.tsx (128), components/settings/AddProviderSheet.tsx (61), components/settings/ApprovalsPage.tsx (64), components/settings/DiskSpaceSection.tsx (4), components/settings/EngineSection.tsx (15), components/settings/ModelsPage.tsx (124), components/settings/SettingsAdvanced.tsx (5), components/settings/SettingsGroup.tsx (6), components/settings/SettingsRow.tsx (21)
- **elenchi**: components/ActivityPanel.tsx (19), components/ApprovalsCenter.tsx (59), components/LibraryPanel.tsx (85), components/PluginCard.tsx (37), components/PluginPanel.tsx (117)
- **chat e card**: components/BotDialogs.tsx (80), components/BotScreen.tsx (52), components/BoxSetupProgress.tsx (51), components/BriefCard.tsx (7), components/Chat.tsx (133), components/ComposerApproval.tsx (1), components/ComputerActivity.tsx (49), components/ComputerFiles.tsx (46), components/ComputerPanel.tsx (15), components/ComputerPrepRow.tsx (17), components/ComputerTerminal.tsx (13), components/DocumentMarkdown.tsx (68), components/GuideComputerStep.tsx (43), components/GuideModelStep.tsx (221), components/GuideView.tsx (141), components/ImageGalleryCard.tsx (15), components/LibraryCards.tsx (56), components/MemoryEngineNotice.tsx (12), components/MemoryPanel.tsx (117), components/PageView.tsx (42), components/PipView.tsx (21), components/RightPanel.tsx (154), components/RoutineCreatedRow.tsx (1), components/ScreenThumb.tsx (28), components/ServerSetup.tsx (23), components/TakeoverCard.tsx (13), components/TaskCard.tsx (9), components/guide-model-pills.tsx (7), components/routine-tz-ask.tsx (6)

## Le 40 combinazioni più frequenti

`n` è quante voci hanno quell’insieme di classi visive; `tetto` quanto pesano nel totale; `tag` i tre tag più frequenti fra quelle voci. In **catalogo** l’oggetto di `components/ui/` che già rende lo stesso tag con quelle classi, **identico** (quante voci su n); se nessuno è identico, «manca» — e *quasi* l’oggetto che rende le stesse classi visive sullo stesso tag ma porta in più solo classi di disposizione (in parentesi: quali, e su quante voci).

| # | classi visive | n | tetto | file | tag | esempio | catalogo |
|---:|---|---:|---:|---:|---|---|---|
| 1 | `text-muted-foreground text-small` | 173 | 348 | 37 | <p> 105 · <span> 54 · <label> 6 | components/ActivityPanel.tsx:111 · <span> | **Text size="small" tone="muted" shrink={false}** (105/173) · **Text as="span" size="small" tone="muted" shrink={false}** (54/173) · 171 in tutto |
| 2 | `text-caption text-muted-foreground` | 51 | 103 | 24 | <span> 29 · <p> 15 · <div> 5 | App.tsx:337 · <p> | **Text as="span" size="caption" tone="muted" shrink={false}** (28/51) · **Text size="caption" tone="muted" shrink={false}** (15/51) · 50 in tutto |
| 3 | `text-muted-foreground` | 47 | 50 | 15 | <span> 16 · <button> 3 · <ShieldCheck> 2 | components/ApprovalsCenter.tsx:453 · <ShieldCheck> | **Text as="span" size="inherit" tone="muted" shrink={false}** (16/47) · **Text as="div" size="inherit" tone="muted" shrink={false}** (1/47) · 18 in tutto |
| 4 | `text-destructive text-small` | 37 | 74 | 18 | <p> 30 · <span> 6 · <figcaption> 1 | components/Chat.tsx:1144 · <p> | **Text size="small" tone="destructive" shrink={false}** (30/37) · **Text as="span" size="small" tone="destructive" shrink={false}** (6/37) · 37 in tutto |
| 5 | `font-medium text-body` | 29 | 59 | 19 | <span> 16 · <p> 9 · <PageColumn> 1 | components/ActivityPanel.tsx:110 · <span> | **Text as="span" weight="medium" shrink={false}** (16/29) · **Text weight="medium" shrink={false}** (9/29) · 27 in tutto |
| 6 | `text-body` | 29 | 30 | 18 | <p> 12 · <span> 7 · <div> 2 | components/ActivityPanel.tsx:117 · <span> | **Text shrink={false}** (12/29) · **Text as="span" shrink={false}** (7/29) · 24 in tutto |
| 7 | `bg-muted` | 14 | 21 | 6 | <button> 5 · <span> 5 · <div> 2 | components/BotDialogs.tsx:214 · <button> | «manca» |
| 8 | `font-mono` | 14 | 14 | 5 | <span> 10 · <Input> 4 | components/ComputerActivity.tsx:193 · <span> | «manca» |
| 9 | `font-display font-semibold text-page` | 12 | 36 | 5 | <h1> 11 · <h2> 1 | components/GuideComputerStep.tsx:52 · <h1> | «manca» |
| 10 | `text-body text-muted-foreground` | 12 | 25 | 10 | <p> 8 · <span> 3 · <button> 1 | components/ApprovalsCenter.tsx:324 · <span> | **Text tone="muted" shrink={false}** (8/12) · **Text as="span" tone="muted" shrink={false}** (3/12) |
| 11 | `font-semibold text-body` | 12 | 24 | 4 | <span> 5 · <label> 5 · <p> 2 | components/BotDialogs.tsx:242 · <span> | **Text as="label" weight="semibold" shrink={false}** (5/12) · **Text as="span" weight="semibold" shrink={false}** (5/12) · 12 in tutto |
| 12 | `font-mono text-muted-foreground text-small` | 10 | 30 | 7 | <p> 6 · <span> 2 · <code> 1 | components/Chat.tsx:1551 · <p> | «manca» |
| 13 | `font-semibold text-title` | 10 | 20 | 8 | <h2> 3 · <strong> 3 · <span> 2 | components/Chat.tsx:1408 · <h2> | **Text as="h2" size="title" weight="semibold" shrink={false}** (3/10) · **Text as="strong" size="title" weight="semibold" shrink={false}** (3/10) · 10 in tutto |
| 14 | `text-destructive` | 10 | 10 | 6 | <Button> 8 · <XCircle> 1 · <span> 1 | components/ComputerActivity.tsx:156 · <XCircle> | **Text as="span" size="inherit" tone="destructive" shrink={false}** (1/10) |
| 15 | `text-muted-foreground text-reading` | 9 | 18 | 3 | <p> 9 | components/GuideComputerStep.tsx:53 · <p> | **Text size="reading" tone="muted" shrink={false}** (9/9) |
| 16 | `font-medium` | 9 | 9 | 5 | <span> 9 | components/ApprovalsCenter.tsx:156 · <span> | **Text as="span" size="inherit" weight="medium" shrink={false}** (9/9) |
| 17 | `pt-1` | 9 | 9 | 8 | <div> 9 | App.tsx:343 · <div> | «manca» |
| 18 | `bg-card` | 8 | 14 | 3 | <input> 6 · <span> 1 · <Button> 1 | components/LibraryCards.tsx:238 · <input> | «manca» |
| 19 | `bg-muted p-4 rounded-surface` | 7 | 21 | 4 | <div> 7 | components/PluginPanel.tsx:447 · <div> | «manca» |
| 20 | `font-medium text-caption text-muted-foreground` | 7 | 21 | 7 | <h3> 4 · <p> 3 | components/ApprovalsCenter.tsx:527 · <h3> | **Text as="h3" size="caption" tone="muted" weight="medium" shrink={false}** (4/7) · **Text size="caption" tone="muted" weight="medium" shrink={false}** (3/7) |
| 21 | `text-body text-destructive` | 7 | 14 | 5 | <p> 5 · <div> 1 · <span> 1 | components/GuideComputerStep.tsx:105 · <p> | **Text tone="destructive" shrink={false}** (5/7) · **Text as="div" tone="destructive" shrink={false}** (1/7) · 7 in tutto |
| 22 | `[scrollbar-gutter:stable_both-edges]` | 7 | 7 | 5 | <div> 7 | components/Chat.tsx:689 · <div> | «manca» |
| 23 | `text-small` | 7 | 7 | 7 | <span> 3 · <DialogDescription> 2 · <p> 1 | components/GuideView.tsx:312 · <span> | **Text as="span" size="small" shrink={false}** (3/7) · **Text as="div" size="small" shrink={false}** (1/7) · 5 in tutto |
| 24 | `bg-destructive/10 px-3 py-2 rounded-control` | 6 | 24 | 5 | <div> 4 · <WarnRow> 1 · <Notice> 1 | components/LibraryCards.tsx:230 · <WarnRow> | «manca» |
| 25 | `bg-muted/60 p-4 rounded-surface` | 6 | 18 | 4 | <div> 5 · <nav> 1 | components/PageView.tsx:268 · <nav> | «manca» |
| 26 | `font-medium text-body text-foreground` | 6 | 18 | 4 | <p> 3 · <h2> 1 · <h3> 1 | components/BriefCard.tsx:42 · <p> | «manca» |
| 27 | `accent-foreground` | 6 | 12 | 4 | <input> 6 | components/PluginPanel.tsx:460 · <input> | «manca» |
| 28 | `bg-foreground/10 rounded-full` | 6 | 12 | 5 | <span> 6 | components/BotDialogs.tsx:164 · <span> | «manca» |
| 29 | `px-4 py-row-pad` | 6 | 12 | 2 | <div> 6 | components/settings/ApprovalsPage.tsx:154 · <div> | «manca» |
| 30 | `rounded-full` | 6 | 9 | 6 | <button> 3 · <span> 2 · <Select> 1 | App.tsx:80 · <button> | **BotDot** (1/6) · **Switch** (1/6) |
| 31 | `font-semibold` | 6 | 6 | 3 | <span> 2 · <h4> 1 · <h5> 1 | components/DocumentMarkdown.tsx:71 · <h4> | **Text as="span" size="inherit" weight="semibold" shrink={false}** (2/6) · **Text as="strong" size="inherit" weight="semibold" shrink={false}** (1/6) |
| 32 | `text-foreground` | 6 | 6 | 5 | <Button> 2 · <Check> 1 · <div> 1 | components/BotDialogs.tsx:245 · <Check> | «manca» |
| 33 | `px-4 text-body text-muted-foreground` | 5 | 15 | 3 | <div> 5 | components/Settings.tsx:563 · <div> | «manca» |
| 34 | `bg-foreground/20 p-4` | 5 | 10 | 4 | <div> 5 | components/PluginPanel.tsx:892 · <div> | «manca» |
| 35 | `border-border/50 px-1.5` | 5 | 10 | 3 | <div> 5 | components/ComputerActivity.tsx:163 · <div> | «manca» |
| 36 | `px-4 py-3` | 5 | 10 | 3 | <div> 5 | components/ServerSetup.tsx:284 · <div> | «manca» |
| 37 | `px-1.5` | 5 | 5 | 5 | <div> 5 | components/Chat.tsx:745 · <div> | «manca» |
| 38 | `text-chart-2` | 5 | 5 | 3 | <Check> 2 · <span> 2 · <p> 1 | components/ComputerActivity.tsx:146 · <Check> | **Text as="span" size="inherit" tone="ok" shrink={false}** (2/5) · **Text size="inherit" tone="ok" shrink={false}** (1/5) |
| 39 | `bg-background font-medium outline-none px-4 py-3 rounded-surface text-foreground text-reading` | 4 | 36 | 1 | <input> 4 | components/GuideModelStep.tsx:322 · <input> | «manca» |
| 40 | `font-semibold min-h-[44px] px-1.5 py-2 rounded-control text-body text-muted-foreground` | 4 | 32 | 1 | <button> 4 | components/GuideModelStep.tsx:308 · <button> | «manca» |

Le combinazioni sono 410: dalla quarantunesima ogni insieme pesa 16 punti al massimo; le prime 40 sono 622 voci su 1135.

Sull’intero tetto le voci con classi visive **identiche** a un oggetto del catalogo sono 439 su 1135 (26.7% del tetto, 818 punti); quelle a cui manca solo la disposizione («quasi») 5 (0.5%, 15 punti); «manca» 691.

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

Dentro un className o una cn() la guardia conta tutto (da M1+M2 legge l’AST: anche le classi scritte come espressioni): 0 classi visive restano fuori da lì, e devono essere zero. Fuori da className e cn restano fino a 210 classi — costanti, tabelle di varianti, clsx, e qualche selettore CSS che sembra una classe: una stima per eccesso. Non entrano in questa fase: il tetto non le vedrà scendere.

File con qualcosa fuori dal conteggio (classi non contate in className/cn · non viste · in commento): components/ActivityPanel.tsx (0 · 5 · 0), components/ApprovalCard.tsx (0 · 1 · 0), components/BotDialogs.tsx (0 · 4 · 0), components/Chat.tsx (0 · 6 · 0), components/DocumentMarkdown.tsx (0 · 6 · 0), components/GuideView.tsx (0 · 1 · 0), components/LibraryCards.tsx (0 · 4 · 0), components/LibraryPanel.tsx (0 · 20 · 0), components/MemoryEngineNotice.tsx (0 · 6 · 0), components/MemoryPanel.tsx (0 · 10 · 0), components/PageView.tsx (0 · 4 · 0), components/PluginCard.tsx (0 · 7 · 0), components/PluginPanel.tsx (0 · 14 · 0), components/RightPanel.tsx (0 · 11 · 0), components/ServerSetup.tsx (0 · 5 · 0), components/Settings.tsx (0 · 6 · 0), components/Sidebar.tsx (0 · 24 · 0), components/TaskCard.tsx (0 · 5 · 0), components/TeamAutonomySheet.tsx (0 · 4 · 0), components/TeamChat.tsx (0 · 6 · 0), components/guide-model-pills.tsx (0 · 6 · 0), components/plugin/ServerSecretRows.tsx (0 · 5 · 0), components/plugin/app-row.tsx (0 · 1 · 0), components/plugin/developers-content.tsx (0 · 8 · 0), components/plugin/gateway-accounts.tsx (0 · 6 · 0), components/plugin/manual-servers.tsx (0 · 5 · 0), components/plugin/skill-editor.tsx (0 · 6 · 0), components/settings/AddProviderSheet.tsx (0 · 4 · 0), components/settings/ModelsPage.tsx (0 · 4 · 0), components/settings/SettingsRow.tsx (0 · 16 · 0).

## Come si legge

- **voce**: un elemento JSX con classi visive (o con un tag scritto a mano), oppure una `cn(…)` che non sta nel className di nessun elemento. Ha il tag, la riga, le classi visive (l’insieme ordinato: è la combinazione), quelle di disposizione e le altre a parte.
- **statico**: `className="…"`, un template senza espressioni, o `cn(…)` di sole stringhe fisse. **dinamico**: tutto il resto (condizioni, variabili, il className del chiamante).
- **catalogo**: **identico** = l’oggetto rende lo stesso tag e tutte le sue classi ci sono già sull’elemento: sostituirlo lascia lo stesso DOM (le classi visive escono dal className, quelle di disposizione restano). Il tag conta: l’oggetto deve renderlo — col suo tag di default o con una prop che lo sceglie (`Text` dal M1 con `as`: il nome dice `as="span"`). *quasi* = stesse classi visive sullo stesso tag, ma l’oggetto porta in più solo classi di disposizione (le legge in parentesi): la regola «stesse classi» non è rispettata, decide il revisore. «manca» = nessun oggetto produce quelle classi visive col suo tag. Le classi degli oggetti sono quelle vere, valutate dal sorgente di `components/ui/` con `cn` e `cva` reali: mai indovinate.
- **aree**: i lotti di M3. «chat e card» è ciò che non è elencato altrove (compresi pannello destro, guida, computer, memoria); l’elenco dei file di ogni area sta sopra e in `AREE` dentro `scripts/migrazione/mappa.mjs`.

**Il catalogo letto**: 53 oggetti, 719 prodotti (oggetto × varianti): ModelPicker (1), ModelSelect (1), BotDot (1), Button (46), Card (2), ChatSurface (3), ChatCard (1), CardBlock (2), ChoiceRow (3), ColumnHead (1), Cell (1), CellStack (1), DialogDescription (1), DialogFooter (1), DialogHeader (1), DialogOverlay (1), DialogTitle (1), Disclosure (1), DisclosureSummary (1), DropdownMenuCheckboxItem (1), DropdownMenuItem (1), DropdownMenuLabel (1), DropdownMenuRadioItem (1), DropdownMenuSeparator (1), DropdownMenuShortcut (1), DropdownMenuSubContent (1), DropdownMenuSubTrigger (1), EmptyState (1), Field (1), FilterChipsScelta (1), FilterChipsInterruttore (1), FlatList (1), Grid (16), Icon (2), Input (2), ListGroup (1), Notice (36), PageHeader (1), PageColumn (1), PageToolbar (1), ProposalCard (1), Row (40), SearchField (1), Section (1), Segmented (2), Select (1), Stack (12), Switch (2), Tag (4), TechDetails (1), Text (504), Textarea (6), UnderlineTabs (1).

**Non letti** (4): AppLogo — restituisce 2 elementi, non uno; Code — restituisce 3 elementi, non uno; DataTable — restituisce 2 elementi, non uno; FlatRow — restituisce 2 elementi, non uno.

Senza className sull’elemento che rendono (18): Avatar, DetailPage, Dialog, DialogClose, DialogContent, DialogPortal, DialogTrigger, DocumentPage, DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuRadioGroup, DropdownMenuSub, DropdownMenuTrigger, FilterChipsMenu, ListPage, ListRow, PageShell.

