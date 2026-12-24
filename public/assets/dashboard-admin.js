// Admin "Overview": four numbers, what to do first (each line opens the place where it is done), tests to approve, packages and students to watch.
// The day board on top shows every class of today by teacher.
import { auth, collection, query, where } from "./firebase.js";
import { pendingMakeups } from "./rc-core.js";
import { sessionStatus } from "./sessions-filter.js";
import { rulesFrom, rulesApply, missingParts } from "./report-rules.js";
import { docs, liveDocs, soft, loadConfig } from "./data.js";
import { isDemo } from "./demo-core.js";
import { isOngoing, isOverdueOngoing } from "./package-core.js";
import { dayBoard } from "./day-board.js";
import { classPanel } from "./class-panel.js";
import { openPhoto } from "./proof.js";
import { lowPackagesCard } from "./low-packages.js";
import { leaveCard } from "./leave-admin.js";
import { watchCard } from "./watch-view.js";
import { approvalQueue } from "./approvals.js";
import { requestOpen } from "./dossiers-admin.js";
import { requestClasses } from "./sessions-admin.js";
import { requestStudents } from "./admin-entities.js";
import { h, dm, iso, dateOf, addDays, todayIso, pill, plural, kpi, byTime } from "./dom.js";

const active = (x) => (x.status || "Active") === "Active";

