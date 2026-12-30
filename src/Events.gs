/**
 * Events.gs — organizer event setup and taster join.
 */

function listWines() {
  return readTable_('Wines').map(w => ({
    id: w.nationalWineId, name: w.name, producer: w.producer,
    region: w.region, vintage: w.vintage, price: w.price, shopifySku: w.shopifySku || '',
  }));
}

/**
 * Admin: save the season's wines from the web form.
 * p.wines = [ { id: 'NTPA', name, producer, region, vintage, price }, ... ]
 * A row with a name is added or updated (slideObjectId is never touched). A row with no name removes
 * that wine, unless a tasting already uses it.
 */
/** Admin: settings shown on Manage wines that aren't in the Wines tab. */
function adminWineSettings(ctx) {
  requireAdmin_(ctx);
  return { caseSkus: PROPS.getProperty('SHOPIFY_CASE_SKUS') || '' };
}

function adminSaveWines(p, ctx) {
  requireAdmin_(ctx);
  const incoming = (p.wines || []).map(w => ({
    nationalWineId: String(w.id || '').trim().toUpperCase(),
    name: cleanText_(w.name, 200), producer: cleanText_(w.producer, 200), region: cleanText_(w.region, 300),
    vintage: cleanText_(w.vintage, 10), price: cleanText_(w.price, 20), shopifySku: cleanText_(w.shopifySku, 200),
  }));
  incoming.forEach(w => { if (!/^NTP[A-Z]$/.test(w.nationalWineId)) throw new AppError('Bad wine ID: ' + w.nationalWineId); });
  const counts = withLock_(() => {
    const existing = readTable_('Wines');
    const used = new Set(readTable_('EventWines').map(r => r.nationalWineId));
    let added = 0, updated = 0;
    const remove = [], kept = [];
    incoming.forEach(w => {
      const row = existing.find(r => String(r.nationalWineId).toUpperCase() === w.nationalWineId);
      if (!w.name) {
        if (!row) return;
        if (used.has(row.nationalWineId)) { kept.push(row.nationalWineId); return; }   // a tasting uses it: keep, report
        remove.push(row.nationalWineId);
        return;
      }
      if (row) {
        const fields = ['name', 'producer', 'region', 'vintage', 'price', 'shopifySku'];
        if (fields.some(f => String(row[f]) !== w[f])) { updateRow_('Wines', row, w); updated++; }
      } else { appendRows_('Wines', [Object.assign({ slideObjectId: '' }, w)]); added++; }
    });
    if (remove.length) deleteRows_('Wines', r => remove.includes(r.nationalWineId));
    return { added, updated, removed: remove.length, kept };
  });
  if (p.caseSkus !== undefined) PROPS.setProperty('SHOPIFY_CASE_SKUS', splitSkus_(p.caseSkus).join(', '));
  return Object.assign({ saved: true, wines: listWines(), caseSkus: PROPS.getProperty('SHOPIFY_CASE_SKUS') || '' }, counts);
}

function listEvents(ctx) {
  // Organizers: their chapter's tastings. The NTP admin: every chapter's (to look in on, or delete).
  const all = !!ctx.organizer.isAdmin;
  const names = all ? Object.fromEntries(readTable_('Chapters').map(c => [c.chapterId, c.name])) : {};
  return findRows_('Events', e => all || e.chapterId === ctx.organizer.chapterId)
    .map(e => Object.assign({ eventId: e.eventId, date: dateStr_(e.date), status: e.status },
      { isPractice: isPracticeEvent_(e) },
      all ? { chapterName: names[e.chapterId] || e.chapterId, isTest: isTestChapter_(e.chapterId),
              mine: e.chapterId === ctx.organizer.chapterId } : {}))
    .sort((a, b) => b.date.localeCompare(a.date) || String(a.chapterName || '').localeCompare(String(b.chapterName || '')));   // newest first
}

