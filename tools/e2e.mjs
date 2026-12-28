#!/usr/bin/env node
// End-to-end test of the NTP tasting flow against the DEV /exec API.
// Run from the repo folder (needs Node 18+), signed in as an active organizer of a TEST chapter (never the admin — the admin can't create tastings):
//   node tools/e2e.mjs request <email>        → emails a sign-in code
//   node tools/e2e.mjs verify <email> <code>  → saves a session in tools/session.json (git-ignored)
//   node tools/e2e.mjs run                    → full flow (~3 min); deletes its test tasting at the end
//   node tools/e2e.mjs signout                → ends the session and removes session.json
// Uses the API URL in docs/js/config.js (set CONFIG_JS to use another config file).
import fs from 'node:fs';
import path from 'node:path';
const DIR = path.dirname(new URL(import.meta.url).pathname);
const cfg = fs.readFileSync(process.env.CONFIG_JS || path.join(DIR, '..', 'docs', 'js', 'config.js'), 'utf8');
const API = cfg.match(/https:\/\/script\.google\.com[^'"]+/)[0];
const SESSION_FILE = path.join(DIR, 'session.json');

async function call(action, params = {}) {
  const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ action, ...params }), redirect: 'follow' });
  const j = JSON.parse(await r.text());
  if (!j.ok) { const e = new Error(j.error); e.api = true; throw e; }
  return j.data;
}
let pass = 0, fail = 0; const failures = [];
function check(name, cond, detail = '') {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; failures.push(name + (detail ? ' — ' + detail : '')); console.log('  ✗ ' + name + (detail ? '  — ' + detail : '')); }
}
async function expectError(name, fn, re) {
  try { await fn(); check(name, false, 'no error'); }
  catch (e) { check(name, e.api && (!re || re.test(e.message)), e.message); }
}
const localDate = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const near = (a, b) => a === b || (a != null && b != null && Math.abs(a - b) < 0.006);
function stats(nums) {   // same rules as Stats.gs
  const n = nums.length; if (!n) return { n: 0, mean: null };
  const s = nums.slice().sort((a, b) => a - b), mean = nums.reduce((a, b) => a + b, 0) / n;
  const median = n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
  const sd = n > 1 ? Math.sqrt(nums.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) : 0;
  const M = [['Gold', 17], ['Silver', 15], ['Bronze', 13], ['No Medal', -Infinity]];
  const g = Object.fromEntries(M.map(m => [m[0], []]));
  nums.forEach(x => g[M.find(m => x >= m[1])[0]].push(x));
  let best = null; M.forEach(([m]) => { if (!best || g[m].length > g[best].length) best = m; });
  const r = x => Math.round(x * 100) / 100;
  return { n, mean: r(mean), median: r(median), stdev: r(sd), medal: best, medalAvg: r(g[best].reduce((a, b) => a + b, 0) / g[best].length) };
}

const USAGE = `Usage (always tests DEV):
  tools/e2e.mjs request <email>          email a sign-in code
  tools/e2e.mjs verify <email> <code>    sign in with the 6-digit code from that email
  tools/e2e.mjs run                      run the tests
  tools/e2e.mjs signout`;
const stop = m => { console.log(m); process.exit(1); };
const [cmd, a1, a2] = process.argv.slice(2);
const needEmail = () => { if (!a1 || !a1.includes('@')) stop('Missing email.\n\n' + USAGE); };
const readSession = () => { try { return JSON.parse(fs.readFileSync(SESSION_FILE, 'utf8')); } catch { stop('Not signed in. Run request, then verify, first.\n\n' + USAGE); } };
try {
  if (cmd === 'request') { needEmail(); await call('requestCode', { email: a1 }); console.log(`Code sent to ${a1}. Next: tools/e2e.mjs verify ${a1} <code>`); process.exit(0); }
  if (cmd === 'verify') {
    needEmail();
    if (!/^\d{6}$/.test(a2 || '')) stop(`Missing the 6-digit code. Type it after the email:\n  tools/e2e.mjs verify ${a1} 123456`);
    const d = await call('verifyCode', { email: a1, code: a2 });
    fs.writeFileSync(SESSION_FILE, JSON.stringify(d), { mode: 0o600 });
    console.log('Signed in:', d.chapterName, d.isAdmin ? '(admin)' : '', '\nNext: tools/e2e.mjs run');
    process.exit(0);
  }
  if (cmd === 'signout') { await call('signOut', { session: readSession().session }); fs.unlinkSync(SESSION_FILE); console.log('Signed out'); process.exit(0); }
} catch (e) { if (e.api) stop('Server says: ' + e.message); throw e; }
if (cmd !== 'run') stop(USAGE);

