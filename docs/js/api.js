// Shared helpers for all pages.

/** Call the Apps Script backend. text/plain avoids the CORS preflight Apps Script can't answer.
 *  Shows a "Working, please wait…" banner and disables the clicked button until the call finishes.
 *  Pass { quiet: true } as the third argument for background calls (polling, retries). */
async function api(action, params = {}, opts = {}) {
  const quiet = opts.quiet;
  if (!quiet) Busy.start();
  try {
    const res = await fetch(window.API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(Object.assign({ action }, params)),
    });
    const out = await res.json();
    if (!out.ok) throw new Error(out.error || 'Request failed');
    return out.data;
  } catch (e) {
    if (e instanceof TypeError) {
      const err = new Error('Could not reach the server — check your connection and try again.');
      err.network = true;
      throw err;
    }
    throw e;
  } finally {
    if (!quiet) Busy.end();
  }
}

/** Busy feedback: a fixed banner plus the button that started the work, blocked until all calls finish.
 *  It never touches `disabled`, and only restores the label if the page didn't change it meanwhile,
 *  so a page can grey out or relabel a button as the result of the call (e.g. "✓ NTPA revealed"). */
const BUSY_LABEL = '<span class="spinner"></span> Please wait…';
const Busy = {
  pending: 0, buttons: new Set(), lastClicked: null,
  start() {
    this.pending++;
    const b = this.lastClicked;
    if (b && !this.buttons.has(b)) {
      this.buttons.add(b);
      b.dataset.label = b.innerHTML;
      b.classList.add('busy'); b.setAttribute('aria-busy', 'true');
      b.innerHTML = BUSY_LABEL;
    }
    this.banner().hidden = false;
  },
  end() {
    this.pending = Math.max(0, this.pending - 1);
    // Wait a moment: handlers often chain a second call right after the first (save → reload).
    setTimeout(() => {
      if (this.pending) return;
      this.buttons.forEach(b => {
        if (b.innerHTML === BUSY_LABEL) b.innerHTML = b.dataset.label;   // page didn't relabel it
        b.classList.remove('busy'); b.removeAttribute('aria-busy');
      });
      this.buttons.clear();
      this.banner().hidden = true;
    }, 150);
  },
  banner() {
    let el = document.getElementById('busy');
    if (!el) {
      el = Object.assign(document.createElement('div'), { id: 'busy', hidden: true });
      el.innerHTML = '<span class="spinner"></span> Working, please wait…';
      document.body.appendChild(el);
    }
    return el;
  },
};
// Remember which button was clicked; the call it triggers attaches to it.
document.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  Busy.lastClicked = b;
  setTimeout(() => { if (Busy.lastClicked === b) Busy.lastClicked = null; }, 0);
}, true);

/** Organizer session kept in this browser. */
const Session = {
  key: 'ntpOrganizer:' + window.API_ENV,   // separate sign-ins for DEV and PROD
  get()   { try { return JSON.parse(localStorage.getItem(this.key) || 'null'); } catch { return null; } },
  set(s)  { try { localStorage.setItem(this.key, JSON.stringify(s)); } catch {} },
  clear() { try { localStorage.removeItem(this.key); } catch {} },
};

/** Organizer API call (adds the session token). */
function orgApi(action, params = {}, opts) {
  const s = Session.get();
  return api(action, Object.assign({ session: s && s.session }, params), opts);
}