function createEvent(p, ctx) {
  if (ctx.organizer.isAdmin)
    throw new AppError('The NTP admin manages; they don\'t create tastings. To try one out, sign in as a test-chapter organizer.');
  const chapterId = String(ctx.organizer.chapterId || '');
  if (!chapterId || !findOne_('Chapters', c => String(c.chapterId) === chapterId))
    throw new AppError('Your chapter isn\'t set up yet, so you can\'t create a tasting. Ask the NTP admin to set your chapter.');
  const date = p.date || Utilities.formatDate(new Date(), 'America/New_York', 'yyyy-MM-dd');
  const ev = {
    eventId: 'EVT' + Date.now().toString(36).toUpperCase(),
    chapterId: ctx.organizer.chapterId,
    date,
    status: CONFIG.STATUS.SETUP,
    joinToken: randomToken_(24),
    pin: randomDigits_(4),
    createdBy: ctx.organizer.email,
    createdAt: new Date(),
    currentPosition: 1,   // default: one wine at a time (the organizer can switch to all wines at once)
    // Practice tasting: never counts nationally, its organizers can delete it. Fixed at creation (a practice
    // tasting is never turned into a real one, so practice scores can't leak into the national results).
    isPractice: p.practice === true,
  };
  withLock_(() => {
    if (ev.isPractice) ensureColumns_('Events');   // the flag must be readable back, or it would count nationally
    appendRows_('Events', [ev]);
  });
  return { eventId: ev.eventId, pin: ev.pin, joinToken: ev.joinToken, isPractice: isPracticeEvent_(ev) };
}

/**
 * A tasting that doesn't count: ticked "Practice tasting" when created, or any tasting of a test chapter (TEST…).
 * Left out of the national results and the quiz's national %; its organizers can delete it; phones say "Practice tasting".
 */
function isPracticeEvent_(ev) {
  return isTestChapter_(ev.chapterId) || isTrue_(ev.isPractice);
}

/** p.wines = ['NTPA', 'NTPC', ...] in the chapter's tasting order (position 1, 2, 3 … is stored). */
function setWines(p, ctx) {
  const ev = requireRunEvent_(p.eventId, ctx);
  if (ev.status !== CONFIG.STATUS.SETUP && ev.status !== CONFIG.STATUS.OPEN)
    throw new AppError('Wines can only be changed before the event closes');

  const valid = new Set(readTable_('Wines').map(w => w.nationalWineId));
  const wines = (p.wines || []).filter(id => valid.has(id));
  if (!wines.length) throw new AppError('Pick at least one wine');

  withLock_(() => {
    deleteRows_('EventWines', r => r.eventId === ev.eventId);
    appendRows_('EventWines', wines.map((id, i) => ({
      eventId: ev.eventId, position: i + 1, nationalWineId: id,
    })));
    if (currentPos_(ev) > wines.length) updateCell_('Events', ev, 'currentPosition', 1);   // fewer wines now
  });
  return { count: wines.length };
}

function setStatus(p, ctx) {
  const ev = requireRunEvent_(p.eventId, ctx);
  const allowed = Object.values(CONFIG.STATUS);
  if (!allowed.includes(p.status)) throw new AppError('Bad status');
  // Opening scoring always starts one wine at a time (older tastings and ones switched to "all at once"
  // included); the organizer can still press All wines at once afterwards. A position already set is kept.
  const startOne = p.status === CONFIG.STATUS.OPEN && ev.status !== CONFIG.STATUS.OPEN && !currentPos_(ev);
  withLock_(() => {
    updateCell_('Events', ev, 'status', p.status);
    if (startOne) updateCell_('Events', ev, 'currentPosition', 1);
  });
  CacheService.getScriptCache().remove('chap:' + ev.eventId);
  return { status: p.status, currentPosition: startOne ? 1 : currentPos_(ev) };
}

/**
 * One wine at a time. p.position = 1, 2, 3 … opens only that wine for phone scoring;
 * p.position = '' (or 0) goes back to all wines at once.
 */
