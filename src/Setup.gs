/**
 * Setup.gs — run these by hand from the Apps Script editor (Run menu).
 */

/** Creates any missing tabs with header rows, and adds new columns at the end of existing tabs. Safe to re-run. */
function setupMasterSheets() {
  const ss = ss_();
  Object.keys(SHEETS).forEach(name => {
    const want = SHEETS[name];
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    if (sh.getLastRow() === 0) {
      sh.getRange(1, 1, 1, want.length).setValues([want]).setFontWeight('bold');
      sh.setFrozenRows(1);
      return;
    }
    const have = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String).filter(h => h !== '');
    const isPrefix = have.every((h, i) => want[i] === h);
    if (!isPrefix) { console.warn(`Tab "${name}" headers don't match Config.gs — not touching it. Run checkSetup.`); return; }
    if (have.length < want.length) {
      const extra = want.slice(have.length);
      sh.getRange(1, have.length + 1, 1, extra.length).setValues([extra]).setFontWeight('bold');
      console.log(`Tab "${name}": added column(s) ${extra.join(', ')}`);
    }
  });
  Object.keys(CHECKBOX_COLUMNS).forEach(name => tidyCheckboxes_(ss.getSheetByName(name), name));
  ensureSurveyTabs_();   // SurveyTally's formulas (Survey.gs)
  console.log('Sheets ready');
}

/**
 * Checkboxes on rows with data; nothing on empty rows. (An unticked checkbox on an empty row
 * is FALSE, which made the app treat ~1000 empty rows as real ones.)
 */
function tidyCheckboxes_(sh, name) {
  const maxRows = sh.getMaxRows();
  if (maxRows < 2) return;
  const headers = SHEETS[name];
  const values = sh.getRange(2, 1, maxRows - 1, headers.length).getValues();
  CHECKBOX_COLUMNS[name].forEach(h => {
    const col = headers.indexOf(h);
    const letter = String.fromCharCode(65 + col);
    const rules = sh.getRange(2, col + 1, maxRows - 1, 1).getDataValidations();
    const clear = [], add = [];
    values.forEach((r, i) => {
      const a1 = letter + (i + 2);
      const empty = r.every((v, j) => j === col || v === '');
      if (empty && (r[col] !== '' || rules[i][0])) clear.push(a1);
      else if (!empty && !rules[i][0]) add.push(a1);
    });
    if (clear.length) sh.getRangeList(clear).clearDataValidations().clearContent();
    if (add.length) sh.getRangeList(add).insertCheckboxes();   // keeps existing TRUE/FALSE values
    if (clear.length) console.log(`Tab "${name}": removed ${clear.length} checkbox(es) from empty rows`);
  });
}

/** Every 10 minutes: recompute national stats, and welcome organizers approved in the sheet. Run once (safe to re-run). */
function installTriggers() {
  const handlers = ['recomputeNationalStats', 'processApprovals'];
  ScriptApp.getProjectTriggers()
    .filter(t => handlers.includes(t.getHandlerFunction()))
    .forEach(t => ScriptApp.deleteTrigger(t));
  handlers.forEach(h => ScriptApp.newTrigger(h).timeBased().everyMinutes(10).create());
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'backupMasterSheet')
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('backupMasterSheet').timeBased().everyDays(1).atHour(2).create();   // Backup.gs
  console.log('Triggers installed: ' + handlers.join(', ') + ' (every 10 min), backupMasterSheet (nightly, about 2 am)');
}

/** Delete expired organizer sessions. Optional: add a daily trigger for it. */
function cleanupSessions() {
  withLock_(() => deleteRows_('Sessions', s => new Date(s.expires) < new Date()));
}
