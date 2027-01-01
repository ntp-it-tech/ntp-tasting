/**
 * CheckSetup.gs — health check for this script project.
 *
 * Run checkSetup() from the editor (select it in the function list, click Run),
 * then read the Execution log. Each line is:
 *   ✅ OK     ⚠️ works but should be fixed     ❌ broken — fix before using
 * Every warning or error says what to do. Nothing is changed by running it.
 */

function checkSetup() {
  const results = [];
  const ok   = msg => results.push('✅ ' + msg);
  const warn = msg => results.push('⚠️ ' + msg);
  const fail = msg => results.push('❌ ' + msg);
  const props = PropertiesService.getScriptProperties().getProperties();

  // ---------- Who and where ----------
  const me = Session.getEffectiveUser().getEmail();
  const env = props.ENVIRONMENT || '';
  results.push('Project: ' + (env || '(ENVIRONMENT not set)') + '   Script ID: ' + ScriptApp.getScriptId());
  results.push('Running as: ' + me);
  if (!env) warn('Add Script Property ENVIRONMENT = DEV or PROD so you can tell the projects apart in this log.');
  else if (!/^(DEV|PROD)$/.test(env)) warn('ENVIRONMENT should be DEV or PROD (it is "' + env + '").');

  if (!/@americanwinesociety\.net$/i.test(me)) {
    warn('This project is running as ' + me + ', not an @americanwinesociety.net account. ' +
         'The web app runs as whoever deployed it — normally ntp-it@americanwinesociety.net.');
  }

  // ---------- Script Properties ----------
  const idOk = (name) => {
    const v = String(props[name] || '').trim();
    if (!v) { fail(`Script Property ${name} is missing. Project Settings (gear) → Script Properties → Add.`); return null; }
    if (/[\/\s]/.test(v) || v.length < 25) {
      fail(`${name} doesn't look like an ID ("${v.slice(0, 40)}…"). Use only the part between /d/ and /edit in the file's URL.`);
      return null;
    }
    return v;
  };

  const sheetId = idOk('MASTER_SPREADSHEET_ID');
  const deckIdRaw = String(props.MASTER_DECK_ID || '').trim();
  const deckId = deckIdRaw ? idOk('MASTER_DECK_ID') : null;
  if (!deckIdRaw) warn('MASTER_DECK_ID not set yet. Needed for the offline kit and slides. Add it when the master deck is ready.');

  const admins = CONFIG.ADMIN_EMAILS;
  if (!admins.length) warn('ADMIN_EMAIL not set. Add your email (the person who can manage every chapter); several admins: separate them with commas.');
  else {
    ok(`ADMIN_EMAIL: ${admins.length} admin(s): ${admins.join(', ')}`);
    admins.filter(a => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(a)).forEach(a => warn(`ADMIN_EMAIL entry "${a}" doesn't look like an email address.`));
  }

  if (!props.SHOPIFY_SECRET) console.log('INFO: SHOPIFY_SECRET not set — Shopify wine orders are off. Run makeShopifySecret when setting up Flow.');
  const pageUrl = String(props.ORGANIZER_PAGE_URL || '').trim();
  if (!pageUrl) warn('ORGANIZER_PAGE_URL not set. Emails to new organizers won\'t include a sign-in link. Set it to the full organizer.html URL.');
  else if (!/^https?:\/\/.+organizer\.html$/.test(pageUrl)) warn('ORGANIZER_PAGE_URL should be the address of the organizer page, ending in organizer.html ' +
    '(it is "' + pageUrl + '"). It is the sign-in link in emails. The help contact is HELP_CONTACT.');
  else ok('ORGANIZER_PAGE_URL = ' + pageUrl);
  const help = String(props.HELP_CONTACT || '').trim();
  if (props.HELP_EMAIL) warn('Script Property HELP_EMAIL is no longer used — rename it to HELP_CONTACT.');
  if (!help) warn('HELP_CONTACT not set. No "Need help?" link on the sign-in page, and "Not approved" emails name no contact. ' +
    'Set it to an email address or the help-desk web address.');
  else if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(help) && !/^https:\/\/\S+$/.test(help))
    warn('HELP_CONTACT should be an email address or a web address starting https:// (it is "' + help + '").');
  else ok('HELP_CONTACT = ' + help + ' (sign-in page "Need help?" link and "Not approved" emails)');
  const signup = String(props.ORGANIZER_SIGNUP_URL || '').trim();
  if (!signup) warn('ORGANIZER_SIGNUP_URL not set. The sign-in page has no "Register" link for new organizers. ' +
    'Set it to the WordPress Organizer Registration page.');
  else if (!/^https:\/\/\S+$/.test(signup)) warn('ORGANIZER_SIGNUP_URL should be a web address starting https:// (it is "' + signup + '").');
  else ok('ORGANIZER_SIGNUP_URL = ' + signup + ' (sign-in page "Register" link)');
  if (isTrue_(props.HOLD_WELCOME_EMAILS)) warn('HOLD_WELCOME_EMAILS is TRUE: organizers are approved but not sent the ' +
    '"You are now an NTP tasting organizer" email. Delete the property when the season opens; everyone waiting is welcomed within 10 minutes.');

  // ---------- Master spreadsheet ----------
  let ss = null;
  if (sheetId) {
    try {
      ss = SpreadsheetApp.openById(sheetId);
      ok('Master spreadsheet opens: "' + ss.getName() + '"');
    } catch (e) {
      fail('Cannot open the master spreadsheet with MASTER_SPREADSHEET_ID. Check the ID, and that ' + me +
           ' owns it or is an Editor on it. (' + e.message + ')');
    }
  }

  const tables = {};
  if (ss) {
    Object.keys(SHEETS).forEach(name => {
      const sh = ss.getSheetByName(name);
      if (!sh) { fail(`Tab "${name}" is missing. Run setupMasterSheets.`); return; }
      const want = SHEETS[name];
      const have = sh.getRange(1, 1, 1, Math.max(want.length, sh.getLastColumn() || 1)).getValues()[0].map(String);
      const mismatch = want.filter((h, i) => have[i] !== h);
      if (mismatch.length) {
        fail(`Tab "${name}" header row is wrong. Row 1 should be: ${want.join(' | ')}. Don't rename, reorder or delete these columns. ` +
             '(If only new columns at the end are missing, run setupMasterSheets to add them.)');
        return;
      }
      tables[name] = readTable_(name);
    });
    if (Object.keys(tables).length === Object.keys(SHEETS).length) ok('All ' + Object.keys(SHEETS).length + ' tabs present with correct headers');
  }

  // ---------- Data sanity ----------
  if (tables.Chapters && tables.Organizers && tables.Wines) {
    const chapters = tables.Chapters, orgs = tables.Organizers, wines = tables.Wines;
    const chapterIds = new Set(chapters.map(c => String(c.chapterId)));

    if (!chapters.length) warn('No chapters yet. Add rows to the Chapters tab.');
    else ok(chapters.length + ' chapter(s)');

    chapters.forEach(c => {
      const lvl = Number(c.accessLevel);
      if (![1, 2, 3].includes(lvl)) warn(`Chapter "${c.chapterId}": accessLevel should be 1, 2 or 3 (it is "${c.accessLevel}"). 2 = link + PIN.`);
    });
    dupes_(chapters.map(c => c.chapterId)).forEach(d => fail(`Chapter ID "${d}" appears more than once in Chapters.`));

    const activeOrgs = orgs.filter(o => o.active === true);
    if (!activeOrgs.length) fail('No active organizers — nobody can sign in. Add a row to Organizers with active = TRUE (a checkbox or the word TRUE).');
    else ok(activeOrgs.length + ' active organizer(s)');
    const pending = orgs.filter(o => o.active !== true && !o.approvedAt);
    if (pending.length) warn(`${pending.length} organizer request(s) waiting for approval: ` +
      pending.slice(0, 10).map(o => o.email).join(', ') + (pending.length > 10 ? ', …' : '') + '. ' +
      'Approve in the app (Manage organizers) or tick "active" in the Organizers tab.');
    orgs.forEach(o => {
      if (o.active !== true && o.active !== false)
        warn(`Organizer ${o.email}: active is "${o.active}". It must be TRUE or FALSE (not "yes"), or they can't sign in.`);
      const isPending = o.active !== true && !o.approvedAt;
      if (!chapterIds.has(String(o.chapterId)) && !(isPending && o.chapterId === CONFIG.NEW_TEST_CHAPTER))
        (isPending ? warn : fail)(`Organizer ${o.email}: chapterId "${o.chapterId}" is not in the Chapters tab.` +
          (isPending ? ' Pick their chapter when you approve them (or add the chapter first).' : ''));
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(o.email)))
        warn(`Organizer email "${o.email}" doesn't look like an email address.`);
    });
    dupes_(orgs.map(o => String(o.email).toLowerCase())).forEach(d => warn(`Organizer ${d} is listed more than once.`));
    CONFIG.ADMIN_EMAILS.forEach(a => {
      const row = orgs.find(o => String(o.email).trim().toLowerCase() === a);
      if (!row) warn(`Admin ${a} has no row in the Organizers tab, so they can't sign in. Add them in Manage organizers (Add an organizer manually).`);
      else if (row.active !== true) warn(`Admin ${a}: their Organizers row isn't active, so they can't sign in.`);
    });

    if (!wines.length) warn('No wines yet. Add this year\'s wines to the Wines tab.');
    else ok(wines.length + ' wine(s)');
    dupes_(wines.map(w => w.nationalWineId)).forEach(d => fail(`Wine ID "${d}" appears more than once in Wines.`));
    wines.filter(w => !w.nationalWineId).forEach(w => fail(`Wines row ${w._row} has no nationalWineId.`));

    // Slides
    const unmapped = wines.filter(w => !w.slideObjectId);
    if (deckId && wines.length) {
      if (unmapped.length) warn(`${unmapped.length} wine(s) have no slide: ${unmapped.map(w => w.nationalWineId).join(', ')}. ` +
        'Add "WINE: <id>" to its slides\' speaker notes (or run tagMasterDeck), then run buildSlideMap.');
      else ok('Every wine is mapped to a slide');
    }
  }

  // ---------- Master deck ----------
  if (deckId) {
    try {
      const deck = SlidesApp.openById(deckId);
      const slides = deck.getSlides();
      const ids = new Set(slides.map(s => s.getObjectId()));
      ok(`Master deck opens: "${deck.getName()}" (${slides.length} slides)`);
      if (tables.Wines) {
        const stale = tables.Wines.filter(w => slideIds_(w).some(id => !ids.has(id)));
        if (stale.length) warn(`${stale.length} wine(s) point to slides that no longer exist (${stale.map(w => w.nationalWineId).join(', ')}). Run buildSlideMap.`);
      }
    } catch (e) {
      fail('Cannot open the master deck with MASTER_DECK_ID. Check the ID and that ' + me + ' can edit it. (' + e.message + ')');
    }
  }

  // ---------- Drive folder for new files ----------
  const homeId = String(PROPS.getProperty('NTP_FOLDER_ID') || '').trim();
  if (!homeId) warn('NTP_FOLDER_ID not set — new folders and season sheets go to the root of My Drive. Set it to the ID of the NTP folder (e.g. NTP/NTP-2027 in the shared drive).');
  else {
    try {
      const home = DriveApp.getFolderById(homeId);
      if (home.isTrashed()) warn('NTP_FOLDER_ID points to a folder in the trash — new files go to My Drive.');
      else ok(`New files go to the Drive folder "${home.getName()}" (NTP_FOLDER_ID)`);
    } catch (e) { warn('NTP_FOLDER_ID cannot be opened (' + e.message + ') — new files go to My Drive. Check the ID and that ' + me + ' is a member of the shared drive.'); }
  }

  // ---------- Trigger ----------
  const handlers = ScriptApp.getProjectTriggers().map(t => t.getHandlerFunction());
  if (handlers.includes('recomputeNationalStats')) ok('National stats trigger installed');
  else warn('National stats trigger not installed — national averages won\'t update. Run installTriggers.');
  if (handlers.includes('processApprovals')) ok('Organizer approvals trigger installed');
  else warn('Organizer approvals trigger not installed — ticking "active" in the sheet won\'t email the new organizer. Run installTriggers.');
  if (handlers.includes('backupMasterSheet')) ok('Nightly backup trigger installed');
  else warn('Nightly backup trigger not installed — the master sheet isn\'t backed up. Run installTriggers.');
  const lastBackup = PROPS.getProperty('LAST_BACKUP_AT');
  if (!lastBackup) warn('No backup made yet. Run backupMasterSheet once to check it works.');
  else {
    const hours = (Date.now() - new Date(lastBackup).getTime()) / 3600000;
    if (hours > 48) warn(`Last backup was ${Math.round(hours / 24)} days ago (${lastBackup}). Check the backupMasterSheet trigger's executions.`);
    else ok(`Last backup ${Math.round(hours)} h ago, kept ${backupKeepDays_()} days, folder ${PROPS.getProperty('BACKUP_FOLDER_ID') || '?'}`);
  }

  // ---------- Email ----------
  try {
    const quota = MailApp.getRemainingDailyQuota();
    if (quota < 10) warn('Only ' + quota + ' emails left today — organizer sign-in codes may stop arriving.');
    else ok('Email quota left today: ' + quota);
  } catch (e) {
    fail('Email permission not granted. Run checkSetup again and approve the prompt.');
  }

  // ---------- Web app ----------
  const url = ScriptApp.getService().getUrl();
  if (!url) {
    fail('No web app deployment found. Deploy → New deployment → Web app → Execute as: Me, Who has access: Anyone.');
  } else {
    if (/\/dev$/.test(url)) ok('Web app is deployed. (Run from the editor, Google shows the /dev test URL — that is normal.)');
    else ok('Web app URL: ' + url);
    results.push('   → docs/js/config.js must use the /exec URL from Deploy → Manage deployments (starts script.google.com/macros/s/, ends /exec).');
    results.push('   → Never use a script.googleusercontent.com address — that is a one-time redirect and causes "Failed to fetch".');
    results.push('   → After changing src/: VS Code task "Push + update DEV web app" (⇧⌘B). A plain clasp push does not change what the web app runs.');
  }

  // ---------- Summary ----------
  const fails = results.filter(r => r.startsWith('❌')).length;
  const warns = results.filter(r => r.startsWith('⚠️')).length;
  results.push('');
  results.push(fails ? `RESULT: ${fails} problem(s) to fix, ${warns} warning(s).`
                     : warns ? `RESULT: working, with ${warns} warning(s).`
                             : 'RESULT: everything looks good.');
  console.log(results.join('\n'));
  return results;
}

