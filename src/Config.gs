/**
 * Config.gs — constants and settings.
 *
 * IDs are NOT hard-coded. Set them once in the Apps Script editor:
 *   Project Settings → Script Properties
 *     MASTER_SPREADSHEET_ID   the master spreadsheet
 *     MASTER_DECK_ID          the master Google Slides deck (all wines)
 *     ADMIN_EMAIL             you (gets notices, can do anything)
 * This keeps IDs out of the public GitHub repo.
 */

const PROPS = PropertiesService.getScriptProperties();

const CONFIG = {
  get MASTER_SPREADSHEET_ID() { return PROPS.getProperty('MASTER_SPREADSHEET_ID'); },
  get MASTER_DECK_ID()        { return PROPS.getProperty('MASTER_DECK_ID'); },
  get ADMIN_EMAIL()           { return PROPS.getProperty('ADMIN_EMAIL'); },

  // Scoring scale (AWS 20-point scale by default — change if needed)
  SCORE_MIN: 0,
  SCORE_MAX: 20,

  // Organizer sign-in
  CODE_TTL_SECONDS: 10 * 60,        // emailed code valid 10 minutes
  SESSION_DAYS: 30,                 // organizer stays signed in 30 days
  MAX_CODE_REQUESTS_PER_HOUR: 5,

  // Caching
  CHAPTER_STATS_CACHE_SECONDS: 30,
  NATIONAL_STATS_CACHE_SECONDS: 600,

  // Event statuses
  STATUS: { SETUP: 'setup', OPEN: 'open', CLOSED: 'closed', REVEALED: 'revealed' },

  // Access levels per chapter (see Chapters sheet "accessLevel")
  ACCESS: { LINK: 1, LINK_PIN: 2, ROSTER: 3 },
};

/** Sheet (tab) names and their header rows. Setup.gs creates these. */
const SHEETS = {
  Chapters:      ['chapterId', 'name', 'accessLevel', 'active'],
  Organizers:    ['email', 'chapterId', 'name', 'active'],
  Sessions:      ['token', 'email', 'expires'],
  Wines:         ['nationalWineId', 'name', 'producer', 'region', 'vintage', 'price', 'slideObjectId'],
  Events:        ['eventId', 'chapterId', 'date', 'status', 'joinToken', 'pin', 'createdBy', 'createdAt'],
  EventWines:    ['eventId', 'position', 'nationalWineId'],
  Members:       ['memberId', 'chapterId', 'name', 'email', 'memberToken'],
  Tasters:       ['eventId', 'tasterId', 'displayName', 'memberId'],
  Scores:        ['eventId', 'nationalWineId', 'tasterId', 'score', 'timestamp', 'source'],
  NationalStats: ['nationalWineId', 'n', 'mean', 'median', 'stdev', 'updated'],
};
