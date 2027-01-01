/**
 * Clear.gs — wipe test clutter from this server's master sheet (NTP admin, "Clear test data…" on the organizer page).
 *
 * Removes:  every tasting (Events, EventWines, Tasters, Scores), quiz answers and tastings' own quiz questions,
 *           NationalStats, Orders, Members, every chapter (Chapters tab emptied), all sign-ins except the admin's
 *           own, test organizers (awsntptesting…@gmail.com, ntptest+…@example.com), the tastings' presentation copies.
 * Keeps:    Wines, the national quiz questions, every other organizer — with NO chapter (chapterId emptied),
 *           so the admin gives each one a chapter again in Manage organizers.
 * A backup of the whole master sheet is made first (backupMasterSheet); if that fails, nothing is cleared.
 *
 * Two steps: { preview: true } returns the counts; { confirm: 'CLEAR' } does it.
 */

const CLEAR_TEST_ORGANIZER_ = [/^awsntptesting(\+[^@]*)?@gmail\.com$/i, /^ntptest\+[^@]*@example\.com$/i];
const CLEAR_ALL_TABS_ = ['Events', 'EventWines', 'Tasters', 'Scores', 'QuizAnswers', 'NationalStats', 'Orders', 'Members', 'Chapters'];

function adminClearData(p, ctx) {
  requireAdmin_(ctx);
  const me = lower_(ctx.organizer.email), myToken = ctx.organizer.token;
  const isTestOrg = o => {
    const e = lower_(o.email);
    return e !== me && !isAdminEmail_(e) && CLEAR_TEST_ORGANIZER_.some(re => re.test(e));
  };

  const plan = () => {
    const counts = {};
    CLEAR_ALL_TABS_.forEach(t => counts[t] = readTable_(t).length);
    const orgs = readTable_('Organizers');
    counts.ownQuizQuestions = readTable_('QuizQuestions').filter(q => q.eventId).length;
    counts.sessions = readTable_('Sessions').filter(s => s.token !== myToken).length;
    counts.testOrganizers = orgs.filter(isTestOrg).map(o => String(o.email));
    counts.organizersKept = orgs.filter(o => !isTestOrg(o)).length;
    return counts;
  };

  if (p.preview) return Object.assign({ env: CONFIG.ENVIRONMENT || 'DEV' }, plan());
  if (String(p.confirm || '').trim().toUpperCase() !== 'CLEAR') throw new AppError('Type CLEAR to confirm');

  let backupId;
  try { backupId = backupMasterSheet(); }
  catch (e) { console.error('adminClearData backup failed: ' + e); throw new AppError('The backup failed, so nothing was cleared. Try again, or run backupMasterSheet in the editor.'); }

  const removedTokens = [];
  const done = withLock_(() => {
    const counts = plan();
    CLEAR_ALL_TABS_.forEach(clearTab_);
    rewriteTab_('QuizQuestions', readTable_('QuizQuestions').filter(q => !q.eventId));
    const sessions = readTable_('Sessions');
    sessions.filter(s => s.token !== myToken).forEach(s => removedTokens.push(String(s.token)));
    rewriteTab_('Sessions', sessions.filter(s => s.token === myToken));
    const kept = readTable_('Organizers').filter(o => !isTestOrg(o)).map(o => Object.assign(o, { chapterId: '' }));
    rewriteTab_('Organizers', kept);
    if (ss_().getSheetByName('SurveyAnswers'))   // test addresses' survey answers (Survey.gs); real organizers' stay
      rewriteTab_('SurveyAnswers', readTable_('SurveyAnswers').filter(r => !isTrue_(r.isTest)));
    SpreadsheetApp.flush();
    return counts;
  });

  // Signed-in pages keep a session in the cache for up to 5 minutes: drop the removed ones now.
  const cache = CacheService.getScriptCache();
  for (let i = 0; i < removedTokens.length; i += 100) cache.removeAll(removedTokens.slice(i, i + 100).map(t => 'sess:' + t));
  cache.remove('quizNat');
  done.presentations = trashAllPresentations_();
  done.backupUrl = 'https://docs.google.com/spreadsheets/d/' + backupId + '/edit';
  console.log(`adminClearData by ${ctx.organizer.email} on ${CONFIG.ENVIRONMENT}: ${JSON.stringify(done)}`);
  return Object.assign({ cleared: true }, done);
}

/** Empty a tab below its header row. */
function clearTab_(name) {
  const sh = sheet_(name);
  if (sh.getMaxRows() > 1) sh.getRange(2, 1, sh.getMaxRows() - 1, sh.getMaxColumns()).clearContent().clearDataValidations();
}

/** Replace a tab's rows with these (row objects from readTable_); checkboxes are put back by appendRows_. */
function rewriteTab_(name, rows) {
  clearTab_(name);
  appendRows_(name, rows);
}

/** Trash every file in the chapter presentations folder (the folder itself stays). */
function trashAllPresentations_() {
  const id = PROPS.getProperty('PRESENTATION_FOLDER_ID');
  if (!id) return 0;
  try {
    let n = 0;
    const it = DriveApp.getFolderById(id).getFiles();
    while (it.hasNext()) { const f = it.next(); if (!f.isTrashed()) { f.setTrashed(true); n++; } }
    return n;
  } catch (e) { console.warn('trashAllPresentations_: ' + e); return 0; }
}
