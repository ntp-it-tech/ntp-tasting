/**
 * Tests.gs — dev-only helpers. Excluded from prod by prod/.claspignore.
 */

/** Adds a test chapter, you as its organizer, and three sample wines. */
function seedTestData() {
  const me = Session.getActiveUser().getEmail() || CONFIG.ADMIN_EMAIL;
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
