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
  - `Season.gs` startNewSeason (yearly fresh master sheet); `Shopify.gs` wine orders from Shopify Flow; `MemberPress.gs` organizer signups from the WordPress site
  - `Setup.gs` setupMasterSheets, installTriggers; `CheckSetup.gs` checkSetup() health report; `Backup.gs` nightly master-sheet backup; `Tests.gs` (DEV only)
- clasp 3 (3.4.x). Project files in the top folder: `.clasp-dev.json` and `.clasp-prod.json` (both `rootDir: src`), picked with `-P`: `clasp -P .clasp-dev.json push`. PROD also needs `-I .claspignore-prod` (excludes Tests.gs). There is no plain `.clasp.json`, so a bare `clasp push` refuses — on purpose. The VS Code tasks and `npm run push:dev|push:prod` carry the right flags.
- Web app deployment: **Execute as: Me**, **Who has access: Anyone**.

## Accounts — important
- Everything is owned by **ntp-it@americanwinesociety.net** (Google Workspace, managed). This replaced the old awsntp@gmail.com account.
- clasp must be logged in as ntp-it: check with `clasp show-authorized-user` (or Run Task → **clasp: who am I signed in as**). Browser work on Apps Script / the sheet must be in the **ntp-it Chrome profile**.
- Master sheet "NTP tasting Master" is owned by ntp-it.

## Script Properties (Project Settings → Script Properties), per project
- `MASTER_SPREADSHEET_ID` — ID only (between /d/ and /edit), not the URL
- `MASTER_DECK_ID` — master Google Slides deck the kit and presentations copy from (for 2027 the tagged 2026 deck as a stand-in; DEV and PROD share it)
- `ADMIN_EMAIL` — ntp-it@americanwinesociety.net
- `ENVIRONMENT` — DEV or PROD
- `ORGANIZER_PAGE_URL` — full URL of organizer.html; the sign-in link in organizer emails (optional, checkSetup warns)
- `HELP_CONTACT` — where people get help: an email address (sign-in page shows "Need help? Email …") or an https web address ("Need help? Visit the NTP help desk"). Also named in the "Not approved" email. Comes to the page with `ping`; no link if unset (checkSetup warns). Now ntp-it@AmericanWineSociety.net for testing; later the help desk https://ntp-it.on.spiceworks.com — just change the property
- `SHOPIFY_SECRET` — shared secret in the Shopify Flow request body (`makeShopifySecret`); without it orders are refused
- `MEMBERPRESS_SECRET` — shared secret in the WordPress snippet's request body (`makeMemberPressSecret`); without it MemberPress signups are refused. Exact name, no spaces (an old `MP_SECRET` is unused — delete it)
- `MEMBERPRESS_AUTO_APPROVE` — `TRUE` (set on DEV) = organizers approved on WordPress whose chapter is recognised start active (welcomed by `processApprovals` within 10 min); unset = every one is a pending request in Manage organizers
- `ORGANIZER_SIGNUP_URL` — the WordPress Organizer Registration page; the sign-in page shows "New organizer? Register on the AWS website" (comes with `ping`; no link if unset, checkSetup warns) and "Not approved" emails name it
- `ARCHIVE_<year>` — old master sheet IDs, written by `startNewSeason`
- `BACKUP_FOLDER_ID` — Drive folder of master-sheet backups (made on first use); `BACKUP_KEEP_DAYS` — days to keep them (default 30); `LAST_BACKUP_AT` — written by each backup, read by checkSetup

