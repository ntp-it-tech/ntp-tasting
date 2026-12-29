/**
 * Quiz.gs — theme quiz at the tasting.
 *
 * Questions: national ones (QuizQuestions.eventId empty; the admin enters them once a season on Manage quiz)
 * plus a tasting's own extras (eventId = that tasting; the organizer adds them on the tasting page).
 * Each question has 2–4 choices (A–D) and one correct letter, plus optional difficulty (Easy / Medium / Difficult —
 * the organizer filters the quiz card by level), topic, explanation, source and points (from the committee's quiz sheet,
 * imported on Manage quiz; organizer page only, never sent to phones).
 *
 * At the event the organizer runs one question at a time (Events.quizQuestionId / quizState / quizMode):
 *   mode 'room'   — question on the projector, people answer aloud; phones just say "look at the screen"
 *   mode 'phones' — question on every phone, tasters tap A–D (they can change until the answer is shown)
 *   state 'ask' → 'answer' (correct answer + chapter tally shown) → ended (columns cleared)
 * Answers are kept per taster (QuizAnswers). The organizer sees the chapter's points total and a per-taster
 * leaderboard (quizScores_: correct phone answers × each question's points); phones never get either.
 */

const QUIZ_LETTERS = ['A', 'B', 'C', 'D'];
const QUIZ_LEVELS = ['Easy', 'Medium', 'Difficult'];

/** 'easy' / 'Hard' / 'difficult ' → Easy | Medium | Difficult; anything else → ''. */
function quizLevel_(v) {
  const s = String(v || '').trim().toLowerCase();
  if (!s) return '';
  if (/^(easy|e|1|beginner)/.test(s)) return 'Easy';
  if (/^(medium|med|m|2|intermediate|moderate)/.test(s)) return 'Medium';
  if (/^(difficult|hard|d|h|3|advanced|expert)/.test(s)) return 'Difficult';
  return null;
}

/** Questions as the page uses them. own = this tasting's extra (editable by its organizer). */
/** Points for a question: '' (none) or a number 0–100 (the committee's sheet: Easy 1, Medium 3, Difficult 5). null = invalid. */
function quizPoints_(v) {
  const s = String(v === undefined || v === null ? '' : v).trim();
  if (!s) return '';
  const n = Number(s);
  return isFinite(n) && n >= 0 && n <= 100 ? Math.round(n * 100) / 100 : null;
}

function quizQuestion_(r) {
  const choices = QUIZ_LETTERS.map(l => ({ letter: l, text: String(r['choice' + l] || '') })).filter(c => c.text);
  return { questionId: r.questionId, own: !!r.eventId, question: String(r.question || ''), choices,
           answer: String(r.answer || '').toUpperCase(), difficulty: quizLevel_(r.difficulty) || '',
           topic: String(r.topic || ''), explanation: String(r.explanation || ''), source: String(r.source || ''),
           points: quizPoints_(r.points) === null ? '' : quizPoints_(r.points) };
}

/** National questions first (season order), then this tasting's own; labelled Q1, Q2, … */
function quizFor_(eventId) {
  const rows = readTable_('QuizQuestions');
  const byPos = (a, b) => Number(a.position) - Number(b.position);
  const list = rows.filter(r => !r.eventId).sort(byPos)
    .concat(rows.filter(r => r.eventId === eventId).sort(byPos))
    .map(quizQuestion_);
  list.forEach((q, i) => q.label = 'Q' + (i + 1));
  return list;
}

/** Validate and normalise questions coming from a page. Keeps known questionIds so answers stay linked. */
function cleanQuiz_(list) {
  return (list || []).map((q, i) => {
    const question = cleanText_(q.question, 500);
    const choices = QUIZ_LETTERS.map((l, k) => cleanText_((q.choices || [])[k], 200));
    if (!question && choices.every(c => !c)) return null;                 // empty row: ignored
    const n = `Question ${i + 1}`;
    if (!question) throw new AppError(`${n}: type the question.`);
    const filled = choices.filter(Boolean).length;
    if (filled < 2) throw new AppError(`${n}: give at least two answers (A and B).`);
    if (choices.findIndex(c => !c) !== -1 && choices.findIndex(c => !c) < filled)
      throw new AppError(`${n}: fill the answers in order (A, B, then C, D) with no gaps.`);
    const answer = String(q.answer || '').toUpperCase();
    if (!QUIZ_LETTERS.slice(0, filled).includes(answer)) throw new AppError(`${n}: pick which answer is correct.`);
    const difficulty = quizLevel_(q.difficulty);
    if (difficulty === null) throw new AppError(`${n}: difficulty must be Easy, Medium or Difficult (or empty).`);
    const points = quizPoints_(q.points);
    if (points === null) throw new AppError(`${n}: points must be a number from 0 to 100 (or empty).`);
    return { questionId: /^Q[\w-]+$/.test(q.questionId || '') ? q.questionId : 'Q' + randomToken_(10),
             question, choiceA: choices[0], choiceB: choices[1], choiceC: choices[2], choiceD: choices[3], answer,
             difficulty, topic: cleanText_(q.topic, 100), explanation: cleanText_(q.explanation, 1000),
             source: cleanText_(q.source, 200), points };
  }).filter(Boolean);
}

