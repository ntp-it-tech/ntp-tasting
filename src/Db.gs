/**
 * Db.gs — tiny helpers that treat each sheet as a table of objects.
 */

function ss_() {
  const id = String(CONFIG.MASTER_SPREADSHEET_ID || '').trim();
  if (!id) throw new Error('Script Property MASTER_SPREADSHEET_ID is missing (Project Settings → Script Properties)');
  if (/[\/\s]/.test(id)) throw new Error('MASTER_SPREADSHEET_ID should be just the ID, not the full URL: ' + id);
  return SpreadsheetApp.openById(id);
}

function sheet_(name) {
  const sh = ss_().getSheetByName(name);
  if (!sh) throw new Error('Missing sheet: ' + name + ' (run setupMasterSheets)');
  return sh;
}

/** All rows of a sheet as objects keyed by header. */
function readTable_(name) {
  const values = sheet_(name).getDataRange().getValues();
  const headers = values.shift();
  // Number rows BEFORE skipping blanks, so _row is the real sheet row even when there are
  // empty rows in between. (Filtering first shifted _row and made updates/deletes hit the wrong row.)
  return values
    .map((r, i) => ({ r, row: i + 2 }))
    .filter(x => !isBlankRow_(x.r))
    .map(x => {
      const o = { _row: x.row };
      headers.forEach((h, j) => o[h] = x.r[j]);
      return o;
    });
}

/** A row is blank if every cell is empty or an unticked checkbox (FALSE). */
function isBlankRow_(r) {
  return r.every(v => v === '' || v === false);
}

/** Last row that holds real data. Not sh.getLastRow(): unticked checkboxes count as content there. */
function lastDataRow_(sh) {
  const values = sh.getDataRange().getValues();
  for (let i = values.length - 1; i > 0; i--) if (!isBlankRow_(values[i])) return i + 1;
  return 1;
}

function findRows_(name, predicate) {
  return readTable_(name).filter(predicate);
}

function findOne_(name, predicate) {
  return readTable_(name).find(predicate) || null;
}

/** Append objects as rows, in header order. Columns listed in CHECKBOX_COLUMNS get checkboxes. */
function appendRows_(name, objects) {
  if (!objects.length) return;
  const sh = sheet_(name);
  const headers = SHEETS[name];
  const rows = objects.map(o => headers.map(h => o[h] === undefined ? '' : o[h]));
  const first = lastDataRow_(sh) + 1;
  sh.getRange(first, 1, rows.length, headers.length).setValues(rows);
  (CHECKBOX_COLUMNS[name] || []).forEach(h =>
    sh.getRange(first, headers.indexOf(h) + 1, rows.length, 1).insertCheckboxes());
}

/**
 * Add any of SHEETS[name]'s trailing columns the tab doesn't have yet (what setupMasterSheets does, for one tab).
 * Used before writing a new column's value: readTable_ goes by the sheet's own header row, so a value written
 * under a missing header would be read back as nothing. Refuses if the existing headers don't match Config.gs.
 */
function ensureColumns_(name) {
  const sh = sheet_(name), want = SHEETS[name];
  const have = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String).filter(h => h !== '');
  if (have.length >= want.length) return;
  if (!have.every((h, i) => want[i] === h)) throw new Error(`Tab "${name}" headers don't match Config.gs. Run checkSetup.`);
  const extra = want.slice(have.length);
  sh.getRange(1, have.length + 1, 1, extra.length).setValues([extra]).setFontWeight('bold');
  console.log(`Tab "${name}": added column(s) ${extra.join(', ')}`);
}

/** Update one cell of an existing row (row object from readTable_). */
function updateCell_(name, rowObj, field, value) {
  const col = SHEETS[name].indexOf(field) + 1;
  if (col < 1) throw new Error('Unknown field ' + field);
  const sh = sheet_(name);
  // A column added in Config.gs but not yet in the sheet would be written blind and read back as missing.
  if (sh.getRange(1, col).getValue() !== field)
    throw new AppError(`The ${name} tab has no "${field}" column yet. Run setupMasterSheets in the Apps Script editor.`);
  sh.getRange(rowObj._row, col).setValue(value);
}

