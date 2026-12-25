/**
 * Scores.gs — taster submissions and organizer grid entry.
 * A re-submitted score for the same taster + wine replaces the old one.
 */

function validScore_(v) {
  const n = Number(v);
  return v !== '' && v !== null && !isNaN(n) && n >= CONFIG.SCORE_MIN && n <= CONFIG.SCORE_MAX;
}

/** p.tasterId, p.scores = { NTPA: 17, NTPC: 15.5, ... }, p.conditions = { NTPA: 'Corked', NTPB: 'Oxidized, VA', ... } (optional; several faults allowed) */
function submitScores(p, ctx) {
  const ev = ctx.taster.event;
  if (ev.status !== CONFIG.STATUS.OPEN) throw new AppError('Scoring is closed');
  const taster = findOne_('Tasters', t => t.eventId === ev.eventId && t.tasterId === p.tasterId);
  if (!taster) throw new AppError('Please re-join the tasting');
  let scores = Object.assign({}, p.scores || {});
  // Revealed wines are locked: nobody changes a score after seeing the answer.
  const revealed = revealedIds_(ev);
  revealed.forEach(id => delete scores[id]);
  if (!Object.keys(scores).length) throw new AppError('Those wines have been revealed — their scores are locked');
  const cur = currentPos_(ev);
  if (cur) {   // one wine at a time: only the current wine can be scored from a phone
    const w = eventWines_(ev.eventId).find(x => x.position === cur);
    if (!w || scores[w.id] === undefined) throw new AppError('Enter your score for ' + (w ? w.id : 'this wine'));
    scores = { [w.id]: scores[w.id] };
  }
  return saveScores_(ev.eventId, [{ tasterId: p.tasterId, scores, conditions: p.conditions }], 'phone');
}

/**
 * Organizer grid entry (paper score sheets, or live entry).
 * p.rows = [ { displayName: 'Bob', tasterId?: 'T..', isJudge?: true, scores: { NTPA: 16, ... }, conditions?: { NTPA: 'Corked' } }, ... ]
 */
function enterScores(p, ctx) {
  const ev = requireRunEvent_(p.eventId, ctx);
  const tasters = findRows_('Tasters', t => t.eventId === ev.eventId);
  const newTasters = [], judgeChanges = [];
  const rows = (p.rows || []).map(r => {
    let id = r.tasterId;
    const known = id && tasters.find(t => t.tasterId === id);
    if (known && typeof r.isJudge === 'boolean' && isTrue_(known.isJudge) !== r.isJudge) judgeChanges.push([known, r.isJudge]);
    if (!id || !tasters.some(t => t.tasterId === id)) {
      const name = String(r.displayName || '').trim().slice(0, 30);
      if (!name) return null;
      const match = tasters.find(t => t.displayName === name);
      id = match ? match.tasterId : 'T' + randomToken_(10);
      if (!match) newTasters.push({ eventId: ev.eventId, tasterId: id, displayName: name, memberId: '', isJudge: r.isJudge === true });
    }
    return { tasterId: id, scores: r.scores || {}, conditions: r.conditions };
  }).filter(Boolean);

  withLock_(() => {
    appendRows_('Tasters', newTasters);
    judgeChanges.forEach(([t, v]) => updateCell_('Tasters', t, 'isJudge', v));
  });
  // The grid sends only changed boxes, so a Judge tick alone comes with no scores.
  if (!rows.some(r => Object.keys(r.scores).length) && judgeChanges.length) {
    CacheService.getScriptCache().remove('chap:' + ev.eventId);
    return { saved: 0, judges: judgeChanges.length };
  }
  return saveScores_(ev.eventId, rows, 'organizer:' + ctx.organizer.email);
}

function saveScores_(eventId, rows, source) {
  const allowedWines = new Set(findRows_('EventWines', r => r.eventId === eventId).map(r => r.nationalWineId));
  const now = new Date();
  const toWrite = [];
  rows.forEach(r => Object.keys(r.scores).forEach(wineId => {
    if (allowedWines.has(wineId) && validScore_(r.scores[wineId])) {
      toWrite.push({ eventId, nationalWineId: wineId, tasterId: r.tasterId,
                     score: Number(r.scores[wineId]), timestamp: now, source,
                     condition: cleanCondition_((r.conditions || {})[wineId]) });
    }
  }));
  if (!toWrite.length) throw new AppError('No valid scores to save');

  const keys = new Set(toWrite.map(s => s.tasterId + '|' + s.nationalWineId));
  withLock_(() => {
    deleteRows_('Scores', s => s.eventId === eventId && keys.has(s.tasterId + '|' + s.nationalWineId));
    appendRows_('Scores', toWrite);
  });
  CacheService.getScriptCache().remove('chap:' + eventId);
  return { saved: toWrite.length };
}

/** Faults in a condition value, in CONFIG.CONDITIONS order: "oxidized, VA" or ['VA','Oxidized'] → ['Oxidized','VA'].
 *  Sound, blanks and unknown words are dropped; [] means Sound. A taster may mark several faults. */
function conditionList_(v) {
  const parts = (Array.isArray(v) ? v : String(v || '').split(/[,;+\/]/))
    .map(x => String(x).trim().toLowerCase()).filter(Boolean);
  return CONFIG.CONDITIONS.slice(1).filter(c => parts.includes(c.toLowerCase()));
}

/** The stored condition: "Sound", or the faults joined ("Oxidized, VA"). */
function cleanCondition_(v) {
  const list = conditionList_(v);
  return list.length ? list.join(', ') : CONFIG.CONDITIONS[0];
}
