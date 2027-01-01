/**
 * Organizers.gs — organizers and their admin management.
 *
 * Flow:
 *  1. New organizers register on the WordPress site (Organizer Registration, Script Property ORGANIZER_SIGNUP_URL).
 *     Approving them there sends them here (memberpressSignup, MemberPress.gs): active at once if their chapter
 *     matched and MEMBERPRESS_AUTO_APPROVE is TRUE, otherwise a pending row (active = FALSE) + email to ADMIN_EMAIL.
 *     The admin can also add someone directly (Manage organizers → Add an organizer).
 *  2. A pending row is approved either
 *     - in the app (Manage organizers): the organizer is emailed straight away, or
 *     - by ticking `active` in the sheet: the processApprovals trigger emails them within 10 minutes.
 *
 * Row states:   active TRUE                          → can sign in
 *               active not TRUE, approvedAt empty    → pending request
 *               active not TRUE, approvedAt set      → deactivated
 */

// ---------- Chapters ----------

/** Active real chapters (test chapters are private, so left out). Used to match signups' typed chapter names. */
function listChapters() {
  return readTable_('Chapters')
    .filter(c => isTrue_(c.active) && !isTestChapter_(c.chapterId))
    .map(c => ({ chapterId: String(c.chapterId), name: String(c.name) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

// ---------- Admin ----------

function requireAdmin_(ctx) {
  if (!ctx.organizer.isAdmin) throw new AppError('Only the NTP admin can do this');
}

function adminListOrganizers(ctx) {
  requireAdmin_(ctx);
  const chapters = readTable_('Chapters').map(c => ({ chapterId: String(c.chapterId), name: String(c.name), active: isTrue_(c.active) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const names = Object.fromEntries(chapters.map(c => [c.chapterId, c.name]));
  const organizers = readTable_('Organizers').map(o => ({
    email: String(o.email), name: String(o.name), chapterId: String(o.chapterId),
    chapterName: names[String(o.chapterId)] || '', note: String(o.note || ''),
    status: orgStatus_(o),
    welcomed: !!o.approvedAt,   // false = active but never sent the welcome email (e.g. typed into the sheet by hand)
    requestedAt: o.requestedAt instanceof Date ? o.requestedAt.toISOString() : '',
  }));
  return { organizers, chapters, welcomeHeld: welcomeHeld_() };
}

/** Add (isNew) or update an organizer: name, chapter, active. Sends the welcome email the first time they become active. */
function adminSaveOrganizer(p, ctx) {
  requireAdmin_(ctx);
  const email = cleanEmail_(p.email);
  const name = cleanText_(p.name, 60);
  let chapterId = String(p.chapterId || '').trim();
  const active = p.active === true;
  if (!name) throw new AppError('Enter a name');
  const wantsTest = chapterId === CONFIG.NEW_TEST_CHAPTER;
  const wantsNew = chapterId === CONFIG.NEW_CHAPTER;
  const newChapterName = cleanText_(p.newChapterName, 80);
  if (wantsNew && !newChapterName) throw new AppError('Type the new chapter\'s name');
  let chapter = wantsTest || wantsNew ? null : findOne_('Chapters', c => String(c.chapterId) === chapterId);
  if (!wantsTest && !wantsNew && !chapter) throw new AppError('Pick a chapter');
  if (email === lower_(ctx.organizer.email) && !active) throw new AppError('You can\'t deactivate yourself');

  let moved = false;
  const hold = welcomeHeld_();   // HOLD_WELCOME_EMAILS: approve as usual, email nobody (approvedAt stays empty)
  const welcome = withLock_(() => {
    const o = findOne_('Organizers', r => lower_(r.email) === email);
    if (p.isNew && o) throw new AppError('That email is already listed');
    if (!o && !p.isNew) throw new AppError('Organizer not found');
    if (wantsTest) { chapter = createTestChapter_(name); chapterId = chapter.chapterId; }
    if (wantsNew) { chapter = findOrCreateChapter_(newChapterName); chapterId = chapter.chapterId; }
    if (!o) {
      // noWelcome: added without an email. approvedAt stays empty, so their card offers "Send welcome email" later.
      const welcomeNow = active && !p.noWelcome && !hold;
      appendRows_('Organizers', [{ email, chapterId, name, active, requestedAt: '',
                                   approvedAt: welcomeNow ? new Date() : '',
                                   note: welcomeNow ? '' : active && !p.noWelcome ? 'Added by admin, welcome email held' : 'Added by admin, no welcome email' }]);
      return welcomeNow;
    }
    const first = active && !o.approvedAt && !hold;
    moved = String(o.chapterId) !== chapterId;
    updateRow_('Organizers', o, Object.assign({ name, chapterId, active }, first ? { approvedAt: new Date() } : {}));
    return first;
  });

  if (!active || moved) endSessions_(email);   // deactivated, or moved chapter: sign them out so it takes effect now
  if (welcome) sendWelcome_(email, name, chapter.name);
  return { saved: true, welcomed: welcome, held: hold && active && !p.noWelcome && !welcome,
           chapterName: chapter.name, newChapter: wantsNew };
}

/** Remove an organizer row entirely. With { reject: true } (a pending request) the person is emailed that they weren't approved. */
function adminDeleteOrganizer(p, ctx) {
  requireAdmin_(ctx);
  const email = cleanEmail_(p.email);
  if (email === lower_(ctx.organizer.email)) throw new AppError('You can\'t remove yourself');
  const removed = withLock_(() => {
    const o = findOne_('Organizers', r => lower_(r.email) === email);
    deleteRows_('Organizers', r => lower_(r.email) === email);
    return o;
  });
  endSessions_(email);
  if (p.reject && removed) sendMail_(email, 'Your NTP organizer request',
    `Hi ${removed.name},\n\n` + notApprovedText_());
  return { deleted: true };
}

// ---------- Trigger ----------

/** Runs every 10 minutes (installTriggers): welcomes requests approved by ticking `active` in the sheet.
 *  While Script Property HOLD_WELCOME_EMAILS is TRUE it sends nothing; those rows keep approvedAt empty,
 *  so the first run after it is turned off welcomes them all. */
function processApprovals() {
  if (welcomeHeld_()) { console.log('processApprovals: HOLD_WELCOME_EMAILS is on, no welcome emails sent.'); return; }
  const chapters = Object.fromEntries(readTable_('Chapters').map(c => [String(c.chapterId), String(c.name)]));
  const toWelcome = withLock_(() => {
    const rows = readTable_('Organizers').filter(o => o.active === true && o.requestedAt && !o.approvedAt);
    rows.filter(o => o.chapterId === CONFIG.NEW_TEST_CHAPTER).forEach(o => {
      const c = createTestChapter_(o.name);
      updateCell_('Organizers', o, 'chapterId', c.chapterId);
      o.chapterId = c.chapterId; chapters[c.chapterId] = c.name;
    });
    const ready = rows.filter(o => chapters[String(o.chapterId)]);
    rows.filter(o => !chapters[String(o.chapterId)])
      .forEach(o => console.warn(`Organizer ${o.email} is active but chapterId "${o.chapterId}" is not in Chapters — not welcomed yet.`));
    ready.forEach(o => updateCell_('Organizers', o, 'approvedAt', new Date()));
    return ready;
  });
  toWelcome.forEach(o => sendWelcome_(lower_(o.email), o.name, chapters[String(o.chapterId)]));
}

// ---------- Helpers ----------

function isTestChapter_(chapterId) {
  return String(chapterId).toUpperCase().startsWith(CONFIG.TEST_PREFIX);
}

/** A private sandbox chapter for one organizer. Call inside withLock_. */
function createTestChapter_(organizerName) {
  const c = { chapterId: CONFIG.TEST_PREFIX + '-' + randomToken_(6).toUpperCase(),
              name: 'Test – ' + organizerName, accessLevel: CONFIG.ACCESS.LINK_PIN, active: true };
  appendRows_('Chapters', [c]);
  return c;
}

/** A real chapter by name (case-insensitive), created if it doesn't exist yet. Call inside withLock_. */
function findOrCreateChapter_(name) {
  const existing = findOne_('Chapters', c => lower_(c.name) === lower_(name) && !isTestChapter_(c.chapterId));
  if (existing) return { chapterId: String(existing.chapterId), name: String(existing.name) };
  const c = { chapterId: 'CH-' + randomToken_(6).toUpperCase(), name, accessLevel: CONFIG.ACCESS.LINK_PIN, active: true };
  appendRows_('Chapters', [c]);
  return c;
}

function orgStatus_(o) {
  return o.active === true ? 'active' : o.approvedAt ? 'inactive' : 'pending';
}

function sendWelcome_(email, name, chapterName) {
  sendMail_(email, 'You are now an NTP tasting organizer',
    `Hi ${name},\n\nYou're set up as an organizer for ${chapterName} in the AWS National Tasting Project.\n\n` + signInHelp_());
}

function notApprovedText_() {
  const help = CONFIG.HELP_CONTACT;   // Script Property: email or help-desk web address
  const signup = CONFIG.ORGANIZER_SIGNUP_URL;
  return 'Not approved. Please register' + (signup ? ` at ${signup}` : '') +
    (help ? ` or contact admin at ${help}` : ' or contact the NTP admin.');
}

function signInHelp_() {
  return (CONFIG.ORGANIZER_PAGE_URL ? `Sign in here: ${CONFIG.ORGANIZER_PAGE_URL}\n` : 'Sign in on the organizer page of the NTP tasting site.\n') +
    'Enter this email address and we\'ll email you a 6-digit code. No password needed.';
}

/** Sign someone out everywhere (after deactivating or removing them). */
function endSessions_(email) {
  const tokens = findRows_('Sessions', s => lower_(s.email) === email).map(s => s.token);
  if (!tokens.length) return;
  withLock_(() => deleteRows_('Sessions', s => lower_(s.email) === email));
  CacheService.getScriptCache().removeAll(tokens.map(t => 'sess:' + t));
}

/** Every email the app sends goes through here so they all carry the [NTP-IT] subject prefix. */
function sendMail_(to, subject, body) {
  MailApp.sendEmail({ to, subject: CONFIG.EMAIL_SUBJECT_PREFIX + subject, body });
}

function rateLimit_(key, maxPerHour) {
  const cache = CacheService.getScriptCache();
  const count = Number(cache.get(key) || 0);
  if (count >= maxPerHour) throw new AppError('Too many requests — try again later');
  cache.put(key, String(count + 1), 3600);
}

function cleanEmail_(v) {
  const email = String(v || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 120) throw new AppError('Enter a valid email address');
  return email;
}

function cleanText_(v, max) {
  return String(v || '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function lower_(v) { return String(v || '').trim().toLowerCase(); }

/** Script Property HOLD_WELCOME_EMAILS = TRUE: nobody is sent the "You are now an NTP tasting organizer" email
 *  (e.g. PROD before the season opens). Approvals and new chapters carry on as usual. */
function welcomeHeld_() { return isTrue_(PROPS.getProperty('HOLD_WELCOME_EMAILS')); }

function isTrue_(v) { return v === true || /^true$/i.test(String(v).trim()); }