## Admin
- Exactly one admin: the email in Script Property **`ADMIN_EMAIL`** (now ntp-it@americanwinesociety.net; case doesn't matter). `isAdminEmail_` in Auth.gs; `me`/`verifyCode` return `isAdmin`, and admin actions call `requireAdmin_`.
- The admin signs in like any organizer (email + code), so they also need an **active Organizers row** with a valid chapterId (only used for signing in).
- Signed in, the admin is labelled **NTP Admin — <name>** in the header (never a chapter name; "organizer" means a chapter organizer). Admin buttons sit in an **NTP admin** box at the top of the tastings screen.
- **The admin only manages; they never create or run tastings** (decided Dec 2026 — no TEST-chapter exception). Their list shows every chapter's tastings (chapter name, "(test)"); opening one is read only (wines, Results, quiz tallies, Delete) — `getEventAdmin.canRun` false → body class `read-only` hides `.run-only` parts; `me.canCreate` false hides the create box. To try a tasting out, sign in as a test-chapter organizer (not the admin). Server: `createEvent` refuses the admin; `requireRunEvent_` / `canRunEvent_` (Auth.gs) on setWines, setStatus, setCurrentWine, setRevealed, newJoinLink, enterScores, getKit, openPresentation, saveEventQuiz, setQuizLive.
- Admin-only on the organizer page: **Manage organizers** (approve/reject requests, add, change chapter, deactivate, remove; `#admin`), **Manage wines** (incl. spreadsheet import, Shopify SKUs, full-case SKUs), **Wine orders** (Shopify). The admin can also open (read only) and delete any chapter's tastings (`requireOwnEvent_`).
- Admin gets the "Organizer request" emails.
- Handing over: change `ADMIN_EMAIL` to the new person's address, make sure they have an active Organizers row, and have them sign out and in again. Set `ADMIN_EMAIL` separately in the PROD project.

## Organizer registration
- New organizers register **only on the AWS WordPress site** (Organizer Registration, MemberPress) — see the MemberPress section. The app's own request form and the public `requestAccess`/`listChapters` actions were removed (Dec 2026) so nobody gets the app without the WordPress organizer pages. The sign-in page links to ORGANIZER_SIGNUP_URL.
- A pending row (chapter not matched, or auto-approve off): admin (signed in as ADMIN_EMAIL; must also have an active Organizers row) approves in **Manage organizers** on the organizer page (`organizer.html#admin`) → organizer emailed at once. If that link is opened while signed in as a different organizer, the page shows "This is an admin link" with a **Sign out and sign in as admin** button (keeps `#admin`, so signing in as the admin lands on Manage organizers). Or tick `active` in the sheet → `processApprovals` trigger emails them within 10 min.
- Organizer cards (Manage organizers): **Save chapter** is disabled until the dropdown differs from the current chapter (`data-was`); moving someone is all it does. An active organizer never welcomed (`approvedAt` empty, e.g. typed into the sheet by hand — `processApprovals` only welcomes rows with `requestedAt`) gets a **Send welcome email** button (`adminListOrganizers` returns `welcomed`; it calls `adminSaveOrganizer` with their current chapter, which sets `approvedAt` and sends the welcome). Added Dec 24 2026 after Save chapter silently welcomed two such rows.
- Admin screen also: **Add an organizer manually** (folded box — for test accounts like awsntptesting, a new admin, or when the website signup is down), change chapter, deactivate/reactivate (signs them out), remove, reject request (emails "Not approved. Please register at <ORGANIZER_SIGNUP_URL> or contact admin at <HELP_CONTACT>").
- All app emails go through `sendMail_` and carry the `[NTP-IT]` subject prefix (CONFIG.EMAIL_SUBJECT_PREFIX).
- Row state: active TRUE = can sign in; not active + no `approvedAt` = pending; not active + `approvedAt` = deactivated.
- Tastings are scoped by chapter: organizers see only their own chapter's tastings (organizers of the same chapter share them).
- **One email = one chapter.** Someone who also runs another chapter's tasting registers that chapter with a second address, e.g. a Gmail alias `jane+hudson@gmail.com` (same inbox), and checks out on Shopify with it so orders match that chapter (email match beats the order note). One browser holds one sign-in per server. Multi-chapter organizers (a chapter switcher) were built and dropped in Dec 2026 as not worth the complexity. Explained in the organizer manual (section 1) and walkthrough slide 6 ("Organizing a second chapter").
- Chapter names in the Chapters tab are **name + state** ("Hudson MA"), the format organizers are told to type on the website. A signup naming a chapter that doesn't exist yet **creates it** (see MemberPress) — no chapter list needs entering in advance.
- Private test chapters: chapterIds starting `TEST` are never matched from a signup. "New private test chapter" in any admin dropdown creates `TEST-XXXXXX` ("Test – <name>") for that one person on approval. Changing someone's chapter signs them out so it takes effect at once.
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
- End-to-end test of the tasting flow against the deployed web app (86 checks: setup, join/PIN, phone scoring, one-at-a-time, wine-by-wine reveal, paper grid, judges, faults, stats maths, close/reveal, delete): `node tools/e2e.mjs request <email>`, then `verify <email> <code>`, then `run`, then `signout`. Run it as an organizer of a test chapter, never as the admin (the admin can't create tastings); it deletes its own tasting. It also builds the offline kit (score sheet and presentation PDFs) and fetches the organizer manual.

## Backups of the master sheet
- `backupMasterSheet` (`src/Backup.gs`) copies the whole master sheet (every tab) into the Drive folder "NTP master backups (DEV|PROD)" (ntp-it's My Drive, not shared), named `NTP tasting Master backup <ENV> yyyy-MM-dd HHmm`. Copies older than BACKUP_KEEP_DAYS (default 30) go to the Drive trash; the newest is always kept.
- Runs nightly at about 2 am (America/New_York) from the trigger `installTriggers` adds; set up on DEV and PROD Dec 2026. checkSetup warns if the trigger is missing or the last backup is over 2 days old. Also run it by hand before anything risky (startNewSeason, big edits in the sheet).
- Restore: open the backup and copy the lost rows back into the master; for a ruined master, put the backup's ID into MASTER_SPREADSHEET_ID (rename it and move it out of the backup folder, or it is trashed after BACKUP_KEEP_DAYS).
- Backups hold the Sessions tab (sign-in tokens) too — keep the folder unshared.

## New season (once a year)
- One master sheet per season. After the last tasting of the season, run **`startNewSeason`** in the Apps Script editor (`src/Season.gs`). It refuses while any tasting is open (`startNewSeasonForce` overrides).
- It copies the master to "NTP tasting Master <next year>", keeps Chapters, Organizers and Members, empties everything else (incl. Wines, the quiz and Sessions), saves the old ID as Script Property `ARCHIVE_<year>` and switches `MASTER_SPREADSHEET_ID` to the copy. The old sheet is the untouched archive. Undo = put the old ID back.
- The copy lands in the root of ntp-it's My Drive and isn't shared; the log lists next steps.
- Then enter the new wines: organizer page → **Manage wines** (admin only, `adminSaveWines`) — rows NTPA–NTPL, name/producer/region/vintage/price; empty name removes a wine unless a tasting uses it; slideObjectId is left for `buildSlideMap`. Or type into the Wines tab directly.
- **Import from a spreadsheet** (on Manage wines): paste cells from Google Sheets/Excel or choose a CSV; headers are matched by name (NTP/ID, Wine/Name/Wine as labelled, Producer/Winery, Vintage/Year, Price, Region; or Variety + Appellation + Village or subzone + Community, combined into Region), else by column order. The committee's "final twelve" sheet pastes as-is: title rows above the header and notes below are skipped; Style, Panel #, Notes are ignored. **Replace the whole list** (ticked by default) empties the table first; **Clear the table** does the same by hand. It only fills the table — review, then Save wines (empty rows are removed, except wines a tasting uses, which are kept and named). Parsing is in the browser (`parseDelimited`, `winesFromRows` in organizer.html).

## Shopify wine orders
- The retailer's Shopify **Flow** ("Order created" → Send HTTP request) POSTs each order to /exec as action `shopifyOrder`, checked by Script Property `SHOPIFY_SECRET` (create with `makeShopifySecret`). Setup steps for a non-developer: **SHOPIFY_FLOW.md**.
- Orders tab: matched to a chapter by organizer email, else by chapter name in the order note (buyers are asked to write it; `chapterFromNote_`); unmatched ones are assigned by the admin under **Wine orders** (organizer page). Wines are recognised by SKU = NTPx or `Wines.shopifySku` (Manage wines column, comma list — the same wine can be several products), or NTPx in the title. Full-case products (East/West) = one of every wine: SKUs in Script Property `SHOPIFY_CASE_SKUS` (edited on Manage wines) or "Full case" / "full tasting box" in the title (the retailer, Shiraz at home, called its 2026 box "NTP 2026 Central Italy full tasting box - east coast - discounted shipping included").
- A new tasting with nothing saved yet pre-ticks the chapter's ordered wines (`getEventAdmin.orderedWines`).
- Code: `src/Shopify.gs`. Test on DEV with `testShopifyOrder`.

## MemberPress organizer signups (WordPress)
- **Flowchart for admins** (whole flow, every branch, settings that change the outcome, what doesn't sync, troubleshooting): https://claude.ai/artifact/K3iucoqFYnjbA6CgC8wMy5 — a claude.ai page owned by ntp-it, private until shared from its page; share it with a new admin at handover. Update it if this flow changes. Its "What does not carry over" box also points to the nightly backup for restoring an organizer or chapter row removed by mistake. Its "Organizer's email" row says any address works and organizers never need a Google account. Edit it in place on the artifact (the local generator script is gone).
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
    $res = wp_remote_post($url, [
      'headers' => ['Content-Type' => 'text/plain'],
      'body'    => wp_json_encode(['action' => 'memberpressSignup', 'secret' => $secret,
        'email' => $user->user_email, 'first' => $user->first_name, 'last' => $user->last_name, 'chapter' => $chapter]),
      'timeout' => 15,
    ]);
    error_log('NTP organizer approve → ' . ($isTest ? 'DEV' : 'PROD') . ': ' .
      (is_wp_error($res) ? $res->get_error_message() : wp_remote_retrieve_body($res)));
  });
  ```
  Never `'blocking' => false`: WordPress then drops the request before it reaches Google (that was the first bug). The hook is the approval, not MemberPress's signup — sending at signup too would create a pending row and the approval would then get `exists`. A new test address must be added to the `preg_match`, or it goes to PROD. If a secret is changed in Script Properties, change it in the snippet too.
- Server: public action `memberpressSignup`, checked by Script Property `MEMBERPRESS_SECRET` (create/show with `makeMemberPressSecret`; DEV and PROD get different values, and the snippet must carry the value for the server it points at). Wrong/missing secret → "Not allowed". Chapter (`chapterForSignup_`, inside the lock):
  - exact chapterId → that chapter.
  - **"Name ST"** (ends in a US state/territory or Canadian province code; `chapterNameFromSignup_` tidies it: "hudson, ma" / "AWS Hudson Chapter MA" → "Hudson MA") → the chapter with that name (case, spaces, punctuation ignored), or a **new chapter** `CH-XXXXXX` created on the spot. ADMIN_EMAIL gets "New chapter … created" so misspellings can be fixed (rename in the Chapters tab, or move the organizer in Manage organizers). Same name but chapter inactive → no chapter (pending).
  - other text → loose match (`chapterFromNote_`: a Chapters-tab name inside the text), else none. Test chapters (TEST…) never match.
  - Chapter found/created **and** `MEMBERPRESS_AUTO_APPROVE` = TRUE → `active` TRUE, `approvedAt` empty → `processApprovals` sends the welcome within 10 min.
  - Otherwise (no chapter, or auto-approve off) → pending request (`active` FALSE, `note` = "MemberPress signup — chapter: …") and ADMIN_EMAIL gets "Organizer registered on the website…"; pick the chapter and approve in **Manage organizers**.
- An email already in Organizers is never changed (reply `exists`) — the admin may have deactivated it on purpose.
- Test addresses `ntptest+…@example.com` send no admin email (quiet test signups); any other address is handled normally. Real end-to-end test: sign up on the website as `awsntptesting+mpN@gmail.com` (new N each time — the WordPress user stays; the snippet sends it to DEV), approve in New User Approve, check DEV's Organizers row.
- Test on DEV: `testMemberPressSignup` in the editor (17 checks, incl. creating chapter "Zzqtest Town MA" and deleting it; needs `makeMemberPressSecret` run once). It uses `ntptest+mpN@example.com` and deletes only those rows. Execution log line per signup: `memberpressSignup <email>: pending|approved|exists` (+ "new chapter …").
- Code: `src/MemberPress.gs`.

## Manuals (not public)
- **Walkthrough slide deck** "NTP Scoring App — walkthrough" (Google Slides, owned by ntp-it, screenshots of every step from sign-in to the theme quiz): https://docs.google.com/presentation/d/1Lra3pz8s5TWfThh1W2SzM7MEBWWjGZRvw-ZCDd2PmNY/edit — slide 2 "What's ahead" = chapter list (four cards: Getting started, Setting up a tasting, At the tasting, Theme quiz, each with its slide range and topics; the card titles link to each chapter's first slide — update the ranges when slides are added), slides 3–4 = signing in ("Any email address works… No Google account needed") and registering on the AWS website (slide 4: type the chapter as "Hudson MA"; a new chapter is set up automatically), slide 5 "After you register" = approval as organizers see it (shape flow: register → admin approves on the website → chapter found or set up, else the admin picks it → sign-in email within 10 min; [NTP-IT] subject, check spam), slide 6 = organizing a second chapter (register it with an alias such as jane+hudson@gmail.com; check out on Shopify with that address), slide 11 "One-click presentation" = the Presentation card (view-only note: File → Download → Microsoft PowerPoint; callouts Open presentation / View only / Keep it private; Dec 25 2026), slide 13 = offline kit (picture of the new score sheet, two red fault boxes per score, updated Dec 24 2026), slide 17 = phone scoring (tick every fault; amber box "NOTE: Please be patient. Phone updates are not immediate." under the callouts, Dec 25 2026), slide 19 "Tasters see the results" = phone results table with the Frequency() "medal & avg*" columns and note (Dec 24 2026), slides 20–25 = theme quiz (slide 20 card 1 "Pick a level": Mixed or one level; slide 21 "Mixed levels" and slide 24 "Leaderboard" are mock-ups drawn with shapes, not screenshots, with made-up questions — never put the committee's real questions in the deck), last slide (Questions?) says tastings and scores are backed up every night. Update its screenshots when the pages change. All are current as of Dec 24 2026: slide 14 "Paper scores, results and quiz" = organizer grid with the fault checklist open and the "Phone scores save themselves" hint; callout 1 "For paper scores only; phone scores save themselves" (Dec 25 2026), slide 17 "Scoring on the phone" = phone fault checklist, slide 20 "The theme quiz card" = level buttons (Mixed/Easy/Medium/Difficult), points per question and the chapter quiz total (made-up questions). They were rendered from the real pages with stubbed data (headless Chrome, page in a fixed-size iframe). **Blind tasting: no real wines and no real quiz content anywhere in the decks, taster.html or the manuals** — screenshots use placeholder wines ("Wine name", "Producer Vintage") and placeholder quiz questions ("Sample easy question?", choices "Choice one"…); never the season's wine list (it was in slides 8, 9, 19 and the taster deck until Dec 24 2026) or the committee's questions and answers. Refer to slides by title where you can: numbers shift when one is added. The link is safe in this public repo: only people it's shared with can open it.
- **Taster guide deck** "NTP Scoring App — guide for tasters" (Google Slides, owned by ntp-it, private; made Dec 24 2026 as a trimmed copy of the walkthrough, same look): https://docs.google.com/presentation/d/19f3y2LFRibbI1FSNP18fVXcp_ZMGd5lgqbA0zqZYJFk/edit — 7 slides written to the taster ("you"): 1 title "Scoring on your phone", 2 "What's ahead" (cards Join, Score, Results, Theme quiz, titles link to slides 3–6), 3 Join the tasting (phone screenshot with the "First time? How scoring on your phone works" link, Dec 25 2026), 4 Score each wine (two-phone screenshot with the fault checklist open, Dec 24 2026; same "Please be patient" note box as walkthrough slide 17), 5 See the results ("medal and its average*" + Frequency() note), 6 Theme quiz (two-phone screenshot: a question with an answer tapped, then the answer shown with the room's votes; made-up question, Dec 24 2026), 7 Questions? (links the guide page). It is a separate file: screenshots changed in the walkthrough must be replaced here too (slide 4 = walkthrough slide 17, same image). Share it or download a PDF to hand it out.
- **Taster guide page** `docs/taster.html` (public, GitHub Pages): the same steps as a one-page phone guide (join, score and faults, results with the Frequency() note, quiz, troubleshooting). Step 2 has the amber "Note: Please be patient. Phone updates are not immediate." box (as on the scoring slides). Step 4 shows the two-phone quiz picture `docs/img/taster-quiz.png` (same image as taster deck slide 6). Linked from score.html under Join ("First time? How scoring on your phone works") and at the bottom of the scores. Keep it in step with score.html labels.
- **Admin flowchart** of organizer access (WordPress → app): see the MemberPress section.
- Animated Organizer and Admin manuals live in `src/ManualOrganizer.html` and `src/ManualAdmin.html`. They are **git-ignored** (the repo is public) but `clasp push` uploads them, so they are served only by the API: `getManual` (`src/Manuals.gs`) returns the organizer manual to any signed-in organizer and the admin manual only to the admin (`requireAdmin_`).
- Both manuals open with **"What's ahead"** (`<section id="ahead">`, before the overview table): four numbered chapter cards like walkthrough slide 2, each with its section range and linked topics, plus an "Also:" line. Organizer: Getting started 1–2, Setting up a tasting 3–4, At the tasting 5–8, Theme quiz 9 (also 10, 11, help). Admin: The role 1–2, Organizers 3–4, Wines, quiz and orders 5–6, Keep it running 7–10 (also What happens when, help). Update the cards when a section is added or renumbered.
- Admin manual **section 5 is "Load the season's wines and quiz"** (its "The season's theme quiz" part covers the quiz import, levels and points); organizer manual section 9 (Theme quiz) starts with picking a level (Mixed or one level), explains the chapter quiz total and taster leaderboard, and has a mock-up picture of the projector leaderboard (HTML figure, like the score sheet example); its phone-scoring and paper-grid steps say to tick every fault. Section 7 (paper score sheets) says phone scores save themselves and Save scores saves only the changed boxes; section 5 has the "Please be patient. Phone updates are not immediate." note (phones check every 15 s).
- Admin manual **section 8 (Start a new season)** opens with a **Season checklist, in order** (12 steps, each saying where: closed scoring → backupMasterSheet → startNewSeason → move/share sheet → wines → quiz → deck → SCORE_SHEET_THEME → clear presentations folder → checkSetup → test tasting → next-morning check); startNewSeason's log points to it. Keep it in step when a yearly step is added.
- Admin manual **section 9 (Master sheet rules and backups)** explains the nightly backups and how to restore rows or a whole sheet; section 8 says to run `backupMasterSheet` before `startNewSeason`.
- Manual note boxes (`.note`/`.warn`) and step rows (`.steps li`, number in an absolute `::before`) are plain blocks, not grid: under `display: grid` every inline `<b>`/`<code>` became its own cell. `.demo` is flex-wrap, so the mock screen drops below the steps when the text would get under ~300px.
- The manual viewer (`#manualOverlay`) sits outside every `<section data-view>`, after `</main>`: inside the event section it stayed hidden on the tastings list (bug from Dec 2 to Dec 24 2026).
- Admin manual **section 7 (Run a health check)** has a table of every editor-run function (what it does, when to run it), grouped: health and fixes, website and Shopify, slide deck, season, DEV-only tests. Add a row when you add a function meant to be run by hand. The organizer manual (section 1) and admin manual (section 3) describe automatic chapter creation from website signups.
- Both manuals say no Google account is needed: organizer manual section 2 (Sign in) note + Open presentation line; admin manual section 1 first bullet, and a "You need access" row (Workspace external sharing) in If something goes wrong.
- Organizer page: **Organizer manual** button (everyone signed in) and **Admin manual** (admin only), shown full screen.
- Only copies: this Mac's `src/` and the Apps Script project — back them up. To edit: change the HTML, then Push + update DEV web app. To give someone the admin manual without making them admin, send them the file.

## Deleting a tasting
- **Delete tasting** card at the bottom of a tasting (`deleteEvent`): removes its Events, EventWines, Tasters and Scores rows (and its Google Slides copy) in one locked step, then runs `recomputeNationalStats` so its scores leave the national results. **Who:** test chapters ("just testing", chapterId TEST…) — their organizers, simple confirm. Real NTP tastings — **admin only**, must type the tasting date (yyyy-mm-dd); other organizers don't see the card and the server refuses. Logged with who deleted it. Never delete tasting rows by hand — leftover Scores rows still count nationally.

## Wines
- `nationalWineId` is `NTPA` … `NTPL` (12 wines a year). Organizers see the IDs, start a new tasting with nothing ticked, tick the wines they pour (each ticked wine slots into standard order NTPA → NTPL), and can reorder with ↑/↓. Wines are labelled by ID everywhere (phones, grid, results, score sheet), shown in the chapter's order. EventWines.position stores the order as 1, 2, 3 (older letter rows A, B… are read as 1, 2…).

## Pacing and counts
- Default: **one wine at a time** — `createEvent` sets `Events.currentPosition` = 1, and **Open scoring** (`setStatus` → open from any other status) sets it to 1 if it's empty, so every tasting starts one at a time (Dec 2026); a position already set is kept. **Proceed to next wine ▶** / **◀ Back** move it; **All wines at once** clears it; **Score one wine at a time** sets it back to 1. `setWines` resets it to 1 if the list shrank below it. Phones show earlier wines locked, the current one open, later ones hidden; `submitScores` accepts only the current wine. The organizer grid (paper entry) is never restricted.
- Wine-by-wine reveal: in one-at-a-time mode the organizer presses **Reveal this wine** (the current wine only) before **Proceed to next wine**; Results table shows ✓ Revealed with **Hide** as undo. Stored in `Events.revealedWines` (comma list, reveal order). Phones get only revealed wines' names/stats (`getResults`), show them under "Revealed so far", and lock those wines; `submitScores` drops revealed wines. **Reveal all scores** (status `revealed`) reveals everything.
- Phone scores are written to the Scores tab the moment the taster taps Save my scores (`submitScores`); the organizer never saves them. The grid's **Save scores** is for manual entry only and sends **only the boxes changed** since the grid was drawn (each input/fault button/Judge box carries `data-orig`), so it can't overwrite a taster's newer phone score with the grid's older copy (Dec 25 2026). A Judge tick alone arrives with no scores; `enterScores` saves it and returns `saved: 0`. The grid's hint says so ("Phone scores save themselves…").
- Organizer grid has a "Scored" count row per wine and "N taster(s) joined"; all live-updating every 10 s while open.

## Medals (replace the median)
- Ranges in `CONFIG.MEDALS`: Gold 17–20, Silver 15–16.99, Bronze 13–14.99, No Medal < 13.
- **Frequency method (Michael's requirement):** a wine's medal = the range with the most scores (tie → higher medal); its average = the average of **only the scores in that range**, never a straight average of all scores. Computed separately for tasters, judges and national (`NationalStats.medal/medalAvg/judgeMedal/judgeMedalAvg`).
- Every average shown to people is that medal average (chapter, Wine Judge, national, Wine Judge national): straight-average columns were removed from the phone and organizer results on Dec 24 2026. Rank = by medal average (straight mean only breaks ties). Every header showing such an average ends in "*" ("Chapter medal & avg*", "National medal & avg*"…) and the note under the table starts "* Averages use the Frequency() method…" — Michael's requirement; keep it on any new results view. The straight mean/median/SD are still computed and stored (SD is a hidden column on the organizer results; `mean`, `judgeMean` stay in NationalStats) but not displayed as an average.
- National stats leave out test chapters (chapterId TEST…), like the quiz's national % (Dec 24 2026).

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
- Per-question chapter tally; per-taster points only on the organizer's leaderboard. National % correct per national question = real chapters only (TEST… left out), cached 10 min (`quizNat`). Deleting a tasting deletes its quiz answers and own questions. Code: `src/Quiz.gs`.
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
| Organizer can't sign in | `active` not boolean TRUE, or chapterId not in Chapters | fix the row; checkSetup flags this |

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
- Every write goes through `withLock_`. Errors safe for users are `AppError`; others are logged and shown as "Server error".
- Score range 0–20 (CONFIG.SCORE_MIN/MAX).
- Don't rename/reorder sheet header columns; SHEETS in Config.gs is the schema. New columns go at the END, then run `setupMasterSheets` (it appends missing trailing headers).
- Anything user-typed rendered with innerHTML goes through `esc()` (docs/js/api.js).
- Tasting-link QR code is made in the browser by `docs/js/vendor/qrcode.js` (qrcode-generator 1.4.4, MIT); the link is never sent to a QR service.
- Every server call shows busy feedback automatically (`Busy` in api.js); pass `{ quiet: true }` for background calls.
- While a call runs, Busy replaces the clicked button's contents with "Please wait…" and puts them back ~150 ms after it ends, so anything **inside** that button (e.g. the `#ordersBadge` / `#pendingBadge` badges) is missing from the page meanwhile. Update such elements with `setBadge(id, html)` (organizer.html), which edits the label Busy will restore; a plain `$('#…').innerHTML =` threw "Cannot set properties of null" on Wine orders (fixed Dec 24 2026).
