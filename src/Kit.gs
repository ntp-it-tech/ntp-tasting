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
  const ev = requireRunEvent_(p.eventId, ctx);
  const wines = eventWines_(ev.eventId);
  if (!wines.length) throw new AppError('Choose the wines first');
  const chapter = findOne_('Chapters', c => c.chapterId === ev.chapterId) || { name: ev.chapterId };

  return {
    // The score sheet never needs the deck; the presentation waits until the master deck is set up.
    presentation: CONFIG.MASTER_DECK_ID ? { filename: `${chapter.name} ${dateStr_(ev.date)} presentation.pdf`,
                    base64: Utilities.base64Encode(buildPresentationPdf_(wines).getBytes()) } : null,
    note: CONFIG.MASTER_DECK_ID ? '' : 'The presentation is not ready yet (the master slide deck has not been set up), so only the score sheet was downloaded.',
    scoreSheet:   { filename: `${chapter.name} ${dateStr_(ev.date)} score sheet.pdf`,
                    base64: Utilities.base64Encode(buildScoreSheetPdf_(chapter.name, dateStr_(ev.date), wines).getBytes()) },
  };
}

function buildPresentationPdf_(wines) {
  const copyFile = buildChapterDeck_(wines, 'TEMP kit ' + Date.now(), ntpFolder_());
  try {
    return copyFile.getAs(MimeType.PDF);
  } finally {
    copyFile.setTrashed(true);
  }
}

/** Copy the master deck and keep only this tasting's slides, in its order. Returns the new Drive file. */
function buildChapterDeck_(wines, name, folder) {
  const copyFile = folder ? DriveApp.getFileById(CONFIG.MASTER_DECK_ID).makeCopy(name, folder)
                          : DriveApp.getFileById(CONFIG.MASTER_DECK_ID).makeCopy(name);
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
    return copyFile;
  } catch (e) {
    copyFile.setTrashed(true);
    throw e;
  }
}

/**
 * ▶ Open presentation: the tasting's own Google Slides copy (only its wines, in its order), viewable by anyone
 * with the link, so organizers can use Slides' Slideshow without a Google sign-in.
 * Kept in the Drive folder PRESENTATION_FOLDER_ID (made on first use). Reused while the wine list is unchanged;
 * rebuilt (old copy trashed) when it changes. deleteEvent trashes it too.
 */
function openPresentation(p, ctx) {
  const ev = requireRunEvent_(p.eventId, ctx);
  const wines = eventWines_(ev.eventId);
  if (!wines.length) throw new AppError('Save the wines first');
  if (!CONFIG.MASTER_DECK_ID) throw new AppError('The presentation is not ready yet (the master slide deck has not been set up). Please ask the NTP admin.');
  const key = wines.map(w => w.id).join('-');
  const folder = presentationFolder_();
  const mine = presentationFiles_(folder, ev.eventId);
  let file = mine.find(f => f.getName().endsWith('[' + key + ']'));
  if (!file) {
    const chapter = findOne_('Chapters', c => c.chapterId === ev.chapterId) || { name: ev.chapterId };
    file = buildChapterDeck_(wines, `${chapter.name} ${dateStr_(ev.date)} presentation — ${ev.eventId} [${key}]`, folder);
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    mine.forEach(f => f.setTrashed(true));   // older copies (different wine list)
  }
  return { url: 'https://docs.google.com/presentation/d/' + file.getId() + '/edit?usp=sharing' };
}

/** Trash a tasting's presentation copies (when the tasting is deleted). */
function trashEventPresentations_(eventId) {
  const id = PROPS.getProperty('PRESENTATION_FOLDER_ID');
  if (!id) return 0;
  try {
    const files = presentationFiles_(DriveApp.getFolderById(id), eventId);
    files.forEach(f => f.setTrashed(true));
    return files.length;
  } catch (e) { console.warn('trashEventPresentations_: ' + e); return 0; }
}

