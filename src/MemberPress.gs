/**
 * MemberPress.gs — organizer registrations from the WordPress site (MemberPress Basic, no Developer Tools).
 *
 * A WPCode PHP snippet on the WordPress site listens for the New User Approve plugin's approval
 * (new_user_approve_user_approved) and POSTs JSON to the web app's /exec URL (snippet text: CLAUDE.md):
 *   { action: 'memberpressSignup', secret: '<MEMBERPRESS_SECRET>',
 *     email, first, last, chapter,         // chapter = chapterId or chapter name from the signup form
 *     answers: [{ question, answer, type }] }   // the form's other questions → SurveyAnswers (Survey.gs)
 *
 * Each new registration becomes an Organizers row, using the normal request/approval flow (Organizers.gs):
 *  - chapter typed as "Name ST" (e.g. Hudson MA) → that chapter, created in the Chapters tab if it is new
 *    (ADMIN_EMAIL is told, to catch misspellings). Other text → loose name match (chapterFromNote_) or none.
 *  - chapter found and Script Property MEMBERPRESS_AUTO_APPROVE = TRUE → active = TRUE, approvedAt empty;
 *    processApprovals welcomes them within 10 minutes (same as ticking `active` in the sheet).
 *  - otherwise → pending request (active = FALSE).
 * Every signup received (approved, pending or exists) sends ADMIN_EMAIL one acknowledgment:
 * "Website approval received (DEV|PROD): …" saying what was inserted (signupAckSubject_ / signupAckBody_).
 * An email already in Organizers is never changed (an admin may have deactivated it on purpose).
 * Test addresses (ntptest+<anything>@example.com, as testMemberPressSignup uses) never send email.
 */

/** Run once in the editor (per project: DEV and PROD get different secrets): creates or shows the secret. */
function makeMemberPressSecret() {
  let s = PROPS.getProperty('MEMBERPRESS_SECRET');
  if (!s) { s = randomToken_(32); PROPS.setProperty('MEMBERPRESS_SECRET', s); console.log('Created a new MEMBERPRESS_SECRET.'); }
  console.log('Paste this into the WordPress snippet as the secret:\n' + s);
}

/** Public action, called by the WordPress snippet. */
function memberpressSignup(p) {
  const secret = PROPS.getProperty('MEMBERPRESS_SECRET');
  if (!secret || !safeEqual_(String(p.secret || ''), secret)) throw new AppError('Not allowed');
  const email = cleanEmail_(p.email);
  const name = cleanText_([p.first, p.last].filter(Boolean).join(' '), 60) || email;
  const chapterText = cleanText_(p.chapter, 100);
  const autoOn = isTrue_(PROPS.getProperty('MEMBERPRESS_AUTO_APPROVE'));
  const quiet = /^ntptest\+[^@]*@example\.com$/.test(email);   // test signups only (not e.g. awsntptesting@…)

  // The registration form's survey answers (Survey.gs). A failure here never stops the signup itself.
  let surveyRows = 0;
  const saveSurvey = chapterId => {
    try { surveyRows = saveSurveyAnswers_(email, chapterId, p.answers); }
    catch (e) { console.error('memberpressSignup: survey answers not saved: ' + e); }
  };

  // Inside the lock, so two signups for the same new chapter can't create it twice.
  const out = withLock_(() => {
    const existing = findOne_('Organizers', o => lower_(o.email) === email);
    if (existing) {
      saveSurvey(String(existing.chapterId || ''));
      return { result: 'exists', chapter: null, created: false };
    }
    const found = chapterForSignup_(chapterText);
    const chapter = found.chapter;
    const autoApprove = autoOn && !!chapter;
    appendRows_('Organizers', [{
      email, chapterId: chapter ? chapter.chapterId : '', name, active: autoApprove,
      requestedAt: new Date(), approvedAt: '',
      note: cleanText_('MemberPress signup' + (chapterText ? ' — chapter: ' + chapterText : ''), 300),
    }]);
    saveSurvey(chapter ? chapter.chapterId : '');
    return { result: autoApprove ? 'approved' : 'pending', chapter, created: found.created };
  });
  const { result, chapter, created } = out;

  // One acknowledgment to the admin(s) for every signup received (Dec 30 2026): what was inserted, and what's next.
  if (!quiet && CONFIG.ADMIN_EMAILS.length) {
    try { sendMail_(CONFIG.ADMIN_EMAILS.join(','), signupAckSubject_(result, name, chapter, created),
                    signupAckBody_(result, name, email, chapterText, chapter, created)); }
    catch (e) { console.error('memberpressSignup: admin email failed: ' + e); }   // the row is saved anyway
  }
  console.log(`memberpressSignup ${email}: ${result}${chapter ? ' → ' + chapter.chapterId : ''}${created ? ' (new chapter ' + chapter.name + ')' : ''}, ${surveyRows} survey answer(s)`);
  return { result, chapterId: chapter ? chapter.chapterId : null, newChapter: created, surveyAnswers: surveyRows,
           server: CONFIG.ENVIRONMENT };
}

