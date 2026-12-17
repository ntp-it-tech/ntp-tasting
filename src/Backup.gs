/**
 * Backups of the master spreadsheet.
 *
 * backupMasterSheet() makes a full copy of the master sheet (every tab) in the Drive folder
 * Script Property BACKUP_FOLDER_ID ("NTP master backups (DEV|PROD)", made on first use, not shared),
 * named "NTP tasting Master backup <ENV> yyyy-MM-dd HHmm". Backups older than BACKUP_KEEP_DAYS
 * (Script Property, default 30) are moved to the Drive trash. installTriggers runs it every night (about 2 am).
 *
 * Run it by hand before anything risky (startNewSeason, big edits in the sheet).
 *
 * To restore: open the backup, check it, then either copy the damaged tab's rows back into the master,
 * or put the backup's ID into MASTER_SPREADSHEET_ID (the app then uses the backup as the master;
 * rename it and keep it out of the backup folder, or it will be trashed after BACKUP_KEEP_DAYS).
 */
const BACKUP_PREFIX_ = 'NTP tasting Master backup ';

function backupMasterSheet() {
  const env = CONFIG.ENVIRONMENT || 'DEV';
  const src = DriveApp.getFileById(String(CONFIG.MASTER_SPREADSHEET_ID || '').trim());
  const folder = backupFolder_();
  const stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HHmm');
  const copy = src.makeCopy(`${BACKUP_PREFIX_}${env} ${stamp}`, folder);
  PROPS.setProperty('LAST_BACKUP_AT', new Date().toISOString());
  const trashed = pruneBackups_(folder);
  console.log(`Backup made: "${copy.getName()}" ${copy.getUrl()}` +
    (trashed ? ` — ${trashed} backup(s) older than ${backupKeepDays_()} days moved to the trash` : ''));
  return copy.getId();
}

function backupKeepDays_() {
  const n = Number(PROPS.getProperty('BACKUP_KEEP_DAYS'));
  return n >= 1 ? Math.floor(n) : 30;
}

function backupFolder_() {
  const id = PROPS.getProperty('BACKUP_FOLDER_ID');
  if (id) { try { const f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) {} }
  const f = DriveApp.createFolder(`NTP master backups (${CONFIG.ENVIRONMENT || 'DEV'})`);
  PROPS.setProperty('BACKUP_FOLDER_ID', f.getId());
  return f;
}

/** Trash backups (only files named like ours, only in the backup folder) older than BACKUP_KEEP_DAYS. Never the newest. */
function pruneBackups_(folder) {
  const cutoff = Date.now() - backupKeepDays_() * 24 * 3600 * 1000;
  const files = [], it = folder.getFiles();
  while (it.hasNext()) {
    const f = it.next();
    if (f.getName().indexOf(BACKUP_PREFIX_) === 0) files.push(f);
  }
  files.sort((a, b) => b.getDateCreated() - a.getDateCreated());
  let n = 0;
  files.slice(1).forEach(f => { if (f.getDateCreated().getTime() < cutoff) { f.setTrashed(true); n++; } });
  return n;
}
