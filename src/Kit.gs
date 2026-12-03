/**
 * Kit.gs — slides and the offline event kit.
 *
 * Master deck convention: put a line in each wine slide's SPEAKER NOTES:
 *     WINE: NTPA
 * Slides with "ALWAYS" in their notes (title, rules, etc.) are kept in every kit.
 * Run buildSlideMap() once after editing the master deck.
 */

/** Read the master deck, write each wine's slide objectId into the Wines sheet. */
function buildSlideMap() {
  const deck = SlidesApp.openById(CONFIG.MASTER_DECK_ID);
  const map = {};
  deck.getSlides().forEach(slide => {
    const notes = slide.getNotesPage().getSpeakerNotesShape().getText().asString();
    const m = notes.match(/WINE:\s*([A-Za-z0-9_-]+)/);
    if (m) map[m[1]] = slide.getObjectId();
  });
  const wines = readTable_('Wines');
  wines.forEach(w => { if (map[w.nationalWineId]) updateCell_('Wines', w, 'slideObjectId', map[w.nationalWineId]); });
  console.log('Mapped ' + Object.keys(map).length + ' slides');
}

/**
 * Offline kit: presentation PDF (selected wines, tasting order) + printable score sheet.
 * Returned as base64 so the browser downloads it directly — nothing is shared from Drive.
 */
function getKit(p, ctx) {
  const ev = requireOwnEvent_(p.eventId, ctx);
  const wines = eventWines_(ev.eventId);
  if (!wines.length) throw new AppError('Choose the wines first');
  if (!CONFIG.MASTER_DECK_ID) throw new AppError('The offline kit is not ready yet: the master slide deck has not been set up. Please ask the NTP admin.');
  const chapter = findOne_('Chapters', c => c.chapterId === ev.chapterId) || { name: ev.chapterId };

  return {
    presentation: { filename: `${chapter.name} ${dateStr_(ev.date)} presentation.pdf`,
                    base64: Utilities.base64Encode(buildPresentationPdf_(wines).getBytes()) },
    scoreSheet:   { filename: `${chapter.name} ${dateStr_(ev.date)} score sheet.pdf`,
                    base64: Utilities.base64Encode(buildScoreSheetPdf_(chapter.name, dateStr_(ev.date), wines).getBytes()) },
  };
}

function buildPresentationPdf_(wines) {
  const copyFile = DriveApp.getFileById(CONFIG.MASTER_DECK_ID).makeCopy('TEMP kit ' + Date.now());
  try {
    const deck = SlidesApp.openById(copyFile.getId());
    const wanted = wines.map(w => w.slideObjectId).filter(Boolean);
    const slides = deck.getSlides();

    // Keep ALWAYS slides + selected wine slides; delete the rest.
    const always = [];
    slides.forEach(s => {
      const notes = s.getNotesPage().getSpeakerNotesShape().getText().asString();
      if (/ALWAYS/.test(notes)) always.push(s.getObjectId());
      else if (!wanted.includes(s.getObjectId())) s.remove();
    });
    // Reorder wine slides into tasting order, after the ALWAYS slides.
    wanted.forEach((id, i) => {
      const s = deck.getSlideById(id);
      if (s) s.move(always.length + i);
    });
    deck.saveAndClose();
    return copyFile.getAs(MimeType.PDF);
  } finally {
    copyFile.setTrashed(true);
  }
}

function buildScoreSheetPdf_(chapterName, date, wines) {
  const cols = wines.map(w => `<th>${w.id}</th>`).join('');
  const blankRow = `<tr><td class="name"></td>${wines.map(() => '<td></td>').join('')}</tr>`;
  const html = `
    <html><head><style>
      body{font-family:Arial,sans-serif;font-size:11pt}
      h1{font-size:16pt;margin:0 0 4px} p{margin:0 0 12px}
      table{border-collapse:collapse;width:100%}
      th,td{border:1px solid #444;height:28px;text-align:center}
      td.name{width:30%;text-align:left}
    </style></head><body>
      <h1>${chapterName} — National Tasting</h1>
      <p>${date} &nbsp;·&nbsp; Score each wine ${CONFIG.SCORE_MIN}–${CONFIG.SCORE_MAX}.
         If a wine is faulty, also write the fault next to your score: ${CONFIG.CONDITIONS.slice(1).join(', ')}.</p>
      <table><tr><th>Taster (first name or seat)</th>${cols}</tr>
      ${Array(20).fill(blankRow).join('')}</table>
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
