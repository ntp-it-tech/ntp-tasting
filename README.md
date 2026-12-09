# NTP Tasting

Chapter tastings without per-chapter spreadsheet copies:

- **Organizers** (registered, email + code sign-in, phone or desktop): create a tasting, pick and order wines, open/close/reveal, download the offline kit, enter paper scores, see results.
- **Tasters** (anyone with the chapter's link + event PIN, no Google sign-in): score on their phone, see chapter + national results after the reveal.
- **Master spreadsheet** holds all data; Apps Script does the math.

## Folder layout

```
ntp-tasting/
├── src/            Apps Script code (the only place you edit backend code)
├── .clasp-dev.json   → DEV Apps Script project   (clasp 3: clasp -P .clasp-dev.json …, rootDir src)
├── .clasp-prod.json  → PROD Apps Script project  (clasp -P .clasp-prod.json -I .claspignore-prod …)
├── .claspignore-prod   keeps Tests.gs out of production
├── docs/           GitHub Pages front end (index, organizer, score)
└── .vscode/        tasks for clasp push / deploy
```

Same workflow as Banquet Seating: edit only in VS Code, push with clasp, never edit in the browser editor.

## One-time setup

1. **Open in VS Code:** File → Open Folder → `ntp-tasting`. Accept the recommended extensions (Live Server).
2. **Autocomplete for Apps Script (optional):** `npm install` in the terminal.
3. **Git:** `git init && git add . && git commit -m "Initial scaffold"`
4. **Create the master spreadsheet** (new, or a copy of your current master) and a **master slide deck**.
   In each wine slide's speaker notes add a line `WINE: W001` (matching the Wines sheet).
   Add `ALWAYS` to the notes of title/instruction slides that every kit should include.
5. **Create two Apps Script projects** (script.google.com → New project): "NTP Tasting DEV" and "NTP Tasting PROD".
   Copy each Script ID (Project Settings) into `.clasp-dev.json` and `.clasp-prod.json`.
6. **Push:** Terminal → Run Task → *clasp: push DEV*.
7. **Script Properties** (Project Settings → Script Properties) in each project:
   `MASTER_SPREADSHEET_ID`, `MASTER_DECK_ID`, `ADMIN_EMAIL`.
8. **In the editor, run once:** `setupMasterSheets`, then `seedTestData` (DEV only), `buildSlideMap`, `installTriggers`.
   Approve the permission prompt — this is the only time anyone sees one, and it's you.
9. **Deploy as web app:** Deploy → New deployment → Web app → Execute as **Me**, Who has access **Anyone**.
   Paste the `/exec` URL into `docs/js/config.js`.
10. **GitHub Pages:** push the repo to GitHub, then Settings → Pages → Deploy from branch → `main` / `/docs`.
    (Pages on a free account needs a public repo — no IDs or secrets are in the code; they live in Script Properties.)

## Testing locally

Right-click `docs/organizer.html` → **Open with Live Server**. Sign in with the email you added in `seedTestData`, create a tasting, pick wines, open scoring, and open the copied member link on your phone.

## Day-to-day

| Do this | How |
|---|---|
| Change backend code | Edit `src/`, Run Task → *clasp: push DEV*, test against the DEV web app |
| Release to chapters | Run Task → *clasp: deploy PROD*, then in Manage deployments point the existing web app at the new version (keeps the same URL) |
| Change web pages | Edit `docs/`, commit, `git push` |
| Register an organizer | Add a row to the **Organizers** sheet (`active` = TRUE) |
| Remove an organizer | Set `active` = FALSE |
| Master deck changed | Run `buildSlideMap` |

## Access levels (Chapters sheet, `accessLevel`)

1. Link only
2. Link + event PIN (default)
3. Personal member links (Members sheet) — member emailing not built yet

## Not built yet

- Live presenter page with pre-rendered slide images (`slideImagesFor_` is a stub)
- Emailing personal member links (level 3)
- Importing scores from existing chapter spreadsheets
- QR code on the organizer page
