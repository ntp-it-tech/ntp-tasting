/**
 * Kit.gs — slides and the offline event kit.
 *
 * Master deck convention (speaker notes of each slide):
 *     WINE: NTPA   → a slide about that wine. A wine may have several (e.g. "pause to judge", reveal,
 *                    committee descriptors); they stay together, in deck order.
 *     ALWAYS       → kept in every kit (title, education, "time to taste", closing slides).
 *     neither      → left out of kits.
 * In a kit, ALWAYS slides keep their deck positions, and the chapter's wines (in its tasting order)
 * go where the first wine slide sits in the deck — so intro slides come before the wines, closing slides after.
 * tagMasterDeck() can add these tags for you; run buildSlideMap() after any change to the deck.
 */

const WINE_TAG_RE = /WINE:\s*([A-Za-z0-9_-]+)/;
const ALWAYS_RE = /\bALWAYS\b/;
const notesOf_ = slide => slide.getNotesPage().getSpeakerNotesShape().getText().asString();

/** Read the master deck, write each wine's slide objectIds (comma list, deck order) into the Wines sheet. */
function buildSlideMap() {
  const deck = SlidesApp.openById(CONFIG.MASTER_DECK_ID);
  const map = {};
  deck.getSlides().forEach(slide => {
    const m = notesOf_(slide).match(WINE_TAG_RE);
    if (m) (map[m[1].toUpperCase()] = map[m[1].toUpperCase()] || []).push(slide.getObjectId());
  });
  withLock_(() => readTable_('Wines').forEach(w => {
    const ids = (map[w.nationalWineId] || []).join(',');
    if (String(w.slideObjectId || '') !== ids) updateCell_('Wines', w, 'slideObjectId', ids);
  }));
  const wineIds = new Set(readTable_('Wines').map(w => w.nationalWineId));
  Object.keys(map).sort().forEach(id => console.log(`${id}: ${map[id].length} slide(s)${wineIds.has(id) ? '' : '  ← not in the Wines tab'}`));
  const missing = [...wineIds].filter(id => !map[id]);
  console.log(`Mapped ${Object.keys(map).length} wine(s).` + (missing.length ? ` No slides for: ${missing.join(', ')}` : ''));
}

/** Slide objectIds of one wine (Wines.slideObjectId is a comma list). */
function slideIds_(w) {
  return String(w.slideObjectId || '').split(',').map(x => x.trim()).filter(Boolean);
}

/**
 * Tag the master deck's speaker notes automatically: a slide whose text mentions "NTP-A" … "NTP-L"
 * (or NTPA … NTPL) gets "WINE: NTPx"; every other slide gets "ALWAYS". Slides already tagged are left alone.
 * Run previewDeckTags first to see what it would do. Then untag (delete ALWAYS) any slide you don't want in kits.
 */
function previewDeckTags() { tagDeck_(false); }
function tagMasterDeck() { tagDeck_(true); buildSlideMap(); }
function tagDeck_(write) {
  const deck = SlidesApp.openById(CONFIG.MASTER_DECK_ID);
  deck.getSlides().forEach((slide, i) => {
    const notes = notesOf_(slide);
    const text = slide.getShapes().map(sh => { try { return sh.getText().asString(); } catch (e) { return ''; } }).join(' \n ');
    const first = (text.trim().split('\n')[0] || '').trim().slice(0, 60);
    let tag, why;
    if (WINE_TAG_RE.test(notes) || ALWAYS_RE.test(notes)) { why = 'already tagged: ' + (notes.match(WINE_TAG_RE) || ['ALWAYS'])[0]; }
    else {
      const m = text.match(/\bNTP-?([A-L])\b/);
      tag = m ? 'WINE: NTP' + m[1] : 'ALWAYS';
      if (write) slide.getNotesPage().getSpeakerNotesShape().getText().appendText((notes.trim() ? '\n' : '') + tag);
    }
    console.log(`Slide ${i + 1}: ${tag ? (write ? 'tagged ' : 'would tag ') + tag : why}   — "${first}"`);
  });
}

/**
 * Offline kit: presentation PDF (selected wines, tasting order) + printable score sheet.
 * Returned as base64 so the browser downloads it directly — nothing is shared from Drive.
 */
