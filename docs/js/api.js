// Shared helpers for all pages.

/** Call the Apps Script backend. text/plain avoids the CORS preflight Apps Script can't answer. */
async function api(action, params = {}) {
  const res = await fetch(window.API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(Object.assign({ action }, params)),
  });
  const out = await res.json();
  if (!out.ok) throw new Error(out.error || 'Request failed');
  return out.data;
}

/** Organizer session kept in this browser. */
const Session = {
  get()   { try { return JSON.parse(localStorage.getItem('ntpOrganizer') || 'null'); } catch { return null; } },
  set(s)  { try { localStorage.setItem('ntpOrganizer', JSON.stringify(s)); } catch {} },
  clear() { try { localStorage.removeItem('ntpOrganizer'); } catch {} },
};

/** Organizer API call (adds the session token). */
function orgApi(action, params = {}) {
  const s = Session.get();
  return api(action, Object.assign({ session: s && s.session }, params));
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
function show(id) { document.querySelectorAll('[data-view]').forEach(v => v.hidden = v.id !== id); }
function msg(text, isError) { const m = $('#msg'); if (m) { m.textContent = text || ''; m.className = isError ? 'error' : ''; } }