function presentationFiles_(folder, eventId) {
  const out = [], it = folder.searchFiles(`title contains '${eventId}' and trashed = false`);
  while (it.hasNext()) out.push(it.next());
  return out;
}

function presentationFolder_() {
  const id = PROPS.getProperty('PRESENTATION_FOLDER_ID');
  if (id) { try { const f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) {} }
  const f = newNtpFolder_(`NTP chapter presentations (${CONFIG.ENVIRONMENT || 'DEV'})`);
  PROPS.setProperty('PRESENTATION_FOLDER_ID', f.getId());
  return f;
}

/**
 * Printable score sheet = the AWS "Wine Evaluation Chart", one per taster (the organizer prints a copy for each).
 * Place = chapter name, Theme = CONFIG.SCORE_SHEET_THEME, Date = tasting date; the Wine column lists the
 * tasting's wines by ID in tasting order. Up to 8 wines: one page with one row per wine. More than 8: two pages,
 * split evenly (12 wines → 6 + 6). Each Total Score cell has two small red boxes at its right edge (top and
 * bottom) where the taster writes fault letter(s). Layout follows the AWS chart image WineEval8Rows_w_2FaultBoxes.
 */
function buildScoreSheetPdf_(chapterName, date, wines) {
  const h = v => String(v == null ? '' : v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const perPage = wines.length <= 8 ? [wines] : [wines.slice(0, Math.ceil(wines.length / 2)), wines.slice(Math.ceil(wines.length / 2))];
  // Letter codes tasters write in the red box (same conditions as CONFIG.CONDITIONS): S O R H in the left column, C V B Ot in the right.
  const faults = [['S', 'Sound'], ['O', 'Oxidized'], ['R', 'Reduced'], ['H', 'Heat'],
                  ['C', 'Corked'], ['V', 'VA'], ['B', 'Brett'], ['Ot', 'Other']];
  const fcell = f => f ? `<td><b>${f[0]}</b> - ${f[1]}</td>` : '<td></td>';
  const faultGrid = [];
  for (let i = 0; i < 4; i++) faultGrid.push(`<tr>${fcell(faults[i])}${fcell(faults[i + 4])}</tr>`);   // two columns, top to bottom

  const header = `
    <table class="head"><tr>
      <td class="logo"><img src="data:image/jpeg;base64,${AWS_LOGO_JPEG_B64}" width="118" height="85"></td>
      <td class="title">
        <div class="t">Wine Evaluation Chart</div>
        <table class="fields">
          <tr><td class="lbl">Name:</td><td class="line">&nbsp;</td><td class="lbl">Date:</td><td class="line">${h(date)}</td></tr>
          <tr><td class="lbl">Place:</td><td class="line">${h(chapterName)}</td><td class="lbl">Theme:</td><td class="line">${h(CONFIG.SCORE_SHEET_THEME)}</td></tr>
        </table>
      </td>
      <td class="faults"><div class="fh">Fault? Write it in the red box</div><table>${faultGrid.join('')}</table></td>
    </tr></table>`;
  const colHead = `<tr><th class="n"></th><th class="wine">Wine</th><th class="price">Price</th>
    <th>Appearance<br><br>3 Max</th><th>Aroma /<br>Bouquet<br>6 Max</th><th>Taste /<br>Texture<br>6 Max</th>
    <th>Aftertaste<br><br>3 Max</th><th>Overall<br>Impression<br>2 Max</th><th class="tot">Total<br>Score<br>20 Max</th></tr>`;
  let n = 0;
  // Rows share the page height: 8 rows fill it like the AWS chart; fewer rows get taller (max 1.1in).
  const rowH = list => Math.min(1.1, 5.6 / Math.max(list.length, 1));
  // Two fault boxes per Total Score cell, one at the top and one at the bottom of the cell's right edge.
  const boxes = list => `<div class="bx"><span class="box"></span></div>` +
    `<div style="height:${Math.max(0.05, rowH(list) - 2 * 0.22 - 0.1).toFixed(2)}in"></div>` +
    `<div class="bx"><span class="box"></span></div>`;
  const pages = perPage.map((list, pi) => `
    <div class="page"${pi ? ' style="page-break-before:always"' : ''}>${header}
      <table class="grid">${colHead}${list.map(w => `<tr style="height:${rowH(list).toFixed(2)}in">
        <td class="n">${++n}</td><td class="wine">${h(w.id)}</td><td></td><td></td><td></td><td></td><td></td><td></td>
        <td class="total">${boxes(list)}</td></tr>`).join('')}</table>
      ${perPage.length > 1 ? `<div class="pg">Page ${pi + 1} of ${perPage.length}</div>` : ''}
    </div>`).join('');

  const html = `<html><head><style>
      @page { size: letter landscape; margin: 0.4in; }
      body { font-family: Calibri, Arial, sans-serif; margin: 0; }
      table { border-collapse: collapse; }
      .head { width: 100%; border: 1.5px solid #000; border-bottom: none; }
      .head > tbody > tr > td, .head > tr > td { border-right: 1.5px solid #000; vertical-align: middle; }
      .head td.logo { width: 1.55in; text-align: center; padding: 4px; }
      .head td.title { text-align: center; padding: 4px 10px; }
      .head .t { font-family: 'Times New Roman', serif; font-weight: bold; font-size: 20pt; margin-bottom: 4px; }
      .fields { margin: 0 auto; font-family: 'Times New Roman', serif; font-size: 10pt; font-weight: bold; }
      .fields td.lbl { text-align: right; padding: 2px 4px 2px 14px; }
      .fields td.line { border-bottom: 1px solid #000; width: 2.1in; text-align: left; font-weight: normal; font-family: Calibri, Arial, sans-serif; padding: 2px 4px; }
      .head td.faults { width: 1.95in; border-right: none; padding: 3px 6px; font-size: 9pt; }
      .faults .fh { font-weight: bold; font-size: 8pt; white-space: nowrap; color: #C00000; margin-bottom: 2px; }
      .faults table { width: 100%; }
      .faults table td { border: 1px solid #bbb; padding: 1px 4px; font-size: 9pt; }
      .grid { width: 100%; border: 1.5px solid #000; table-layout: fixed; }
      .grid th, .grid td { border: 1.5px solid #000; }
      .grid th { font-size: 11pt; font-weight: bold; height: 0.62in; text-align: center; vertical-align: middle; }
      .grid td { vertical-align: top; }
      .grid .n { width: 0.45in; } .grid td.n { vertical-align: middle; font-size: 11pt; padding-left: 6px; }
      .grid .wine { width: 1.9in; } .grid td.wine { vertical-align: middle; font-weight: bold; font-size: 14pt; color: #601B38; padding-left: 10px; }
      .grid .price { width: 0.6in; }
      .grid .tot { width: 1.0in; }
      .grid td.total { text-align: right; vertical-align: top; padding: 0.05in 3px 0.05in 0; }
      .bx { height: 0.22in; line-height: 0; }
      .box { display: inline-block; width: 0.2in; height: 0.2in; border: 2px solid #E00000; }
      .pg { text-align: right; font-size: 8pt; color: #555; margin-top: 3px; }
    </style></head><body>${pages}</body></html>`;
  return Utilities.newBlob(html, 'text/html', 'sheet.html').getAs(MimeType.PDF);
}

/**
 * Slide images for the live presenter page. Pre-render with exportSlideImages()
 * (saves PNGs to a Drive folder shared "anyone with link") — stub for now.
 */
function slideImagesFor_(eventId) {
  return eventWines_(eventId).map(w => ({ position: w.position, id: w.id, slideObjectId: w.slideObjectId }));
}
