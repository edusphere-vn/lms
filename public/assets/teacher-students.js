// Teacher "My students" (one card per student with the cycle, weekly times and shortcuts) and the student report page.
import { slotsForName } from "./grid-core.js";
import { mountDossier } from "./dossier.js";
import { watchReasons } from "./watch-core.js";
import { watchPills } from "./watch-view.js";
import { evalSpec } from "./eval-core.js";
import { h, dm, pill, initials, norm, safeUrl, cycleStrip, absentNote, plural } from "./dom.js";
import { icon } from "./icons.js";

const DAY = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function studentsPage(t, el) {
  const { students, nameOf, courseOf, tid } = t, list = Object.keys(students).sort((a, b) => nameOf(a).localeCompare(nameOf(b))), rc = t.cycles(), handedIn = new Set(t.hwSubs.filter((x) => x.submittedAt).map((x) => x.id));
  if (!list.length) { el.replaceChildren(h("div", { class: "card note" }, "No students are assigned to you yet. Ask the admin to add you as their teacher.")); return; }
  const card = (sc) => {
    const r = rc.now(sc), due = rc.due.find((d) => d.sc === sc), slots = slotsForName({ [tid]: t.cells }, nameOf(sc)), meet = safeUrl(students[sc].meetLink), last = rc.latest[sc], mats = students[sc].classMaterials || [];
    const open = () => t.openProfile([sc]), watch = watchReasons({ sc, sessions: t.sessions, evaluations: t.evals, handedIn, spec: evalSpec(courseOf[sc]?.courseId), today: t.today });
    return h("div", { class: "stu-card", "data-sc": sc },
      h("div", { class: "stu-card-top" }, h("span", { class: "stu-initials" }, initials(nameOf(sc))),
        h("div", { class: "grow" }, h("button", { type: "button", class: "name-link", "data-open": sc, onclick: open }, nameOf(sc)), h("div", { class: "note ellipsis" }, [sc, courseOf[sc]?.courseId].filter(Boolean).join(", ")))),
      h("div", {}, h("div", { class: "spread small" }, h("span", {}, r ? `Cycle RC${r.no}` : "No counted classes yet"), h("span", { class: "mono" }, `${r?.seq || 0}/10`, absentNote(r?.marks))), cycleStrip(r?.seq, r?.marks, { no: r?.no }),
        h("div", { class: "note spread" }, due ? h("span", { class: "warn" }, `Test due for RC${due.no}`) : h("span", {}, plural(rc.taught[sc] || 0, "class", "classes") + " taught"), last ? h("span", {}, `Last ${dm(last.date)}`) : null)),
      h("div", { class: "note mono" }, slots.length ? slots.map((x) => `${DAY[x.day] || x.day} ${x.from}`).join(", ") : "No weekly time on the schedule"),
      watch.length ? h("div", { class: "pills", "data-watch": sc }, watchPills(watch)) : null,
      h("div", { class: "stu-card-actions" },
        due ? h("button", { class: "btn btn-amber btn-xs", type: "button", onclick: () => t.openProfile([sc], due.last.id) }, "Write test scores") : h("button", { class: "btn btn-secondary btn-xs", type: "button", onclick: open }, "Student report"),
        h("button", { class: "btn btn-secondary btn-xs", type: "button", "data-mats": sc, title: mats.map((m) => m.title).join(", ") || "No materials yet", onclick: () => t.editMaterials(sc, () => studentsPage(t, el)) }, mats.length ? `Materials (${mats.length})` : "Materials"),
        meet ? h("a", { class: "btn btn-soft btn-xs", href: meet, target: "_blank", rel: "noopener noreferrer" }, "Join class") : null));
  };
  const search = h("input", { type: "search", class: "input-control", id: "myStudentSearch", placeholder: "Search name, code or course", oninput: paint }), grid = h("div", { class: "student-cards-grid", id: "studentCards" }), count = h("span", {});
  function paint() {
    const q = norm(search.value), shown = list.filter((sc) => !q || norm(`${nameOf(sc)} ${sc} ${courseOf[sc]?.courseId || ""}`).includes(q));
    count.replaceChildren(pill(plural(shown.length, "student"), "slate"));
    grid.replaceChildren(...(shown.length ? shown.map(card) : [h("p", { class: "note" }, "No student matches this search.")]));
  }
  el.replaceChildren(h("div", { class: "page-toolbar" }, h("div", { class: "filter-group" }, search), count), grid);
  paint();
}

// The report of one student (or a group), opened from any page; "Back" returns to that page.
export function studentReportPage(t) {
  let scs = [], focus = null, back = "students";
  const ctx = { db: t.db, user: t.user, role: "teacher", teacherId: t.tid, library: t.materials, teachers: { [t.tid]: t.me.name }, students: t.students, sessions: t.sessions, courseOf: t.courseOf, evaluations: t.evals, openReport: (id) => t.openReport(id), onChange: () => t.refreshBadges() };
  return {
    navAs: () => back,
    open(list, focusId) { scs = list; focus = focusId; if (t.shell.current !== "profile") back = t.shell.current || "students"; t.shell.show("profile"); },
    render(el) {
      if (!scs.length) { studentsPage(t, el); return; }
      mountDossier(ctx, scs, el, { head: true, focusId: focus, closeLabel: [icon("left"), "Back"], onClose: () => t.shell.show(back) });
    },
  };
}
