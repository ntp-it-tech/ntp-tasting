/**
 * Survey.gs — the registration form's survey answers (MemberPress custom fields on the WordPress
 * Organizer Registration page: took part in 2026, submitted scores, how many tasters, which month…).
 *
 * The approval snippet (CLAUDE.md, MemberPress section) sends them with memberpressSignup as
 *   answers: [{ question: '<field label>', answer: '<text>' or ['<option>', …], type: '<MemberPress field type>' }]
 * They are saved in the SurveyAnswers tab, one row per answer (a checkbox list = one row per ticked option).
 * A new signup from the same email replaces that email's earlier answers.
 *
 * The SurveyTally tab counts them with formulas (QUERY over SurveyAnswers), so it is always up to date and
 * needs no code: multiple-choice questions counted per answer, written answers listed. Test addresses
 * (isTest: awsntptesting…, …+testing@ / …-testing@, ntptest+…@example.com) are kept in SurveyAnswers but left
 * out of the tally. Both tabs are made on first use (or by setupMasterSheets).
 */

const SURVEY_CHOICE_TYPES_ = ['dropdown', 'radios', 'checkbox', 'checkboxes', 'multiselect'];
const SURVEY_TEXT_TYPES_ = ['text', 'textarea'];

/** True for addresses used only for testing: their answers stay out of the tally. */
function isTestSignupEmail_(email) {
  const e = lower_(email);
  return /^awsntptesting(\+[^@]*)?@gmail\.com$/.test(e) || /^ntptest\+[^@]*@example\.com$/.test(e) ||
         /[+-]testing@/.test(e);
}

/** Save one signup's answers (replacing that email's earlier ones). Call inside withLock_. Returns rows saved. */
function saveSurveyAnswers_(email, chapterId, answers) {
  if (!Array.isArray(answers) || !answers.length) return 0;
  ensureSurveyTabs_();
  const now = new Date(), isTest = isTestSignupEmail_(email), rows = [];
  answers.slice(0, 60).forEach(a => {
    if (!a || typeof a !== 'object') return;
    const question = cleanText_(a.question, 150);
    const type = cleanText_(a.type, 30).toLowerCase() || 'text';
    if (!question || type === 'email' || type === 'password') return;   // contact emails are not survey answers
    const values = (Array.isArray(a.answer) ? a.answer : [a.answer]).map(v => cleanText_(v, 500)).filter(Boolean);
    values.slice(0, 20).forEach(answer =>
      rows.push({ receivedAt: now, email, chapterId: chapterId || '', question, answer, fieldType: type, isTest }));
  });
  deleteRows_('SurveyAnswers', r => lower_(r.email) === email);
  appendRows_('SurveyAnswers', rows);
  return rows.length;
}

/** Make the SurveyAnswers tab (headers) and the SurveyTally tab (formulas) if missing. Safe to re-run. */
function ensureSurveyTabs_() {
  const ss = ss_();
  const headers = SHEETS.SurveyAnswers;
  let sh = ss.getSheetByName('SurveyAnswers');
  if (!sh) {
    sh = ss.insertSheet('SurveyAnswers');
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    sh.setFrozenRows(1);
    console.log('Tab "SurveyAnswers" created');
  }
  if (ss.getSheetByName('SurveyTally')) return;

  const col = h => String.fromCharCode(65 + headers.indexOf(h));
  const [Q, A, E, C, T, X] = ['question', 'answer', 'email', 'chapterId', 'fieldType', 'isTest'].map(col);
  const last = String.fromCharCode(64 + headers.length);
  const src = `SurveyAnswers!A1:${last}`;
  const anyOf = (types) => '(' + types.map(t => `${T} = '${t}'`).join(' or ') + ')';
  const tally = ss.insertSheet('SurveyTally');
  tally.getRange('A1').setValue('Registration survey tally, worked out by formulas from the SurveyAnswers tab. ' +
    'Test addresses are left out. Don\'t type in this tab.').setFontWeight('bold');
  tally.getRange('A2').setValue('Organizers who answered');
  tally.getRange('B2').setFormula(`=IFERROR(COUNTUNIQUE(FILTER(SurveyAnswers!${E}2:${E}, SurveyAnswers!${X}2:${X} = FALSE)), 0)`);
  tally.getRange('A4').setValue('Multiple-choice answers').setFontWeight('bold');
  tally.getRange('A5').setFormula(`=IFERROR(QUERY(${src}, "select ${Q}, ${A}, count(${E}) where ${X} = false and ${anyOf(SURVEY_CHOICE_TYPES_)} ` +
    `group by ${Q}, ${A} order by ${Q}, count(${E}) desc label ${Q} 'Question', ${A} 'Answer', count(${E}) 'Organizers'", 1), "No answers yet")`);
  tally.getRange('E4').setValue('Written answers').setFontWeight('bold');
  tally.getRange('E5').setFormula(`=IFERROR(QUERY(${src}, "select ${Q}, ${A}, ${C}, ${E} where ${X} = false and ${anyOf(SURVEY_TEXT_TYPES_)} ` +
    `order by ${Q} label ${Q} 'Question', ${A} 'Answer', ${C} 'Chapter', ${E} 'Email'", 1), "No answers yet")`);
  tally.setColumnWidth(1, 320); tally.setColumnWidth(2, 260); tally.setColumnWidth(5, 320); tally.setColumnWidth(6, 320);
  tally.setFrozenRows(5);
  console.log('Tab "SurveyTally" created');
}