function dupes_(arr) {
  const seen = new Set(), d = new Set();
  arr.filter(v => v !== '' && v != null).forEach(v => seen.has(String(v)) ? d.add(String(v)) : seen.add(String(v)));
  return [...d];
}

/**
 * Sign-in troubleshooter. Run from the editor, read the log.
 * Checks the Organizers row for the first ADMIN_EMAIL (change `email` below to test someone else),
 * then sends them a real test email.
 */
function checkSignIn() {
  const email = CONFIG.ADMIN_EMAILS[0] || '';   // ← or put another address here
  const log = [];
  log.push('Checking sign-in for: ' + email);
  const rows = readTable_('Organizers').filter(o => String(o.email).trim().toLowerCase() === email);
  if (!rows.length) log.push('❌ No Organizers row with this email.');
  rows.forEach(o => {
    log.push(`Row ${o._row}: email "${o.email}" chapterId "${o.chapterId}" active = ${JSON.stringify(o.active)} (${typeof o.active})`);
    if (String(o.email) !== String(o.email).trim()) log.push('❌ The email cell has extra spaces — retype it.');
    if (o.active !== true) log.push('❌ active is not TRUE — tick the checkbox. Without it no code is sent.');
    if (!findOne_('Chapters', c => c.chapterId === o.chapterId)) log.push('❌ chapterId is not in the Chapters tab.');
  });
  if (rows.length > 1) log.push('⚠️ More than one row for this email — delete the extras.');
  const cache = CacheService.getScriptCache();
  log.push('Code requests this hour: ' + (cache.get('rl:' + email) || 0) + ' of ' + CONFIG.MAX_CODE_REQUESTS_PER_HOUR);
  log.push('Email quota left today: ' + MailApp.getRemainingDailyQuota());
  try {
    sendMail_(email, 'Sign-in email test', 'If you can read this, the app can email you. Sent ' + new Date());
    log.push('✅ Test email sent — subject "' + CONFIG.EMAIL_SUBJECT_PREFIX + 'Sign-in email test". Check inbox AND spam.');
  } catch (e) {
    log.push('❌ Sending failed: ' + e.message);
  }
  console.log(log.join('\n'));
}
