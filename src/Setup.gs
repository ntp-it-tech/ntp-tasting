/**
 * Setup.gs — run these by hand from the Apps Script editor (Run menu).
 */

/** Creates any missing tabs in the master spreadsheet with header rows. Safe to re-run. */
function setupMasterSheets() {
  const ss = ss_();
  Object.keys(SHEETS).forEach(name => {
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    if (sh.getLastRow() === 0) {
      sh.getRange(1, 1, 1, SHEETS[name].length).setValues([SHEETS[name]]).setFontWeight('bold');
      sh.setFrozenRows(1);
    }
  });
  console.log('Sheets ready');
}

/** Recompute national stats every 10 minutes. Run once. */
function installTriggers() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'recomputeNationalStats')
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('recomputeNationalStats').timeBased().everyMinutes(10).create();
  console.log('Trigger installed');
}

/** Delete expired organizer sessions. Optional: add a daily trigger for it. */
function cleanupSessions() {
  withLock_(() => deleteRows_('Sessions', s => new Date(s.expires) < new Date()));
}
