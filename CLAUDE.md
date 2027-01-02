# NTP Tasting — project guide for Claude Code (and humans)

American Wine Society National Tasting Project (NTP) chapter tasting system, 2027 rebuild.
Owner/maintainer: Michael (mblake). Accounts and decisions below were set in Nov 2026.

## What it does
- **Organizers** (registered in the Organizers sheet) sign in with email + 6-digit emailed code (no Google login), on phone or desktop. **Only the admin (ntp-it) needs a Google account**; organizers and tasters never do — any email address works, the script reads/writes the sheet and slides as ntp-it, and presentation copies are shared "anyone with the link can view". This depends on the americanwinesociety.net Workspace allowing sharing outside the organization (admin.google.com → Drive and Docs → Sharing settings); if that is turned off, organizers get "You need access" on their presentation. They create a tasting, pick and order wines, open/close scoring, reveal results, download the offline kit, enter paper scores, and see stats.
- **Tasters**: anyone with the chapter's event link + event PIN. No Google sign-in, no permission prompts. Score on phone; see own + chapter + national results after the organizer reveals.
- **Offline chapters** (no internet at the event): organizer downloads a kit (presentation PDF of only their wines, in order + printable score sheet), collects paper scores, enters them later in the organizer grid.
- All data lives in ONE master spreadsheet in tidy tables. Apps Script computes chapter stats on request and national stats on a 10-minute trigger. No per-chapter spreadsheet copies (that was the old 2026 system).

## Architecture
- `docs/` — front end, static HTML/JS, served by GitHub Pages (main branch, /docs). Talks to Apps Script with `fetch` POST, `Content-Type: text/plain` (avoids CORS preflight). Pages: `organizer.html`, `score.html`, `index.html`, `test.html` (API connectivity test).
- `docs/js/config.js` — `window.API_URL` = the web app's **/exec** URL.
- `src/` — Apps Script backend (single source of truth; edit only here, never in the browser editor).
  - `Router.gs` doPost dispatcher; `ACTIONS` table maps action → function + auth level (public / taster / organizer)
  - `Auth.gs` organizer code sign-in + sessions; taster access (event token + PIN, or member token)
  - `Events.gs`, `Scores.gs`, `Stats.gs`, `Kit.gs` (slide map, offline PDFs), `Db.gs` (sheet-as-table helpers, lock)
  - `Config.gs` constants + `SHEETS` (tab names and header columns — the schema)
  - `Season.gs` startNewSeason (yearly fresh master sheet); `Shopify.gs` wine orders from Shopify Flow; `MemberPress.gs` organizer signups from the WordPress site; `Survey.gs` the registration form's survey answers (SurveyAnswers tab, one row per answer; SurveyTally tab = QUERY formulas counting multiple-choice answers and listing written ones, test addresses left out; both tabs made on first use or by setupMasterSheets; emptied by startNewSeason, test rows removed by Clear test data)
  - `Setup.gs` setupMasterSheets, installTriggers; `CheckSetup.gs` checkSetup() health report; `Backup.gs` nightly master-sheet backup; `Tests.gs` (DEV only)
  - `Clear.gs` adminClearData — **Clear test data…** (red button in the NTP admin box, Dec 30 2026): wipes test clutter from that server's master sheet. Preview counts → warning "THIS WILL REMOVE ALL INFORMATION on DEV|PROD … Do you want to proceed?" → type CLEAR. Backs up the master first (`backupMasterSheet`; nothing cleared if that fails). Removes all tastings (Events, EventWines, Tasters, Scores, their presentation copies), QuizAnswers, tastings' own quiz questions, NationalStats, Orders, Members, **the whole Chapters tab**, every session but the caller's, and test organizers (`awsntptesting…@gmail.com`, `ntptest+…@example.com`). Keeps Wines, national quiz questions and every other organizer **with chapterId emptied** — the admin re-assigns chapters in Manage organizers. Organizers with no chapter see "No chapter yet" and `createEvent` refuses them. Re-add awsntptesting before running tools/e2e.mjs: on DEV (http://127.0.0.1:5500/organizer.html or `?server=dev` — the live site is PROD since `LIVE_SITE_USES_PROD = true`), Manage organizers → Add an organizer manually, chapter **New private test chapter** (not an old CH-… ID: Chapters was emptied, and `createEvent` refuses a chapter that isn't in the tab), Don't send a welcome email. Done Dec 31 2026 (chapter "Test – awsntp"); e2e then passed 92/92.
- clasp 3 (3.4.x). Project files in the top folder: `.clasp-dev.json` and `.clasp-prod.json` (both `rootDir: src`), picked with `-P`: `clasp -P .clasp-dev.json push`. PROD also needs `-I .claspignore-prod` (excludes Tests.gs). There is no plain `.clasp.json`, so a bare `clasp push` refuses — on purpose. The VS Code tasks and `npm run push:dev|push:prod` carry the right flags.
- Web app deployment: **Execute as: Me**, **Who has access: Anyone**.

## Accounts — important
- Everything is owned by **ntp-it@americanwinesociety.net** (Google Workspace, managed). This replaced the old awsntp@gmail.com account.
- clasp must be logged in as ntp-it: check with `clasp show-authorized-user` (or Run Task → **clasp: who am I signed in as**). Browser work on Apps Script / the sheet must be in the **ntp-it Chrome profile**.
- Master sheet "NTP tasting Master" is owned by ntp-it.

