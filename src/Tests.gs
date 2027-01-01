/**
 * Tests.gs — dev-only helpers. Excluded from prod by prod/.claspignore.
 */

/** Adds a test chapter, you as its organizer, and three sample wines. */
function seedTestData() {
  const me = Session.getActiveUser().getEmail() || CONFIG.ADMIN_EMAILS[0];
  appendRows_('Chapters',   [{ chapterId: 'TEST', name: 'Test Chapter', accessLevel: 2, active: true }]);
  appendRows_('Organizers', [{ email: me, chapterId: 'TEST', name: 'Test Organizer', active: true }]);
  appendRows_('Wines', [
    { nationalWineId: 'NTPA', name: 'Sample Cabernet', producer: 'Winery A', region: 'Napa', vintage: 2021, price: 30 },
    { nationalWineId: 'NTPB', name: 'Sample Merlot',   producer: 'Winery B', region: 'Sonoma', vintage: 2020, price: 25 },
    { nationalWineId: 'NTPC', name: 'Sample Syrah',    producer: 'Winery C', region: 'Paso Robles', vintage: 2022, price: 28 },
  ]);
  console.log('Seeded for ' + me);
}

/** Quick check of the stats math. */
function testSummarize() {
  console.log(JSON.stringify(summarize_([15, 16, 17, 18])));        // 2 Silver, 2 Gold → tie → Gold, medalAvg 17.5
  console.log(JSON.stringify(summarize_([12, 14, 15, 15.5, 16, 18]))); // 3 Silver → Silver, medalAvg 15.5
}

/** Simulates a doPost call from the editor without a browser. */
function testPing() {
  const out = doPost({ postData: { contents: JSON.stringify({ action: 'ping' }) } });
  console.log(out.getContent());
}

/** DEV: pretend Shopify Flow sent an order from the admin's email (matches their chapter). Check the Orders tab. */
function testShopifyOrder() {
  const r = shopifyOrder({ secret: PROPS.getProperty('SHOPIFY_SECRET'), order: {
    id: 'gid://shopify/Order/TEST' + Date.now(), name: '#TEST', email: CONFIG.ADMIN_EMAILS[0], customer: 'Test Customer',
    createdAt: new Date().toISOString(), note: 'test order', discountCodes: [],
    lineItems: [ { sku: 'NTPA', title: '2022 Some Chardonnay', quantity: 2 },
                 { sku: '', title: 'NTPC – 2021 Some Pinot Noir', quantity: 1 },
                 { sku: 'GIFTBAG', title: 'Gift bag', quantity: 1 },
                 { sku: 'UPS', title: 'UPS Shipping', quantity: 1 } ] } });
  console.log(JSON.stringify(r));
}

/**
 * DEV: MemberPress signup through doPost, as the WordPress snippet sends it. Uses ntptest addresses
 * (no emails sent) and deletes its own Organizers rows. Run makeMemberPressSecret once first.
 */
