/**
 * Router.gs — single entry point for the GitHub Pages front end.
 *
 * The front end POSTs JSON as Content-Type: text/plain (avoids CORS preflight):
 *   { action: 'submitScores', ...params }
 * Organizer actions also send { session: '<token>' }.
 */

// action name → { fn, auth }   auth: 'public' | 'taster' | 'organizer'
const ACTIONS = {
  ping:          { fn: () => ({ ok: true, time: new Date().toISOString(), env: CONFIG.ENVIRONMENT || '',
                                 build: typeof BUILD_INFO !== 'undefined' ? BUILD_INFO : null,
                                 help: CONFIG.HELP_CONTACT, signup: CONFIG.ORGANIZER_SIGNUP_URL }), auth: 'public' },

  // Organizer sign-in
  requestCode:   { fn: p => requestCode(p),   auth: 'public' },
  verifyCode:    { fn: p => verifyCode(p),    auth: 'public' },
  signOut:       { fn: (p, ctx) => signOut(ctx), auth: 'organizer' },
  me:            { fn: (p, ctx) => me(ctx),      auth: 'organizer' },

  // Organizer management (admin). New organizers register on the WordPress site (memberpressSignup below).
  adminListOrganizers:  { fn: (p, ctx) => adminListOrganizers(ctx),   auth: 'organizer' },
  adminSaveOrganizer:   { fn: (p, ctx) => adminSaveOrganizer(p, ctx), auth: 'organizer' },
  adminDeleteOrganizer: { fn: (p, ctx) => adminDeleteOrganizer(p, ctx), auth: 'organizer' },
  adminClearData:       { fn: (p, ctx) => adminClearData(p, ctx),       auth: 'organizer' },   // Clear.gs, admin only
  adminSaveWines:       { fn: (p, ctx) => adminSaveWines(p, ctx),       auth: 'organizer' },
  adminWineSettings:    { fn: (p, ctx) => adminWineSettings(ctx),       auth: 'organizer' },
  adminListOrders:      { fn: (p, ctx) => adminListOrders(ctx),         auth: 'organizer' },
  adminAssignOrder:     { fn: (p, ctx) => adminAssignOrder(p, ctx),     auth: 'organizer' },

  // Shopify Flow → wine orders (checked by SHOPIFY_SECRET, see Shopify.gs)
  shopifyOrder:         { fn: p => shopifyOrder(p),                     auth: 'public' },

  // WordPress MemberPress signup → Organizers (checked by MEMBERPRESS_SECRET, see MemberPress.gs)
  memberpressSignup:    { fn: p => memberpressSignup(p),                auth: 'public' },

  // Standalone theme quiz anyone can try (docs/quiz.html); answers are not recorded
  publicQuiz:           { fn: () => publicQuiz(),                       auth: 'public' },

  // Organizer actions
  listWines:     { fn: (p, ctx) => listWines(),          auth: 'organizer' },
  listEvents:    { fn: (p, ctx) => listEvents(ctx),      auth: 'organizer' },
  createEvent:   { fn: (p, ctx) => createEvent(p, ctx),  auth: 'organizer' },
  setWines:      { fn: (p, ctx) => setWines(p, ctx),     auth: 'organizer' },
  setStatus:     { fn: (p, ctx) => setStatus(p, ctx),    auth: 'organizer' },
  setCurrentWine: { fn: (p, ctx) => setCurrentWine(p, ctx), auth: 'organizer' },
  setRevealed:   { fn: (p, ctx) => setRevealed(p, ctx),  auth: 'organizer' },
  newJoinLink:   { fn: (p, ctx) => newJoinLink(p, ctx),  auth: 'organizer' },
  deleteEvent:   { fn: (p, ctx) => deleteEvent(p, ctx),  auth: 'organizer' },
  enterScores:   { fn: (p, ctx) => enterScores(p, ctx),  auth: 'organizer' },
  getKit:        { fn: (p, ctx) => getKit(p, ctx),       auth: 'organizer' },
  openPresentation: { fn: (p, ctx) => openPresentation(p, ctx), auth: 'organizer' },

  // Theme quiz (Quiz.gs)
  adminGetQuiz:     { fn: (p, ctx) => adminGetQuiz(ctx),          auth: 'organizer' },
  adminSaveQuiz:    { fn: (p, ctx) => adminSaveQuiz(p, ctx),      auth: 'organizer' },
  getEventQuiz:     { fn: (p, ctx) => getEventQuiz(p, ctx),       auth: 'organizer' },
  saveEventQuiz:    { fn: (p, ctx) => saveEventQuiz(p, ctx),      auth: 'organizer' },
  setQuizLive:      { fn: (p, ctx) => setQuizLive(p, ctx),        auth: 'organizer' },
  getQuiz:          { fn: (p, ctx) => getQuiz(p, ctx),            auth: 'taster' },
  submitQuizAnswer: { fn: (p, ctx) => submitQuizAnswer(p, ctx),   auth: 'taster' },
  getEventAdmin: { fn: (p, ctx) => getEventAdmin(p, ctx), auth: 'organizer' },
  getPresenter:  { fn: (p, ctx) => getPresenter(p, ctx), auth: 'organizer' },
  getManual:     { fn: (p, ctx) => getManual(p, ctx),    auth: 'organizer' },  // admin manual: admin only

  // Taster actions (event link + PIN / member token)
  joinEvent:     { fn: (p, ctx) => joinEvent(p, ctx),    auth: 'taster' },
  submitScores:  { fn: (p, ctx) => submitScores(p, ctx), auth: 'taster' },
  getResults:    { fn: (p, ctx) => getResults(p, ctx),   auth: 'taster' },
};

function doGet(e) {
  // Health check only — everything real goes through doPost.
  return json_({ ok: true, app: 'NTP Tasting API' });
}

function doPost(e) {
  try {
    let p;
    try { p = JSON.parse((e.postData && e.postData.contents) || '{}'); }
    catch (_) { throw new AppError('Bad request'); }   // unreadable body: the caller's fault, not a server error
    if (!p || typeof p !== 'object') throw new AppError('Bad request');
    const route = ACTIONS[p.action];
    if (!route) throw new AppError('Unknown action');

    const ctx = {};
    if (route.auth === 'organizer') ctx.organizer = requireOrganizer_(p.session);
    if (route.auth === 'taster')    ctx.taster    = requireTasterAccess_(p);

    return json_({ ok: true, data: route.fn(p, ctx) });
  } catch (err) {
    const msg = err instanceof AppError ? err.message : 'Server error';
    if (!(err instanceof AppError)) console.error(err && err.stack || err);
    return json_({ ok: false, error: msg });
  }
}

/** Errors safe to show the user. Anything else is logged and hidden. */
class AppError extends Error {}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
