// Admin "Overview": four numbers, what to do first (each line opens the place where it is done), tests to approve, today's classes.
import { collection, query, where } from "./firebase.js";
import { pendingMakeups } from "./rc-core.js";
import { sessionStatus, attendancePill } from "./sessions-filter.js";
import { rulesFrom, rulesApply, missingParts } from "./report-rules.js";
import { docs, soft, loadConfig } from "./data.js";
import { isDemo } from "./demo-core.js";
import { isOngoing, isOverdueOngoing } from "./package-core.js";
import { classPhase } from "./time-core.js";
import { lowPackagesCard } from "./low-packages.js";
import { leaveCard } from "./leave-admin.js";
import { watchCard } from "./watch-view.js";
import { approvalQueue } from "./approvals.js";
import { requestOpen } from "./dossiers-admin.js";
import { requestClasses } from "./sessions-admin.js";
import { requestStudents } from "./admin-entities.js";
import { h, dm, iso, dateOf, addDays, todayIso, pill, plural, kpi, byTime, endTime } from "./dom.js";

const active = (x) => (x.status || "Active") === "Active";

export async function renderDashboard(main, { db, dlg, reload, alive, go, setBadge }) {
  const today = todayIso(), first = `${today.slice(0, 7)}-01`, d = dateOf(first), last = iso(new Date(d.getFullYear(), d.getMonth() + 1, 0)), back60 = addDays(today, -60), since = back60 < first ? back60 : first;
  const all = (coll) => docs(collection(db, coll));
  // one read covers both the month and the last 60 days (cycles near their test)
  const [teacherRows, studentRows, enrollments, recent, evals, config] = await Promise.all([all("teachers"), all("students"), all("enrollments"),
    docs(query(collection(db, "sessions"), where("date", ">=", since), where("date", "<=", last))), soft(all("evaluations"), []), loadConfig(db)]);
  if (!alive()) return;
  const teachers = Object.fromEntries(teacherRows.map((t) => [t.id, t.name || t.id])), students = Object.fromEntries(studentRows.map((s) => [s.id, s.fullName || s.id]));
  const month = recent.filter((s) => s.date >= first), todays = month.filter((s) => s.date === today).sort(byTime), from = rulesFrom(config);
  const enrolled = studentRows.filter((s) => active(s) && !isDemo(s)).length, trials = studentRows.filter((s) => active(s) && isDemo(s)).length;   // học thử chưa là học viên chính thức
  const overdue = enrollments.filter((e) => isOverdueOngoing(e, today)).length, past = month.filter((s) => !s.locked && s.date < today);
  const unmarked = past.filter((s) => !sessionStatus(s)).length, unfinished = past.filter((s) => rulesApply(s, from) && sessionStatus(s) && missingParts(s).length).length, makeups = pendingMakeups(month).length;
  const waiting = evals.filter((e) => e.status === "Submitted");
  // Cycles that reached class 10 (or 9) in the last 60 days and have no test yet
  const hasTest = new Set(evals.filter((e) => e.status !== "Draft" || e.scores).map((e) => `${e.sc}|${e.rcNo}`));
  const reached = (seq) => [...new Map(recent.filter((s) => s.date <= today).flatMap((s) => Object.entries(s.rc || {}).filter(([, r]) => r.seq === seq).map(([sc, r]) => [`${sc}|${r.no}`, { sc, no: r.no }]))).values()].filter((x) => !hasTest.has(`${x.sc}|${x.no}`));
  const done10 = reached(10), near9 = reached(9).filter((x) => !done10.some((y) => y.sc === x.sc));

  const openStudent = (sc) => { requestOpen(sc); go("dossiers"); }, openClasses = (chip, range = { from: first, to: addDays(today, -1) }) => { requestClasses({ ...range, chip }); go("sessions"); };
  const name = (sc) => h("button", { class: "name-link", type: "button", onclick: () => openStudent(sc) }, students[sc] || sc);
  const line = (key, node, label, act) => h("div", { class: "action-item", "data-todo": key }, h("div", {}, node), h("button", { class: "btn btn-secondary btn-xs", type: "button", onclick: act }, label));
  const count = (n, one, many, rest) => [h("b", {}, plural(n, one, many)), rest];
  const todo = [
    unmarked ? line("unmarked", count(unmarked, "past class", "past classes", " this month not marked"), "Mark them", () => openClasses("none")) : null,
    unfinished ? line("reports", count(unfinished, "class", "classes", " without a complete report or photo (not paid yet)"), "See them", () => openClasses("report")) : null,
    makeups ? line("makeups", count(makeups, "cancelled class", "cancelled classes", " without a make-up"), "Book make-ups", () => openClasses("makeup", { from: first, to: last })) : null,
    overdue ? line("overdue", count(overdue, "package", "packages", " past the end date but still on going"), "Extend or end", () => { requestStudents({ pkg: "overdue" }); go("students"); }) : null,
    ...done10.map((x) => line("test", [name(x.sc), ` finished cycle ${x.no}. The teacher has not sent the test yet`], "Open report", () => openStudent(x.sc))),
    ...near9.map((x) => line("near", [name(x.sc), ` is at class 9 of cycle ${x.no}. The test is next`], "Open report", () => openStudent(x.sc))),
  ].filter(Boolean);

  const queue = approvalQueue({ db, id: "overviewPendingEvals", evals: waiting, studentName: (sc) => students[sc] || sc, teacherName: (id) => teachers[id] || id, open: openStudent, onCount: (n) => setBadge("dossiers", n) });
  const row = (s) => { const phase = classPhase(s), st = sessionStatus(s);
    return h("tr", { class: phase === "now" ? "row-now" : "" }, h("td", { class: "mono" }, s.time ? `${s.time}–${endTime(s.time, s.minutes || 25)}` : "—"), h("td", {}, (s.scs || []).map((sc, i) => [i ? ", " : "", name(sc)])), h("td", {}, teachers[s.teacherId] || s.teacherId || ""),
      h("td", {}, !st && phase === "now" ? pill("On now", "blue") : !st && phase === "next" ? pill("Later today", "slate") : pill(...attendancePill(st)))); };
  const enrolledRows = studentRows.filter((s) => active(s) && !isDemo(s)), shared = { db, dlg, alive, teachers: teacherRows, students: enrolledRows, enrollments, recent, today, open: openStudent };
  main.replaceChildren(
    h("div", { class: "kpi-strip", id: "dashStats" },
      kpi("Classes today", todays.length, `${plural(month.length, "class", "classes")} this month`, { onclick: () => openClasses("", { from: today, to: today }) }),
      kpi("Active students", enrolled, `${plural(enrollments.filter(isOngoing).length, "running package")}${trials ? `, ${trials} on trial` : ""}`, { onclick: () => go("students") }),
      kpi("Tests to approve", waiting.length, `${plural(done10.length, "finished cycle")} without a test`, { tone: waiting.length ? "warn" : "", onclick: () => go("dossiers") }),
      kpi("Active teachers", teacherRows.filter(active).length, `Pay period ends ${dm(last)}`, { onclick: () => go("payroll") })),
    h("div", { class: "overview-split" },
      h("div", { class: "stack" }, leaveCard({ db, dlg, alive, teachers: teacherRows, names: students, today, onCount: (n) => setBadge("dashboard", n) }),
      h("section", { class: "card" }, h("div", { class: "card-header" }, h("h2", { class: "card-title" }, "To do first"), pill(plural(todo.length, "item"), "slate")),
        h("div", { class: "card-body action-list", id: "overviewTodoList" }, todo.length ? todo : h("p", { class: "note" }, "Nothing waiting. Every past class is marked and every cycle has its test."))),
      lowPackagesCard({ ...shared, since, reload }), watchCard({ ...shared, evaluations: evals })),
      h("div", { class: "stack" }, queue,
      h("section", { class: "card" }, h("div", { class: "card-header" }, h("h2", { class: "card-title" }, "Classes today"), h("span", { class: "note" }, "Vietnam time")),
      todays.length ? h("div", { class: "table-wrap" }, h("table", { class: "data-table" }, h("thead", {}, h("tr", {}, ["Time", "Student", "Teacher", "Status"].map((t) => h("th", {}, t)))), h("tbody", {}, todays.map(row)))) : h("div", { class: "card-body note" }, "No classes today.")))));
}
