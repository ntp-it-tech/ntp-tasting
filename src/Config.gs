/**
 * Config.gs — constants and settings.
 *
 * IDs are NOT hard-coded. Set them once in the Apps Script editor:
 *   Project Settings → Script Properties
 *     MASTER_SPREADSHEET_ID   the master spreadsheet
 *     MASTER_DECK_ID          the master Google Slides deck (all wines)
 *     ADMIN_EMAIL             the admin(s): one address, or several separated by commas. Each gets the admin
 *                             screens and the admin notice emails; each also needs an active Organizers row
 *     ENVIRONMENT             DEV or PROD
 *     ORGANIZER_PAGE_URL      full URL of organizer.html, used as the link in emails (optional)
 *     HELP_CONTACT            where people get help: an email address or a web address (help desk). Shown as the
 *                             "Need help?" link on the sign-in page and in the "Not approved" email (optional)
 *     ORGANIZER_SIGNUP_URL    the WordPress Organizer Registration page (MemberPress). New organizers register there;
 *                             the sign-in page links to it and "Not approved" emails name it (optional)
 * This keeps IDs out of the public GitHub repo.
 */

const PROPS = PropertiesService.getScriptProperties();

const CONFIG = {
  get MASTER_SPREADSHEET_ID() { return PROPS.getProperty('MASTER_SPREADSHEET_ID'); },
  get MASTER_DECK_ID()        { return PROPS.getProperty('MASTER_DECK_ID'); },
  get ADMIN_EMAIL()           { return PROPS.getProperty('ADMIN_EMAIL'); },
  /** ADMIN_EMAIL as a list of lower-case addresses (commas, semicolons or spaces between them). */
  get ADMIN_EMAILS()          { return String(PROPS.getProperty('ADMIN_EMAIL') || '').split(/[\s,;]+/).map(e => e.trim().toLowerCase()).filter(Boolean); },
  get ENVIRONMENT()           { return PROPS.getProperty('ENVIRONMENT'); },
  // "Theme" on the printed Wine Evaluation Chart. Script Property SCORE_SHEET_THEME overrides (e.g. next season).
  get SCORE_SHEET_THEME()     { return PROPS.getProperty('SCORE_SHEET_THEME') || 'NTP 2027'; },
  // Links in emails. On DEV they carry ?server=dev: the live page talks to PROD, so a plain link from a DEV email
  // opened PROD's Manage organizers / sign-in (found Dec 31 2026).
  get ORGANIZER_PAGE_URL() {
    const url = String(PROPS.getProperty('ORGANIZER_PAGE_URL') || '').trim();
    if (!url || PROPS.getProperty('ENVIRONMENT') !== 'DEV' || /[?&]server=/.test(url)) return url;
    const [base, hash] = url.split('#');
    return base + (base.includes('?') ? '&' : '?') + 'server=dev' + (hash !== undefined ? '#' + hash : '');
  },
  get HELP_CONTACT()          { return String(PROPS.getProperty('HELP_CONTACT') || '').trim(); },
  get ORGANIZER_SIGNUP_URL()  { return String(PROPS.getProperty('ORGANIZER_SIGNUP_URL') || '').trim(); },

  // Scoring scale (AWS 20-point scale by default — change if needed)
  SCORE_MIN: 0,
  SCORE_MAX: 20,

  // Wine condition, picked per taster per wine (phone + organizer grid; several faults allowed, stored
  // as "Oxidized, VA"). First = default (no fault).
  // Keep in sync with WINE_CONDITIONS in docs/js/api.js.
  CONDITIONS: ['Sound', 'Corked', 'Oxidized', 'VA', 'Reduced', 'Brett', 'Heat Damaged', 'Other'],

  // Medal ranges, highest first. A score gets the first medal whose `min` it reaches.
  // A wine's medal = the range with the most scores (ties → the higher medal);
  // its medal average = the average of only the scores in that range.
  MEDALS: [
    { name: 'Gold',     min: 17 },     // 17.0 – 20.0
    { name: 'Silver',   min: 15 },     // 15.0 – 16.99
    { name: 'Bronze',   min: 13 },     // 13.0 – 14.99
    { name: 'No Medal', min: -Infinity }, // below 13
  ],

  // Organizer sign-in
  CODE_TTL_SECONDS: 10 * 60,        // emailed code valid 10 minutes
  SESSION_DAYS: 30,                 // organizer stays signed in 30 days
  MAX_CODE_REQUESTS_PER_HOUR: 5,
  EMAIL_SUBJECT_PREFIX: '[NTP-IT] ',

  // Test chapters: chapterIds starting with TEST_PREFIX are private sandboxes, never matched from a signup.
  // NEW_TEST_CHAPTER is the admin dropdown value meaning "create a private test chapter for this person".
  TEST_PREFIX: 'TEST',
  NEW_TEST_CHAPTER: '__NEW_TEST__',
  NEW_CHAPTER: '__NEW_CHAPTER__',   // admin dropdown value: create a real chapter from the typed name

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
  Wines:         ['nationalWineId', 'name', 'producer', 'region', 'vintage', 'price', 'slideObjectId', 'shopifySku'],
  Events:        ['eventId', 'chapterId', 'date', 'status', 'joinToken', 'pin', 'createdBy', 'createdAt', 'currentPosition', 'revealedWines',
                  'quizQuestionId', 'quizState', 'quizMode', 'isPractice'],
  EventWines:    ['eventId', 'position', 'nationalWineId'],
  Members:       ['memberId', 'chapterId', 'name', 'email', 'memberToken'],
  Tasters:       ['eventId', 'tasterId', 'displayName', 'memberId', 'isJudge'],
  Scores:        ['eventId', 'nationalWineId', 'tasterId', 'score', 'timestamp', 'source', 'condition'],
  NationalStats: ['nationalWineId', 'n', 'mean', 'median', 'stdev', 'updated', 'judgeN', 'judgeMean',
                  'medal', 'medalAvg', 'judgeMedal', 'judgeMedalAvg'],
  Orders:        ['orderId', 'orderName', 'orderedAt', 'email', 'customerName', 'chapterId', 'matchedBy',
                  'wines', 'otherItems', 'discountCodes', 'note', 'receivedAt'],
  // Theme quiz (Quiz.gs). eventId empty = national question for the season; else that tasting's own extra.
  QuizQuestions: ['questionId', 'eventId', 'position', 'question', 'choiceA', 'choiceB', 'choiceC', 'choiceD', 'answer',
                  'difficulty', 'topic', 'explanation', 'source', 'points'],
  QuizAnswers:   ['eventId', 'questionId', 'tasterId', 'choice', 'timestamp'],
  // Registration survey (Survey.gs): one row per answer; the SurveyTally tab counts them with formulas.
  SurveyAnswers: ['receivedAt', 'email', 'chapterId', 'question', 'answer', 'fieldType', 'isTest'],
};

/** TRUE/FALSE columns shown as checkboxes, only on rows that hold data (empty rows stay empty). */
const CHECKBOX_COLUMNS = {
  Chapters:   ['active'],
  Organizers: ['active'],
  Tasters:    ['isJudge'],
};
