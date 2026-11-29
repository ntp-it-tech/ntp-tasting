/**
 * Tests.gs — dev-only helpers. Excluded from prod by prod/.claspignore.
 */

/** Adds a test chapter, you as its organizer, and three sample wines. */
function seedTestData() {
  const me = Session.getActiveUser().getEmail() || CONFIG.ADMIN_EMAIL;
  appendRows_('Chapters',   [{ chapterId: 'TEST', name: 'Test Chapter', accessLevel: 2, active: true }]);
  appendRows_('Organizers', [{ email: me, chapterId: 'TEST', name: 'Test Organizer', active: true }]);
  appendRows_('Wines', [
    { nationalWineId: 'W001', name: 'Sample Cabernet', producer: 'Winery A', region: 'Napa', vintage: 2021, price: 30 },
    { nationalWineId: 'W002', name: 'Sample Merlot',   producer: 'Winery B', region: 'Sonoma', vintage: 2020, price: 25 },
    { nationalWineId: 'W003', name: 'Sample Syrah',    producer: 'Winery C', region: 'Paso Robles', vintage: 2022, price: 28 },
  ]);
  console.log('Seeded for ' + me);
}

/** Quick check of the stats math. */
function testSummarize() {
  console.log(JSON.stringify(summarize_([15, 16, 17, 18])));  // mean 16.5, median 16.5
}

/** Simulates a doPost call from the editor without a browser. */
function testPing() {
  const out = doPost({ postData: { contents: JSON.stringify({ action: 'ping' }) } });
  console.log(out.getContent());
}
