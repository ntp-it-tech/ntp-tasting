/**
 * Season.gs — start a new NTP season with a fresh master spreadsheet. Run once a year from the
 * Apps Script editor (not from the web pages), after the last chapter's tasting of the season.
 *
 *   startNewSeason()       refuses while any tasting is still open for scoring
 *   startNewSeasonForce()  same, but goes ahead anyway (open tastings vanish from the app;
 *                          their data stays in the archive sheet)
 *
 * What it does:
 *  1. Copies the current master sheet → "NTP tasting Master <year>" (keeps tabs, formatting, columns).
 *  2. In the copy, keeps Chapters, Organizers and Members; empties Events, EventWines, Tasters, Scores,
 *     NationalStats, Sessions and Wines (headers stay).
 *  3. Saves the old sheet's ID as Script Property ARCHIVE_<old year>, then points MASTER_SPREADSHEET_ID
 *     at the new sheet. The old sheet is left untouched as the archive.
 * To undo: paste the old ID (ARCHIVE_<year>) back into MASTER_SPREADSHEET_ID.
 */

/** Tabs whose rows carry into the new season. Everything else in SHEETS starts empty. */
const SEASON_CARRY_OVER = ['Chapters', 'Organizers', 'Members'];

function startNewSeason()      { startNewSeason_(false); }
function startNewSeasonForce() { startNewSeason_(true); }

function startNewSeason_(force) {
  const oldId = String(CONFIG.MASTER_SPREADSHEET_ID || '').trim();
  const old = ss_();
  const events = readTable_('Events');

  const open = events.filter(e => e.status === CONFIG.STATUS.OPEN);
  if (open.length && !force) {
    throw new Error(`${open.length} tasting(s) still open for scoring: ` +
      open.map(e => `${e.chapterId} ${dateStr_(e.date)}`).join(', ') +
      '. Close them first, or run startNewSeasonForce to switch anyway.');
  }

  // Season years: the old one from its latest tasting date (or this year), the new one is the next.
  const years = events.map(e => e.date instanceof Date ? e.date.getFullYear() : Number(String(e.date).slice(0, 4)))
                      .filter(y => y > 2000);
  const oldYear = years.length ? Math.max(...years) : new Date().getFullYear();
  const newYear = oldYear + 1;
  const newName = 'NTP tasting Master ' + newYear;
  if (PROPS.getProperty('ARCHIVE_' + oldYear)) {
    throw new Error(`ARCHIVE_${oldYear} already exists — a new season seems to have been started already. ` +
      'Check Script Properties before running this again.');
  }

  const copy = withLock_(() => {
    const c = old.copy(newName);
    Object.keys(SHEETS).filter(name => !SEASON_CARRY_OVER.includes(name)).forEach(name => {
      const sh = c.getSheetByName(name);
      if (sh && sh.getMaxRows() > 1) {
        sh.getRange(2, 1, sh.getMaxRows() - 1, sh.getMaxColumns()).clearContent().clearDataValidations();
      }
    });
    SpreadsheetApp.flush();
    PROPS.setProperty('ARCHIVE_' + oldYear, oldId);
    PROPS.setProperty('MASTER_SPREADSHEET_ID', c.getId());
    return c;
  });
  CacheService.getScriptCache().remove('national');

  const kept = SEASON_CARRY_OVER.map(n => {
    const sh = copy.getSheetByName(n);
    return `${n}: ${sh ? Math.max(0, sh.getLastRow() - 1) : 0} row(s)`;
  }).join(', ');
  console.log([
    `New season ${newYear} started.`,
    `New master sheet: ${newName}  ${copy.getUrl()}`,
    `  (it is in the root of ntp-it's My Drive — move it next to the old one if you like)`,
    `Archive (${oldYear}): ${old.getName()}  ${old.getUrl()}  — saved as Script Property ARCHIVE_${oldYear}`,
    `Carried over: ${kept}. Everything else starts empty; organizers sign in again with a new code.`,
    open.length ? `Note: ${open.length} tasting(s) were still open and are now only in the archive.` : '',
    `Next: enter the ${newYear} wines (organizer page → Manage wines, as admin), then run buildSlideMap after the deck is ready.`,
    `Sharing: the copy is not shared with anyone — share it as you did the old one if others need it.`,
    `To undo: set MASTER_SPREADSHEET_ID back to ${oldId}.`,
  ].filter(Boolean).join('\n'));
}
