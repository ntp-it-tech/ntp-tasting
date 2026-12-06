/**
 * Organizers.gs — organizer access requests (public form) and admin management.
 *
 * Flow:
 *  1. Someone fills in "Request organizer access" on the organizer page.
 *     → a row in Organizers with active = FALSE, and ADMIN_EMAIL gets an email.
 *  2. The admin approves it, either
 *     - in the app (Manage organizers): the organizer is emailed straight away, or
 *     - by ticking `active` in the sheet: the processApprovals trigger emails them within 10 minutes.
 *
 * Row states:   active TRUE                          → can sign in
 *               active not TRUE, approvedAt empty    → pending request
 *               active not TRUE, approvedAt set      → deactivated
 */

// ---------- Public ----------

/** Active real chapters for the request form's dropdown (test chapters are private, so hidden). */
function listChapters() {
  return readTable_('Chapters')
    .filter(c => isTrue_(c.active) && !isTestChapter_(c.chapterId))
    .map(c => ({ chapterId: String(c.chapterId), name: String(c.name) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function requestAccess(p) {
  const email = cleanEmail_(p.email);
  const name = cleanText_(p.name, 60);
  const note = cleanText_(p.note, 300);
  const chapterId = String(p.chapterId || '').trim();
  if (!name) throw new AppError('Enter your name');
  if (!chapterId && !note) throw new AppError('Pick your chapter, or type its name in the box if it isn\'t listed');
  const wantsTest = chapterId === CONFIG.NEW_TEST_CHAPTER;
  const chapter = wantsTest ? { chapterId, name: 'new private test chapter' }
                : chapterId ? listChapters().find(c => c.chapterId === chapterId) : null;
  if (chapterId && !chapter) throw new AppError('Unknown chapter');

  rateLimit_('ra:' + email, 3);
  rateLimit_('ra:all', CONFIG.MAX_ACCESS_REQUESTS_PER_HOUR);

  const result = withLock_(() => {
    const existing = findOne_('Organizers', o => lower_(o.email) === email);
    if (existing) return existing.active === true ? 'active' : 'exists';
    appendRows_('Organizers', [{ email, chapterId, name, active: false,
                                 requestedAt: new Date(), approvedAt: '', note }]);
    return 'added';
  });

  if (result === 'added') {
    const admin = CONFIG.ADMIN_EMAIL;
    if (admin) sendMail_(admin, `Organizer request: ${name} (${chapter ? chapter.name : 'chapter not listed'})`,
      `${name} <${email}> asked to be an organizer.\n\n` +
      `Chapter: ${chapter ? chapter.name + ' (' + chapter.chapterId + ')' : 'not listed'}\n` +
      (note ? `Note: ${note}\n` : '') +
      '\nTo approve: ' + (CONFIG.ORGANIZER_PAGE_URL
        ? `sign in at ${CONFIG.ORGANIZER_PAGE_URL}#admin → Manage organizers.`
        : 'open Manage organizers on the organizer page.') +
      '\nOr tick "active" on their row in the Organizers tab of the master sheet (they are emailed within 10 minutes).');
  } else if (result === 'active') {
    // Tell the address owner, not the requester (same reply either way, so we don't reveal who is registered).
    sendMail_(email, 'You already have NTP organizer access',
      'Someone (probably you) asked for organizer access for this email, but you already have it.\n\n' + signInHelp_());
  }
  return { received: true };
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
    requestedAt: o.requestedAt instanceof Date ? o.requestedAt.toISOString() : '',
  }));
  return { organizers, chapters };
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
  const welcome = withLock_(() => {
    const o = findOne_('Organizers', r => lower_(r.email) === email);
    if (p.isNew && o) throw new AppError('That email is already listed');
    if (!o && !p.isNew) throw new AppError('Organizer not found');
    if (wantsTest) { chapter = createTestChapter_(name); chapterId = chapter.chapterId; }
    if (wantsNew) { chapter = findOrCreateChapter_(newChapterName); chapterId = chapter.chapterId; }
    if (!o) {
      appendRows_('Organizers', [{ email, chapterId, name, active, requestedAt: '', approvedAt: active ? new Date() : '', note: '' }]);
      return active;
    }
    const first = active && !o.approvedAt;
    moved = String(o.chapterId) !== chapterId;
    updateRow_('Organizers', o, Object.assign({ name, chapterId, active }, first ? { approvedAt: new Date() } : {}));
    return first;
  });

  if (!active || moved) endSessions_(email);   // deactivated, or moved chapter: sign them out so it takes effect now
  if (welcome) sendWelcome_(email, name, chapter.name);
  return { saved: true, welcomed: welcome, chapterName: chapter.name, newChapter: wantsNew };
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

/** Runs every 10 minutes (installTriggers): welcomes requests approved by ticking `active` in the sheet. */
function processApprovals() {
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
  return help ? `Not approved. Please register or contact admin at ${help}` : 'Not approved. Please register or contact the NTP admin.';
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

function isTrue_(v) { return v === true || /^true$/i.test(String(v).trim()); }