/** Replace one set of questions (national: eventId '' — or one tasting's own), keeping order. */
function saveQuizSet_(eventId, list) {
  const clean = cleanQuiz_(list);
  withLock_(() => {
    deleteRows_('QuizQuestions', r => String(r.eventId || '') === eventId);
    appendRows_('QuizQuestions', clean.map((q, i) => Object.assign({ eventId, position: i + 1 }, q)));
  });
  return clean.length;
}

// ---------- Admin: the season's national quiz ----------

function adminGetQuiz(ctx) {
  requireAdmin_(ctx);
  return { questions: readTable_('QuizQuestions').filter(r => !r.eventId)
    .sort((a, b) => Number(a.position) - Number(b.position)).map(quizQuestion_) };
}

function adminSaveQuiz(p, ctx) {
  requireAdmin_(ctx);
  const count = saveQuizSet_('', p.questions);
  CacheService.getScriptCache().removeAll(['quizNat', 'quizPublic']);
  return Object.assign({ saved: count }, adminGetQuiz(ctx));
}

// ---------- Organizer ----------

/** Questions, live state and per-question tallies for the tasting page. */
function getEventQuiz(p, ctx) {
  const ev = requireOwnEvent_(p.eventId, ctx);
  const questions = quizFor_(ev.eventId);
  const answers = findRows_('QuizAnswers', a => a.eventId === ev.eventId);
  const nat = quizNational_();
  questions.forEach(q => {
    q.tally = quizTally_(q, answers.filter(a => a.questionId === q.questionId));
    if (!q.own && nat[q.questionId]) q.national = nat[q.questionId];
  });
  const tasters = findRows_('Tasters', t => t.eventId === ev.eventId);
  const sc = quizScores_(questions, answers, quizLive_(ev), tasters);
  return { questions, live: quizLive_(ev), joined: tasters.length, total: sc.total, tasters: sc.tasters };
}

/**
 * Quiz scores for the organizer (never sent to phones). Every correct phone answer earns its question's points.
 * total = the room's sum { points, correct, questions } (grows with the number of tasters);
 * tasters = per-taster leaderboard [{ tasterId, name, points, correct, answered, rank }], best first, ties share a rank.
 * Questions asked of the room leave no answers and add nothing; the live question counts only once its answer is shown.
 */
function quizScores_(questions, answers, live, tasters) {
  const r2 = n => Math.round(n * 100) / 100;
  const byId = {}, names = Object.fromEntries(tasters.map(t => [t.tasterId, String(t.displayName || '')]));
  let points = 0, correct = 0, asked = 0;
  questions.forEach(q => {
    if (live && live.questionId === q.questionId && live.state !== 'answer') return;
    const qa = answers.filter(a => a.questionId === q.questionId);
    if (!qa.length) return;
    asked++;
    const pts = typeof q.points === 'number' ? q.points : 0;
    qa.forEach(a => {
      const s = byId[a.tasterId] || (byId[a.tasterId] = { tasterId: a.tasterId, name: names[a.tasterId] || '(left)', points: 0, correct: 0, answered: 0 });
      s.answered++;
      if (String(a.choice).toUpperCase() === q.answer) { s.correct++; s.points += pts; correct++; points += pts; }
    });
  });
  const list = Object.values(byId).map(s => Object.assign(s, { points: r2(s.points) }))
    .sort((a, b) => b.points - a.points || b.correct - a.correct || a.name.localeCompare(b.name));
  list.forEach((s, i) => { s.rank = i && s.points === list[i - 1].points ? list[i - 1].rank : i + 1; });
  return { total: { points: r2(points), correct, questions: asked }, tasters: list };
}

function saveEventQuiz(p, ctx) {
  const ev = requireRunEvent_(p.eventId, ctx);
  const count = saveQuizSet_(ev.eventId, p.questions);
  return Object.assign({ saved: count }, getEventQuiz(p, ctx));
}

/**
 * Run the quiz: p.questionId + p.mode ('room'|'phones') asks it; p.state = 'answer' shows the answer;
 * p.questionId = '' ends it.
 */
function setQuizLive(p, ctx) {
  const ev = requireRunEvent_(p.eventId, ctx);
  let id = String(p.questionId || ''), state = '', mode = '';
  if (id) {
    if (!quizFor_(ev.eventId).some(q => q.questionId === id)) throw new AppError('That question is not in this tasting\'s quiz');
    state = p.state === 'answer' ? 'answer' : 'ask';
    mode = p.mode === 'room' ? 'room' : 'phones';
  }
  withLock_(() => {
    updateCell_('Events', ev, 'quizQuestionId', id);
    updateCell_('Events', ev, 'quizState', state);
    updateCell_('Events', ev, 'quizMode', mode);
  });
  return getEventQuiz(p, ctx);
}

