// Class materials (no DOM, tested with node).
// A student's class has a list of material links: students/{sc}.classMaterials = [{ title, url, materialId?, teacherId?, by, at }].
//  - teacherId empty = for every teacher of the student (admin assigns); teacherId set = only that teacher's classes.
//  - A class (session) keeps its own copy in sessions/{id}.materials = [{ title, url }] from the moment its report
//    is first saved. Later changes to the list reach only the classes not reported yet; old classes keep their links.
export const MAX_CLASS_MATERIALS = 20;
const httpsOk = (u) => /^https:\/\/\S+$/.test(u || "");

export function cleanItem(it = {}) {
  const title = String(it.title || "").trim().slice(0, 120), url = String(it.url || "").trim();
  if (!httpsOk(url)) return null;
  const out = { title: title || url, url };
  if (it.materialId) out.materialId = String(it.materialId);
  if (it.teacherId) out.teacherId = String(it.teacherId);
  if (it.by) out.by = String(it.by);
  if (it.at) out.at = Number(it.at) || 0;
  return out;
}

// items of one student that a teacher's classes use (no teacherId = every teacher)
export const itemsFor = (student, teacherId) => (Array.isArray(student?.classMaterials) ? student.classMaterials : [])
  .filter((it) => httpsOk(it?.url) && (!teacherId || !it.teacherId || it.teacherId === teacherId));

// the list a class would use right now: every student of the class, this class's teacher, no repeated links
export function currentForSession(s, students = {}) {
  const seen = new Set(), out = [];
  for (const sc of s.scs || []) for (const it of itemsFor(students[sc], s.teacherId)) {
    if (seen.has(it.url)) continue; seen.add(it.url); out.push({ title: it.title || it.url, url: it.url });
  }
  return out;
}

// a class already marked or reported keeps what it saved (nothing, for classes saved before this feature);
// a class not done yet shows the current list
export const isFinished = (s) => !!s.reportedAt || Object.values(s.attendance || {}).some(Boolean);
export function materialsOfSession(s, students = {}) {
  if (Array.isArray(s.materials)) return s.materials;
  return isFinished(s) ? [] : currentForSession(s, students);
}

// what to store when a report is saved: the first save takes a copy, later saves keep that copy
export const snapshotOnSave = (s, students = {}) => (Array.isArray(s.materials) ? s.materials : currentForSession(s, students));

// After an edit: a teacher only changes their own items and the shared ones; other teachers' items stay.
// teacherId empty = admin, who edits the whole list.
export function mergeEdit(all, teacherId, edited) {
  const keep = teacherId ? (all || []).filter((it) => it.teacherId && it.teacherId !== teacherId) : [];
  const seen = new Set(keep.map((it) => it.url)), out = [...keep];
  for (const raw of edited || []) { const it = cleanItem(raw); if (!it || seen.has(it.url)) continue; seen.add(it.url); out.push(it); }
  return out.slice(0, MAX_CLASS_MATERIALS);
}
