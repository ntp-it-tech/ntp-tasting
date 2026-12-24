/**
 * Shopify.gs — wine orders from the retailer's Shopify store, sent by Shopify Flow.
 *
 * Flow ("Order created" → "Send HTTP request") POSTs JSON to the web app's /exec URL:
 *   { action: 'shopifyOrder', secret: '<SHOPIFY_SECRET>', order: { id, name, email, customer, createdAt,
 *     note, discountCodes: [...], lineItems: [ { sku, title, quantity }, ... ] } }
 * See SHOPIFY_FLOW.md (repo root) for the exact Flow setup.
 *
 * Each order becomes a row in the Orders tab:
 *  - matched to a chapter by the order's email (an organizer's email in Organizers), else by a chapter name
 *    written in the order note, otherwise left unmatched for the admin to assign on the organizer page (Wine orders);
 *  - line items become NTP wine IDs by SKU (= NTPA…, or one of Wines.shopifySku — comma list), or "NTPA" in the title;
 *    a full-case product (SKU in Script Property SHOPIFY_CASE_SKUS, or "Full case" / "full tasting box" in the title) counts as one of every wine.
 * Orders with no NTP wine and no organizer email are ignored (the store's other customers).
 */

/** Run once in the editor: creates the shared secret for Flow (or shows the existing one). */
function makeShopifySecret() {
  let s = PROPS.getProperty('SHOPIFY_SECRET');
  if (!s) { s = randomToken_(32); PROPS.setProperty('SHOPIFY_SECRET', s); console.log('Created a new SHOPIFY_SECRET.'); }
  console.log('Paste this into the Flow request body as "secret":\n' + s);
}

/** Public action, called by Shopify Flow. */
function shopifyOrder(p) {
  const secret = PROPS.getProperty('SHOPIFY_SECRET');
  if (!secret || !safeEqual_(String(p.secret || ''), secret)) throw new AppError('Not allowed');
  const o = p.order || {};
  const orderId = String(o.id || '').trim();
  if (!orderId) throw new AppError('Missing order id');

  const wines = readTable_('Wines');
  const bySku = {};
  wines.forEach(w => {
    bySku[String(w.nationalWineId).toUpperCase()] = w.nationalWineId;
    splitSkus_(w.shopifySku).forEach(s => bySku[s] = w.nationalWineId);   // a wine can have several SKUs
  });
  const caseSkus = new Set(splitSkus_(PROPS.getProperty('SHOPIFY_CASE_SKUS')));
  const allIds = wines.map(w => String(w.nationalWineId)).filter(Boolean);
  const qty = {}, other = [];
  (o.lineItems || []).forEach(li => {
    const sku = String(li.sku || '').trim().toUpperCase();
    const title = String(li.title || '');
    const n = Number(li.quantity) || 1;
    // A full case / "full tasting box" (East or West) = one of every season wine
    if ((sku && caseSkus.has(sku)) || /\bfull (cases?|tasting box(es)?)\b/i.test(title)) {
      allIds.forEach(id => qty[id] = (qty[id] || 0) + n);
      other.push(`Full case: ${title || sku} ×${n}`);
      return;
    }
    const m = title.toUpperCase().match(/\bNTP[A-Z]\b/);
    const id = bySku[sku] || (m && m[0]);
    if (id) qty[id] = (qty[id] || 0) + n;
    else other.push(`${title || sku || '?'} ×${n}`);
  });
  const ids = Object.keys(qty).sort();

  const email = lower_(o.email);
  const org = email ? findOne_('Organizers', r => lower_(r.email) === email) : null;
  if (!ids.length && !org) return { stored: false, reason: 'not an NTP order' };
  // Anyone may buy for a chapter: the NTP order page asks them to write the chapter name in the order note.
  const byNote = org ? null : chapterFromNote_(o.note);

  const row = {
    orderId, orderName: cleanText_(o.name, 40), orderedAt: o.createdAt ? new Date(o.createdAt) : new Date(),
    email, customerName: cleanText_(o.customer, 80),
    chapterId: org ? String(org.chapterId) : byNote ? byNote.chapterId : '',
    matchedBy: org ? 'email' : byNote ? 'note' : '',
    wines: ids.map(id => `${id}×${qty[id]}`).join(', '), otherItems: cleanText_(other.join(', '), 1000),
    discountCodes: cleanText_([].concat(o.discountCodes || []).join(', '), 200),
    note: cleanText_(o.note, 500), receivedAt: new Date(),
  };
  const added = withLock_(() => {
    if (findOne_('Orders', r => String(r.orderId) === orderId)) return false;   // Flow retry / duplicate
    appendRows_('Orders', [row]);
    return true;
  });
  console.log(`shopifyOrder ${row.orderName} ${email}: ${row.wines || 'no NTP wines'} → ${row.chapterId || 'UNMATCHED'}${added ? '' : ' (duplicate, ignored)'}`);
  return { stored: added, chapterId: row.chapterId || null };
}