const me0 = readSession();
const session = me0.session;
const org = (action, p = {}) => call(action, { session, ...p });
const t0 = Date.now();
let ev = null;
try {
  console.log('\n1. Connection and sign-in');
  check('ping', (await call('ping')).ok === true);
  const me = await org('me');
  if (me.canCreate === false) {
    console.log('\nThis is the NTP admin, who manages but never runs tastings. Run the test as a test-chapter\n' +
                'organizer instead: request + verify with that organizer\'s email (not the admin\'s).');
    process.exit(1);
  }
  check('me returns organizer', !!me.email, JSON.stringify(me.chapterName));
  await expectError('organizer action without session refused', () => call('listEvents'), /sign in/i);
  const wines = await org('listWines');
  check('12 wines NTPA–NTPL loaded', wines.length === 12 && wines[0].id === 'NTPA' && wines[11].id === 'NTPL', wines.map(w => w.id).join(','));

  console.log('\n2. Create tasting and pick wines');
  const today = localDate();
  ev = await org('createEvent', { date: today, practice: true });
  check('createEvent returns id, 4-digit PIN, link token', ev.eventId && /^\d{4}$/.test(String(ev.pin)) && ev.joinToken, JSON.stringify(ev));
  check('created as a practice tasting', ev.isPractice === true, String(ev.isPractice));
  const listed = (await org('listEvents')).find(e => e.eventId === ev.eventId);
  check('listEvents includes it, marked practice', !!listed && listed.isPractice === true, JSON.stringify(listed));
  let adm = await org('getEventAdmin', { eventId: ev.eventId });
  check('new tasting: status setup, no wines', adm.status === 'setup' && adm.wines.length === 0);
  check('new tasting: one wine at a time by default', adm.currentPosition === 1, String(adm.currentPosition));
  const access = { e: ev.eventId, t: ev.joinToken, pin: ev.pin };
  // Tasters may join before scoring opens (QR code up as people arrive): registered, no wines yet, can't score.
  const annEarly = await call('joinEvent', { ...access, displayName: 'Ann' });
  check('taster can join before scoring opens: waiting, no wines yet', !!annEarly.tasterId && annEarly.status === 'setup' && annEarly.wines.length === 0, JSON.stringify(annEarly));
  check('organizer sees the early taster', (await org('getEventAdmin', { eventId: ev.eventId })).tasters.some(t => t.tasterId === annEarly.tasterId));
  await expectError('no scoring before Open scoring', () => call('submitScores', { ...access, tasterId: annEarly.tasterId, scores: { NTPA: 15 } }), /closed/i);
  await expectError('setWines with no valid wines refused', () => org('setWines', { eventId: ev.eventId, wines: ['NTPZ'] }), /at least one/i);
  const ORDER = ['NTPC', 'NTPA', 'NTPF', 'NTPL'];
  await org('setWines', { eventId: ev.eventId, wines: [...ORDER, 'NTPZ'] });
  adm = await org('getEventAdmin', { eventId: ev.eventId });
  check('wines saved in chosen order, bad ID dropped', adm.wines.map(w => w.id).join() === ORDER.join() && adm.wines.map(w => w.position).join() === '1,2,3,4', adm.wines.map(w => w.position + w.id).join(' '));

  console.log('\n3. Open scoring; tasters join');
  await org('setCurrentWine', { eventId: ev.eventId, position: '' });   // organizer picked all at once before opening
  const opened = await org('setStatus', { eventId: ev.eventId, status: 'open' });
  check('Open scoring always starts one wine at a time', opened.currentPosition === 1 &&
    (await org('getEventAdmin', { eventId: ev.eventId })).currentPosition === 1, JSON.stringify(opened));
  await expectError('wrong PIN refused', () => call('joinEvent', { ...access, pin: '0000' === String(ev.pin) ? '1111' : '0000', displayName: 'X' }), /PIN/i);
  await expectError('bad link refused', () => call('joinEvent', { ...access, t: 'nope', displayName: 'X' }), /not valid/i);
  await expectError('join needs a name', () => call('joinEvent', { ...access, displayName: '  ' }), /name/i);
  const ann = await call('joinEvent', { ...access, tasterId: annEarly.tasterId });   // her phone re-joins by itself at Open scoring
  check('early taster gets the wines once scoring opens', ann.tasterId === annEarly.tasterId && ann.status === 'open', JSON.stringify(ann).slice(0, 120));
  check('join hides wine names', ann.wines.length === 4 && ann.wines.every(w => !('name' in w)) && ann.wines[0].id === 'NTPC');
  const bob = await call('joinEvent', { ...access, displayName: 'Bob' });
  const jo = await call('joinEvent', { ...access, displayName: 'Judge Jo', isJudge: true });
  const again = await call('joinEvent', { ...access, tasterId: ann.tasterId });
  check('re-join keeps the same taster', again.tasterId === ann.tasterId);
  check('phones told this is a practice (test chapter) tasting', ann.isTest === true, String(ann.isTest));   // the e2e organizer is in a TEST chapter

  console.log('\n4. Scoring, all wines at once');
  await org('setCurrentWine', { eventId: ev.eventId, position: '' });
  check('switched to all wines at once', (await call('joinEvent', { ...access, tasterId: ann.tasterId })).currentPosition === null);
  const T = (who, scores, conditions) => call('submitScores', { ...access, tasterId: who.tasterId, scores, conditions });
  let r = await T(ann, { NTPC: 12, NTPA: 17, NTPF: 15.5, NTPL: 18, NTPB: 19 }, { NTPA: 'Corked' });
  check('Ann: 4 saved, wine not in tasting ignored', r.saved === 4, JSON.stringify(r));
  r = await T(bob, { NTPC: 14, NTPA: 25, NTPF: 16, NTPL: 17.5 });
  check('Bob: out-of-range score (25) ignored', r.saved === 3, JSON.stringify(r));
  await T(bob, { NTPA: 13 }, { NTPA: 'oxidized' });
  await T(jo, { NTPC: 19, NTPA: 18, NTPF: 17, NTPL: 16 }, { NTPF: ['Brett'] });   // list form too
  await T(ann, { NTPC: 13 });   // change of mind: replaces 12
  await expectError('all-invalid submission refused', () => T(ann, { NTPC: 'abc' }), /No valid/i);
  r = await call('getResults', { ...access, tasterId: ann.tasterId });
  check('own scores visible, re-submit replaced', r.mine.NTPC === 13 && r.mine.NTPA === 17 && Object.keys(r.mine).length === 4, JSON.stringify(r.mine));
  check('own fault stored (Corked)', r.mineConditions.NTPA === 'Corked' && r.mineConditions.NTPC === 'Sound');
  check('no chapter results before reveal', !r.chapter);

  console.log('\n5. One wine at a time + wine-by-wine reveal');
  await org('setCurrentWine', { eventId: ev.eventId, position: 1 });
  check('phone sees current position 1', (await call('joinEvent', { ...access, tasterId: bob.tasterId })).currentPosition === 1);
  await expectError('scoring a later wine refused', () => T(bob, { NTPA: 14 }), /NTPC/);
  r = await T(bob, { NTPC: 14.5, NTPA: 14 });
  check('only the current wine is saved', r.saved === 1);
  await expectError('position out of range refused', () => org('setCurrentWine', { eventId: ev.eventId, position: 9 }), /position/i);
  await org('setRevealed', { eventId: ev.eventId, wineId: 'NTPC' });
  r = await call('getResults', { ...access, tasterId: bob.tasterId });
  check('only NTPC revealed to phones', r.revealed.join() === 'NTPC' && r.chapter.wines.length === 1 && r.chapter.wines[0].name, JSON.stringify(r.revealed));
  check('national row only for revealed wine', (r.national || []).every(w => w.id === 'NTPC'));
  await expectError('revealed wine locked', () => T(bob, { NTPC: 10 }), /revealed/i);
  await org('setCurrentWine', { eventId: ev.eventId, position: 2 });
  r = await T(jo, { NTPA: 18.5 });
  check('next wine scorable after Proceed', r.saved === 1);
  await expectError('reveal wine not in tasting refused', () => org('setRevealed', { eventId: ev.eventId, wineId: 'NTPB' }), /not in this tasting/i);
  await org('setRevealed', { eventId: ev.eventId, wineId: 'NTPC', revealed: false });
  check('Hide un-reveals', (await call('getResults', { ...access, tasterId: bob.tasterId })).revealed.length === 0);
  await org('setCurrentWine', { eventId: ev.eventId, position: '' });
  check('All wines at once restored', (await org('getEventAdmin', { eventId: ev.eventId })).currentPosition === null);

  console.log('\n6. Paper scores in the organizer grid');
  r = await org('enterScores', { eventId: ev.eventId, rows: [
    { displayName: 'Carol (paper)', scores: { NTPC: 15, NTPA: 16, NTPF: 11, NTPL: 17 }, conditions: { NTPF: 'brett; va, Sound' } },   // several faults, any order/case
    { displayName: 'Dan (paper judge)', isJudge: true, scores: { NTPC: 17, NTPA: 17, NTPF: 15, NTPL: 19 } },
    { tasterId: bob.tasterId, scores: { NTPF: 16.5 } },
  ] });
  check('grid saved 9 scores', r.saved === 9, JSON.stringify(r));
  adm = await org('getEventAdmin', { eventId: ev.eventId });
  check('5 tasters in grid', adm.tasters.length === 5, adm.tasters.map(t => t.displayName).join(', '));
  check('judge flags (Jo, Dan)', adm.tasters.filter(t => t.isJudge).map(t => t.displayName).sort().join() === 'Dan (paper judge),Judge Jo');
  check('several faults stored in list order (VA, Brett)', adm.tasters.find(t => t.displayName.startsWith('Carol')).conditions.NTPF === 'VA, Brett',
    adm.tasters.find(t => t.displayName.startsWith('Carol')).conditions.NTPF);
  // The grid sends only changed boxes, so a Judge tick on its own arrives with no scores.
  r = await org('enterScores', { eventId: ev.eventId, rows: [{ tasterId: bob.tasterId, isJudge: true, scores: {} }] });
  const bobJudge = (await org('getEventAdmin', { eventId: ev.eventId })).tasters.find(t => t.tasterId === bob.tasterId).isJudge;
  const r2 = await org('enterScores', { eventId: ev.eventId, rows: [{ tasterId: bob.tasterId, isJudge: false, scores: {} }] });
  adm = await org('getEventAdmin', { eventId: ev.eventId });
  check('Judge tick alone saves (no scores sent)', r.saved === 0 && bobJudge === true && r2.saved === 0
    && !adm.tasters.find(t => t.tasterId === bob.tasterId).isJudge && adm.tasters.length === 5, JSON.stringify(r));

  console.log('\n7. Chapter stats (non-judges only, judges separate)');
  const S = { // final expected scores
    Ann: { NTPC: 13, NTPA: 17, NTPF: 15.5, NTPL: 18 }, Bob: { NTPC: 14.5, NTPA: 13, NTPF: 16.5, NTPL: 17.5 },
    Carol: { NTPC: 15, NTPA: 16, NTPF: 11, NTPL: 17 },
    Jo: { NTPC: 19, NTPA: 18.5, NTPF: 17, NTPL: 16 }, Dan: { NTPC: 17, NTPA: 17, NTPF: 15, NTPL: 19 } };
  const P = await org('getPresenter', { eventId: ev.eventId });
  check('taster count 3, judge count 2', P.chapter.tasterCount === 3 && P.chapter.judgeCount === 2, `${P.chapter.tasterCount}/${P.chapter.judgeCount}`);
  for (const w of P.chapter.wines) {
    const e = stats(['Ann', 'Bob', 'Carol'].map(k => S[k][w.id])), j = stats(['Jo', 'Dan'].map(k => S[k][w.id]));
    check(`${w.id}: n/mean/median/SD/medal/medal avg`, w.n === e.n && near(w.mean, e.mean) && near(w.median, e.median) && near(w.stdev, e.stdev) && w.medal === e.medal && near(w.medalAvg, e.medalAvg),
      `got ${w.n} ${w.mean} ${w.median} ${w.stdev} ${w.medal} ${w.medalAvg}; want ${e.n} ${e.mean} ${e.median} ${e.stdev} ${e.medal} ${e.medalAvg}`);
    check(`${w.id}: judge stats`, w.judge.n === 2 && near(w.judge.mean, j.mean) && w.judge.medal === j.medal, `got ${w.judge.n} ${w.judge.mean} ${w.judge.medal}; want ${j.mean} ${j.medal}`);
  }
  const byId = Object.fromEntries(P.chapter.wines.map(w => [w.id, w]));
  check('faults counted, each fault once (NTPA Corked+Oxidized, NTPF Brett 2 + VA 1)', byId.NTPA.faults.Corked === 1 && byId.NTPA.faults.Oxidized === 1 && byId.NTPF.faults.Brett === 2 && byId.NTPF.faults.VA === 1 && !Object.keys(byId.NTPC.faults).length, JSON.stringify(P.chapter.wines.map(w => [w.id, w.faults])));
  // Rank follows the frequency (medal) average: NTPL Gold 17.5, NTPA Gold 17 (three-way tie → higher medal), NTPF Silver 16, NTPC Bronze 13.75
  const rankOrder = P.chapter.wines.slice().sort((a, b) => a.rank - b.rank).map(w => w.id).join();
  check('rank by medal average (NTPL, NTPA, NTPF, NTPC)', rankOrder === 'NTPL,NTPA,NTPF,NTPC', rankOrder);
  check('medal averages use only the winning range (NTPC Bronze 13.75, NTPF Silver 16)', near(byId.NTPC.medalAvg, 13.75) && byId.NTPC.medal === 'Bronze' && near(byId.NTPF.medalAvg, 16) && byId.NTPF.medal === 'Silver',
    `NTPC ${byId.NTPC.medal} ${byId.NTPC.medalAvg}, NTPF ${byId.NTPF.medal} ${byId.NTPF.medalAvg}`);

  console.log('\n8. Close, then reveal all');
  await org('setStatus', { eventId: ev.eventId, status: 'closed' });
  await expectError('phone scoring refused when closed', () => T(ann, { NTPC: 10 }), /closed/i);
  check('organizer grid still accepts paper scores when closed', (await org('enterScores', { eventId: ev.eventId, rows: [{ tasterId: bob.tasterId, scores: { NTPL: 17.5 } }] })).saved === 1);
  await org('setStatus', { eventId: ev.eventId, status: 'revealed' });
  r = await call('getResults', { ...access, tasterId: ann.tasterId });
  check('reveal all: 4 wines with names, in tasting order', r.chapter.wines.map(w => w.id).join() === ORDER.join() && r.chapter.wines.every(w => w.name), r.chapter.wines.map(w => w.id).join());
  check('taster sees chapter taster count 3', r.chapter.tasterCount === 3);
  check('national block present', Array.isArray(r.national), `${(r.national || []).length} rows (refreshes every 10 min)`);
  await expectError('setWines refused after close', () => org('setWines', { eventId: ev.eventId, wines: ['NTPA'] }), /before the event closes/i);

  console.log('\n9. Theme quiz');
  await expectError('quiz question without a correct answer refused', () => org('saveEventQuiz', { eventId: ev.eventId,
    questions: [{ question: 'Q?', choices: ['a', 'b'], answer: '' }] }), /correct/i);
  await expectError('quiz difficulty other than Easy/Medium/Difficult refused', () => org('saveEventQuiz', { eventId: ev.eventId,
    questions: [{ question: 'Q?', choices: ['a', 'b'], answer: 'A', difficulty: 'Impossible' }] }), /difficulty/i);
  await expectError('quiz points outside 0–100 refused', () => org('saveEventQuiz', { eventId: ev.eventId,
    questions: [{ question: 'Q?', choices: ['a', 'b'], answer: 'A', points: 'lots' }] }), /points/i);
  let qz = await org('saveEventQuiz', { eventId: ev.eventId, questions: [{ question: 'Which grape is the theme?', choices: ['Syrah', 'Grenache', 'Mourvèdre', ''], answer: 'B',
    difficulty: 'hard', topic: 'Garnacha', explanation: 'Grenache is the French name.', points: '5' }] });
  const own = qz.questions.filter(q => q.own);
  check('own quiz question saved (3 choices, answer B)', own.length === 1 && own[0].choices.length === 3 && own[0].answer === 'B', JSON.stringify(own));
  check('difficulty "hard" saved as Difficult, with topic, explanation and 5 points', own[0].difficulty === 'Difficult' && own[0].topic === 'Garnacha' && own[0].points === 5 &&
    own[0].explanation === 'Grenache is the French name.', JSON.stringify(own[0]));
  const qid = own[0].questionId;
  const Q = (action, who, extra = {}) => call(action, { ...access, tasterId: who.tasterId, ...extra });
  check('no quiz on phones until asked', (await Q('getQuiz', ann)).live === null);
  await org('setQuizLive', { eventId: ev.eventId, questionId: qid, mode: 'room' });
  check('ask the room: phones told to look at the screen', (await Q('getQuiz', ann)).live.mode === 'room');
  await expectError('no phone answers in room mode', () => Q('submitQuizAnswer', ann, { questionId: qid, choice: 'A' }), /finished/i);
  await org('setQuizLive', { eventId: ev.eventId, questionId: qid, mode: 'phones' });
  let lv = (await Q('getQuiz', ann)).live;
  check('phones get the question and points, not the answer', lv.question && lv.choices.length === 3 && lv.answer === undefined && lv.explanation === undefined && lv.points === 5 && !('tally' in lv), JSON.stringify(lv));
  check('results poll carries the quiz key', !!(await Q('getResults', bob)).quiz);
  await Q('submitQuizAnswer', ann, { questionId: qid, choice: 'A' });
  await Q('submitQuizAnswer', ann, { questionId: qid, choice: 'B' });   // changed her mind
  await Q('submitQuizAnswer', bob, { questionId: qid, choice: 'C' });
  await Q('submitQuizAnswer', jo, { questionId: qid, choice: 'B' });
  await expectError('answer not in the choices refused', () => Q('submitQuizAnswer', bob, { questionId: qid, choice: 'D' }), /Pick one/i);
  check('changed answer replaces the old one', (await Q('getQuiz', ann)).live.mine === 'B');
  const early = (await org('getEventQuiz', { eventId: ev.eventId })).total;
  check('chapter total waits until the answer is shown', early && early.questions === 0 && early.points === 0, JSON.stringify(early));
  qz = await org('setQuizLive', { eventId: ev.eventId, questionId: qid, mode: 'phones', state: 'answer' });
  const t = qz.questions.find(q => q.questionId === qid).tally;
  check('chapter tally: 3 answers, 2 correct (67%)', t.n === 3 && t.correct === 2 && t.pct === 67 && t.counts.C === 1, JSON.stringify(t));
  check('chapter quiz total: 2 correct × 5 points = 10', qz.total && qz.total.points === 10 && qz.total.correct === 2 && qz.total.questions === 1, JSON.stringify(qz.total));
  const board = (qz.tasters || []).map(s => `${s.rank}:${s.name}:${s.points}`).join(',');
  check('taster leaderboard: Ann and Judge Jo 5 (joint 1st), Bob 0 (3rd)', board === '1:Ann:5,1:Judge Jo:5,3:Bob:0', board);
  check('phones never get the leaderboard', !('tasters' in (await Q('getQuiz', ann)).live) && !('tasters' in await Q('getResults', ann)), '');
  lv = (await Q('getQuiz', bob)).live;
  check('after Show answer phones see answer + tally', lv.answer === 'B' && lv.tally.n === 3 && lv.mine === 'C', JSON.stringify(lv));
  await expectError('answers closed once shown', () => Q('submitQuizAnswer', bob, { questionId: qid, choice: 'B' }), /closed/i);
  await org('setQuizLive', { eventId: ev.eventId, questionId: '' });
  check('ended: phones clear', (await Q('getQuiz', ann)).live === null && !(await Q('getResults', ann)).quiz);

  console.log('\n10. Offline kit and manual');
  const k = await org('getKit', { eventId: ev.eventId });
  check('score sheet PDF builds', Buffer.from(k.scoreSheet.base64, 'base64').subarray(0, 4).toString() === '%PDF');
  if (k.presentation) check('presentation PDF builds', Buffer.from(k.presentation.base64, 'base64').subarray(0, 4).toString() === '%PDF');
  else console.log('  – presentation: ' + k.note);
  const p1 = await org('openPresentation', { eventId: ev.eventId });
  check('Google Slides presentation link', /^https:\/\/docs\.google\.com\/presentation\/d\/[\w-]+\//.test(p1.url || ''), p1.url);
  const p2 = await org('openPresentation', { eventId: ev.eventId });
  check('presentation reused while wines unchanged', p2.url === p1.url, p2.url);
  // No cookies here: a sign-in page means "anyone with the link" was refused (e.g. shared drive settings).
  const pv = await fetch(p1.url, { redirect: 'follow' });
  check('presentation opens without a Google sign-in', pv.ok && !/accounts\.google\.com/.test(pv.url), `${pv.status} ${pv.url}`);
  check('organizer manual served', ((await org('getManual', { which: 'organizer' })).html || '').length > 10000);

  console.log('\n11. Delete tasting');
  if (!adm.isTest) await expectError('delete needs the date typed (real chapter)', () => org('deleteEvent', { eventId: ev.eventId, confirm: 'nope' }), /type its date/i);
  r = await org('deleteEvent', { eventId: ev.eventId, confirm: today });
  check('deleted: 1 event, 4 wines, 5 tasters, 20 scores', r.events === 1 && r.wines === 4 && r.tasters === 5 && r.scores === 20, JSON.stringify(r));
  check('presentation copy trashed with the tasting', r.presentations === 1, JSON.stringify(r));
  check('quiz answers and own questions deleted with it', r.quizAnswers === 3 && r.quizQuestions === 1, JSON.stringify(r));
  ev = null;
} catch (e) {
  fail++; failures.push('stopped: ' + e.message); console.log('\n  ✗ STOPPED: ' + (e.stack || e.message));
} finally {
  if (ev) { try { const d = localDate(); await org('deleteEvent', { eventId: ev.eventId, confirm: d }); console.log('  (cleanup: test tasting deleted)'); } catch (e) { console.log('  cleanup failed for ' + ev.eventId + ': ' + e.message); } }
  console.log(`\n${pass} passed, ${fail} failed in ${Math.round((Date.now() - t0) / 1000)} s`);
  failures.forEach(f => console.log('  FAIL ' + f));
}
