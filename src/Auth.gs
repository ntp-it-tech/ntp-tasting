/**
 * Auth.gs — organizer sign-in (email + one-time code, no Google login)
 * and taster access checks (event link + PIN or member token).
 */

// ---------- Organizers ----------

function requestCode(p) {
  const email = String(p.email || '').trim().toLowerCase();
  if (!email) throw new AppError('Enter your email');

  const cache = CacheService.getScriptCache();
  rateLimit_('rl:' + email, CONFIG.MAX_CODE_REQUESTS_PER_HOUR);

  const org = findOne_('Organizers', o => String(o.email).toLowerCase() === email && o.active === true);
  // Same reply whether or not the email is registered (don't reveal who is). The log (Executions) tells the truth.
  console.log(`requestCode ${email}: ${org ? 'active organizer — emailing code' : 'NOT an active organizer — no email sent'}`);
  if (org) {
    const code = randomDigits_(6);
    cache.put('code:' + email, code, CONFIG.CODE_TTL_SECONDS);
    sendMail_(email, 'Your NTP tasting sign-in code: ' + code,
      'Your sign-in code is ' + code + '\n\nIt expires in 10 minutes. ' +
      'If you did not request it, you can ignore this email.');
  }
  return { sent: true };
}

function verifyCode(p) {
  const email = String(p.email || '').trim().toLowerCase();
  const code = String(p.code || '').trim();
  const cache = CacheService.getScriptCache();
  const expected = cache.get('code:' + email);
  if (!expected || expected !== code) throw new AppError('Code is wrong or expired');
  cache.remove('code:' + email);

  const org = findOne_('Organizers', o => String(o.email).toLowerCase() === email && o.active === true);
  if (!org) throw new AppError(notApprovedText_());

  const token = randomToken_(40);
  const expires = new Date(Date.now() + CONFIG.SESSION_DAYS * 86400000);
  withLock_(() => appendRows_('Sessions', [{ token, email, expires }]));

  const chapter = findOne_('Chapters', c => c.chapterId === org.chapterId);
  return { session: token, email, name: org.name, chapterId: org.chapterId,
           chapterName: chapter ? chapter.name : (org.chapterId || 'No chapter yet'), isAdmin: isAdminEmail_(email) };
}

/** Current organizer's profile (the page calls this on load so name/chapter/admin stay current). */
function me(ctx) {
  const o = ctx.organizer;
  const org = findOne_('Organizers', r => lower_(r.email) === lower_(o.email));
  const chapter = findOne_('Chapters', c => c.chapterId === o.chapterId);
  return { email: o.email, name: org ? org.name : '', chapterId: o.chapterId,
           chapterName: chapter ? chapter.name : (o.chapterId || 'No chapter yet'), isAdmin: o.isAdmin,
           canCreate: !o.isAdmin };   // the admin manages; they never create tastings
}

function isAdminEmail_(email) {
  const e = lower_(email);
  return !!e && CONFIG.ADMIN_EMAILS.includes(e);
}

function signOut(ctx) {
  withLock_(() => deleteRows_('Sessions', s => s.token === ctx.organizer.token));
  return { signedOut: true };
}

/** Throws unless the session token is valid and the organizer is active. */
function requireOrganizer_(token) {
  if (!token) throw new AppError('Please sign in');
  const cache = CacheService.getScriptCache();
  const cached = cache.get('sess:' + token);
  if (cached) return JSON.parse(cached);

  const s = findOne_('Sessions', r => r.token === token);
  if (!s || new Date(s.expires) < new Date()) throw new AppError('Session expired — please sign in again');
  const org = findOne_('Organizers', o => String(o.email).toLowerCase() === String(s.email).toLowerCase() && o.active === true);
  if (!org) throw new AppError(notApprovedText_());

  const ctx = { token, email: s.email, chapterId: org.chapterId,
                isAdmin: isAdminEmail_(s.email) };
  cache.put('sess:' + token, JSON.stringify(ctx), 300);   // re-check every 5 min
  return ctx;
}

/** Throws unless this organizer may manage this event. */
function requireOwnEvent_(eventId, ctx) {
  const ev = findOne_('Events', e => e.eventId === eventId);
  if (!ev) throw new AppError('Event not found');
  if (ev.chapterId !== ctx.organizer.chapterId && !ctx.organizer.isAdmin) throw new AppError('Not your chapter');
  return ev;
}

/**
 * Actions that RUN a tasting (wines, scoring, links, paper scores, quiz): the chapter's own organizers only.
 * The NTP admin administers — they can look at any tasting and delete it, but never run one
 * (not even in a TEST chapter). To try a tasting out, sign in as a test-chapter organizer.
 */
function requireRunEvent_(eventId, ctx) {
  const ev = requireOwnEvent_(eventId, ctx);
  if (!canRunEvent_(ev, ctx)) throw new AppError('The NTP admin can look at chapter tastings but not run them.');
  return ev;
}

function canRunEvent_(ev, ctx) {
  return !ctx.organizer.isAdmin;
}

// ---------- Tasters ----------

/**
 * Taster request must carry: eventId (e), joinToken (t), and depending on the
 * chapter's access level, pin or memberToken (m).
 */
function requireTasterAccess_(p) {
  const ev = findOne_('Events', e => e.eventId === p.e && e.joinToken === p.t);
  if (!ev) throw new AppError('This tasting link is not valid');

  const chapter = findOne_('Chapters', c => c.chapterId === ev.chapterId);
  const level = Number(chapter && chapter.accessLevel) || CONFIG.ACCESS.LINK_PIN;

  let member = null;
  if (level === CONFIG.ACCESS.LINK_PIN) {
    if (pinStr_(p.pin) !== pinStr_(ev.pin)) throw new AppError('Wrong event PIN');
  } else if (level === CONFIG.ACCESS.ROSTER) {
    member = findOne_('Members', m => m.memberToken === p.m && m.chapterId === ev.chapterId);
    if (!member) throw new AppError('Personal link not recognized');
  }
  return { event: ev, chapter, level, member };
}
