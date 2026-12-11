// Class report rules (no DOM, tested with node).
// From the rules start date on:
//  - a class report is complete when attendance is marked, a class photo is attached (Present or Absent)
//    and, for a regular class with a Present student, the three report boxes are filled;
//  - only complete reports are paid;
//  - for each teacher + student, the next report opens only after the previous one is complete,
//    and a report never opens before the class has started.
// Classes before the start date (imported history) keep the old behaviour.
export const DEFAULT_RULES_FROM = "2026-12-14";
export const rulesFrom = (config) => (/^\d{4}-\d{2}-\d{2}$/.test(config?.report_rules_from?.value || "") ? config.report_rules_from.value : DEFAULT_RULES_FROM);
export const rulesApply = (s, from) => !!s.date && s.date >= from;

const marks = (s) => (s.scs || []).map((sc) => s.attendance?.[sc] || "");
export const hasPhoto = (s) => !!(s.proof && s.proof.key && !s.proof.invalid);
export function needsPhoto(s) { const m = marks(s); return m.includes("Present") || m.includes("Absent"); }
const filled = (v) => String(v ?? "").trim().length > 0;

// What is still missing, in the order the teacher fills it in. Empty list = complete.
export function missingParts(s) {
  const m = marks(s);
  if (!m.length || m.some((x) => !x)) return ["attendance"];
  if (m.every((x) => x === "Cancelled")) return [];
  const out = [];
  if (!hasPhoto(s)) out.push("photo");
  if (s.kind !== "demo" && m.includes("Present")) {
    if (!filled(s.topic)) out.push("progress");
    if (!filled(s.lesson)) out.push("studied");
    if (!filled(s.feedback)) out.push("comment");
  }
  return out;
}
export const MISSING_LABEL = { attendance: "attendance", photo: "class photo", progress: "progress", studied: "what we studied", comment: "how the student did" };
export const isComplete = (s) => missingParts(s).length === 0;

const startOf = (s) => (s.date || "") + "T" + (s.time || "00:00");
const nowKey = (now) => { const d = new Date(now); const p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };

// Why a report cannot be opened yet: null (open), { kind: "future" } or { kind: "previous", prev }.
// sessions: the classes the caller can see (a teacher sees only their own).
export function lockOf(s, sessions, { now = Date.now(), from = DEFAULT_RULES_FROM } = {}) {
  if (!rulesApply(s, from)) return null;
  if (startOf(s) > nowKey(now)) return { kind: "future" };
  const key = startOf(s), scs = new Set(s.scs || []);
  const earlier = sessions.filter((x) => x.id !== s.id && x.teacherId === s.teacherId && !x.locked && rulesApply(x, from) && startOf(x) < key && (x.scs || []).some((sc) => scs.has(sc)) && !isComplete(x))
    .sort((a, b) => startOf(a).localeCompare(startOf(b)));
  return earlier.length ? { kind: "previous", prev: earlier[0] } : null;
}