function testMemberPressSignup() {
  const secret = PROPS.getProperty('MEMBERPRESS_SECRET');
  if (!secret) throw new Error('Run makeMemberPressSecret first.');
  const post = body => JSON.parse(doPost({ postData: { contents: JSON.stringify(
    Object.assign({ action: 'memberpressSignup' }, body)) } }).getContent());
  const cleanup = () => withLock_(() => {
    deleteRows_('Organizers', r => /^ntptest\+mp\d+@example\.com$/.test(lower_(r.email)));
    deleteRows_('Chapters', c => /^Zzqtest /.test(String(c.name)));   // chapters made by the new-chapter checks
    if (ss_().getSheetByName('SurveyAnswers')) deleteRows_('SurveyAnswers', r => /^ntptest\+mp\d+@example\.com$/.test(lower_(r.email)));
  });
  const out = [];
  const check = (label, cond, detail) => out.push((cond ? 'PASS  ' : 'FAIL  ') + label + '  ' + JSON.stringify(detail));
  const auto = isTrue_(PROPS.getProperty('MEMBERPRESS_AUTO_APPROVE'));
  const chap = listChapters()[0];   // any real chapter, to test name matching

  cleanup();
  try {
    let r = post({ secret, email: 'NTPTest+mp1@example.com', first: 'Test', last: 'Organizer',
                   chapter: chap ? chap.name : '' });
    const row = findOne_('Organizers', o => lower_(o.email) === 'ntptest+mp1@example.com');
    check('new signup stored', r.ok && row, r);
    check('email lower-cased', row && row.email === 'ntptest+mp1@example.com', row && row.email);
    if (chap) check('chapter matched by name', r.ok && r.data.chapterId === chap.chapterId, r.data);
    check(auto && chap ? 'auto-approved (active TRUE)' : 'pending (active FALSE)',
          row && row.active === !!(auto && chap), row && row.active);

    r = post({ secret, email: 'ntptest+mp1@example.com', first: 'Changed', chapter: '' });
    check('repeat signup leaves row alone', r.ok && r.data.result === 'exists', r);
    check('still one row', findRows_('Organizers', o => lower_(o.email) === 'ntptest+mp1@example.com').length === 1, '');

    r = post({ secret, email: 'ntptest+mp2@example.com', first: 'No', last: 'Chapter', chapter: 'Nowhere Zzzq' });
    check('not "Name ST" and unknown → pending, no chapterId', r.ok && r.data.result === 'pending' && !r.data.chapterId, r);
    check('…and no chapter created', !findOne_('Chapters', c => /zzzq/i.test(String(c.name))), '');

    r = post({ secret, email: 'ntptest+mp5@example.com', first: 'New', last: 'Chapter', chapter: 'zzqtest town, ma' });
    const made = r.ok && findOne_('Chapters', c => String(c.chapterId) === r.data.chapterId);
    check('new "Name ST" chapter created', r.ok && r.data.newChapter && made && made.name === 'Zzqtest Town MA', r.data);
    check(auto ? 'new chapter → auto-approved' : 'new chapter → pending (auto-approve off)',
          r.ok && r.data.result === (auto ? 'approved' : 'pending'), r.data);
    const r2 = post({ secret, email: 'ntptest+mp6@example.com', first: 'Second', last: 'Organizer', chapter: 'AWS Zzqtest Town Chapter MA' });
    check('second signup joins the same chapter', r2.ok && r2.data.chapterId === r.data.chapterId && !r2.data.newChapter, r2.data);
    check('only one such chapter', findRows_('Chapters', c => /^Zzqtest Town/.test(String(c.name))).length === 1, '');

    if (chap) {
      r = post({ secret, email: 'ntptest+mp3@example.com', first: 'By', last: 'Id', chapter: chap.chapterId });
      check('chapter matched by chapterId', r.ok && r.data.chapterId === chap.chapterId, r.data);
    }

    // Survey answers (Survey.gs): saved one row per answer, contact emails skipped, a repeat signup replaces them.
    const answers = [
      { question: 'Did your chapter take part in 2026 NTP?', answer: 'Yes', type: 'radios' },
      { question: 'Which months?', answer: ['March', 'April'], type: 'checkboxes' },
      { question: 'Your Chapter Chair Email Address', answer: 'chair@example.com', type: 'email' },
      { question: 'If No, what kept your chapter from taking part?', answer: 'Zzq written answer', type: 'text' },
    ];
    r = post({ secret, email: 'ntptest+mp7@example.com', first: 'Survey', last: 'Test', chapter: 'Nowhere Zzzq', answers });
    let saved = findRows_('SurveyAnswers', a => lower_(a.email) === 'ntptest+mp7@example.com');
    check('survey: 4 rows saved (2 ticked months), email field skipped',
          r.ok && r.data.surveyAnswers === 4 && saved.length === 4 && !saved.some(a => /chair@/.test(a.answer)), r.data);
    check('survey: test address marked isTest', saved.every(a => a.isTest === true), saved.map(a => a.isTest));
    check('survey: SurveyTally tab exists', !!ss_().getSheetByName('SurveyTally'), '');
    r = post({ secret, email: 'ntptest+mp7@example.com', first: 'Survey', chapter: '', answers: [answers[0]] });
    saved = findRows_('SurveyAnswers', a => lower_(a.email) === 'ntptest+mp7@example.com');
    check('survey: repeat signup replaces the answers', r.ok && r.data.result === 'exists' && saved.length === 1, saved.length);
    check('survey: isTestSignupEmail_', isTestSignupEmail_('kristin+testing@gmail.com') && isTestSignupEmail_('k-testing@yahoo.com') &&
          !isTestSignupEmail_('kristin@gmail.com'), '');

    r = post({ secret: 'wrong', email: 'ntptest+mp4@example.com' });
    check('wrong secret refused', !r.ok && r.error === 'Not allowed', r);
    check('nothing stored for wrong secret', !findOne_('Organizers', o => lower_(o.email) === 'ntptest+mp4@example.com'), '');

    r = post({ secret, email: 'not-an-email', first: 'Bad' });
    check('bad email refused', !r.ok, r);

    const bad = JSON.parse(doPost({ postData: { contents: 'not json' } }).getContent());
    check('malformed body → Bad request', !bad.ok && bad.error === 'Bad request', bad);
  } finally {
    cleanup();
  }
  console.log('\n' + out.join('\n'));
  const failed = out.filter(x => x.startsWith('FAIL')).length;
  console.log(failed ? failed + ' check(s) FAILED' : 'All MemberPress checks passed');
}

