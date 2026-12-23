// Homework (no DOM, tested with node). Built to keep storage small:
//  - hw_sets/{id}: a reusable question set WITH answers (teachers and admin only). Written once, used in many classes.
//  - hw_public/{id}: the same set without answers, which students read.
//  - sessions/{id}.hw = { id, title, due, at, n }: the class only points at the set (a few bytes).
//  - hw_subs/{sessionId}_{sc}: one small answer sheet per student. The Worker writes it and marks the quiz items.
//  - A photo of written work (about 150 KB) goes to Cloudflare R2 under "hw/", removed by a lifecycle rule.
export const ITEM_TYPES = [["text", "Written answer"], ["mcq", "Multiple choice"], ["gap", "Fill in the blank"], ["link", "Link (exercise or video)"], ["photo", "Photo of written work"]];
export const typeName = (t) => (ITEM_TYPES.find(([v]) => v === t) || [t, t])[1];
export const MAX_ITEMS = 30, MAX_ANSWER = 4000;
const str = (v, n = 1000) => String(v ?? "").trim().slice(0, n);

// Checks a set before saving. Returns { set, errors }.
export function cleanSet(raw = {}) {
  const errors = [], items = [];
  const title = str(raw.title, 120);
  if (!title) errors.push("Give the homework a title.");
  (raw.items || []).slice(0, MAX_ITEMS).forEach((it, i) => {
    const t = it?.t, q = str(it?.q, 2000), n = i + 1;
    if (!ITEM_TYPES.some(([v]) => v === t)) { errors.push(`Question ${n}: choose a type.`); return; }
    const out = { t, q };
    if (t === "link") { out.url = str(it.url, 500); if (!/^https:\/\/\S+$/.test(out.url)) errors.push(`Question ${n}: the link must start with https://`); }
    else if (!q) errors.push(`Question ${n}: write the question.`);
    if (t === "mcq") {
      // empty choices are dropped, so the right answer has to follow its text to the new position
      const kept = (it.options || []).map((o, j) => ({ o: str(o, 300), j })).filter((x) => x.o).slice(0, 6);
      out.options = kept.map((x) => x.o);
      out.answer = kept.findIndex((x) => x.j === Number(it.answer));
      if (out.options.length < 2) errors.push(`Question ${n}: give at least 2 choices.`);
      else if (out.answer < 0) errors.push(`Question ${n}: mark the right choice.`);
    }
    if (t === "gap") { out.answer = str(it.answer, 300); if (!out.answer) errors.push(`Question ${n}: write the right answer (use | between answers that are all right).`); }
    items.push(out);
  });
  if (!items.length) errors.push("Add at least one question.");
  const set = { title, items, courseId: str(raw.courseId, 40), level: str(raw.level, 60), note: str(raw.note, 500) };
  return { set, errors };
}

// The copy students read: no answers.
export const publicOf = (set) => ({ title: set.title, courseId: set.courseId || "", level: set.level || "", note: set.note || "",
  items: (set.items || []).map(({ answer, ...rest }) => rest) });

export const subId = (sessionId, sc) => `${sessionId}_${sc}`;
export const needsPhoto = (set) => (set?.items || []).some((it) => it.t === "photo");

// What a student sees on a homework: todo, late, submitted, returned
export function hwState(session, sub, today) {
  if (sub?.status === "returned") return "returned";
  if (sub?.submittedAt) return "submitted";
  return session.hw?.due && session.hw.due < today ? "late" : "todo";
}
export const STATE_LABEL = { todo: ["To do", "amber"], late: ["Late", "rose"], submitted: ["Waiting for teacher", "blue"], returned: ["Checked", "emerald"] };

// Due date by default: one week after the class
export function defaultDue(sessionDate) {
  const d = new Date((sessionDate || new Date().toISOString().slice(0, 10)) + "T00:00:00"); d.setDate(d.getDate() + 7);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