## Script Properties (Project Settings → Script Properties), per project
- `MASTER_SPREADSHEET_ID` — ID only (between /d/ and /edit), not the URL
- `MASTER_DECK_ID` — master Google Slides deck the kit and presentations copy from (for 2027 the tagged 2026 deck as a stand-in; DEV and PROD share it)
- `ADMIN_EMAIL` — ntp-it@americanwinesociety.net; several admins: comma-separated
- `ENVIRONMENT` — DEV or PROD
- `ORGANIZER_PAGE_URL` — full URL of organizer.html; the sign-in link in organizer emails (optional, checkSetup warns). On DEV, `CONFIG.ORGANIZER_PAGE_URL` adds `?server=dev` (Dec 31 2026): the live page talks to PROD, so DEV's emails (welcome, "Website approval received (DEV)" → #admin) opened PROD
- `HELP_CONTACT` — where people get help: an email address (sign-in page shows "Need help? Email …") or an https web address ("Need help? Visit the NTP help desk"). Also named in the "Not approved" email. Comes to the page with `ping`; no link if unset (checkSetup warns). Now help@ntp-it.on.spiceworks.com (the Spiceworks help desk's email address, set on DEV and PROD Dec 28 2026); its web address https://ntp-it.on.spiceworks.com also works — just change the property. Also on walkthrough slides "Organizers sign in with a code" (screenshot) and "Questions?" (Help: line) — update them if it changes; also in the WordPress Reply-To snippet and MemberPress's pending-review welcome email (MemberPress section)
- `SHOPIFY_SECRET` — shared secret in the Shopify Flow request body (`makeShopifySecret`); without it orders are refused
- `MEMBERPRESS_SECRET` — shared secret in the WordPress snippet's request body (`makeMemberPressSecret`); without it MemberPress signups are refused. Exact name, no spaces (an old `MP_SECRET` is unused — delete it)
- `MEMBERPRESS_AUTO_APPROVE` — `TRUE` (set on DEV) = organizers approved on WordPress whose chapter is recognised start active (welcomed by `processApprovals` within 10 min); unset = every one is a pending request in Manage organizers
- `HOLD_WELCOME_EMAILS` — `TRUE` = nobody is sent the "[NTP-IT] You are now an NTP tasting organizer" email (Jan 1 2027; set on PROD until the season opens, never on DEV). Approvals and new chapters work as usual; rows keep `approvedAt` empty, so `processApprovals` welcomes every website signup waiting within 10 min of the property being deleted (manually added ones: Send welcome email on their card). The "Website approval received" email, Manage organizers (amber line) and checkSetup say it's on (`welcomeHeld_` in Organizers.gs)
- `ORGANIZER_SIGNUP_URL` — the WordPress Organizer Registration page; the sign-in page shows "New organizer? Register on the NTP website" (comes with `ping`; no link if unset, checkSetup warns) and "Not approved" emails name it
- `NTP_FOLDER_ID` — Drive folder where the app puts what it creates: backup and presentation folders (on first use), new season and PROD master sheets, temporary kit copies (`ntpFolder_`, `newNtpFolder_`, `copySpreadsheetToNtpFolder_` in Db.gs). Meant for NTP/NTP-2027 in the NTP shared drive (Dec 2026, so files outlive one admin's account). Unset or unreadable → root of My Drive (checkSetup warns). Existing files keep their IDs when moved, so moving them by hand needs no property change
- `ARCHIVE_<year>` — old master sheet IDs, written by `startNewSeason`
- `BACKUP_FOLDER_ID` — Drive folder of master-sheet backups (made on first use); `BACKUP_KEEP_DAYS` — days to keep them (default 30); `LAST_BACKUP_AT` — written by each backup, read by checkSetup

## Admin
- Admins: the email(s) in Script Property **`ADMIN_EMAIL`** (now ntp-it@americanwinesociety.net; case doesn't matter). **Several admins** (Dec 28 2026, to share the work): a comma list (`,` `;` or spaces), `CONFIG.ADMIN_EMAILS` in Config.gs; all are full admins and all get the admin notice emails (MemberPress "Website approval received (DEV|PROD): …"). checkSetup lists them and warns when one has no active Organizers row. `isAdminEmail_` in Auth.gs; `me`/`verifyCode` return `isAdmin`, and admin actions call `requireAdmin_`.
- The admin signs in like any organizer (email + code), so they also need an **active Organizers row** with a valid chapterId (only used for signing in).
- Signed in, the admin is labelled **NTP Admin — <name>** in the header (never a chapter name; "organizer" means a chapter organizer). Admin buttons sit in an **NTP admin** box at the top of the tastings screen.
- **The admin only manages; they never create or run tastings** (decided Dec 2026 — no TEST-chapter exception). Their list shows every chapter's tastings (chapter name, "(test)"); opening one is read only (wines, Results, quiz tallies, Delete) — `getEventAdmin.canRun` false → body class `read-only` hides `.run-only` parts; `me.canCreate` false hides the create box. To try a tasting out, sign in as a test-chapter organizer (not the admin). Server: `createEvent` refuses the admin; `requireRunEvent_` / `canRunEvent_` (Auth.gs) on setWines, setStatus, setCurrentWine, setRevealed, newJoinLink, enterScores, getKit, openPresentation, saveEventQuiz, setQuizLive.
- Admin-only on the organizer page: **Manage organizers** (approve/reject requests, add, change chapter, deactivate, remove; `#admin`), **Manage wines** (incl. spreadsheet import, Shopify SKUs, full-case SKUs), **Wine orders** (Shopify). The admin can also open (read only) and delete any chapter's tastings (`requireOwnEvent_`).
- Admin(s) get the app's "Website approval received (DEV|PROD): …" email for every website approval (MemberPress section); the WordPress side sends its own (New User Approve's admin notice at signup, reworded as "[NTP website] New organizer request: check AWS membership, then approve").
- Adding an admin: active Organizers row (Manage organizers → Add an organizer manually) + their address appended to `ADMIN_EMAIL`; they sign out and in. Admin manual section 10 "Add an admin, or hand over the role".
- Handing over: add the new person to `ADMIN_EMAIL` (remove the old one when they step down), make sure they have an active Organizers row, and have them sign out and in again. Set `ADMIN_EMAIL` separately in the PROD project.

## Organizer registration
- New organizers register **only on the NTP website** (WordPress) (Organizer Registration, MemberPress) — see the MemberPress section. The app's own request form and the public `requestAccess`/`listChapters` actions were removed (Dec 2026) so nobody gets the app without the WordPress organizer pages. The sign-in page links to ORGANIZER_SIGNUP_URL.
- A pending row (chapter not matched, or auto-approve off): admin (signed in as ADMIN_EMAIL; must also have an active Organizers row) approves in **Manage organizers** on the organizer page (`organizer.html#admin`) → organizer emailed at once. If that link is opened while signed in as a different organizer, the page shows "This is an admin link" with a **Sign out and sign in as admin** button (keeps `#admin`, so signing in as the admin lands on Manage organizers). Or tick `active` in the sheet → `processApprovals` trigger emails them within 10 min.
- Organizer cards (Manage organizers): **Save chapter** is disabled until the dropdown differs from the current chapter (`data-was`); moving someone is all it does. An active organizer never welcomed (`approvedAt` empty, e.g. typed into the sheet by hand — `processApprovals` only welcomes rows with `requestedAt`) gets a **Send welcome email** button (`adminListOrganizers` returns `welcomed`; it calls `adminSaveOrganizer` with their current chapter, which sets `approvedAt` and sends the welcome). Added Dec 24 2026 after Save chapter silently welcomed two such rows.
- Admin screen also: **Add an organizer manually** (folded box — for test accounts like awsntptesting, a new admin, or when the website signup is down; tick **Don't send a welcome email** → `noWelcome`: active, `approvedAt` empty, note "Added by admin, no welcome email", card offers Send welcome email later; Dec 30 2026), change chapter, deactivate/reactivate (signs them out), remove, reject request (emails "Not approved. Please register at <ORGANIZER_SIGNUP_URL> or contact admin at <HELP_CONTACT>").
- All app emails go through `sendMail_` and carry the `[NTP-IT]` subject prefix (CONFIG.EMAIL_SUBJECT_PREFIX).
- Row state: active TRUE = can sign in; not active + no `approvedAt` = pending; not active + `approvedAt` = deactivated.
- Tastings are scoped by chapter: organizers see only their own chapter's tastings (organizers of the same chapter share them).
- **One email = one chapter.** Someone who also runs another chapter's tasting registers that chapter with a second address, e.g. a Gmail alias `jane+hudson@gmail.com` (same inbox), and checks out on Shopify with it so orders match that chapter (email match beats the order note). One browser holds one sign-in per server. Multi-chapter organizers (a chapter switcher) were built and dropped in Dec 2026 as not worth the complexity. Explained in the organizer manual (section 1) and walkthrough slide "Organizing a second chapter".
- Chapter names in the Chapters tab are **name + state** ("Hudson MA"), the format organizers are told to type on the website. A signup naming a chapter that doesn't exist yet **creates it** (see MemberPress) — no chapter list needs entering in advance.
- Private test chapters: a red **TEST CHAPTER — practice only** banner ("not official NTP score recording: scores here never count in the national results…") sits at the top of every organizer screen for a test chapter's organizer, and on a test tasting the admin opens (`#testBanner`, body class `test-chapter`, `setTestBanner` in organizer.html; added Dec 25 2026). Tasters' phones show a smaller red "Practice tasting — these scores don't count in the national results" line (`joinEvent` returns `isTest`; `#testLine` in score.html). Organizer manual section 1 has a "Want to practise first?" box (practice tasting, then test chapter). chapterIds starting `TEST` are never matched from a signup. "New private test chapter" in any admin dropdown creates `TEST-XXXXXX` ("Test – <name>") for that one person on approval. Changing someone's chapter signs them out so it takes effect at once — that is how someone who practised in a test chapter moves to their real chapter (admin, Manage organizers → their card → real chapter or "Add a new chapter…" → Save chapter; admin manual section 4).
- **Practice tastings** (Dec 28 2026): any organizer can tick **Practice tasting** under the date when creating a tasting (`createEvent` `practice: true` → `Events.isPractice`, last column; fixed at creation — never turned into a real one, so practice scores can't leak into the national results; for the real evening they create a new tasting). `isPracticeEvent_(ev)` (Events.gs) = test chapter OR isPractice, and is what national stats, the quiz's national %, deleteEvent, the phones' practice line and the banner use. `getEventAdmin.isTest` means "practice tasting (either kind)", `testChapter` = the chapter is TEST…; `listEvents` returns `isPractice` (red "Practice" tag in the list). Banner on a practice tasting in a real chapter: "PRACTICE TASTING — practice only … create one without ticking Practice" (`setTestBanner(on, forAdmin, practiceOnly)`). `createEvent` runs `ensureColumns_('Events')` (Db.gs) before writing the flag: `readTable_` goes by the sheet's header row, so a flag under a missing header would read back empty and the tasting would count nationally. The tick box is hidden in a test chapter (all practice there). Organizer manual sections 1, 3, 11; admin manual sections 2 and 4.
- Code: `src/Organizers.gs`.

## Projects / IDs
- DEV script ID: in `.clasp-dev.json` (committed; not secret — nobody can push without signing in as ntp-it)
- DEV deployment ID: AKfycbyq_cbS695hSuWyvc0aeKQurlHelf87DObsax0WQuzsZ6gCGga51wKY-ZdY2dCH1Xk (public anyway: it is in the /exec URL in docs/js/config.js)
- PROD script ID: in `.clasp-prod.json` (committed). Project "NTP Tasting PROD", created Dec 2026.
- PROD deployment ID: AKfycbxTDxg97unxF0gI3XsR9cDd5ln-L8MeiqdCOq5KGfkph6AIvGZ9_eu5H63utLbvAYMZlQ (in .vscode/tasks.json and, commented out, docs/js/config.js)
- PROD has its OWN master sheet "NTP tasting Master (PROD)" (made once by `createProdMasterFromDev` in Season.gs from DEV's: Chapters, Organizers, Members, Wines copied; the rest empty). DEV keeps its sheet for testing. The two sheets are separate from then on — organizer approvals, chapters and wine edits made on DEV do not reach PROD.
- PROD shares the master slide deck with DEV (same MASTER_DECK_ID; the kit only copies it).
- Deploy PROD: Run Task → **Push + update PROD web app** (asks y/N). `-I .claspignore-prod` leaves Tests.gs out.

## Going live (start of the 2027 season)
1. In docs/js/config.js set `LIVE_SITE_USES_PROD = true`. Commit + push → the GitHub site talks to PROD. Pages opened from this Mac (Live Server, 127.0.0.1, LAN IPs, file://) always use DEV, so config.js is never edited for testing.
2. Shopify Flow: its HTTP request URL → the PROD /exec URL, with PROD's SHOPIFY_SECRET. The WordPress snippet already sends real organizers to PROD (test addresses to DEV) — check it carries PROD's current MEMBERPRESS_SECRET. Also set PROD's `MEMBERPRESS_AUTO_APPROVE` = TRUE and `ORGANIZER_SIGNUP_URL`. Chapters fill themselves as organizers register ("Name ST"); rename any existing ones to that format.
3. Re-check PROD's Wines, Chapters and Organizers (made from DEV on the day PROD was set up), run checkSetup in PROD.
4. tools/e2e.mjs uses the FIRST /exec URL in config.js — keep `DEV_API` first so the test always hits DEV, never PROD's real data.

## Testing timeline before launch (set Jan 1 2027)
- **Tester instructions**: Claude Doc "NTP scoring app: tester instructions" (owned by ntp-it, private until shared): https://claude.ai/artifact/JBefPDMeKMB7HXXWVi4c2i — Part 1 registering, Part 2 the app, what to send back, help table. Comments go to the help desk (HELP_CONTACT).
- **Now → Jan 10 2027: Part 1, registration on PROD.** Testers register on the real website (https://ntp.americanwinesociety.org/register/organizer/) with a **+testing alias of their own email** (e.g. kristin+testing@gmail.com; Yahoo: kristin-testing@; a spare address if their provider takes neither) → PROD (only awsntptesting… goes to DEV). The alias keeps their plain address free for a real registration later: a used address is refused by WordPress and gets `exists` from the app, whose chapter it then never changes. Real organizers type their real chapter (it stays, and their real registration joins it); others "Zztest ST" (remove those chapters afterwards). Clean-up = remove every `+testing` organizer in Manage organizers and delete those WordPress users (usernames show without the `+`). Admin checks AWS membership and approves in New User Approve. `HOLD_WELCOME_EMAILS` = TRUE on PROD first, so they get the two website emails but no [NTP-IT] welcome. Comments due Jan 10.
- **Jan 9–17 2027: website signups auto-approved** (WPCode snippet "NTP auto-approve organizers Jan 9–17", MemberPress section); review the new organizers on Jan 18.
- **Jan 15 2027: registration opens** to all organizers. Keep `HOLD_WELCOME_EMAILS` on: organizers register and are approved but get no sign-in email yet (organizer manual section 1 and walkthrough slide 4 say it comes "when the app opens for the season").
- **From ~Jan 22 2027: Part 2, the app on DEV.** Admin adds each tester on DEV (`organizer.html?server=dev` → Manage organizers → Add an organizer manually, the same +testing address, Add and email them) → DEV's welcome with the `?server=dev` link. They test tastings there only.
- **After app testing:** fix what it finds (DEV, then PROD), Clear test data on DEV, remove the `+testing` organizers (and WordPress users) and Zztest chapters on PROD, then delete `HOLD_WELCOME_EMAILS` on PROD → everyone approved from the website meanwhile gets the welcome within 10 min (hand-added ones: Send welcome email).

## Which server am I on?
- Sign-in page bottom line: `DEV`/`PROD` tag + `Server: <ENVIRONMENT> · rev <git commit> · <push time>` (from `ping`). `+` after the rev = pushed with uncommitted src changes. Red text = page expected the other server (config.js vs Script Property ENVIRONMENT).
- Orange DEV tag in the header on every organizer screen while on DEV; nothing on PROD.
- Admin testing of the other server: add `?server=prod` (or `?server=dev`) to the page address. This tab only (sessionStorage); `?server=auto` or closing the tab undoes it. Header shows a red "PROD (this tab)" tag; taster links made in that tab carry `&server=prod`. Sign-ins are kept separately per server (`ntpOrganizer:DEV` / `ntpOrganizer:PROD` in localStorage).
- Both Push + update tasks run `tools/stamp-version.sh` first, which writes `src/Version.gs` (`BUILD_INFO`, git-ignored, pushed by clasp).
- Fixes after launch: src/ → Push + update DEV, test on this Mac, then Push + update PROD (y). docs/ → test on this Mac, commit + push (goes straight to PROD users). If both change, update the PROD web app before pushing the pages.

## Everyday workflow
- Test locally: VS Code Live Server ("Go Live") → http://127.0.0.1:5500/organizer.html
  (taster links built there start with 127.0.0.1 — only work on this Mac; for phones use the Mac's LAN IP or GitHub Pages)
- After changing `src/`: Run Task → **Push + update DEV web app** (⇧⌘B). This pushes with --force and updates the existing deployment to a new version; /exec URL stays the same. Then hard-reload the page (⌘⇧R).
- A push alone does NOT change what the web app runs — the deployment is a frozen version; the task's `deploy -i <deploymentId>` moves it to the new code.
- After changing `docs/`: commit and `git push`; GitHub Pages updates the live site in about a minute. Locally just reload.
- Live site: https://ntp-it-tech.github.io/ntp-tasting/ (repo github.com/ntp-it-tech/ntp-tasting, public, Pages from main /docs). Set Script Property ORGANIZER_PAGE_URL to …/ntp-tasting/organizer.html.
- Health check: run `checkSetup` in the Apps Script editor and read the log.
- End-to-end test of the tasting flow against the deployed web app (92 checks: setup, join/PIN, phone scoring, one-at-a-time, wine-by-wine reveal, paper grid, judges, faults, stats maths, close/reveal, delete): `node tools/e2e.mjs request <email>`, then `verify <email> <code>`, then `run`, then `signout`. Run it as an organizer of a test chapter, never as the admin (the admin can't create tastings); it deletes its own tasting. It also builds the offline kit (score sheet and presentation PDFs), checks the tasting's Google Slides presentation opens without a Google sign-in (the shared drive's sharing settings), and fetches the organizer manual.

## Backups of the master sheet
- `backupMasterSheet` (`src/Backup.gs`) copies the whole master sheet (every tab) into the Drive folder "NTP master backups (DEV|PROD)" (inside NTP_FOLDER_ID; keep the shared drive's members to admins), named `NTP tasting Master backup <ENV> yyyy-MM-dd HHmm`. Copies older than BACKUP_KEEP_DAYS (default 30) go to the Drive trash; the newest is always kept.
- Runs nightly at about 2 am (America/New_York) from the trigger `installTriggers` adds; set up on DEV and PROD Dec 2026. checkSetup warns if the trigger is missing or the last backup is over 2 days old. Also run it by hand before anything risky (startNewSeason, big edits in the sheet).
- Restore: open the backup and copy the lost rows back into the master; for a ruined master, put the backup's ID into MASTER_SPREADSHEET_ID (rename it and move it out of the backup folder, or it is trashed after BACKUP_KEEP_DAYS).
- Backups hold the Sessions tab (sign-in tokens) too — keep the folder unshared.

## New season (once a year)
- One master sheet per season. After the last tasting of the season, run **`startNewSeason`** in the Apps Script editor (`src/Season.gs`). It refuses while any tasting is open (`startNewSeasonForce` overrides).
- It copies the master to "NTP tasting Master <next year>", keeps Chapters, Organizers and Members, empties everything else (incl. Wines, the quiz and Sessions), saves the old ID as Script Property `ARCHIVE_<year>` and switches `MASTER_SPREADSHEET_ID` to the copy. The old sheet is the untouched archive. Undo = put the old ID back.
- The copy lands in the NTP_FOLDER_ID folder (root of My Drive if unset); for a new year's folder change NTP_FOLDER_ID first. The log lists next steps.
- Then enter the new wines: organizer page → **Manage wines** (admin only, `adminSaveWines`) — rows NTPA–NTPL, name/producer/region/vintage/price; empty name removes a wine unless a tasting uses it; slideObjectId is left for `buildSlideMap`. Or type into the Wines tab directly.
- **Import from a spreadsheet** (on Manage wines): paste cells from Google Sheets/Excel or choose a CSV; headers are matched by name (NTP/ID, Wine/Name/Wine as labelled, Producer/Winery, Vintage/Year, Price, Region; or Variety + Appellation + Village or subzone + Community, combined into Region), else by column order. The committee's "final twelve" sheet pastes as-is: title rows above the header and notes below are skipped; Style, Panel #, Notes are ignored. **Replace the whole list** (ticked by default) empties the table first; **Clear the table** does the same by hand. It only fills the table — review, then Save wines (empty rows are removed, except wines a tasting uses, which are kept and named). Parsing is in the browser (`parseDelimited`, `winesFromRows` in organizer.html).

## Shopify wine orders
- The retailer's Shopify **Flow** ("Order created" → Send HTTP request) POSTs each order to /exec as action `shopifyOrder`, checked by Script Property `SHOPIFY_SECRET` (create with `makeShopifySecret`). Setup steps for a non-developer: **SHOPIFY_FLOW.md**.
- Orders tab: matched to a chapter by organizer email, else by chapter name in the order note (buyers are asked to write it; `chapterFromNote_`); unmatched ones are assigned by the admin under **Wine orders** (organizer page). Wines are recognised by SKU = NTPx or `Wines.shopifySku` (Manage wines column, comma list — the same wine can be several products), or NTPx in the title. Full-case products (East/West) = one of every wine: SKUs in Script Property `SHOPIFY_CASE_SKUS` (edited on Manage wines) or "Full case" / "full tasting box" in the title (the retailer, Shiraz at home, called its 2026 box "NTP 2026 Central Italy full tasting box - east coast - discounted shipping included").
- A new tasting with nothing saved yet pre-ticks the chapter's ordered wines (`getEventAdmin.orderedWines`).
- Code: `src/Shopify.gs`. Test on DEV with `testShopifyOrder`.

## MemberPress organizer signups (WordPress)
- **Flowchart for admins** (whole flow, every branch, settings that change the outcome, what doesn't sync, troubleshooting): https://claude.ai/artifact/K3iucoqFYnjbA6CgC8wMy5 — a claude.ai page owned by ntp-it, private until shared from its page; share it with a new admin at handover. Update it if this flow changes. Its "What does not carry over" box also points to the nightly backup for restoring an organizer or chapter row removed by mistake. Its "Organizer's email" row says any address works and organizers never need a Google account. Above the troubleshooting table it says everything the app keeps is in the NTP shared drive, folder NTP-2027 (members only, add the new admin at handover; NTP_FOLDER_ID), Dec 26 2026. Edit it in place on the artifact (the local generator script is gone).
- One approval: the admin approves a new organizer once, in WordPress (**New User Approve** plugin). That gives them the organizer-only WordPress pages and, via a snippet, the app.
- Signup form: WordPress Organizer Registration page (MemberPress Basic; the site's MemberPress is used only for organizer signups). Custom field **Chapter (name and state, e.g. Hudson MA)**, Text, required, slug **`mepr_chapter_name_and_state_e_g_hudson_ma`** (MemberPress → Settings → Fields; the slug is fixed when a field is created). The membership's Advanced tab picks which custom fields the form shows: Chapter Chair email + Chapter.
- **WPCode PHP snippet** "Send MemberPress registration to AWS NTP Scoring App" (lives only in WordPress — this is its text, secrets as XXX). It routes by email, so it never needs switching: test signups `awsntptesting…@gmail.com` → DEV, everyone else → PROD.
  ```php
  add_action('new_user_approve_user_approved', function ($user) {
    $chapter = get_user_meta($user->ID, 'mepr_chapter_name_and_state_e_g_hudson_ma', true);
    if (!$chapter) return;   // not an organizer signup
    // Test signups (awsntptesting…@gmail.com) go to DEV; everyone else to PROD.
    $isTest = (bool) preg_match('/^awsntptesting(\+[^@]*)?@gmail\.com$/i', $user->user_email);
    $url = $isTest
      ? 'https://script.google.com/macros/s/<DEV deployment ID>/exec'
      : 'https://script.google.com/macros/s/<PROD deployment ID>/exec';
    $secret = $isTest ? 'XXX' /* DEV MEMBERPRESS_SECRET */ : 'XXX' /* PROD MEMBERPRESS_SECRET */;
    // The form's other questions → the app's SurveyAnswers / SurveyTally tabs (Survey.gs). Labels, not slugs.
    $answers = [];
    if (class_exists('MeprOptions')) {
      foreach ((array) MeprOptions::fetch()->custom_fields as $f) {
        if ($f->field_key === 'mepr_chapter_name_and_state_e_g_hudson_ma') continue;   // sent as 'chapter'
        $v = get_user_meta($user->ID, $f->field_key, true);
        if ($v === '' || $v === null || $v === array()) continue;
        $labels = ['on' => 'Yes'];
        foreach ((array) (isset($f->options) ? $f->options : []) as $o) $labels[$o->option_value] = $o->option_name;
        $vals = [];
        foreach ((array) $v as $k => $x) $vals[] = ($x === 'on' && is_string($k)) ? $k : $x;   // checkboxes: ['march' => 'on']
        $vals = array_map(function ($x) use ($labels) { return isset($labels[$x]) ? $labels[$x] : $x; }, $vals);
        $answers[] = ['question' => $f->field_name, 'answer' => is_array($v) ? $vals : $vals[0], 'type' => $f->field_type];
      }
    }
    $res = wp_remote_post($url, [
      'headers' => ['Content-Type' => 'text/plain'],
      'body'    => wp_json_encode(['action' => 'memberpressSignup', 'secret' => $secret,
        'email' => $user->user_email, 'first' => $user->first_name, 'last' => $user->last_name, 'chapter' => $chapter,
        'answers' => $answers]),
      'timeout'     => 15,
      'redirection' => 0,   // Apps Script answers with a redirect; fetch it below with GET
    ]);
    if (!is_wp_error($res) && in_array(wp_remote_retrieve_response_code($res), [301, 302, 303], true)) {
      $res = wp_remote_get(wp_remote_retrieve_header($res, 'location'), ['timeout' => 15]);
    }
    $server = $isTest ? 'DEV' : 'PROD';
    $reply  = is_wp_error($res) ? 'ERROR: ' . $res->get_error_message() : wp_remote_retrieve_body($res);
    error_log('NTP organizer approve → ' . $server . ': ' . $reply);
    // Tell the NTP admin mailbox the approval was sent (the app sends its own "received" email).
    wp_mail('ntp-it@americanwinesociety.net',
      '[NTP website] Approval of ' . $user->user_email . ' sent to the ' . $server . ' scoring app',
      "The NTP website approved an organizer and sent them to the $server scoring app.\n\n" .
      "Name: {$user->first_name} {$user->last_name}\nEmail: {$user->user_email}\nChapter typed: $chapter\n\n" .
      "Scoring app's reply: $reply\n\n" .
      "The scoring app emails separately when it has added them (subject starts \"[NTP-IT] Website approval received\"). " .
      "No such email? Check the reply above and the WordPress debug log.");
  });
  ```
  Apps Script answers a POST with a 302 to script.googleusercontent.com; WordPress re-POSTed there and got Google's "Error 400 (Bad Request)" HTML as the reply (the signup itself had already been saved). Hence `'redirection' => 0` + a GET of the Location (Dec 31 2026); the reply is then the app's JSON, e.g. `{"ok":true,"data":{"result":"approved",…,"server":"PROD"}}`.
  Two emails per approval (Dec 30 2026), both to ntp-it: the snippet's `wp_mail` "[NTP website] Approval of <email> sent to the DEV|PROD scoring app" (with the app's reply; needs the site's mail sending to work), and the app's acknowledgment "[NTP-IT] Website approval received (DEV|PROD): …". Only one arriving = the request was lost or refused between them.
  Never `'blocking' => false`: WordPress then drops the request before it reaches Google (that was the first bug). The hook is the approval, not MemberPress's signup — sending at signup too would create a pending row and the approval would then get `exists`. A new test address must be added to the `preg_match`, or it goes to PROD. If a secret is changed in Script Properties, change it in the snippet too.
- Server: public action `memberpressSignup`, checked by Script Property `MEMBERPRESS_SECRET` (create/show with `makeMemberPressSecret`; DEV and PROD get different values, and the snippet must carry the value for the server it points at). Wrong/missing secret → "Not allowed". Chapter (`chapterForSignup_`, inside the lock):
  - exact chapterId → that chapter.
  - **"Name ST"** (ends in a US state/territory or Canadian province code; `chapterNameFromSignup_` tidies it: "hudson, ma" / "AWS Hudson Chapter MA" → "Hudson MA") → the chapter with that name (case, spaces, punctuation ignored), or a **new chapter** `CH-XXXXXX` created on the spot. ADMIN_EMAIL's acknowledgment says "NEW chapter" so misspellings can be fixed (rename in the Chapters tab, or move the organizer in Manage organizers). Same name but chapter inactive → no chapter (pending).
  - other text → loose match (`chapterFromNote_`: a Chapters-tab name inside the text), else none. Test chapters (TEST…) never match.
  - Chapter found/created **and** `MEMBERPRESS_AUTO_APPROVE` = TRUE → `active` TRUE, `approvedAt` empty → `processApprovals` sends the welcome within 10 min.
  - Otherwise (no chapter, or auto-approve off) → pending request (`active` FALSE, `note` = "MemberPress signup — chapter: …"); pick the chapter and approve in **Manage organizers**.
  - Every signup received (approved, pending or `exists`) sends ADMIN_EMAIL one acknowledgment, "Website approval received (DEV|PROD): <name> added to <chapter>" / "…added as a pending request…" / "…already an organizer, nothing changed", with the chapter typed and matched, "NEW chapter" when one was created, and what to do next (`signupAckSubject_` / `signupAckBody_`; Dec 30 2026, replaced the separate "Organizer registered…" and "New chapter … created" emails). A failed email is logged; the row is still saved. The reply also carries `server`.
- **Website mail (WordPress → anyone) goes out through FluentSMTP** (Dec 31 2026): SMTP `smtp.gmail.com:587` TLS, signed in as ntp-it@americanwinesociety.net with a Google **app password** (made at myaccount.google.com/apppasswords after turning on 2-Step Verification for ntp-it; lives only in FluentSMTP — if exposed, delete it there and make a new one), From forced to ntp-it@americanwinesociety.net "National Tasting Project". Before this the site sent through the web server's own mail: WP Mail Logging showed "Successful" but nothing reached ntp-it (Dec 30–31). Every site email (MemberPress, New User Approve, password resets, the snippet's `wp_mail`) now also appears in ntp-it's Sent folder. **WP Mail Logging** (Plugins → WP Mail Logging → Email Log) records each one. DKIM for americanwinesociety.net: admin.google.com → Apps → Google Workspace → Gmail → Authenticate email (TXT `google._domainkey` in the .net DNS) — do before the season so organizers' inboxes trust it (Jan 1 2027: waiting for the americanwinesociety .org/.net Workspace admins' permission). If ntp-it's password is changed or 2-Step Verification turned off, the app password stops and the site's mail fails silently.
- WordPress emails per organizer (Jan 1 2027; tested with awsntptesting+mp4 → DEV, six emails): signup → ntp-it gets "[NTP website] New organizer request: check AWS membership, then approve" (New User Approve's admin notice, goes to Settings → General → Administration Email Address, now ntp-it; rewritten by the snippet below), registrant gets MemberPress "** Welcome to National Tasting Project" (pending review; signed with help@ntp-it.on.spiceworks.com — edited in MemberPress → Settings → Emails → Welcome Email, or the membership's Advanced tab if it has its own). MemberPress "** New Signup" (Signup Notice) is switched off. Approve → registrant gets NUA "Registration Approved", ntp-it gets the approval snippet's and the app's emails, then the registrant gets the app's "[NTP-IT] You are now an NTP tasting organizer" within 10 min. Ultimate Member is not part of this (deactivated Dec 31 2026, to be deleted; its emails never fired for MemberPress signups); page protection is MemberPress Rules.
- **WPCode snippet "New organizer request email"** (PHP, run everywhere; lives only in WordPress) rewrites New User Approve's admin notice (changing it in NUA's settings is a Pro feature) so the admin checks AWS membership before approving. The form's answers are read from `$_POST` because MemberPress saves them to the user only after NUA sends this email:
  ```php
  add_filter('new_user_approve_request_approval_subject', function ($subject) {
    return '[NTP website] New organizer request: check AWS membership, then approve';
  });
  add_filter('new_user_approve_request_approval_message', function ($message, $user_login, $user_email) {
    $u = get_user_by('email', $user_email);
    $first = $u ? $u->first_name : '';
    $last  = $u ? $u->last_name  : '';
    $fields = '';
    if (class_exists('MeprOptions')) {
      foreach ((array) MeprOptions::fetch()->custom_fields as $f) {
        $key = $f->field_key;
        $v = $u ? get_user_meta($u->ID, $key, true) : '';
        if (($v === '' || $v === null || $v === array()) && isset($_POST[$key])) $v = wp_unslash($_POST[$key]);
        if (is_array($v)) $v = implode(', ', array_map(function ($k, $x) { return $x === 'on' ? $k : $x; }, array_keys($v), $v));
        $v = trim(sanitize_text_field((string) $v));
        if ($v !== '') $fields .= '  ' . $f->field_name . ': ' . $v . "\n";
      }
    }
    return "A new NTP organizer is waiting for approval.\n\n" .
      "Name:  $first $last\n" . "Email: $user_email\n" .
      ($fields ? "From the registration form:\n$fields" : '') . "\n" .
      "1. CHECK THEY ARE AN AWS MEMBER\n" .
      "   AWS Membership Directory (AWS admin login needed to see emails):\n" .
      "   https://members.americanwinesociety.org/membership/directory\n" .
      "   Search  First name: $first   Last name: $last   (and their chapter)\n" .
      "   Can't check? Ask an AWS admin before approving.\n\n" .
      "2. APPROVE OR DENY\n" .
      "   " . admin_url('admin.php?page=new-user-approve-admin#/action=users/tab=pending-users') . "\n\n" .
      "Approving gives them the organizer pages and sends them to the scoring app " .
      "(awsntptesting… test addresses go to DEV, everyone else to PROD).";
  }, 10, 3);
  ```
- **WPCode snippet "Reply-To: NTP help desk"** (Jan 1 2027; FluentSMTP has no Reply-To setting): replies to the site's emails go to the Spiceworks help desk; emails addressed to ntp-it (admin notices) keep replying to ntp-it. Change the address here if HELP_CONTACT changes.
  ```php
  add_filter('wp_mail', function ($args) {
    $to = is_array($args['to']) ? implode(',', $args['to']) : (string) $args['to'];
    if (stripos($to, 'ntp-it@americanwinesociety.net') !== false) return $args;
    $headers = $args['headers'];
    if (!is_array($headers)) {
      $headers = $headers ? explode("\n", str_replace("\r\n", "\n", $headers)) : [];
    }
    foreach ($headers as $h) {
      if (stripos(trim($h), 'reply-to:') === 0) return $args;   // one is already set: leave it
    }
    $headers[] = 'Reply-To: NTP Help <help@ntp-it.on.spiceworks.com>';
    $args['headers'] = $headers;
    return $args;
  });
  ```
- **WPCode snippet "NTP auto-approve organizers Jan 9–17"** (Jan 2 2027; PHP, Run Everywhere; lives only in WordPress): from Jan 9 to Jan 17 2027 (site time) every organizer signup is approved automatically **through New User Approve** (`approve_user` on MemberPress's `mepr-signup`, only while `pw_user_status` is pending and a chapter is saved), so Registration Approved, the approval snippet (→ app) and ntp-it's emails run as after a manual approval. `awsntptesting…` addresses are auto-approved from now until Jan 17 so it can be tested (passed on DEV with awsntptesting+mp7, Jan 2 2027). During the window ntp-it's notice becomes "[NTP website] New organizer auto-approved: check AWS membership" (non-members: deny in NUA, delete the WordPress user, remove in Manage organizers). After Jan 17 it does nothing; delete it. Needs PROD's `MEMBERPRESS_AUTO_APPROVE` = TRUE, else auto-approved people land as pending requests in Manage organizers. On Jan 18 review NUA's approved users and PROD's Organizers and Chapters (non-members, spam, misspelt chapters) before `HOLD_WELCOME_EMAILS` is removed. Deactivating NUA instead would stop the approval snippet, so nobody would reach the app. WPCode: switching a snippet Active needs a Save too.
  ```php
  if (!function_exists('ntp_auto_approve_now')) {
    function ntp_auto_approve_now($email) {
      $today = current_time('Y-m-d');
      if ($today >= '2027-01-09' && $today <= '2027-01-17') return true;
      return $today <= '2027-01-17' && (bool) preg_match('/^awsntptesting(\+[^@]*)?@gmail\.com$/i', (string) $email);
    }
  }
  add_action('mepr-signup', function ($txn) {
    $user_id = isset($txn->user_id) ? (int) $txn->user_id : 0;
    $user = $user_id ? get_userdata($user_id) : false;
    if (!$user || !ntp_auto_approve_now($user->user_email)) return;
    if (get_user_meta($user_id, 'pw_user_status', true) !== 'pending') return;
    if (!get_user_meta($user_id, 'mepr_chapter_name_and_state_e_g_hudson_ma', true)) {
      error_log('NTP auto-approve: no chapter saved yet for ' . $user->user_email . ', left pending');
      return;
    }
    if (!function_exists('pw_new_user_approve')) { error_log('NTP auto-approve: New User Approve not active'); return; }
    $nua = pw_new_user_approve();
    if (method_exists($nua, 'approve_user'))           $nua->approve_user($user_id);
    elseif (method_exists($nua, 'update_user_status')) $nua->update_user_status($user_id, 'approve');
    else { error_log('NTP auto-approve: no approve function in New User Approve'); return; }
    error_log('NTP auto-approve: approved ' . $user->user_email);
  }, 20);
  add_filter('new_user_approve_request_approval_subject', function ($subject) {
    $email = isset($_POST['user_email']) ? sanitize_email(wp_unslash($_POST['user_email'])) : '';
    return ntp_auto_approve_now($email) ? '[NTP website] New organizer auto-approved: check AWS membership' : $subject;
  }, 20);
  add_filter('new_user_approve_request_approval_message', function ($message, $user_login, $user_email) {
    if (!ntp_auto_approve_now($user_email)) return $message;
    $message = str_replace('A new NTP organizer is waiting for approval.',
      "A new NTP organizer registered and was APPROVED AUTOMATICALLY (auto-approval runs Jan 9–17).\n" .
      "They already have the organizer pages and are on their way to the scoring app.\n" .
      "Not an AWS member? Deny them in New User Approve (link in step 2), delete the WordPress user,\n" .
      "and remove them in Manage organizers on the scoring app.", $message);
    $message = str_replace("Can't check? Ask an AWS admin before approving.", "Can't check? Ask an AWS admin.", $message);
    $message = str_replace('tab=pending-users', 'tab=approved-users', $message);   // they are already approved
    return str_replace('2. APPROVE OR DENY', '2. NOT A MEMBER? DENY THEM HERE', $message);
  }, 20, 3);
  ```
- Test signups must use `awsntptesting+mpN@gmail.com`: any other address (e.g. awsntp@gmail.com) is sent to PROD and creates a real organizer + chapter there. MemberPress shows the login without the `+` (WordPress strips it from usernames); the email keeps it.
- An email already in Organizers is never changed (reply `exists`) — the admin may have deactivated it on purpose.
- Test addresses `ntptest+…@example.com` send no admin email (quiet test signups); any other address is handled normally. Real end-to-end test: sign up on the website as `awsntptesting+mpN@gmail.com` (new N each time — the WordPress user stays; the snippet sends it to DEV), approve in New User Approve, check DEV's Organizers row.
- **Survey answers** (Jan 1 2027): the snippet also sends `answers` (every other MemberPress custom field: `question` = its label, `answer` = the option's label or the text, a list for checkboxes, `type` = MemberPress field type). `saveSurveyAnswers_` (Survey.gs) writes them to SurveyAnswers for approved, pending and `exists` alike, replacing that email's earlier rows; email-type fields (Chapter Chair, Secondary contact) are skipped; `isTest` = awsntptesting…, `…+testing@`/`…-testing@`, ntptest+…@example.com. A failure is logged and never stops the signup. The reply carries `surveyAnswers` (rows saved). Registrations approved before the snippet sent answers have none.
- Test on DEV: `testMemberPressSignup` in the editor (22 checks incl. 5 survey ones, incl. creating chapter "Zzqtest Town MA" and deleting it; needs `makeMemberPressSecret` run once). It uses `ntptest+mpN@example.com` and deletes only those rows. Execution log line per signup: `memberpressSignup <email>: pending|approved|exists` (+ "new chapter …").
- Code: `src/MemberPress.gs`.

## Manuals (not public)
- **Walkthrough slide deck** "NTP Scoring App — walkthrough" (Google Slides, owned by ntp-it, in the NTP shared drive, screenshots of every step from registering to the theme quiz): https://docs.google.com/presentation/d/1Lra3pz8s5TWfThh1W2SzM7MEBWWjGZRvw-ZCDd2PmNY/edit — 28 slides (order as of Dec 28 2026). Slide 2 "What's ahead" = chapter list (four cards: Getting started 3–8, Setting up a tasting 9–15, At the tasting 16–21, Theme quiz 22–27, each with its topics; the card titles link to each chapter's first slide by page ID (card 1 → "Registering as an organizer") — update the ranges and links when slides are added or moved). Getting started: slide 3 "Registering as an organizer" (picture = the current WordPress Organizer Registration form, Dec 28 2026, real email replaced by jane@example.com and "Hudson MA" typed in; type the chapter as "Hudson MA", a new chapter is set up automatically; grey line under the picture, Jan 1 2027: "Please answer the form's other questions too: they help the NTP team plan the season." — the survey answers, Survey.gs), slide 4 "After you register" (shape flow: "You register on the NTP website" → admin approves there → chapter found or set up, else the admin picks it → sign-in email within 10 min; callout 1 also says "on the NTP website" (Dec 28 2026, Michael's wording; every "AWS website" in the decks, manuals, sign-in link and flowchart became "NTP website" the same day — "AWS" stays only for real AWS things: Certified Wine Judge, Wine Evaluation Chart, the National Tasting Project); callout 3 "Three emails" (Dec 31 2026: "Pending review, Registration Approved, then the app's [NTP-IT] sign-in. Not there? Check spam."); grey line under the box, Jan 1 2027: "Registered early? The sign-in email comes when the app opens for the season. Added by the admin? Sign in when told." (HOLD_WELCOME_EMAILS)), slide 5 "Organizers sign in with a code" ("Any email address works… No Google account needed"; moved after registering Dec 28 2026), slide 6 "Organizing a second chapter" (alias such as jane+hudson@gmail.com; check out on Shopify with that address), slide 7 "Create a tasting" (grey line under the picture, Dec 30 2026: "See \"No chapter yet\" beside your name? The admin hasn't set your chapter: ask them, then sign in again."), slide 8 "Practising first" (Dec 28 2026: a real chapter's tastings list with the Practice tasting box ticked and a red "Practice" tasting listed, beside the phone's Practice tasting line; callouts Tick Practice tasting / Red box = practice / Real tasting: no tick; TOC bullet "Practising first"). Setting up: slide 12 "One-click presentation" (view-only note: File → Download → Microsoft PowerPoint; callouts Open presentation / View only / Keep it private), slide 14 offline kit (new score sheet, two red fault boxes per score), slide 15 "Paper scores, results and quiz" (organizer grid with the fault checklist open; callout 1 "For paper scores only; phone scores save themselves"). At the tasting: slide 16 "Open scoring, one wine at a time", slide 17 "Tasters join on their phones" (two phones, Dec 28 2026: the Join form "Name, PIN, then Join" and the "You're in, Sam!" waiting screen "Joined early? It starts by itself at Open scoring."; line under the pictures: "First time for your tasters? Send them the one-page guide: ntp-it-tech.github.io/ntp-tasting/taster.html"), slide 18 "Scoring on the phone" (phone fault checklist; tick every fault; amber "NOTE: Please be patient. Phone updates are not immediate."), slide 19 "Reveal each wine" (added Dec 28 2026: the Now scoring buttons with "✓ NTPB revealed" above the organizer Results table with the ✓ Revealed / Hide row; callouts Reveal this wine / Shown in Results / Then proceed; amber "NOTE: Phones show each revealed wine within 15 seconds."; rendered with mkwt_rev.py, mode #reveal), slide 20 "Tasters see the results" (phone results with the Frequency() "medal & avg*" columns and note), slide 21 "Close scoring" (moved after the results Dec 28 2026). Theme quiz: slides 22–27 (slide 22 "The theme quiz card" = level buttons, points, chapter quiz total; slide 23 "Mixed levels" and slide 26 "Leaderboard" are mock-ups drawn with shapes, with made-up questions — never put the committee's real questions in the deck). Last slide (28, Questions?) says tastings and scores are backed up every night and links the taster guide page (gold link) and, under it, "Quiz anyone can play:" quiz.html (gold link). Slide 22 "The theme quiz card" has a line under the picture: "Members can also play the quiz on their own, any time: …/quiz.html" (Dec 28 2026). Update its screenshots when the pages change; they are rendered from the real pages with placeholder data (chapter "Hudson MA", organizer "Jane", taster "Sam", questions "Sample … question?" with "Choice one"…) by a copy of organizer.html with a stubbed fetch, card picked by URL hash, in headless Chrome in a fixed-size iframe. **Blind tasting: no real wines and no real quiz content anywhere in the decks, taster.html or the manuals** — screenshots use placeholder wines ("Wine name", "Producer Vintage") and placeholder quiz questions ("Sample easy question?", choices "Choice one"…); never the season's wine list (it was on the pick-wines, order-wines and results slides and in the taster deck until Dec 24 2026) or the committee's questions and answers. Real people's email addresses never go in a screenshot either (replace with jane@example.com). Refer to slides by title where you can: numbers shift when one is added. The link is safe in this public repo: only people it's shared with can open it.
- **Taster guide deck** "NTP Scoring App — guide for tasters" (Google Slides, owned by ntp-it, private; made Dec 24 2026 as a trimmed copy of the walkthrough, same look): https://docs.google.com/presentation/d/19f3y2LFRibbI1FSNP18fVXcp_ZMGd5lgqbA0zqZYJFk/edit — 7 slides written to the taster ("you"): 1 title "Scoring on your phone", 2 "What's ahead" (cards Join, Score, Results, Theme quiz, titles link to slides 3–6), 3 Join the tasting (two phones, Dec 28 2026: the Join form with the "First time? How scoring on your phone works" link, and the "You're in, Sam!" waiting screen, caption "Arrived early? It starts by itself."; red note box under the callouts: "Red \"Practice tasting\" line? Your scores don't count nationally." — the test-chapter line on phones), 4 Score each wine (two-phone screenshot with the fault checklist open, Dec 24 2026; same "Please be patient" note box as walkthrough slide 18 "Scoring on the phone"), 5 See the results ("medal and its average*" + Frequency() note), 6 Theme quiz (line under the picture "Want more? Play the quiz on your own, any time: …/quiz.html", and slide 7 has a "Quiz:" gold link under "Guide:", Dec 28 2026; two-phone screenshot: a question with an answer tapped, then the answer shown with the room's votes; made-up question, Dec 24 2026), 7 Questions? ("Guide:" line is a gold link to the guide page; slide 3 has a line under the picture "Want it on your phone? The same steps as one page: …/taster.html", Dec 28 2026). It is a separate file: screenshots changed in the walkthrough must be replaced here too (slide 4 = walkthrough slide 18 "Scoring on the phone", same image). Share it or download a PDF to hand it out.
- **Taster guide page** `docs/taster.html` (public, GitHub Pages): the same steps as a one-page phone guide (join, score and faults, results with the Frequency() note, quiz, troubleshooting). Step 1 ends with a red box: "Red \"Practice tasting\" line at the top? This is a practice run: your scores don't count in the national results." (the test-chapter line on phones; `.tip.practice`). Step 2 has the amber "Note: Please be patient. Phone updates are not immediate." box (as on the scoring slides). Step 4 shows the two-phone quiz picture `docs/img/taster-quiz.png` (same image as taster deck slide 6). Linked from score.html under Join ("First time? How scoring on your phone works") and at the bottom of the scores. Keep it in step with score.html labels.
- **Admin flowchart** of organizer access (WordPress → app): see the MemberPress section.
- Animated Organizer and Admin manuals live in `src/ManualOrganizer.html` and `src/ManualAdmin.html`. They are **git-ignored** (the repo is public) but `clasp push` uploads them, so they are served only by the API: `getManual` (`src/Manuals.gs`) returns the organizer manual to any signed-in organizer and the admin manual only to the admin (`requireAdmin_`).
- Both manuals open with **"What's ahead"** (`<section id="ahead">`, before the overview table): four numbered chapter cards like walkthrough slide 2, each with its section range and linked topics, plus an "Also:" line. Organizer: Getting started 1–2, Setting up a tasting 3–4, At the tasting 5–8, Theme quiz 9 (also 10, 11, help). Admin: The role 1–2, Organizers 3–4, Wines, quiz and orders 5–6, Keep it running 7–10 (also What happens when, help). Update the cards when a section is added or renumbered.
- Admin manual **section 5 is "Load the season's wines and quiz"** (its "The season's theme quiz" part covers the quiz import, levels and points); organizer manual section 9 (Theme quiz) starts with picking a level (Mixed or one level), explains the chapter quiz total and taster leaderboard, and has a mock-up picture of the projector leaderboard (HTML figure, like the score sheet example); its phone-scoring and paper-grid steps say to tick every fault. Section 7 (paper score sheets) says phone scores save themselves and Save scores saves only the changed boxes; section 5 has the "Please be patient. Phone updates are not immediate." note (phones check every 15 s).
- Admin manual **section 8 (Start a new season)** opens with a **Season checklist, in order** (13 steps, each saying where: closed scoring → backupMasterSheet → startNewSeason → move/share sheet → wines → quiz → deck → SCORE_SHEET_THEME → clear presentations folder → checkSetup → test tasting → delete HOLD_WELCOME_EMAILS on PROD → next-morning check); startNewSeason's log points to it. Keep it in step when a yearly step is added.
- Admin manual **section 9 (Master sheet rules and backups)** explains the nightly backups and how to restore rows or a whole sheet; section 8 says to run `backupMasterSheet` before `startNewSeason`.
- Manual note boxes (`.note`/`.warn`) and step rows (`.steps li`, number in an absolute `::before`) are plain blocks, not grid: under `display: grid` every inline `<b>`/`<code>` became its own cell. `.demo` is flex-wrap, so the mock screen drops below the steps when the text would get under ~300px.
- The manual viewer (`#manualOverlay`) sits outside every `<section data-view>`, after `</main>`: inside the event section it stayed hidden on the tastings list (bug from Dec 2 to Dec 24 2026).
- Admin manual **section 7 (Run a health check)** has a table of every editor-run function (what it does, when to run it), grouped: health and fixes, website and Shopify, slide deck, season, DEV-only tests. Add a row when you add a function meant to be run by hand. The organizer manual (section 1) and admin manual (section 3) describe automatic chapter creation from website signups.
- Both manuals say no Google account is needed: organizer manual section 2 (Sign in) note + Open presentation line; admin manual section 1 first bullet, and a "You need access" row (Workspace external sharing) in If something goes wrong.
- Organizer page: **Organizer manual** button (everyone signed in) and **Admin manual** (admin only), shown full screen. The viewer is an iframe with `sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"`, so manual links with `target="_blank"` open in a new tab (Dec 28 2026). Admin manual section 2 links the walkthrough deck, the taster deck and taster.html; organizer manual section 5 ends with a note linking taster.html for organizers to send to tasters.
- Only copies: this Mac's `src/` and the Apps Script project — back them up. To edit: change the HTML, then Push + update DEV web app. To give someone the admin manual without making them admin, send them the file.

## Deleting a tasting
- **Delete tasting** card at the bottom of a tasting (`deleteEvent`): removes its Events, EventWines, Tasters and Scores rows (and its Google Slides copy) in one locked step, then runs `recomputeNationalStats` so its scores leave the national results. **Who:** practice tastings (ticked Practice, or any tasting of a test chapter, chapterId TEST…) — their organizers, simple confirm. Real NTP tastings — **admin only**, must type the tasting date (yyyy-mm-dd); other organizers don't see the card and the server refuses. Logged with who deleted it. Never delete tasting rows by hand — leftover Scores rows still count nationally.

## Wines
- `nationalWineId` is `NTPA` … `NTPL` (12 wines a year). Organizers see the IDs, start a new tasting with nothing ticked, tick the wines they pour (each ticked wine slots into standard order NTPA → NTPL), and can reorder with ↑/↓. Wines are labelled by ID everywhere (phones, grid, results, score sheet), shown in the chapter's order. EventWines.position stores the order as 1, 2, 3 (older letter rows A, B… are read as 1, 2…).

## Pacing and counts
- Default: **one wine at a time** — `createEvent` sets `Events.currentPosition` = 1, and **Open scoring** (`setStatus` → open from any other status) sets it to 1 if it's empty, so every tasting starts one at a time (Dec 2026); a position already set is kept. **Proceed to next wine ▶** / **◀ Back** move it; **All wines at once** clears it; **Score one wine at a time** sets it back to 1. `setWines` resets it to 1 if the list shrank below it. Phones show earlier wines locked, the current one open, later ones hidden; `submitScores` accepts only the current wine. The organizer grid (paper entry) is never restricted.
- Wine-by-wine reveal: in one-at-a-time mode the organizer presses **Reveal this wine** (the current wine only) before **Proceed to next wine**; Results table shows ✓ Revealed with **Hide** as undo. Stored in `Events.revealedWines` (comma list, reveal order). Phones get only revealed wines' names/stats (`getResults`), show them under "Revealed so far", and lock those wines; `submitScores` drops revealed wines. **Reveal all scores** (status `revealed`) reveals everything.
- Phone scores are written to the Scores tab the moment the taster taps Save my scores (`submitScores`); the organizer never saves them. The grid's **Save scores** is for manual entry only and sends **only the boxes changed** since the grid was drawn (each input/fault button/Judge box carries `data-orig`), so it can't overwrite a taster's newer phone score with the grid's older copy (Dec 25 2026). A Judge tick alone arrives with no scores; `enterScores` saves it and returns `saved: 0`. The grid's hint says so ("Phone scores save themselves…").
- Scoring buttons (Open scoring / Close scoring / Reveal all scores): the current status's button reads what happened — **Scoring opened**, **Scoring closed**, **Scores revealed** — in a light tint like the status pill, and is disabled (`STATUS_BUTTON`, `renderStatus` in organizer.html; Dec 28 2026, was a dark fill that stayed clickable).
- **Joining before scoring opens** (Dec 28 2026): `joinEvent` accepts a tasting still in setup — the taster is registered and gets `status: 'setup'`, `wines: []` (the organizer may still change them). The phone shows a **You're in, <name>!** waiting screen (`#waiting` in score.html); its 15 s `checkStatus` sees the status leave setup and re-joins by itself (`join(undefined, true)`) to fetch the wines — no second tap. `submitScores` still refuses until open. The organizer page refreshes every 10 s during setup too and shows "N taster(s) joined and waiting…" under the scoring buttons (`#waitingLine`). Was: "This tasting has not opened yet" and tasters had to press Join again.
- Organizer grid has a "Scored" count row per wine and "N taster(s) joined"; all live-updating every 10 s while open.

## Medals (replace the median)
- Ranges in `CONFIG.MEDALS`: Gold 17–20, Silver 15–16.99, Bronze 13–14.99, No Medal < 13.
- **Frequency method (Michael's requirement):** a wine's medal = the range with the most scores (tie → higher medal); its average = the average of **only the scores in that range**, never a straight average of all scores. Computed separately for tasters, judges and national (`NationalStats.medal/medalAvg/judgeMedal/judgeMedalAvg`).
- Every average shown to people is that medal average (chapter, Wine Judge, national, Wine Judge national): straight-average columns were removed from the phone and organizer results on Dec 24 2026. Rank = by medal average (straight mean only breaks ties). Every header showing such an average ends in "*" ("Chapter medal & avg*", "National medal & avg*"…) and the note under the table starts "* Averages use the Frequency() method…" — Michael's requirement; keep it on any new results view. The straight mean/median/SD are still computed and stored (SD is a hidden column on the organizer results; `mean`, `judgeMean` stay in NationalStats) but not displayed as an average.
- National stats leave out practice tastings (`isPracticeEvent_`: test chapters TEST… and tastings ticked Practice), like the quiz's national % (Dec 24 2026; practice tastings Dec 28 2026).

## Wine condition (faults)
- Each score carries a condition: Sound (default), Corked, Oxidized, VA, Reduced, Brett, Heat Damaged, Other — `CONFIG.CONDITIONS` in Config.gs and `WINE_CONDITIONS` in docs/js/api.js (keep in sync). Stored in `Scores.condition`; blank old rows read as Sound.
- **Several faults per score** (Dec 2026): stored as a list in CONDITIONS order, e.g. "Oxidized, VA" (no sheet change; a single value is a one-item list). Server `conditionList_` / `cleanCondition_` (Scores.gs) accept any case/order, separators `, ; + /`, or an array; Sound and unknown words are dropped, empty = Sound. Browser twins `conditionList` / `conditionValue` in api.js.
- Picker (`conditionSelect` in api.js): a small button showing "Sound", "VA" or "VA +1" (amber when faulty) that opens a checklist of the faults (+ **Sound (no fault)** / **Done**; Esc or a click outside closes). Read like a select (`button.value`); it fires a bubbling `change`. Phone: beside each score box. Organizer grid: under each score, `tabindex=-1` so Tab still jumps score → score for fast paper entry; the 10 s live refresh pauses while a picker is open. A condition is saved only together with a score.
- Organizer results show a Faults column (counts per fault, judges included; a score with two faults counts once for each); taster results show their own fault(s) under their score. Faults don't change the stats. The paper score sheet has two small red boxes in each Total Score cell where tasters write fault letter(s) (S Sound, O Oxidized, R Reduced, H Heat, C Corked, V VA, B Brett, Ot Other).

## Certified Wine Judges
- Tasters tick "I am an AWS Certified Wine Judge" when joining (`Tasters.isJudge`); organizers can set it per row in the grid (Judge column).
- Chapter n/medal/median/SD/rank and the national medal are **non-judges only**. Judges get their own stats: chapter `judge: {n, mean, median, stdev}` per wine, national `NationalStats.judgeN/judgeMean`. Organizer results show shaded judge columns; taster results show "Judges avg" only when the chapter had judges.

## Presentation at the event (Google Slides)
- Tasting page card **Presentation → ▶ Open presentation** (`openPresentation`, Kit.gs): makes the tasting's own Google Slides copy (its wines, its order — same slide rules as the kit), shared **anyone with the link can view**, and opens it in a new tab; the organizer clicks Slideshow. Organizers need no Google account. A note beside the button says the copy is view only: to change it for their chapter, organizers use **File → Download → Microsoft PowerPoint** and edit the downloaded file (downloading is allowed; the copy is never made editable). The card's hint is one sentence per line.
- Copies live in the Drive folder Script Property `PRESENTATION_FOLDER_ID` (created on first use: "NTP chapter presentations (DEV|PROD)"), named `<chapter> <date> presentation — <eventId> [NTPA-NTPC-…]`. Reused while the wine list is unchanged; a changed list builds a new copy and trashes the old. **Delete tasting** trashes it. Clear the folder at season end.
- The offline kit (PDF presentation + score sheet) is unchanged, for chapters without internet.

## Paper score sheet (offline kit)
- `buildScoreSheetPdf_` (Kit.gs) = the AWS **Wine Evaluation Chart**, landscape, **one sheet per taster** (organizer prints a copy each). Name blank; Date = tasting date; Place = chapter name; Theme = `CONFIG.SCORE_SHEET_THEME` (Script Property `SCORE_SHEET_THEME`, default "NTP 2027" — change it each season). Wine column = the tasting's wines by ID, tasting order, numbered 1…n.
- Layout follows Michael's chart image WineEval8Rows_w_2FaultBoxes (Dec 24 2026), drawn as HTML so it prints sharp (a pasted PNG would be ~100 dpi and fixed at 8 rows). Up to 8 wines: one page, one row per wine. More than 8: two pages split evenly (12 → 6 + 6, 9 → 5 + 4), numbering continues. Each Total Score cell has **two** small red square fault boxes at its right edge (top and bottom), one letter each; the header key reads "Fault? Write it in the red box" with S-Sound, O-Oxidized, R-Reduced, H-Heat in the left column and C-Corked, V-VA, B-Brett, Ot-Other in the right. No Points column (dropped Dec 24 2026).
- Logo: `src/AwsLogo.gs` (base64 JPEG, cut from AWSEvaluationChart8up.pdf). The scoring guidelines (page 2 of AWSEvaluationChart8up.pdf) are not printed and the sheet does not refer to a reverse side (the image's "See Reverse Side…" line was dropped Dec 24 2026). Quiz points never go on the score sheet — the quiz is kept apart from the wine evaluation.
- Projector safety: the tasting page's wine list is folded once wines are saved (Show wines / Hide wines); Results show "(hidden)" and no numbers for unrevealed wines while folded.

## Theme quiz
- Questions: national (QuizQuestions.eventId empty) entered by the admin once a season on **Manage quiz** (`adminSaveQuiz`), plus each tasting's own extras (eventId = that tasting) under **Add your own questions** on the tasting page (`saveEventQuiz`). 2–4 choices (A–D), one correct letter. Labelled Q1, Q2… national first.
- **Difficulty levels** (Dec 2026): QuizQuestions has `difficulty` (Easy / Medium / Difficult or empty; `quizLevel_` maps hard/advanced/1–3… and refuses anything else), `topic`, `explanation`, `source`. Phones never get topic/explanation/source (`getQuiz` builds its fields explicitly). On the tasting's quiz card the organizer picks **Mixed / Easy / Medium / Difficult** (Mixed = stored value `All`; `mixQuestions` deals national questions Easy, Medium, Difficult in turn, each level in sheet order, then unlevelled, then own) (counts shown; remembered in localStorage `ntpQuizLevel`); own questions and the live question always show. Projector label "Q5 · Difficult · 5 points". The quiz committee keeps ~60 questions in one Google Sheet (1uO0NmhpdcQoK7L3YRHqff7SjWW_brgKmN-yBvQgsFqc, "NTP2027_Quiz_60_Questions…"; imported on DEV Dec 2026); organizers pick a level and ask as many as they like.
- **Points** (Dec 2026): QuizQuestions `points` (last column) = number 0–100 or empty (`quizPoints_`; committee uses Easy 1, Medium 3, Difficult 5). Shown on the organizer's quiz card, the projector label and phones (`getQuiz` sends it). **Chapter quiz total** on the organizer's quiz card only (`quizChapterTotal_`, `getEventQuiz.total` {points, correct, questions}): every correct phone answer × its question's points, summed (grows with chapter size, chosen Dec 2026); Ask-the-room questions add nothing; the live question counts once its answer is shown. Plus a **Taster leaderboard** (`getEventQuiz.tasters`: rank, name, points, correct of answered; ties share a rank) in a fold under the total — organizer only, never sent to phones (decided Dec 2026: fun and competitive; replaces the earlier "nobody ranked" rule). Both from `quizScores_` (Quiz.gs). **Show leaderboard on projector** (inside the fold) = full-screen top 10 with medals (`#boardOverlay`, `renderBoardScreen`; Refresh button, Esc closes).
- **Import from a spreadsheet** on Manage quiz (like Manage wines): paste the committee's sheet or choose a CSV → **Fill the questions** → check → **Save quiz**. Header row found in the top 15 rows (needs Question, A, B); headers by name: Question, A–D (or Choice/Option/Answer A…), Correct/Answer/Key (letter or the answer written out), Difficulty/Level, Topic/Category, Explanation/Notes, Source/Source page, Points/Pts. Same wording keeps its questionId (national % stays linked). **Replace all questions** ticked = replace, else add. Parsing in the browser (`quizFromRows`, `QUIZ_HEADERS` in organizer.html); counts line `quizAdminCounts` (also "· k with no points"). Saving replaces the set but keeps questionIds, so answers stay linked.
- **Theme quiz** card (below Results): per question **Ask the room** (projector full screen, answers aloud; phones say "look at the screen") or **Send to phones** (tasters tap A–D, can change until the answer is shown). **Show answer** shows the correct answer + bar chart of the chapter's answers; **End question** clears it. Live state in `Events.quizQuestionId / quizState / quizMode` (`setQuizLive`).
- Phones learn of a question from `getResults.quiz` (15 s poll), then poll `getQuiz` every 4 s while answers are open. `submitQuizAnswer` replaces a taster's answer (QuizAnswers).
- Per-question chapter tally; per-taster points only on the organizer's leaderboard. National % correct per national question = real tastings only (practice tastings and TEST… left out), cached 10 min (`quizNat`). Deleting a tasting deletes its quiz answers and own questions. Code: `src/Quiz.gs`.
- **Standalone quiz** `docs/quiz.html` (Dec 28 2026, Michael: "standalone with another link so anyone can try it", open to anyone): one person plays the national questions alone — pick Mixed/Easy/Medium/Difficult and 5/10/20/All, questions shuffled, after each tap the right answer + explanation + source, score (correct and points) and "Questions you missed" at the end. Public action `publicQuiz` (Quiz.gs; national questions with answers, explanation and source, no topic; cached 10 min as `quizPublic`, cleared by `adminSaveQuiz`). Nothing is sent back or saved, so it never touches QuizAnswers, chapter totals or the national % correct. Saving the quiz therefore publishes the questions and answers. Linked from index.html and taster.html step 4; organizer manual section 9 and admin manual section 5 mention it.
- New tabs/columns: run `setupMasterSheets` in each project after deploying (adds QuizQuestions, QuizAnswers, the three Events columns, and QuizQuestions' difficulty/topic/explanation/source/points; done on DEV and PROD Dec 2026).

## Master slide deck convention
- Speaker notes tag every slide: `WINE: NTPA` (a wine may have several slides — e.g. "pause to judge", reveal, committee descriptors — kept together in deck order), `ALWAYS` (title, education, "time to taste", closing slides), or nothing (left out of kits).
- Kit order: ALWAYS slides keep their deck positions; the chapter's wines, in its tasting order, go where the first wine slide sits in the deck (intro before, closing after).
- `previewDeckTags` / `tagMasterDeck` (Kit.gs) tag a deck automatically: text with "NTP-A"…"NTP-L" → that wine, anything else → ALWAYS; already-tagged slides are left alone. `tagMasterDeck` then runs `buildSlideMap`.
- After editing the deck, run `buildSlideMap` (writes each wine's slide objectIds, comma list, into Wines.slideObjectId; logs slides per wine).
- For 2027 the deck is last year's (2026) as a stand-in; replace slides inside the same file when the 2027 deck exists, so MASTER_DECK_ID stays.

## Symptom → fix (real problems hit during setup)
| Symptom | Cause | Fix |
|---|---|---|
| `Error retrieving access token: invalid_grant` | clasp login expired | `clasp logout` then `clasp login` (choose ntp-it) |
| `invalid_grant … reauth related error (invalid_rapt)` (every day or so) | Workspace **Google Cloud session control** makes ntp-it re-authenticate Cloud tools like clasp | `clasp logout` then `clasp login`; for good: admin.google.com → Security → Access and data control → Google Cloud session control → longer reauthentication interval (or never) |
| `No valid .../.clasp.json project file` / project not found | ran clasp without `-P` | `clasp -P .clasp-dev.json …` (or `.clasp-prod.json -I .claspignore-prod`), or use the VS Code tasks |
| "Manifest file has been updated. Push and overwrite?" | Google's copy of appsscript.json changed | answer **y** — local src is the master |
| "You need access" page signed in as another account | browser default account ≠ owner | open in the ntp-it Chrome profile; check avatar inside the page |
| `Exception: Invalid argument: id` at Db.gs | MASTER_SPREADSHEET_ID missing or wrong | add/fix the Script Property |
| Page shows "Failed to fetch" | config.js had a `script.googleusercontent.com/...echo` URL (one-time redirect) | use the `script.google.com/macros/s/.../exec` URL from Deploy → Manage deployments |
| /dev (test deployment) URL from pages | /dev requires the caller to be signed in as an editor | always use /exec; update the version instead |
| VS Code tasks won't run, banner "Restricted Mode" | folder not trusted | click Manage → Trust |
| Sign-in code doesn't arrive | spam folder, or 5 requests/hour/email rate limit | wait an hour or check spam |
| Organizer can't sign in | `active` not boolean TRUE (a missing chapter no longer blocks sign-in: they see "No chapter yet" and `createEvent` refuses) | fix the row / approve in Manage organizers; checkSetup flags chapterIds not in Chapters |

## Not built yet (next steps, roughly in order)
1. Full test of the tasting flow on DEV (create → wines → open → score → reveal → stats)
2. Master slide deck: stand-in 2026 deck tagged (`tagMasterDeck`), MASTER_DECK_ID set; test the offline kit; 2027 slides when ready
3. PROD project: created; finish its Script Properties, master sheet and authorization (see Going live)
4. Live presenter page (pre-rendered slide images; `slideImagesFor_` is a stub)
5. Level-3 access: personal member links emailed from a roster
6. Import of scores from old-style chapter spreadsheets, if needed
7. Handoff guide for a non-developer successor ("Running NTP")
8. **Wine orders by email** (planned Dec 2026, not built; waiting for a real Shopify order confirmation email to match its layout — last year's for testing). ntp-it's Gmail checked every ~5 min (Apps Script can't react instantly) for mail to an alias such as ntp-it+orders@americanwinesociety.net. Primary: the retailer copies (BCC / staff notification) NTP order confirmations there. Fallback if that fails: organizers forward their own confirmation there (sender's email → chapter). Reuse Shopify.gs matching (organizer email, then order note; wines by NTPx in the title, wine name, or full case), dedupe by order number across Flow, BCC and forwards, record the source, unreadable mail → Wine orders "Needs a chapter" with a link to the email. Needs the Gmail scope (re-authorize in DEV and PROD), a setup function, an organizer-manual note, and the admin manual's function table. Shopify Flow (SHOPIFY_FLOW.md) is not set up with the retailer yet.
9. Maybe, after the first season: photo of a paper score sheet → AI vision model pre-fills the grid as an unsaved draft (unsure cells highlighted) → organizer checks and saves. Plain OCR rejected (poor on handwriting; every cell needs checking anyway). Decide based on how many chapters used paper and how long entry took.

## Conventions
- Never hard-code IDs in code; use Script Properties.
- `deleteRows_` (Db.gs) adds a blank row first when it would delete every row below the frozen header: Sheets refuses that ("not possible to delete all non-frozen rows") and deleting the only tasting returned "Server error" (found by e2e after Clear test data, fixed Dec 31 2026).
- Every write goes through `withLock_`. Errors safe for users are `AppError`; others are logged and shown as "Server error".
- Score range 0–20 (CONFIG.SCORE_MIN/MAX).
- Don't rename/reorder sheet header columns; SHEETS in Config.gs is the schema. New columns go at the END, then run `setupMasterSheets` (it appends missing trailing headers).
- Anything user-typed rendered with innerHTML goes through `esc()` (docs/js/api.js).
- Tasting-link QR code is made in the browser by `docs/js/vendor/qrcode.js` (qrcode-generator 1.4.4, MIT); the link is never sent to a QR service.
- Every server call shows busy feedback automatically (`Busy` in api.js); pass `{ quiet: true }` for background calls.
- While a call runs, Busy replaces the clicked button's contents with "Please wait…" and puts them back ~150 ms after it ends, so anything **inside** that button (e.g. the `#ordersBadge` / `#pendingBadge` badges) is missing from the page meanwhile. Update such elements with `setBadge(id, html)` (organizer.html), which edits the label Busy will restore; a plain `$('#…').innerHTML =` threw "Cannot set properties of null" on Wine orders (fixed Dec 24 2026).
