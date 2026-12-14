# Fixing a bug: DEV first, then PROD

For NTP admins who look after the tasting app. You need this Mac set up as in CLAUDE.md
(VS Code with this folder, clasp signed in as ntp-it, the ntp-it Chrome profile).

## The two servers in one minute

| | DEV | PROD |
|---|---|---|
| What it is | the test copy | the real one chapters use |
| Its data | "NTP tasting Master" (test data) | "NTP tasting Master (PROD)" (real tastings) |
| Update it with | VS Code task **Push + update DEV web app** (⇧⌘B) | VS Code task **Push + update PROD web app** (asks y/N) |

There is only one set of web pages (the GitHub site). The pages decide which server to talk to:
- Pages opened from this Mac (Live Server, `127.0.0.1`) always use **DEV**.
- The GitHub site uses **PROD** (after launch).
- Adding `?server=prod` or `?server=dev` to a page address switches **that browser tab only**.
  `?server=auto`, or closing the tab, switches it back.

**Always check which server you are on.** The bottom of the organizer sign-in page shows a line like
`DEV  Server: DEV · rev 9d5a02e · 2026-12-04 11:40`:
- The orange DEV tag, or the green PROD tag, names the server.
- `rev` is the code version that server runs. A `+` after it means it was pushed with changes not yet committed.
- Red text means the page and the server disagree: stop and check.

Signed in, the header shows an orange **DEV** tag, or a red **PROD (this tab)** tag when you used `?server=prod`.

## Rules

- Never experiment on PROD. Reproduce and fix on DEV with a **test chapter** (chapter IDs starting `TEST`).
- **Don't update PROD while a chapter is tasting.** Look at the PROD sheet's **Events** tab first.
  If a row has status `open` and today's date, wait until it is closed, unless the bug is stopping that tasting.
- Change code only in this folder (`src/` and `docs/`), never in the Apps Script browser editor.
  The next push would overwrite browser edits.
- Never delete tasting rows by hand in a sheet; use **Delete tasting** on the organizer page.

## Step by step

### 1. Write down the bug
- What happened, and what should have happened.
- The chapter, the tasting date, phone or computer, and a screenshot of any error message.
- The version line from the sign-in page, so you know the server and the rev.
- "Server error" messages: open the Apps Script project → **Executions** (left menu) to see the real error.
  Use the PROD project if it happened on PROD.

### 2. Reproduce it on DEV
1. In VS Code, click **Go Live** (bottom right), then open http://127.0.0.1:5500/organizer.html.
2. Check the version line says **DEV**.
3. Sign in as a test-chapter organizer (not the admin, who can only look at tastings), open or create a tasting in your **test chapter**, and repeat what the chapter did.
4. If it doesn't happen on DEV, compare the two servers' `rev` values. PROD may be running older code (see step 6).

### 3. Find which kind of fix it is
- **Page problem** (layout, buttons, what the page shows) → files in `docs/` (`organizer.html`, `score.html`, `css/`, `js/`).
- **Server problem** (wrong numbers, wrong data saved, "Server error", emails) → files in `src/` (`*.gs`).
- Some fixes need both.

If you use Claude Code, describe the bug and paste the error. It knows this project from CLAUDE.md.

### 4. Fix and test on DEV
1. Make the change.
2. **Server fix:** run Terminal → Run Task → **Push + update DEV web app** (or ⇧⌘B).
   Wait for "Pushed … files" and a line ending `@<number>`.
3. Hard-reload the page (⌘⇧R).
   - Server fix: the version line shows a new time and a `+` (not committed yet).
   - Page fix: just reload; the version line doesn't change.
4. Repeat what caused the bug. It should be gone.
5. Run the end-to-end test. It always uses DEV and checks the whole tasting flow (76 checks):
   ```
   node tools/e2e.mjs request <your email>
   node tools/e2e.mjs verify <your email> <6-digit code from the email>
   node tools/e2e.mjs run
   node tools/e2e.mjs signout
   ```
   You must be an organizer of a test chapter on DEV. The admin email does not work: the admin can't create tastings.
   The test makes and deletes its own tasting.
   Every line should show ✓. Any ✗ or FAIL means the fix broke something else.

### 5. Commit
In VS Code's Source Control panel, or in Terminal:
```
git add -A
git commit -m "Fix: <what was wrong>"
```
Don't push yet if it's a server fix (see the order in step 6). For a page-only fix, pushing **is** step 6.

### 6. Put the fix into PROD
The order matters: **server first, then pages**. New pages could otherwise call PROD server code that isn't there yet.

1. **Server fix:** run Terminal → Run Task → **Push + update PROD web app**, then type `y` and press Enter.
2. **Page fix**, or after step 1: run `git push`. The GitHub site updates in about a minute, for everyone.
3. If you changed only `src/`, still run `git push` so GitHub has a copy.

After committing, push DEV once more (⇧⌘B) so DEV's rev also loses its `+`. Then both servers show the same rev.

### 7. Check on PROD
1. Open https://ntp-it-tech.github.io/ntp-tasting/organizer.html?server=prod
   (after launch, the address without `?server=prod` is already PROD).
2. Check the version line: **PROD** and the new `rev` (for a server fix).
3. Try the fix in **your test chapter only**, never in a real chapter's tasting.
4. Close the tab, or open the address with `?server=auto`, to go back.
5. Tell the chapter that reported it.

## If the fix made things worse: roll back

**Server (fastest):** go back to the previous version without changing any code.
1. Open the PROD Apps Script project (ntp-it Chrome profile) → **Deploy → Manage deployments**.
2. Click the pencil (edit) on the web app deployment.
3. Under **Version**, pick the previous number, then click **Deploy**.
   The address stays the same, and chapters get the old code at once.
4. Then fix properly on DEV and come back through step 6.
   Pushing PROD again puts your latest code back, so make sure it's fixed first.

**Pages:** undo the commit and push.
```
git log --oneline -5          # find the bad commit
git revert <commit id>        # makes a new commit that undoes it
git push
```

## Common snags

| Symptom | Fix |
|---|---|
| `invalid_grant` when pushing | clasp sign-in expired: `clasp logout`, then `clasp login`, and choose ntp-it |
| Push worked but nothing changed | You pushed without deploying. Use the **Push + update** task, then hard-reload (⌘⇧R) |
| Version line shows the old rev | Hard-reload. Check you're on the server you meant (DEV/PROD tag) |
| Version line is red | Page and server disagree: check `docs/js/config.js` and the server's Script Property `ENVIRONMENT` |
| "Manifest file has been updated. Push and overwrite?" | Answer `y`: this folder is the master copy |
| Signed out after switching servers | Normal the first time: DEV and PROD keep separate sign-ins |
| VS Code tasks don't run ("Restricted Mode") | Click Manage → Trust |

More symptoms and fixes: the table at the end of CLAUDE.md.