/** Update several fields of an existing row in one write (row object from readTable_). */
function updateRow_(name, rowObj, changes) {
  const headers = SHEETS[name];
  const merged = Object.assign({}, rowObj, changes);
  sheet_(name).getRange(rowObj._row, 1, 1, headers.length)
    .setValues([headers.map(h => merged[h] === undefined ? '' : merged[h])]);
}

/** Delete rows matching predicate (bottom-up so row numbers stay valid). */
/** Delete matching rows, bottom up, one call per run of adjacent rows. Returns how many were deleted. */
function deleteRows_(name, predicate) {
  const sh = sheet_(name);
  const rows = readTable_(name).filter(predicate).map(r => r._row).sort((a, b) => b - a);
  // Sheets refuses to delete every row below the frozen header ("not possible to delete all non-frozen rows"),
  // e.g. deleting the only tasting after Clear test data. Keep one blank row at the bottom.
  if (rows.length && rows.length >= sh.getMaxRows() - sh.getFrozenRows()) sh.insertRowAfter(sh.getMaxRows());
  for (let i = 0; i < rows.length; ) {
    let j = i;
    while (j + 1 < rows.length && rows[j + 1] === rows[j] - 1) j++;
    sh.deleteRows(rows[j], j - i + 1);   // rows[j] is the top of this run
    i = j + 1;
  }
  return rows.length;
}

/** Run fn while holding the script lock (prevents simultaneous writes colliding). */
function withLock_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new AppError('Server busy — please try again');
  try { return fn(); } finally { lock.releaseLock(); }
}

function randomToken_(len) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  let out = '';
  const bytes = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  for (let i = 0; i < len; i++) {
    out += chars[parseInt(bytes.substr((i * 2) % bytes.length, 2), 16) % chars.length];
  }
  return out;
}

/** Sheets turns "0427" into 427; always read a PIN back as 4 digits. */
function pinStr_(v) {
  return String(v === undefined || v === null ? '' : v).trim().padStart(4, '0');
}

/** Sheets turns "2026-12-05" into a Date; always hand dates out as yyyy-MM-dd. */
function dateStr_(v) {
  return v instanceof Date ? Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd') : String(v || '');
}

function randomDigits_(n) {
  let s = '';
  for (let i = 0; i < n; i++) s += Math.floor(Math.random() * 10);
  return s;
}

/**
 * Drive folder where the app puts what it creates (backup and presentation folders, new season / PROD master
 * sheets, temporary kit copies): Script Property NTP_FOLDER_ID, e.g. the shared drive's NTP/NTP-2027.
 * Unset or unreadable → null, and new files go to the root of the script owner's My Drive as before.
 */
function ntpFolder_() {
  const id = String(PROPS.getProperty('NTP_FOLDER_ID') || '').trim();
  if (!id) return null;
  try { const f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) {}
  console.warn(`NTP_FOLDER_ID ${id} cannot be opened (wrong ID, trashed, or no access) — using My Drive instead.`);
  return null;
}

/** New Drive folder inside ntpFolder_() (or My Drive). */
function newNtpFolder_(name) {
  const home = ntpFolder_();
  return home ? home.createFolder(name) : DriveApp.createFolder(name);
}

/** Copy a spreadsheet into ntpFolder_() (or My Drive) and return it as a Spreadsheet. */
function copySpreadsheetToNtpFolder_(id, name) {
  const home = ntpFolder_();
  const file = home ? DriveApp.getFileById(id).makeCopy(name, home) : DriveApp.getFileById(id).makeCopy(name);
  return SpreadsheetApp.openById(file.getId());
}