function getKit(p, ctx) {
  const ev = requireOwnEvent_(p.eventId, ctx);
  const wines = eventWines_(ev.eventId);
  if (!wines.length) throw new AppError('Choose the wines first');
  const chapter = findOne_('Chapters', c => c.chapterId === ev.chapterId) || { name: ev.chapterId };

  return {
    // The score sheet never needs the deck; the presentation waits until the master deck is set up.
    presentation: CONFIG.MASTER_DECK_ID ? { filename: `${chapter.name} ${dateStr_(ev.date)} presentation.pdf`,
                    base64: Utilities.base64Encode(buildPresentationPdf_(wines).getBytes()) } : null,
    note: CONFIG.MASTER_DECK_ID ? '' : 'The presentation is not ready yet (the master slide deck has not been set up), so only the score sheet was downloaded.',
    scoreSheet:   { filename: `${chapter.name} ${dateStr_(ev.date)} score sheet.pdf`,
                    base64: Utilities.base64Encode(buildScoreSheetPdf_(chapter.name, dateStr_(ev.date), wines, p.tasters).getBytes()) },
  };
}

function buildPresentationPdf_(wines) {
  const copyFile = DriveApp.getFileById(CONFIG.MASTER_DECK_ID).makeCopy('TEMP kit ' + Date.now());
  try {
    const deck = SlidesApp.openById(copyFile.getId());
    const wanted = new Set(wines.flatMap(slideIds_));
    if (!wanted.size) throw new AppError('The slides for these wines have not been set up yet. Please ask the NTP admin.');

    // Keep ALWAYS slides + this tasting's wine slides; delete the rest.
    // The wines go where the first wine slide was: after the ALWAYS slides that came before it.
    let insertAt = null, alwaysSoFar = 0;
    deck.getSlides().forEach(s => {
      const notes = notesOf_(s);
      const isWine = WINE_TAG_RE.test(notes);
      if (isWine && insertAt === null) insertAt = alwaysSoFar;
      if (!isWine && ALWAYS_RE.test(notes)) alwaysSoFar++;
      else if (!wanted.has(s.getObjectId())) s.remove();
    });
    // Wine slides in the chapter's tasting order; each wine's own slides stay in deck order.
    let pos = insertAt === null ? alwaysSoFar : insertAt;
    wines.forEach(w => slideIds_(w).forEach(id => {
      const s = deck.getSlideById(id);
      if (s) s.move(pos++);
    }));
    deck.saveAndClose();
    return copyFile.getAs(MimeType.PDF);
  } finally {
    copyFile.setTrashed(true);
  }
}

/** Printable score sheet: Name, Judge ✓, one column per wine (tasting order). Rows = tasters expected + 2 spare. */
function buildScoreSheetPdf_(chapterName, date, wines, tastersExpected) {
  const rows = Math.min(Math.max(Math.round(Number(tastersExpected)) || 20, 1), 200) + 2;
  const h = v => String(v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const cols = wines.map(w => `<th>${h(w.id)}</th>`).join('');
  const blankRow = `<tr><td class="name"></td><td class="judge"></td>${wines.map(() => '<td></td>').join('')}</tr>`;
  const html = `
    <html><head><style>
      body{font-family:Arial,sans-serif;font-size:11pt}
      h1{font-size:16pt;margin:0 0 4px} p{margin:0 0 10px}
      table{border-collapse:collapse;width:100%} thead{display:table-header-group} tr{page-break-inside:avoid}
      th,td{border:1px solid #444;height:28px;text-align:center}
      td.name{width:28%;text-align:left} th.judge,td.judge{width:7%}
    </style></head><body>
      <h1>${h(chapterName)} — National Tasting</h1>
      <p>${h(date)} &nbsp;·&nbsp; Score each wine ${CONFIG.SCORE_MIN}–${CONFIG.SCORE_MAX}.
         If a wine is faulty, also write the fault next to your score: ${CONFIG.CONDITIONS.slice(1).join(', ')}.
         <br>AWS Certified Wine Judges: put a ✓ in the Judge column.</p>
      <table><thead><tr><th>Taster (first name or seat)</th><th class="judge">Judge ✓</th>${cols}</tr></thead>
      <tbody>${Array(rows).fill(blankRow).join('')}</tbody></table>
    </body></html>`;
  return Utilities.newBlob(html, 'text/html', 'sheet.html').getAs(MimeType.PDF);
}

/**
 * Slide images for the live presenter page. Pre-render with exportSlideImages()
 * (saves PNGs to a Drive folder shared "anyone with link") — stub for now.
 */
function slideImagesFor_(eventId) {
  return eventWines_(eventId).map(w => ({ position: w.position, id: w.id, slideObjectId: w.slideObjectId }));
}
