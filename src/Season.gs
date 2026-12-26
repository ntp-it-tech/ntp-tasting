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
    const c = copySpreadsheetToNtpFolder_(oldId, newName);
    emptyTabsExcept_(c, SEASON_CARRY_OVER);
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
    ntpFolder_() ? `  (in the Drive folder NTP_FOLDER_ID: ${ntpFolder_().getName()} — for a new year's folder, change NTP_FOLDER_ID first)`
                 : `  (it is in the root of My Drive — set Script Property NTP_FOLDER_ID so new files go to the NTP folder)`,
    `Archive (${oldYear}): ${old.getName()}  ${old.getUrl()}  — saved as Script Property ARCHIVE_${oldYear}`,
    `Carried over: ${kept}. Everything else starts empty; organizers sign in again with a new code.`,
    open.length ? `Note: ${open.length} tasting(s) were still open and are now only in the archive.` : '',
    `Next: follow the Season checklist (admin manual, Section 8): wines (Manage wines), theme quiz (Manage quiz), slide deck (tagMasterDeck), Script Property SCORE_SHEET_THEME = "NTP ${newYear}", clear old presentations, checkSetup.`,
    `Sharing: the copy is not shared with anyone — share it as you did the old one if others need it.`,
    `To undo: set MASTER_SPREADSHEET_ID back to ${oldId}.`,
  ].filter(Boolean).join('\n'));
}

/** Empty every SHEETS tab of spreadsheet ss except those in keep (header rows stay). */
function emptyTabsExcept_(ss, keep) {
  Object.keys(SHEETS).filter(name => !keep.includes(name)).forEach(name => {
    const sh = ss.getSheetByName(name);
    if (sh && sh.getMaxRows() > 1) {
      sh.getRange(2, 1, sh.getMaxRows() - 1, sh.getMaxColumns()).clearContent().clearDataValidations();
    }
  });
  SpreadsheetApp.flush();
}

/**
 * ONE TIME, in the PROD project: make PROD's own master sheet from DEV's.
 * Before running: in PROD's Script Properties set ENVIRONMENT = PROD and COPY_FROM_SPREADSHEET_ID = the DEV
 * master sheet's ID. Leave MASTER_SPREADSHEET_ID unset — this function sets it.
 * Keeps Chapters, Organizers, Members and Wines; empties tastings, tasters, scores, stats, sessions and orders.
 */
function createProdMasterFromDev() {
  if (String(PROPS.getProperty('ENVIRONMENT') || '').toUpperCase() !== 'PROD')
    throw new Error('Run this only in the PROD project, with Script Property ENVIRONMENT = PROD.');
  if (PROPS.getProperty('MASTER_SPREADSHEET_ID'))
    throw new Error('MASTER_SPREADSHEET_ID is already set — PROD already has a master sheet. Nothing done.');
  const srcId = String(PROPS.getProperty('COPY_FROM_SPREADSHEET_ID') || '').trim();
  if (!srcId) throw new Error('Set Script Property COPY_FROM_SPREADSHEET_ID to the DEV master sheet ID first.');

  const src = SpreadsheetApp.openById(srcId);
  const copy = copySpreadsheetToNtpFolder_(srcId, 'NTP tasting Master (PROD)');
  const keep = ['Chapters', 'Organizers', 'Members', 'Wines'];
  emptyTabsExcept_(copy, keep);
  PROPS.setProperty('MASTER_SPREADSHEET_ID', copy.getId());
  PROPS.deleteProperty('COPY_FROM_SPREADSHEET_ID');
  const counts = keep.map(n => { const sh = copy.getSheetByName(n); return `${n}: ${sh ? Math.max(0, sh.getLastRow() - 1) : 0}`; }).join(', ');
  console.log([
    `PROD master sheet created: ${copy.getName()}  ${copy.getUrl()}`,
    `Copied from DEV: ${counts} row(s). Everything else is empty.`,
    'MASTER_SPREADSHEET_ID is set; COPY_FROM_SPREADSHEET_ID removed.',
    'Next: run setupMasterSheets, then installTriggers, then checkSetup.',
    'Review Chapters/Organizers for test rows you do not want in PROD (TEST-… chapters, test organizers).',
  ].join('\n'));
}
