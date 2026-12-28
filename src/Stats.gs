/**
 * Stats.gs — chapter and national statistics.
 * Chapter stats: computed on request, cached briefly.
 * National stats: recomputed by a time trigger (installTriggers in Setup.gs).
 */

function summarize_(nums) {
  const n = nums.length;
  if (!n) return { n: 0, mean: null, median: null, stdev: null, medal: null, medalAvg: null, medalCounts: {} };
  const sorted = nums.slice().sort((a, b) => a - b);
  const mean = nums.reduce((a, b) => a + b, 0) / n;
  const median = n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
  const stdev = n > 1 ? Math.sqrt(nums.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) : 0;
  const r = x => Math.round(x * 100) / 100;
  return Object.assign({ n, mean: r(mean), median: r(median), stdev: r(stdev) }, medal_(nums));
}

/** Which medal one score earns (see CONFIG.MEDALS). */
function medalFor_(score) {
  return CONFIG.MEDALS.find(m => score >= m.min).name;
}

/**
 * Frequency medal: the medal range with the most scores wins (ties → higher medal),
 * and medalAvg is the average of only the scores in that range.
 */
function medal_(nums) {
  const groups = {};
  CONFIG.MEDALS.forEach(m => groups[m.name] = []);
  nums.forEach(x => groups[medalFor_(x)].push(x));
  let best = null;
  CONFIG.MEDALS.forEach(m => { if (!best || groups[m.name].length > groups[best].length) best = m.name; });
  const g = groups[best];
  const medalCounts = Object.fromEntries(CONFIG.MEDALS.map(m => [m.name, groups[m.name].length]));
  return { medal: best, medalAvg: Math.round(g.reduce((a, b) => a + b, 0) / g.length * 100) / 100, medalCounts };
}

function chapterStats_(eventId) {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('chap:' + eventId);
  if (hit) return JSON.parse(hit);

  // Certified Wine Judges are kept out of the main averages and summarized separately.
  const judges = new Set(findRows_('Tasters', t => t.eventId === eventId && isTrue_(t.isJudge)).map(t => t.tasterId));
  const scores = findRows_('Scores', s => s.eventId === eventId);
  const wines = eventWines_(eventId).map(w => {
    const forWine = scores.filter(s => s.nationalWineId === w.id);
    const st = summarize_(forWine.filter(s => !judges.has(s.tasterId)).map(s => Number(s.score)));
    const judge = summarize_(forWine.filter(s => judges.has(s.tasterId)).map(s => Number(s.score)));
    // Faults reported (everyone, judges included): { Corked: 2, VA: 1 }. Sound / blank isn't counted.
    const faults = {};
    // A score marked with two faults counts once for each.
    forWine.forEach(s => conditionList_(s.condition).forEach(c => faults[c] = (faults[c] || 0) + 1));
    return Object.assign({ position: w.position, id: w.id, name: w.name, producer: w.producer, vintage: w.vintage }, st, { judge, faults });
  });
  // Rank by the frequency (medal) average, highest first; the straight mean only breaks ties.
  // Medal ranges don't overlap, so this also puts every Gold above every Silver, and so on.
  wines.slice().filter(w => w.medalAvg !== null).sort((a, b) => b.medalAvg - a.medalAvg || b.mean - a.mean)
    .forEach((w, i) => w.rank = i + 1);

  const scored = new Set(scores.map(s => s.tasterId));
  const judgeCount = [...scored].filter(id => judges.has(id)).length;
  const result = { wines, tasterCount: scored.size - judgeCount, judgeCount };
  cache.put('chap:' + eventId, JSON.stringify(result), CONFIG.CHAPTER_STATS_CACHE_SECONDS);
  return result;
}

