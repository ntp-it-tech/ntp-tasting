/**
 * Config.gs — constants and settings.
 *
 * IDs are NOT hard-coded. Set them once in the Apps Script editor:
 *   Project Settings → Script Properties
 *     MASTER_SPREADSHEET_ID   the master spreadsheet
 *     MASTER_DECK_ID          the master Google Slides deck (all wines)
 *     ADMIN_EMAIL             you (gets notices, can do anything, approves organizers)
 *     ENVIRONMENT             DEV or PROD
 *     ORGANIZER_PAGE_URL      full URL of organizer.html, used as the link in emails (optional)
 * This keeps IDs out of the public GitHub repo.
 */

const PROPS = PropertiesService.getScriptProperties();

const CONFIG = {
  get MASTER_SPREADSHEET_ID() { return PROPS.getProperty('MASTER_SPREADSHEET_ID'); },
  get MASTER_DECK_ID()        { return PROPS.getProperty('MASTER_DECK_ID'); },
  get ADMIN_EMAIL()           { return PROPS.getProperty('ADMIN_EMAIL'); },
  get ENVIRONMENT()           { return PROPS.getProperty('ENVIRONMENT'); },
  get ORGANIZER_PAGE_URL()    { return String(PROPS.getProperty('ORGANIZER_PAGE_URL') || '').trim(); },

  // Scoring scale (AWS 20-point scale by default — change if needed)
  SCORE_MIN: 0,
  SCORE_MAX: 20,

  // Organizer sign-in
  CODE_TTL_SECONDS: 10 * 60,        // emailed code valid 10 minutes
  SESSION_DAYS: 30,                 // organizer stays signed in 30 days
  MAX_CODE_REQUESTS_PER_HOUR: 5,
  SUPPORT_URL: 'https://ntp-it.on.spiceworks.com',  // NTP-IT help desk, shown to people who need help
  EMAIL_SUBJECT_PREFIX: '[NTP-IT] ',

  // Test chapters: chapterIds starting with TEST_PREFIX are private sandboxes, hidden from the request form.
  // NEW_TEST_CHAPTER is the request/approve value meaning "create a private test chapter for this person".
  TEST_PREFIX: 'TEST',
  NEW_TEST_CHAPTER: '__NEW_TEST__',
  MAX_ACCESS_REQUESTS_PER_HOUR: 30, // organizer access requests, all emails together

  // Caching
  CHAPTER_STATS_CACHE_SECONDS: 30,
  NATIONAL_STATS_CACHE_SECONDS: 600,

  // Event statuses
  STATUS: { SETUP: 'setup', OPEN: 'open', CLOSED: 'closed', REVEALED: 'revealed' },

  // Access levels per chapter (see Chapters sheet "accessLevel")
  ACCESS: { LINK: 1, LINK_PIN: 2, ROSTER: 3 },
};

/** Sheet (tab) names and their header rows. Setup.gs creates these.
 *  New columns may be ADDED AT THE END (then run setupMasterSheets); never rename or reorder. */
const SHEETS = {
  Chapters:      ['chapterId', 'name', 'accessLevel', 'active'],
  Organizers:    ['email', 'chapterId', 'name', 'active', 'requestedAt', 'approvedAt', 'note'],
  Sessions:      ['token', 'email', 'expires'],
  Wines:         ['nationalWineId', 'name', 'producer', 'region', 'vintage', 'price', 'slideObjectId'],
  Events:        ['eventId', 'chapterId', 'date', 'status', 'joinToken', 'pin', 'createdBy', 'createdAt', 'currentPosition', 'revealedWines'],
  EventWines:    ['eventId', 'position', 'nationalWineId'],
  Members:       ['memberId', 'chapterId', 'name', 'email', 'memberToken'],
  Tasters:       ['eventId', 'tasterId', 'displayName', 'memberId', 'isJudge'],
  Scores:        ['eventId', 'nationalWineId', 'tasterId', 'score', 'timestamp', 'source'],
  NationalStats: ['nationalWineId', 'n', 'mean', 'median', 'stdev', 'updated', 'judgeN', 'judgeMean'],
};

/** TRUE/FALSE columns shown as checkboxes, only on rows that hold data (empty rows stay empty). */
const CHECKBOX_COLUMNS = {
  Chapters:   ['active'],
  Organizers: ['active'],
  Tasters:    ['isJudge'],
};
