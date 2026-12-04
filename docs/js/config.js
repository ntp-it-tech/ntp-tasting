// Which Apps Script back end the pages talk to (Deploy → Manage deployments → Web app URL, ends in /exec).
// Keep DEV_API first: tools/e2e.mjs uses the first /exec URL in this file, so the test never touches PROD.
const DEV_API  = 'https://script.google.com/macros/s/AKfycbyq_cbS695hSuWyvc0aeKQurlHelf87DObsax0WQuzsZ6gCGga51wKY-ZdY2dCH1Xk/exec';
const PROD_API = 'https://script.google.com/macros/s/AKfycbxTDxg97unxF0gI3XsR9cDd5ln-L8MeiqdCOq5KGfkph6AIvGZ9_eu5H63utLbvAYMZlQ/exec';

// Launch day (CLAUDE.md "Going live"): set to true, commit + push. The GitHub site then uses PROD.
const LIVE_SITE_USES_PROD = false;

// This Mac (Live Server), the LAN (phones testing against this Mac) or a file:// page → always DEV.
const IS_LOCAL = location.protocol === 'file:' ||
  /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)|\.local$/.test(location.hostname);

window.API_ENV = (!IS_LOCAL && LIVE_SITE_USES_PROD) ? 'PROD' : 'DEV';
window.API_URL = window.API_ENV === 'PROD' ? PROD_API : DEV_API;