function nationalStats_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('national');
  if (hit) return JSON.parse(hit);
  const rows = readTable_('NationalStats').map(r => ({
    id: r.nationalWineId, n: r.n, mean: r.mean, median: r.median, stdev: r.stdev,
    medal: r.medal || null, medalAvg: r.medalAvg === '' ? null : r.medalAvg,
    judgeMedal: r.judgeMedal || null, judgeMedalAvg: r.judgeMedalAvg === '' ? null : r.judgeMedalAvg,
    judgeN: r.judgeN === '' ? 0 : r.judgeN, judgeMean: r.judgeMean === '' ? null : r.judgeMean,
  }));
  cache.put('national', JSON.stringify(rows), CONFIG.NATIONAL_STATS_CACHE_SECONDS);
  return rows;
}

/**
 * Time-trigger target: rebuild the NationalStats sheet from all Scores of real chapters.
 * Practice tastings (ticked Practice, or any test chapter's) are left out, like the quiz's national % correct.
 * The national medal is the frequency medal (medal_): the range with the most scores, and the average of only those.
 */
function recomputeNationalStats() {
  const testEvents = new Set(readTable_('Events').filter(isPracticeEvent_).map(e => String(e.eventId)));
  const judges = new Set(readTable_('Tasters').filter(t => isTrue_(t.isJudge)).map(t => t.eventId + '|' + t.tasterId));
  const byWine = {}, judgeByWine = {};
  readTable_('Scores').filter(s => !testEvents.has(String(s.eventId))).forEach(s => {
    const bucket = judges.has(s.eventId + '|' + s.tasterId) ? judgeByWine : byWine;
    (bucket[s.nationalWineId] = bucket[s.nationalWineId] || []).push(Number(s.score));
  });
  const now = new Date();
  const ids = [...new Set(Object.keys(byWine).concat(Object.keys(judgeByWine)))].sort();
  const rows = ids.map(id => {
    const st = summarize_(byWine[id] || []), j = summarize_(judgeByWine[id] || []);
    return [id, st.n, st.mean ?? '', st.median ?? '', st.stdev ?? '', now, j.n, j.mean ?? '',
            st.medal ?? '', st.medalAvg ?? '', j.medal ?? '', j.medalAvg ?? ''];
  });
  const sh = sheet_('NationalStats');
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, SHEETS.NationalStats.length).clearContent();
  if (rows.length) sh.getRange(2, 1, rows.length, rows[0].length).setValues(rows);
  CacheService.getScriptCache().remove('national');
}

/** Taster view: own scores always; chapter + national only after reveal. */
function getResults(p, ctx) {
  const ev = ctx.taster.event;
  const myRows = findRows_('Scores', s => s.eventId === ev.eventId && s.tasterId === p.tasterId);
  const mine = myRows.reduce((o, s) => (o[s.nationalWineId] = s.score, o), {});
  const mineConditions = myRows.reduce((o, s) => (o[s.nationalWineId] = s.condition ? cleanCondition_(s.condition) : CONFIG.CONDITIONS[0], o), {});
  const all = ev.status === CONFIG.STATUS.REVEALED;
  const revealed = all ? null : revealedIds_(ev);
  const base = { status: ev.status, currentPosition: currentPos_(ev), mine, mineConditions, revealed: revealed || [],
                 quiz: ev.quizQuestionId ? liveKey_(quizLive_(ev)) : '' };   // phone then asks getQuiz
  if (!all && !revealed.length) return base;

  // Only revealed wines' names and stats leave the server.
  const full = chapterStats_(ev.eventId);
  const wines = all ? full.wines
    : revealed.map(id => full.wines.find(w => w.id === id)).filter(Boolean);   // in reveal order
  const ids = new Set(wines.map(w => w.id));
  return Object.assign(base, { revealed: wines.map(w => w.id),
    chapter: { wines, tasterCount: full.tasterCount },
    national: nationalStats_().filter(w => ids.has(w.id)) });
}

/** Organizer view: always available (organizer controls the reveal). */
function getPresenter(p, ctx) {
  const ev = requireOwnEvent_(p.eventId, ctx);
  const chapter = chapterStats_(ev.eventId);
  const ids = new Set(chapter.wines.map(w => w.id));
  return { status: ev.status, revealed: revealedIds_(ev), chapter, national: nationalStats_().filter(w => ids.has(w.id)),
           slides: slideImagesFor_(ev.eventId) };
}