export async function renderDashboard(main, { db, dlg, reload, alive, go, setBadge }) {
  const today = todayIso(), first = `${today.slice(0, 7)}-01`, d = dateOf(first), last = iso(new Date(d.getFullYear(), d.getMonth() + 1, 0)), back60 = addDays(today, -60), since = back60 < first ? back60 : first;
  const all = (coll) => docs(collection(db, coll));
  // one read covers both the month and the last 60 days (cycles near their test)
  const [teacherRows, studentRows, enrollments, recent, evals, config] = await Promise.all([all("teachers"), all("students"), all("enrollments"),
    liveDocs("overview-classes", `${since}|${last}`, query(collection(db, "sessions"), where("date", ">=", since), where("date", "<=", last))), soft(liveDocs("evaluations", "all", collection(db, "evaluations")), []), loadConfig(db)]);
  if (!alive()) return;
  const teachers = Object.fromEntries(teacherRows.map((t) => [t.id, t.name || t.id])), students = Object.fromEntries(studentRows.map((s) => [s.id, s.fullName || s.id]));
  const month = recent.filter((s) => s.date >= first), todays = month.filter((s) => s.date === today).sort(byTime), from = rulesFrom(config);
  const enrolled = studentRows.filter((s) => active(s) && !isDemo(s)).length, trials = studentRows.filter((s) => active(s) && isDemo(s)).length;   // học thử chưa là học viên chính thức
  const overdue = enrollments.filter((e) => isOverdueOngoing(e, today)).length, past = month.filter((s) => !s.locked && s.date < today);
  const unmarked = past.filter((s) => !sessionStatus(s)).length, unfinished = past.filter((s) => rulesApply(s, from) && sessionStatus(s) && missingParts(s).length).length, makeups = pendingMakeups(month).length;
  const waiting = evals.filter((e) => e.status === "Submitted");
  // Cycles that reached class 10 (or 9) in the last 60 days and have no test yet
  const hasTest = new Set(evals.filter((e) => e.status !== "Draft" || e.scores).map((e) => `${e.sc}|${e.rcNo}`));
  const reached = (seq) => [...new Map(recent.filter((s) => s.date <= today).sort(byTime).flatMap((s) => Object.entries(s.rc || {}).filter(([, r]) => r.seq === seq).map(([sc, r]) => [`${sc}|${r.no}`, { sc, no: r.no, date: s.date, teacher: teachers[s.teacherId] || "The teacher" }]))).values()].filter((x) => !hasTest.has(`${x.sc}|${x.no}`));
  const done10 = reached(10), near9 = reached(9).filter((x) => !done10.some((y) => y.sc === x.sc));

  const openStudent = (sc) => { requestOpen(sc); go("dossiers"); }, openClasses = (chip, range = { from: first, to: addDays(today, -1) }) => { requestClasses({ ...range, chip }); go("sessions"); };
  const name = (sc) => h("button", { class: "name-link", type: "button", onclick: () => openStudent(sc) }, students[sc] || sc);
  const line = (key, node, label, act) => h("div", { class: "action-item", "data-todo": key }, h("div", {}, node), h("button", { class: "btn btn-secondary btn-xs", type: "button", onclick: act }, label));
  const count = (n, one, many, rest) => [h("b", {}, plural(n, one, many)), rest];
  // the same thing for many students is one line that opens
  const group = (key, list, rest, one) => (list.length < 2 ? list.map(one) : [h("details", { class: "action-group", "data-todo-group": key }, h("summary", {}, h("b", {}, plural(list.length, "student")), rest), list.map(one))]);
  const todo = [
    unmarked ? line("unmarked", count(unmarked, "past class", "past classes", " this month not marked"), "Mark them", () => openClasses("none")) : null,
    unfinished ? line("reports", count(unfinished, "class", "classes", " without a complete report or photo (not paid yet)"), "See them", () => openClasses("report")) : null,
    makeups ? line("makeups", count(makeups, "cancelled class", "cancelled classes", " without a make-up"), "Book make-ups", () => openClasses("makeup", { from: first, to: last })) : null,
    overdue ? line("overdue", count(overdue, "package", "packages", " past the end date but still on going"), "Extend or end", () => { requestStudents({ pkg: "overdue" }); go("students"); }) : null,
    ...group("test", done10, " finished a cycle, test not sent yet", (x) => line("test", [name(x.sc), ` finished cycle ${x.no} on ${dm(x.date)}. ${x.teacher} has not sent the test yet`], "Open report", () => openStudent(x.sc))),
    ...group("near", near9, " at class 9 of 10, the test is next", (x) => line("near", [name(x.sc), ` is at class 9 of cycle ${x.no}. The test is next`], "Open report", () => openStudent(x.sc))),
  ].filter(Boolean);

  const queue = approvalQueue({ db, id: "overviewPendingEvals", evals: waiting, studentName: (sc) => students[sc] || sc, teacherName: (id) => teachers[id] || id, open: openStudent, onCount: (n) => setBadge("dossiers", n) });
  const nameOf = (sc) => students[sc] || sc, teacherOf = (s) => teachers[s.teacherId] || s.teacherId || "";
  const enrolledRows = studentRows.filter((s) => active(s) && !isDemo(s)), shared = { db, dlg, alive, teachers: teacherRows, students: enrolledRows, enrollments, recent, today, open: openStudent };
  main.replaceChildren(
    h("div", { class: "kpi-strip", id: "dashStats" },
      kpi("Classes today", todays.length, `${plural(month.length, "class", "classes")} this month`, { onclick: () => openClasses("", { from: today, to: today }) }),
      kpi("Active students", enrolled, `${plural(enrollments.filter(isOngoing).length, "running package")}${trials ? `, ${trials} on trial` : ""}`, { onclick: () => go("students") }),
      kpi("Tests to approve", waiting.length, `${plural(done10.length, "finished cycle")} without a test`, { tone: waiting.length ? "warn" : "", onclick: () => go("dossiers") }),
      kpi("Active teachers", teacherRows.filter(active).length, `Pay period ends ${dm(last)}`, { onclick: () => go("payroll") })),
    dayBoard(todays, { from, teacherOf, studentsOf: (s) => (s.scs || []).map(nameOf).join(", "), onOpen: (s) => panel.open(s) }),
    h("div", { class: "overview-split" },
      h("div", { class: "stack" }, leaveCard({ db, dlg, alive, teachers: teacherRows, names: students, today, onCount: (n) => setBadge("dashboard", n) }),
      h("section", { class: "card" }, h("div", { class: "card-header" }, h("h2", { class: "card-title" }, "To do first"), pill(plural(todo.length, "item"), "slate")),
        h("div", { class: "card-body action-list", id: "overviewTodoList" }, todo.length ? todo : h("p", { class: "note" }, "Nothing waiting. Every past class is marked and every cycle has its test."))),
      lowPackagesCard({ ...shared, since, reload })),
      h("div", { class: "stack" }, queue, watchCard({ ...shared, evaluations: evals }))));
  const panel = classPanel(main, { user: auth.currentUser, rows: () => todays, nameOf, teacherOf, from, onStudent: openStudent, onPhoto: (s) => openPhoto(auth.currentUser, s, { names: students }) });
}
