// Keeps typed text on this device until it is sent, so closing a row, changing page or losing the connection
// never loses it. Used for class reports ("report-<class>"),
// homework answers ("hw-<sheet>") and test scores ("eval-<writer>-<student>-<cycle>"); every id belongs to one person, so another account on this computer never sees them.
const KEY = (id) => `lms-${id}`, MAX_AGE = 30 * 864e5;
export function readDraft(id, now = Date.now()) {
  try { const d = JSON.parse(localStorage.getItem(KEY(id))); return d && now - d.at < MAX_AGE ? d.data : null; } catch { return null; }
}
export function keepDraft(id, data) { try { localStorage.setItem(KEY(id), JSON.stringify({ data, at: Date.now() })); return true; } catch { return false; } }
export function dropDraft(id) { try { localStorage.removeItem(KEY(id)); } catch { /* storage is blocked: nothing was kept */ } }