/** Save a base64 PDF as a download. */
function downloadBase64(filename, base64, mime = 'application/pdf') {
  const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

const $ = sel => document.querySelector(sel);

/** Medal badge + medal average, e.g. "Gold 17.5". Empty → "–". */
/** Numbers shown to people: at most 1 decimal place (17.25 → 17.3, 17 → 17). Blank → '–'. */
function num1(v) {
  if (v === null || v === undefined || v === '') return '–';
  const n = Number(v);
  return isNaN(n) ? esc(v) : String(Math.round(n * 10) / 10);
}

function medalBadge(medal, avg) {
  if (!medal) return '–';
  const cls = String(medal).toLowerCase().replace(/\s+/g, '-');
  return `<span class="medal medal-${cls}">${esc(medal)}</span>${avg !== null && avg !== undefined && avg !== '' ? ' ' + num1(avg) : ''}`;
}

// Wine condition per taster per wine. First = default. Keep in sync with CONFIG.CONDITIONS in src/Config.gs.
const WINE_CONDITIONS = ['Sound', 'Corked', 'Oxidized', 'VA', 'Reduced', 'Brett', 'Heat Damaged', 'Other'];

/** A condition value ("Oxidized, VA", "corked", '') → list of faults in WINE_CONDITIONS order; [] = Sound. */
function conditionList(value) {
  const parts = String(value || '').split(/[,;+\/]/).map(x => x.trim().toLowerCase()).filter(Boolean);
  return WINE_CONDITIONS.slice(1).filter(c => parts.includes(c.toLowerCase()));
}
function conditionValue(list) { return list.length ? list.join(', ') : WINE_CONDITIONS[0]; }
function conditionLabel(list) { return !list.length ? WINE_CONDITIONS[0] : list.length === 1 ? list[0] : `${list[0]} +${list.length - 1}`; }

/** Wine-condition picker: a small button (value = "Sound" or "Oxidized, VA") that opens a checklist of faults.
 *  Read it like a select (el.value); it fires a bubbling "change" when the faults change. */
function conditionSelect(wineId, value, extra = '') {
  const list = conditionList(value);
  return `<button type="button" class="cond${list.length ? ' faulty' : ''}" data-cond="${esc(wineId)}" value="${esc(conditionValue(list))}"
    title="Wine condition: ${esc(conditionValue(list))}" aria-haspopup="true" ${extra}>${esc(conditionLabel(list))} ▾</button>`;
}
function setCondition(btn, list) {
  btn.value = conditionValue(list);
  btn.textContent = conditionLabel(list) + ' ▾';
  btn.title = 'Wine condition: ' + btn.value;
  btn.classList.toggle('faulty', list.length > 0);
  btn.dispatchEvent(new Event('change', { bubbles: true }));
}
let condPop = null, condBtn = null;
function closeConditionPicker() {
  if (condPop) condPop.remove();
  condPop = null;
  if (condBtn) condBtn.setAttribute('aria-expanded', 'false');
  condBtn = null;
}
function openConditionPicker(btn) {
  closeConditionPicker();
  condBtn = btn;
  btn.setAttribute('aria-expanded', 'true');
  const sel = conditionList(btn.value);
  condPop = document.createElement('div');
  condPop.className = 'cond-pop';
  condPop.setAttribute('role', 'dialog');
  condPop.setAttribute('aria-label', 'Wine condition ' + btn.dataset.cond);
  condPop.innerHTML = `<div class="cp-head">${esc(btn.dataset.cond)}: tick every fault</div>` +
    WINE_CONDITIONS.slice(1).map(c => `<label><input type="checkbox" value="${esc(c)}"${sel.includes(c) ? ' checked' : ''}> ${esc(c)}</label>`).join('') +
    `<div class="cp-btns"><button type="button" class="secondary small" data-cp="sound">Sound (no fault)</button>
      <button type="button" class="small" data-cp="done">Done</button></div>`;
  document.body.appendChild(condPop);
  const r = btn.getBoundingClientRect(), w = condPop.offsetWidth, h = condPop.offsetHeight;
  const left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8));
  const top = r.bottom + h + 8 > window.innerHeight && r.top - h - 4 > 0 ? r.top - h - 4 : r.bottom + 4;
  condPop.style.left = (left + window.scrollX) + 'px';
  condPop.style.top = (top + window.scrollY) + 'px';
  condPop.addEventListener('change', () =>
    setCondition(btn, [...condPop.querySelectorAll('input:checked')].map(i => i.value)));
  condPop.addEventListener('click', e => {
    const act = e.target.closest('[data-cp]');
    if (!act) return;
    if (act.dataset.cp === 'sound') setCondition(btn, []);
    closeConditionPicker();
    btn.focus();
  });
  const first = condPop.querySelector('input');
  if (first) first.focus();
}
document.addEventListener('click', e => {
  const btn = e.target.closest && e.target.closest('button.cond');
  if (btn) { if (btn === condBtn) closeConditionPicker(); else if (!btn.disabled) openConditionPicker(btn); return; }
  if (condPop && !condPop.contains(e.target)) closeConditionPicker();
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && condPop) { const b = condBtn; closeConditionPicker(); if (b) b.focus(); }
});
window.addEventListener('resize', closeConditionPicker);

/** Fault counts → "Corked 2, VA 1" (or '–'). */
function faultText(faults) {
  const f = Object.entries(faults || {});
  return f.length ? f.map(([k, n]) => `${esc(k)} ${n}`).join(', ') : '–';
}

/** Score boxes: mark out-of-range values red. Returns how many are bad. Empty boxes are fine. */
function checkScoreInputs(inputs, min, max) {
  let bad = 0;
  inputs.forEach(i => {
    const n = Number(i.value);
    const wrong = i.value !== '' && (isNaN(n) || n < min || n > max);
    i.classList.toggle('invalid', wrong);
    const block = i.closest('.wine-score, td');
    if (block) block.classList.toggle('invalid', wrong);
    if (wrong) bad++;
  });
  return bad;
}
/** Escape text before putting it into innerHTML (anything typed by users). */
function esc(v) { return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function show(id) { document.querySelectorAll('[data-view]').forEach(v => v.hidden = v.id !== id); }
function msg(text, isError) { const m = $('#msg'); if (m) { m.textContent = text || ''; m.className = isError ? 'error' : ''; } }
