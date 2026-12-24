// Admin Overview card "Packages ending soon": students with few classes left, so the centre can offer a new package in time.
import { collection, query, where } from "./firebase.js";
import { docs } from "./data.js";
import { currentPackage, isOngoing, usedClasses, LOW_LEFT } from "./package-core.js";
import { openExtendDialog } from "./admin-demo.js";
import { h, dm, addDays, pill } from "./dom.js";

const SHOW = 8;
// Classes taken before the Overview window do not change much, so they are read once per page load: "package|window start" -> count.
const older = new Map();

// recent: every class from `since` on. A package that started earlier needs the student's older classes too (one small read each);
// to save reads that is done only when the package ends within 5 weeks, is past its end date, or has no end date.
async function lowPackages(db, { students, enrollments, recent, since, today }) {
  const byStudent = {}; for (const e of enrollments) (byStudent[e.sc] ||= []).push(e);
  const list = students.map((s) => ({ s, p: currentPackage(byStudent[s.id] || []) }))
    .filter(({ p }) => p && isOngoing(p) && Number(p.sessions) > 0 && ((p.startDate || "") >= since || !p.endDate || p.endDate <= addDays(today, 35)));
  const rows = await Promise.all(list.map(async ({ s, p }) => {
    const start = p.startDate || "", key = `${p.id}|${since}`;
    if (start < since && !older.has(key)) older.set(key, usedClasses(await docs(query(collection(db, "sessions"), where("scs", "array-contains", s.id))), s.id, start, since));
    const used = (older.get(key) || 0) + usedClasses(recent, s.id, start > since ? start : since);
    return { s, p, left: Math.max(0, Number(p.sessions) - used) };
  }));
  return rows.filter((r) => r.left <= LOW_LEFT).sort((a, b) => a.left - b.left || (a.p.endDate || "9").localeCompare(b.p.endDate || "9"));
}

export function lowPackagesCard({ db, dlg, teachers, open, reload, alive, ...data }) {
  const badge = h("span", {}), body = h("div", { class: "card-body action-list" }, h("p", { class: "note" }, "Checking packages..."));
  const extend = async (r) => openExtendDialog({ db, dlg, student: { ...r.s, sc: r.s.id }, current: r.p, teachers: teachers.map((t) => ({ ...t, teacherId: t.id })), courses: await docs(collection(db, "courses"), "courseId"), reload });
  const row = (r) => h("div", { class: "action-item" + (r.left ? "" : " urgent"), "data-low": r.s.id },
    h("div", {}, h("button", { type: "button", class: "name-link", onclick: () => open(r.s.id) }, r.s.fullName || r.s.id), " ", pill(r.left ? `${r.left} left` : "Used up", r.left ? "amber" : "rose"),
      h("div", { class: "note" }, [r.p.courseId, `${r.p.sessions} classes`, r.p.endDate && `ends ${dm(r.p.endDate)}`].filter(Boolean).join(", "))),
    h("button", { type: "button", class: "btn btn-secondary btn-xs", onclick: () => extend(r) }, "New package"));
  const paint = (rows, all) => body.replaceChildren(...(rows.length ? (all ? rows : rows.slice(0, SHOW)).map(row) : [h("p", { class: "note" }, `Every running package has more than ${LOW_LEFT} classes left.`)]),
    ...(!all && rows.length > SHOW ? [h("button", { type: "button", class: "linkbtn", onclick: () => paint(rows, true) }, `Show all ${rows.length}`)] : []));
  lowPackages(db, data).then((rows) => { if (!alive()) return; badge.replaceChildren(pill(`${rows.length}`, rows.length ? "amber" : "slate")); paint(rows); })
    .catch((e) => body.replaceChildren(h("p", { class: "msg err" }, "Could not check packages: " + (e.code || e.message))));
  return h("section", { class: "card", id: "lowPackages" }, h("div", { class: "card-header" }, h("div", {}, h("h2", { class: "card-title" }, "Packages ending soon"), h("p", { class: "card-subtitle" }, `${LOW_LEFT} classes or fewer left`)), badge), body);
}
