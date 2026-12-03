/**
 * Manuals.gs — the Organizer and Admin manuals, served only through the API.
 *
 * The manual pages live in src/ManualOrganizer.html and src/ManualAdmin.html.
 * Those files are in .gitignore (the GitHub repo is public) but clasp pushes them,
 * so only Apps Script has them:
 *   organizer manual → any signed-in organizer
 *   admin manual     → only the admin (ADMIN_EMAIL)
 */
const MANUAL_FILES = { organizer: 'ManualOrganizer', admin: 'ManualAdmin' };

function getManual(p, ctx) {
  const which = p.which === 'admin' ? 'admin' : 'organizer';
  if (which === 'admin') requireAdmin_(ctx);
  let html;
  try { html = HtmlService.createHtmlOutputFromFile(MANUAL_FILES[which]).getContent(); }
  catch (e) { throw new AppError('This manual is not installed yet'); }
  return { which, html };
}
