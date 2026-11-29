/**
 * Db.gs — tiny helpers that treat each sheet as a table of objects.
 */

function ss_() {
  return SpreadsheetApp.openById(CONFIG.MASTER_SPREADSHEET_ID);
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
  return values
    .filter(r => r.some(v => v !== ''))
    .map((r, i) => {
      const o = { _row: i + 2 };
      headers.forEach((h, j) => o[h] = r[j]);
      return o;
    });
}

function findRows_(name, predicate) {
  return readTable_(name).filter(predicate);
}

function findOne_(name, predicate) {
  return readTable_(name).find(predicate) || null;
}

/** Append objects as rows, in header order. */
function appendRows_(name, objects) {
  if (!objects.length) return;
  const sh = sheet_(name);
  const headers = SHEETS[name];
  const rows = objects.map(o => headers.map(h => o[h] === undefined ? '' : o[h]));
  sh.getRange(sh.getLastRow() + 1, 1, rows.length, headers.length).setValues(rows);
}

/** Update one cell of an existing row (row object from readTable_). */
function updateCell_(name, rowObj, field, value) {
  const col = SHEETS[name].indexOf(field) + 1;
  if (col < 1) throw new Error('Unknown field ' + field);
  sheet_(name).getRange(rowObj._row, col).setValue(value);
}

/** Delete rows matching predicate (bottom-up so row numbers stay valid). */
function deleteRows_(name, predicate) {
  const sh = sheet_(name);
  readTable_(name).filter(predicate).map(r => r._row)
    .sort((a, b) => b - a)
    .forEach(row => sh.deleteRow(row));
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

function randomDigits_(n) {
  let s = '';
  for (let i = 0; i < n; i++) s += Math.floor(Math.random() * 10);
  return s;
}