function setCurrentWine(p, ctx) {
  const ev = requireRunEvent_(p.eventId, ctx);
  const count = findRows_('EventWines', r => r.eventId === ev.eventId).length;
  const pos = Number(p.position) || '';
  if (pos !== '' && (pos < 1 || pos > count)) throw new AppError('No wine at that position');
  withLock_(() => updateCell_('Events', ev, 'currentPosition', pos));
  return { currentPosition: pos };
}

/**
 * Reveal one wine's results to tasters (p.wineId, p.revealed = true/false), in any order.
 * Status "revealed" still reveals everything at once.
 */
function setRevealed(p, ctx) {
  const ev = requireRunEvent_(p.eventId, ctx);
  const ids = eventWines_(ev.eventId).map(w => w.id);
  if (!ids.includes(p.wineId)) throw new AppError('That wine is not in this tasting');
  let list = revealedIds_(ev).filter(id => id !== p.wineId);
  if (p.revealed !== false) list.push(p.wineId);          // keep reveal order
  withLock_(() => updateCell_('Events', ev, 'revealedWines', list.join(',')));
  return { revealed: list };
}

/** Wine IDs revealed so far, in the order they were revealed. */
function revealedIds_(ev) {
  return String(ev.revealedWines || '').split(',').map(s => s.trim()).filter(Boolean);
}

/** Current wine position (number) in one-at-a-time mode, or null when all wines are open. */
function currentPos_(ev) {
  const n = Number(ev.currentPosition);
  return n >= 1 ? n : null;
}

/** Issue a new join token + PIN (kills a link that got passed around). */
function newJoinLink(p, ctx) {
  const ev = requireRunEvent_(p.eventId, ctx);
  const joinToken = randomToken_(24), pin = randomDigits_(4);
  withLock_(() => {
    updateCell_('Events', ev, 'joinToken', joinToken);
    updateCell_('Events', ev, 'pin', pin);
  });
  return { joinToken, pin };
}

function eventWines_(eventId) {
  const wines = readTable_('Wines');
  return findRows_('EventWines', r => r.eventId === eventId)
    .map(r => Object.assign(r, { position: posNum_(r.position) }))
    .sort((a, b) => a.position - b.position)
    .map(r => {
      const w = wines.find(x => x.nationalWineId === r.nationalWineId) || {};
      return { position: r.position, id: r.nationalWineId, name: w.name, producer: w.producer,
               vintage: w.vintage, slideObjectId: w.slideObjectId };
    });
}

function getEventAdmin(p, ctx) {
  const ev = requireOwnEvent_(p.eventId, ctx);
  // Existing scores, so the organizer grid shows what's saved (phone and paper).
  const scores = {}, conditions = {};
  findRows_('Scores', s => s.eventId === ev.eventId).forEach(s => {
    (scores[s.tasterId] = scores[s.tasterId] || {})[s.nationalWineId] = s.score;
    (conditions[s.tasterId] = conditions[s.tasterId] || {})[s.nationalWineId] = s.condition ? cleanCondition_(s.condition) : CONFIG.CONDITIONS[0];
  });
  const chapter = findOne_('Chapters', c => c.chapterId === ev.chapterId);
  return { eventId: ev.eventId, date: dateStr_(ev.date), status: ev.status,
           isTest: isPracticeEvent_(ev), testChapter: isTestChapter_(ev.chapterId),   // isTest = practice tasting (either kind)
           chapterName: chapter ? chapter.name : ev.chapterId, canRun: canRunEvent_(ev, ctx),
           orderedWines: orderedWines_(ev.chapterId),
           pin: pinStr_(ev.pin), joinToken: ev.joinToken, wines: eventWines_(ev.eventId),
           scoreMin: CONFIG.SCORE_MIN, scoreMax: CONFIG.SCORE_MAX, currentPosition: currentPos_(ev), revealed: revealedIds_(ev),
           tasters: findRows_('Tasters', t => t.eventId === ev.eventId)
                      .map(t => ({ tasterId: t.tasterId, displayName: t.displayName, isJudge: isTrue_(t.isJudge),
                                   scores: scores[t.tasterId] || {}, conditions: conditions[t.tasterId] || {} })) };
}

