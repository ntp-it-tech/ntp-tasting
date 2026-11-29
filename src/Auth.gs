/**
 * Auth.gs — organizer sign-in (email + one-time code, no Google login)
 * and taster access checks (event link + PIN or member token).
 */

// ---------- Organizers ----------

function requestCode(p) {
  const email = String(p.email || '').trim().toLowerCase();
  if (!email) throw new AppError('Enter your email');

  const cache = CacheService.getScriptCache();
  const rlKey = 'rl:' + email;
  const count = Number(cache.get(rlKey) || 0);
  if (count >= CONFIG.MAX_CODE_REQUESTS_PER_HOUR) throw new AppError('Too many requests — try again later');
  cache.put(rlKey, String(count + 1), 3600);

  const org = findOne_('Organizers', o => String(o.email).toLowerCase() === email && o.active === true);
  // Same reply whether or not the email is registered (don't reveal who is).
  if (org) {
    const code = randomDigits_(6);
    cache.put('code:' + email, code, CONFIG.CODE_TTL_SECONDS);
    MailApp.sendEmail({
      to: email,
      subject: 'Your NTP tasting sign-in code: ' + code,
      body: 'Your sign-in code is ' + code + '\n\nIt expires in 10 minutes. ' +
            'If you did not request it, you can ignore this email.',
    });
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
  if (!org) throw new AppError('Not a registered organizer');

  const token = randomToken_(40);
  const expires = new Date(Date.now() + CONFIG.SESSION_DAYS * 86400000);
  withLock_(() => appendRows_('Sessions', [{ token, email, expires }]));

  const chapter = findOne_('Chapters', c => c.chapterId === org.chapterId);
  return { session: token, email, name: org.name, chapterId: org.chapterId,
           chapterName: chapter ? chapter.name : org.chapterId };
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
  if (!org) throw new AppError('Organizer access removed');

  const ctx = { token, email: s.email, chapterId: org.chapterId,
                isAdmin: String(s.email).toLowerCase() === String(CONFIG.ADMIN_EMAIL || '').toLowerCase() };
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
    if (String(p.pin || '') !== String(ev.pin)) throw new AppError('Wrong event PIN');
  } else if (level === CONFIG.ACCESS.ROSTER) {
    member = findOne_('Members', m => m.memberToken === p.m && m.chapterId === ev.chapterId);
    if (!member) throw new AppError('Personal link not recognized');
  }
  return { event: ev, chapter, level, member };
}
