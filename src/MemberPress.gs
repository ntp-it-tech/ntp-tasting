/**
 * MemberPress.gs — organizer registrations from the WordPress site (MemberPress Basic, no Developer Tools).
 *
 * A WPCode PHP snippet on the WordPress site listens for the New User Approve plugin's approval
 * (new_user_approve_user_approved) and POSTs JSON to the web app's /exec URL (snippet text: CLAUDE.md):
 *   { action: 'memberpressSignup', secret: '<MEMBERPRESS_SECRET>',
 *     email, first, last, chapter }        // chapter = chapterId or chapter name from the signup form
 *
 * Each new registration becomes an Organizers row, using the normal request/approval flow (Organizers.gs):
 *  - chapter matched (by chapterId, or by name like chapterFromNote_) and Script Property
 *    MEMBERPRESS_AUTO_APPROVE = TRUE → active = TRUE, approvedAt empty; processApprovals welcomes them
 *    within 10 minutes (same as ticking `active` in the sheet).
 *  - otherwise → pending request (active = FALSE) and ADMIN_EMAIL is told.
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
  const chapter = chapterFromSignup_(chapterText);
  const autoApprove = isTrue_(PROPS.getProperty('MEMBERPRESS_AUTO_APPROVE')) && !!chapter;
  const quiet = /^ntptest\+[^@]*@example\.com$/.test(email);   // test signups only (not e.g. awsntptesting@…)

  const result = withLock_(() => {
    if (findOne_('Organizers', o => lower_(o.email) === email)) return 'exists';
    appendRows_('Organizers', [{
      email, chapterId: chapter ? chapter.chapterId : '', name, active: autoApprove,
      requestedAt: new Date(), approvedAt: '',
      note: cleanText_('MemberPress signup' + (chapterText ? ' — chapter: ' + chapterText : ''), 300),
    }]);
    return autoApprove ? 'approved' : 'pending';
  });

  if (result === 'pending' && !quiet && CONFIG.ADMIN_EMAIL) {
    sendMail_(CONFIG.ADMIN_EMAIL, `Organizer registered on the website: ${name} (${chapter ? chapter.name : 'chapter not matched'})`,
      `${name} <${email}> registered as an organizer through MemberPress.\n\n` +
      `Chapter typed: ${chapterText || '(none)'}\nMatched to: ${chapter ? chapter.name + ' (' + chapter.chapterId + ')' : 'no chapter — pick one when approving'}\n` +
      '\nTo approve: ' + (CONFIG.ORGANIZER_PAGE_URL
        ? `sign in at ${CONFIG.ORGANIZER_PAGE_URL}#admin → Manage organizers.`
        : 'open Manage organizers on the organizer page.') +
      '\nOr tick "active" on their row in the Organizers tab of the master sheet (they are emailed within 10 minutes).');
  }
  console.log(`memberpressSignup ${email}: ${result}${chapter ? ' → ' + chapter.chapterId : ''}`);
  return { result, chapterId: chapter ? chapter.chapterId : null };
}

/** chapterId (exact) or chapter name from the signup form → { chapterId, name } or null. */
function chapterFromSignup_(text) {
  if (!text) return null;
  const byId = listChapters().find(c => lower_(c.chapterId) === lower_(text));
  return byId || chapterFromNote_(text);
}