/** Taster joins: returns their tasterId and the wine list (no answers revealed). */
function joinEvent(p, ctx) {
  const ev = ctx.taster.event;
  // Tasters may join while the tasting is still being set up (they scan the QR code as they arrive):
  // they're registered and wait; the phone switches to scoring by itself when the organizer opens it.
  const waiting = ev.status === CONFIG.STATUS.SETUP;

  let tasterId = p.tasterId;
  const existing = tasterId && findOne_('Tasters', t => t.eventId === ev.eventId && t.tasterId === tasterId);
  if (!existing) {
    const name = String(p.displayName || (ctx.taster.member && ctx.taster.member.name) || '').trim().slice(0, 30);
    if (!name) throw new AppError('Enter your first name or seat number');
    tasterId = 'T' + randomToken_(10);
    withLock_(() => appendRows_('Tasters', [{
      eventId: ev.eventId, tasterId, displayName: name,
      memberId: ctx.taster.member ? ctx.taster.member.memberId : '',
      isJudge: p.isJudge === true,
    }]));
  }
  return {
    tasterId, status: ev.status, currentPosition: currentPos_(ev), chapterName: ctx.taster.chapter ? ctx.taster.chapter.name : '',
    isTest: isPracticeEvent_(ev),   // phones show a small "practice tasting" line
    // hide names until reveal; none while waiting (the organizer may still change the wines — the phone re-joins at Open scoring)
    wines: waiting ? [] : eventWines_(ev.eventId).map(w => ({ position: w.position, id: w.id })),
    scoreMin: CONFIG.SCORE_MIN, scoreMax: CONFIG.SCORE_MAX,
  };
}

/** Tasting position as a number. Older events stored letters (A = 1). */
function posNum_(v) {
  if (typeof v === 'string' && /^[A-Z]$/i.test(v.trim())) return v.trim().toUpperCase().charCodeAt(0) - 64;
  return Number(v);
}

/**
 * Delete a tasting and everything in it (Events, EventWines, Tasters, Scores), then refresh national stats.
 * Practice tastings (ticked Practice, or any test chapter's): their organizers can delete, with a simple confirm in the page.
 * Real chapters: only the admin can delete, and p.confirm must be the tasting date (yyyy-mm-dd).
 */
function deleteEvent(p, ctx) {
  const ev = requireOwnEvent_(p.eventId, ctx);
  const date = dateStr_(ev.date);
  const practice = isPracticeEvent_(ev);
  if (!practice && !ctx.organizer.isAdmin)
    throw new AppError('A real NTP tasting can only be deleted by the NTP admin.');
  if (!practice && String(p.confirm || '').trim() !== date)
    throw new AppError(`To delete this tasting, type its date exactly: ${date}`);
  const id = ev.eventId;
  const counts = withLock_(() => ({
    scores:  deleteRows_('Scores',     r => r.eventId === id),
    tasters: deleteRows_('Tasters',    r => r.eventId === id),
    wines:   deleteRows_('EventWines', r => r.eventId === id),
    quizAnswers:   deleteRows_('QuizAnswers',   r => r.eventId === id),
    quizQuestions: deleteRows_('QuizQuestions', r => r.eventId === id),   // its own extras only
    events:  deleteRows_('Events',     r => r.eventId === id),
  }));
  CacheService.getScriptCache().remove('chap:' + id);
  counts.presentations = trashEventPresentations_(id);
  if (counts.scores) recomputeNationalStats();   // so its scores drop out of the national results now
  console.log(`deleteEvent ${id} (${ev.chapterId}, ${date}) by ${ctx.organizer.email}: ${JSON.stringify(counts)}`);
  return Object.assign({ deleted: true }, counts);
}