// ---------- Admin ----------

function adminListOrders(ctx) {
  requireAdmin_(ctx);
  const orders = readTable_('Orders').map(r => ({
    orderId: String(r.orderId), orderName: String(r.orderName), email: String(r.email), customerName: String(r.customerName || ''),
    orderedAt: r.orderedAt instanceof Date ? r.orderedAt.toISOString() : String(r.orderedAt || ''),
    chapterId: String(r.chapterId || ''), matchedBy: String(r.matchedBy || ''), wines: String(r.wines || ''),
    otherItems: String(r.otherItems || ''), discountCodes: String(r.discountCodes || ''), note: String(r.note || ''),
  })).sort((a, b) => b.orderedAt.localeCompare(a.orderedAt));
  const chapters = readTable_('Chapters').filter(c => !isTestChapter_(c.chapterId))
    .map(c => ({ chapterId: String(c.chapterId), name: String(c.name), active: isTrue_(c.active) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return { orders, chapters };
}

/** p.orderId, p.chapterId ('' = unassign, IGNORE = not an NTP chapter order). */
function adminAssignOrder(p, ctx) {
  requireAdmin_(ctx);
  const chapterId = String(p.chapterId || '').trim();
  if (chapterId && chapterId !== ORDER_IGNORED && !findOne_('Chapters', c => String(c.chapterId) === chapterId))
    throw new AppError('Unknown chapter');
  withLock_(() => {
    const o = findOne_('Orders', r => String(r.orderId) === String(p.orderId));
    if (!o) throw new AppError('Order not found');
    updateRow_('Orders', o, { chapterId, matchedBy: chapterId ? 'admin:' + ctx.organizer.email : '' });
  });
  return { saved: true };
}
const ORDER_IGNORED = 'IGNORE';

/** NTP wine IDs a chapter has ordered (all its orders together), for pre-ticking a new tasting. */
function orderedWines_(chapterId) {
  const ids = new Set();
  if (!ss_().getSheetByName('Orders')) return [];   // setupMasterSheets not run yet
  findRows_('Orders', r => String(r.chapterId) === String(chapterId))
    .forEach(r => String(r.wines || '').split(',').forEach(x => { const id = x.trim().split('×')[0]; if (id) ids.add(id); }));
  return [...ids].sort();
}

/**
 * The chapter named in an order note, e.g. "Hudson Valley chapter" → Hudson Valley. Case, punctuation and
 * accents are ignored; the longest matching chapter name wins (so "Hudson Valley" beats "Hudson").
 * Returns null if no chapter or two different chapters match equally — the admin then picks one.
 */
function chapterFromNote_(note) {
  const norm = v => ' ' + String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
  const text = norm(note);
  if (text.trim().length < 3) return null;
  const hits = readTable_('Chapters')
    .filter(c => isTrue_(c.active) && !isTestChapter_(c.chapterId))
    .map(c => ({ chapterId: String(c.chapterId), name: String(c.name), key: norm(c.name) }))
    .filter(c => c.key.trim().length >= 3 && text.includes(c.key))
    .sort((a, b) => b.key.length - a.key.length);
  if (!hits.length) return null;
  if (hits[1] && hits[1].key.length === hits[0].key.length) return null;   // ambiguous
  return hits[0];
}

/** Compare secrets without stopping at the first different character. */
function safeEqual_(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/** "ABC-1, abc-2 ; X" → ['ABC-1', 'ABC-2', 'X'] */
function splitSkus_(v) {
  return String(v || '').split(/[,;\n]+/).map(x => x.trim().toUpperCase()).filter(Boolean);
}