function quizLive_(ev) {
  return ev.quizQuestionId ? { questionId: ev.quizQuestionId, state: ev.quizState || 'ask', mode: ev.quizMode || 'phones' } : null;
}

/** { n, counts: {A: 3, …}, correct, pct } for one question's answers. */
function quizTally_(q, answers) {
  const counts = Object.fromEntries(q.choices.map(c => [c.letter, 0]));
  answers.forEach(a => { if (counts[a.choice] !== undefined) counts[a.choice]++; });
  const n = answers.length, correct = counts[q.answer] || 0;
  return { n, counts, correct, pct: n ? Math.round(correct / n * 100) : null };
}

/** National % correct per national question, real tastings only (practice tastings and test chapters left out). Cached 10 min. */
function quizNational_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('quizNat');
  if (hit) return JSON.parse(hit);
  const nationalQs = readTable_('QuizQuestions').filter(r => !r.eventId).map(quizQuestion_);
  const realEvents = new Set(readTable_('Events').filter(e => !isPracticeEvent_(e)).map(e => e.eventId));
  const answers = readTable_('QuizAnswers').filter(a => realEvents.has(a.eventId));
  const out = {};
  nationalQs.forEach(q => {
    const mine = answers.filter(a => a.questionId === q.questionId);
    if (!mine.length) return;
    const t = quizTally_(q, mine);
    out[q.questionId] = { n: t.n, pct: t.pct, chapters: new Set(mine.map(a => a.eventId)).size };
  });
  cache.put('quizNat', JSON.stringify(out), 600);
  return out;
}

// ---------- Tasters (phones) ----------

/** What a phone shows: nothing, "look at the screen", or the question (+ answer and tally once shown). */
function getQuiz(p, ctx) {
  const ev = ctx.taster.event;
  const live = quizLive_(ev);
  if (!live) return { live: null };
  if (live.mode === 'room') return { live: { key: liveKey_(live), mode: 'room' } };
  const q = quizFor_(ev.eventId).find(x => x.questionId === live.questionId);
  if (!q) return { live: null };
  const answers = findRows_('QuizAnswers', a => a.eventId === ev.eventId && a.questionId === q.questionId);
  const mine = answers.find(a => a.tasterId === p.tasterId);
  const out = { key: liveKey_(live), mode: 'phones', state: live.state, questionId: q.questionId, label: q.label, points: q.points,
                question: q.question, choices: q.choices, mine: mine ? mine.choice : null, answered: answers.length };
  if (live.state === 'answer') Object.assign(out, { answer: q.answer, tally: quizTally_(q, answers) });
  return { live: out };
}

function liveKey_(live) { return [live.questionId, live.state, live.mode].join('|'); }

function submitQuizAnswer(p, ctx) {
  const ev = ctx.taster.event;
  const live = quizLive_(ev);
  if (!live || live.mode !== 'phones' || live.questionId !== p.questionId) throw new AppError('That question has finished');
  if (live.state !== 'ask') throw new AppError('The answer has been shown — answers are closed');
  if (!findOne_('Tasters', t => t.eventId === ev.eventId && t.tasterId === p.tasterId)) throw new AppError('Please re-join the tasting');
  const q = quizFor_(ev.eventId).find(x => x.questionId === p.questionId);
  const choice = String(p.choice || '').toUpperCase();
  if (!q || !q.choices.some(c => c.letter === choice)) throw new AppError('Pick one of the answers');
  withLock_(() => {
    deleteRows_('QuizAnswers', a => a.eventId === ev.eventId && a.questionId === q.questionId && a.tasterId === p.tasterId);
    appendRows_('QuizAnswers', [{ eventId: ev.eventId, questionId: q.questionId, tasterId: p.tasterId, choice, timestamp: new Date() }]);
  });
  return { saved: true, choice };
}

// ---------- Standalone quiz (docs/quiz.html) ----------

/**
 * Public: the season's national questions with their answers, for the try-it-yourself page anyone can open
 * (decided Dec 28 2026). Nothing is recorded, so it never touches QuizAnswers or the national % correct.
 * Cached 10 min (cleared by adminSaveQuiz); topic stays out, as on phones.
 */
function publicQuiz() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('quizPublic');
  if (hit) return JSON.parse(hit);
  const questions = readTable_('QuizQuestions').filter(r => !r.eventId)
    .sort((a, b) => Number(a.position) - Number(b.position)).map(quizQuestion_)
    .filter(q => q.question && q.choices.length >= 2 && q.answer)
    .map(q => ({ question: q.question, choices: q.choices, answer: q.answer, difficulty: q.difficulty,
                 points: q.points, explanation: q.explanation, source: q.source }));
  const out = { theme: CONFIG.SCORE_SHEET_THEME, questions };
  try { cache.put('quizPublic', JSON.stringify(out), 600); } catch (e) { /* over the 100 KB cache limit: just don't cache */ }
  return out;
}
