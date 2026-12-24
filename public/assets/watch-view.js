// "Students to watch" on the admin's Overview, and the same signs on a teacher's student card.
import { collection, query, where } from "./firebase.js";
import { docs, soft } from "./data.js";
import { currentPackage } from "./package-core.js";
import { evalSpec } from "./eval-core.js";
import { watchReasons, WATCH } from "./watch-core.js";
import { h, pill } from "./dom.js";

const SHOW = 8;
export const watchPills = (reasons) => reasons.map((r) => pill(r.text, r.kind === "absent" ? "rose" : "amber"));

export function watchCard({ db, alive, students, enrollments, recent, evaluations, today, open }) {
  const badge = h("span", {}), body = h("div", { class: "card-body action-list" }, h("p", { class: "note" }, "Checking..."));
  const row = ({ s, reasons }) => h("div", { class: "action-item", "data-watch": s.id }, h("div", {}, h("button", { type: "button", class: "name-link", onclick: () => open(s.id) }, s.fullName || s.id), h("div", { class: "pills" }, watchPills(reasons))),
    h("button", { type: "button", class: "btn btn-secondary btn-xs", onclick: () => open(s.id) }, "Open report"));
  const paint = (rows, all) => body.replaceChildren(...(rows.length ? (all ? rows : rows.slice(0, SHOW)).map(row) : [h("p", { class: "note" }, "Nobody needs attention right now.")]),
    ...(!all && rows.length > SHOW ? [h("button", { type: "button", class: "linkbtn", onclick: () => paint(rows, true) }, `Show all ${rows.length}`)] : []));
  soft(docs(query(collection(db, "hw_subs"), where("submittedAt", ">=", Date.parse(today) - 60 * 864e5))), null).then((subs) => {
    if (!alive()) return;
    const handedIn = subs && new Set(subs.map((x) => x.id)), byStudent = {}, packages = {};
    for (const s of recent) for (const sc of s.scs || []) (byStudent[sc] ||= []).push(handedIn ? s : { ...s, hw: null });   // homework could not be read: leave that sign out
    for (const e of enrollments) (packages[e.sc] ||= []).push(e);
    const rows = students.map((s) => ({ s, reasons: watchReasons({ sc: s.id, sessions: byStudent[s.id] || [], evaluations, handedIn, spec: evalSpec(currentPackage(packages[s.id] || [])?.courseId), today }) }))
      .filter((r) => r.reasons.length).sort((a, b) => b.reasons.length - a.reasons.length || (a.s.fullName || "").localeCompare(b.s.fullName || ""));
    badge.replaceChildren(pill(`${rows.length}`, rows.length ? "amber" : "slate")); paint(rows);
  });
  return h("section", { class: "card", id: "watchCard" }, h("div", { class: "card-header" }, h("div", {}, h("h2", { class: "card-title" }, "Students to watch"),
    h("p", { class: "card-subtitle" }, `${WATCH.absences}+ absences in ${WATCH.lastClasses} classes, a lower test score, or ${WATCH.homework}+ homework missed`)), badge), body);
}