/** Subject of the admin acknowledgment, e.g. "Website approval received (PROD): Jane Doe added to Hudson MA". */
function signupAckSubject_(result, name, chapter, created) {
  const env = CONFIG.ENVIRONMENT || '?';
  const what = result === 'exists' ? `${name} is already an organizer, nothing changed`
    : result === 'approved' ? `${name} added to ${chapter.name}${created ? ' (new chapter)' : ''}`
    : `${name} added as a pending request (${chapter ? chapter.name + (created ? ', new chapter' : '') : 'chapter not matched'})`;
  return `Website approval received (${env}): ${what}`;
}

function signupAckBody_(result, name, email, chapterText, chapter, created) {
  const env = CONFIG.ENVIRONMENT || '?';
  const how = CONFIG.ORGANIZER_PAGE_URL
    ? `sign in at ${CONFIG.ORGANIZER_PAGE_URL}#admin → Manage organizers.`
    : 'open Manage organizers on the organizer page.';
  const head = `The ${env} scoring app received the approval of ${name} <${email}> from the NTP website.\n\n`;
  if (result === 'exists')
    return head + 'This email address is already in the Organizers tab, so nothing was inserted or changed ' +
      '(someone deactivated on purpose stays deactivated). To change their chapter or reactivate them: ' + how;
  return head +
    `Inserted into the Organizers tab: ${result === 'approved' ? 'active' : 'pending (not active yet)'}.\n` +
    `Chapter typed: ${chapterText || '(none)'}\n` +
    `Matched to: ${chapter ? chapter.name + ' (' + chapter.chapterId + ')' + (created ? ' — NEW chapter, created now' : '') : 'no chapter — pick one when approving'}\n` +
    (result === 'pending'
      ? '\nTo approve: ' + how +
        '\nOr tick "active" on their row in the Organizers tab of the master sheet (they are emailed within 10 minutes).'
      : welcomeHeld_()
        ? '\nWelcome emails are on hold on this server (Script Property HOLD_WELCOME_EMAILS = TRUE): they are ' +
          'approved but not emailed yet. When you remove it, everyone waiting gets their welcome within 10 minutes.'
        : '\nNothing to do: they get their welcome email within 10 minutes.') +
    (created
      ? '\n\nIf the chapter name is misspelled or the chapter already exists under another name, fix it in the ' +
        'Chapters tab (rename it), or move them to the right chapter in Manage organizers: ' + how
      : '');
}

/**
 * The chapter for a signup's typed text. Call inside withLock_.
 *  - an exact chapterId → that chapter
 *  - "Name ST" (US state / territory or Canadian province code) → the chapter with that name (case, spaces
 *    and punctuation ignored), or a NEW chapter made from it. An inactive chapter of that name → none.
 *  - anything else → the old loose match (a chapter name inside the text), else none.
 * Test chapters (TEST…) are never matched. Returns { chapter: {chapterId, name} | null, created }.
 */
function chapterForSignup_(text) {
  if (!text) return { chapter: null, created: false };
  const real = readTable_('Chapters').filter(c => !isTestChapter_(c.chapterId));
  const byId = real.find(c => isTrue_(c.active) && lower_(c.chapterId) === lower_(text));
  if (byId) return { chapter: { chapterId: String(byId.chapterId), name: String(byId.name) }, created: false };

  const tidy = chapterNameFromSignup_(text);
  if (!tidy) return { chapter: chapterFromNote_(text), created: false };
  const key = chapterKey_(tidy);
  const same = real.find(c => chapterKey_(c.name) === key);
  if (same) return { chapter: isTrue_(same.active) ? { chapterId: String(same.chapterId), name: String(same.name) } : null, created: false };
  const c = { chapterId: 'CH-' + randomToken_(6).toUpperCase(), name: tidy, accessLevel: CONFIG.ACCESS.LINK_PIN, active: true };
  appendRows_('Chapters', [c]);
  return { chapter: { chapterId: c.chapterId, name: c.name }, created: true };
}

const SIGNUP_REGIONS_ = ('AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ ' +
  'NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC PR VI GU ' +
  'AB BC MB NB NL NS ON PE QC SK').split(' ');

/** "hudson, ma" / "Hudson MA." / "Hudson - MA" → "Hudson MA"; null if it doesn't end in a state/province code. */
function chapterNameFromSignup_(text) {
  const m = String(text || '').trim().match(/^(.*?[A-Za-z].*?)[\s,.\-–]+([A-Za-z]{2})\.?$/);
  if (!m || SIGNUP_REGIONS_.indexOf(m[2].toUpperCase()) < 0) return null;
  let place = m[1].replace(/\b(american wine society|aws|chapter)\b/ig, ' ').replace(/^[\s:,.\-–]+/, '')
    .replace(/\s+/g, ' ').replace(/[\s:,.\-–]+$/, '').trim();
  if (place.length < 2 || /[@\/]/.test(place)) return null;
  if (place === place.toLowerCase() || place === place.toUpperCase())   // typed all small or all capitals
    place = place.toLowerCase().replace(/(^|[\s\-'])([a-z])/g, (x, a, b) => a + b.toUpperCase());
  return place + ' ' + m[2].toUpperCase();
}

/** Chapter name for comparing: accents, case, spaces and punctuation ignored. */
function chapterKey_(name) {
  return String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}
