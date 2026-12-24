// Teacher portal: loads the teacher's data once, keeps the shared state in `t`, and opens the pages
// (teacher-today, teacher-schedule, teacher-reports, teacher-students, teacher-pay, homework, materials, news).
// Class report rules (report-rules.js): each student's next report opens only after the previous one is done.
// Money is shown on My pay only.
import { mountAppShell, todayChip } from "./appshell.js";
import { renderNoticeFeed, loadNotices, unreadOf } from "./notices-feed.js";
import { renderMaterials } from "./materials-view.js";
import { ratesFor } from "./payroll-core.js";
import { isCounted } from "./rc-core.js";
import { cycleMarks } from "./report-core.js";
import { rcOf } from "./dossier.js";
import { rulesFrom, rulesApply, missingParts, lockOf } from "./report-rules.js";
import { openClassMaterials } from "./class-materials.js";
import { renderTeacherHomework } from "./homework.js";
import { holidaysOf } from "./holiday-core.js";
import { loadLeaves } from "./leave.js";
import { loadPayQuestions } from "./pay-questions.js";
import { classPhase } from "./time-core.js";
import { todayPage } from "./teacher-today.js";
import { schedulePage } from "./teacher-schedule.js";
import { reportsPage } from "./teacher-reports.js";
import { studentsPage, studentReportPage } from "./teacher-students.js";
import { payPage } from "./teacher-pay.js";
import { collection, getDoc, doc, query, where } from "./firebase.js";
import { docs, soft, latestEnrollment, requireClaim, loadConfig } from "./data.js";
import { h, toast, todayIso, byTime } from "./dom.js";

export async function startTeacher({ db, profile, root, user }) {
  // The teacher id comes from the token claim, because the Firestore rules read it from there too
  const { teacherId: tid } = await requireClaim(user, "teacher", "teacherId");
  if (profile.teacherId && tid !== profile.teacherId) throw new Error(`This account's teacher id does not match (${tid} and ${profile.teacherId}). Ask the admin to create the account again.`);
  root.replaceChildren(h("p", { class: "note pad-page" }, "Loading your classes..."));
  const mine = (coll) => docs(query(collection(db, coll), where("teacherId", "==", tid)));
  const step = (name, p) => p.catch((e) => { throw Object.assign(new Error(`${name}: ${e.code || e.message} (teacher id ${tid})`), { code: e.code }); });
  const one = (coll) => soft(getDoc(doc(db, coll, tid)).then((d) => d.data()), null);
  const [studentRows, sessions, schedule, teacherDoc, config, materials, enrolls, evals, allowances, notices, hwSets, courseRows, hwSubs, leaves, payQuestions] = await Promise.all([
    step("students", docs(query(collection(db, "students"), where("teacherIds", "array-contains", tid)))), step("classes", mine("sessions")),
    // the rest is optional: an error leaves that part empty
    one("schedule"), one("teachers"), loadConfig(db), soft(docs(collection(db, "materials")), []), soft(mine("enrollments"), []), soft(mine("evaluations"), []), soft(mine("allowances"), []),
    soft(loadNotices(db, user.uid, "teacher"), { list: [], read: {} }), soft(docs(collection(db, "hw_sets")), []), soft(docs(collection(db, "courses")), []), soft(mine("hw_subs"), []), loadLeaves(db, { teacherId: tid }), loadPayQuestions(db, { teacherId: tid })]);

  const me = { name: profile.displayName || tid, ...(teacherDoc || {}), id: tid }, from = rulesFrom(config);
  const students = Object.fromEntries(studentRows.map((s) => [s.id, s]));
  const t = {
    db, user, tid, me, config, from, rates: ratesFor(config, me), cells: schedule?.cells || {}, students, sessions, evals, allowances, materials, hwSets, hwSubs, leaves, payQuestions, holidays: holidaysOf(config),
    courses: courseRows.map((c) => ({ id: c.id, name: c.name || c.id })), courseOf: latestEnrollment(enrolls),
    phOffset: Number(config.phil_offset_hours?.value ?? 1), shell: null,
    get today() { return todayIso(); },
    nameOf: (sc) => students[sc]?.fullName || sc,
    namesOf: (s) => (s.scs || []).map(t.nameOf).join(", "),
    lockFor: (s) => lockOf(s, sessions, { from }),
    // before the rules start date a report only needs attendance (old behaviour)
    missOf: (s) => (rulesApply(s, from) ? missingParts(s) : (s.scs || []).some((sc) => !s.attendance?.[sc]) ? ["attendance"] : []),
  };
  t.doneOf = (s) => t.missOf(s).length === 0;
  // classes that have started and still wait for a report, oldest first (the order they have to be written in)
  t.waiting = () => sessions.filter((s) => !s.locked && s.date <= t.today && classPhase(s) !== "next" && !t.doneOf(s)).sort(byTime);
  // cycle per student: the latest counted class, marks of that cycle, cycles with 10 classes and no test, students on class 9
  t.cycles = () => {
    const latest = {}, taught = {}, full = new Map(), key = (x) => x.date + (x.time || "");
    for (const x of sessions) for (const sc of x.scs || []) {
      if (!isCounted(x.attendance?.[sc])) continue;
      taught[sc] = (taught[sc] || 0) + 1;
      if (!latest[sc] || key(x) > key(latest[sc])) latest[sc] = x;
      const r = rcOf(x, sc); if (!r) continue;
      const k = `${sc}|${r.no}`, c = full.get(k) || { sc, no: r.no, n: 0, last: x };
      c.n++; if (key(x) > key(c.last)) c.last = x; full.set(k, c);
    }
    const now = (sc) => { const r = latest[sc] ? rcOf(latest[sc], sc) : null; return r ? { ...r, marks: cycleMarks(sessions, sc, r.no) } : null; };
    const due = [...full.values()].filter((c) => c.n >= 10 && !evals.some((e) => e.sc === c.sc && e.rcNo === c.no)).sort((a, b) => t.nameOf(a.sc).localeCompare(t.nameOf(b.sc)) || a.no - b.no);
    const near = Object.keys(students).map((sc) => ({ sc, r: now(sc) })).filter((x) => x.r?.seq === 9 && !due.some((d) => d.sc === x.sc));
    return { latest, taught, due, near, now };
  };
  // class materials: set by the admin or the teacher, shown on each class (old classes keep their own copy)
  t.editMaterials = (sc, after) => openClassMaterials({ db, sc, student: students[sc] || {}, library: materials, teacherId: tid, by: tid, onSaved: () => { toast(`Class materials saved for ${t.nameOf(sc)}`); after?.(); } });
  t.refreshBadges = () => { t.shell?.setBadge("dashboard", t.cycles().due.length); t.shell?.setBadge("report", t.waiting().length); };

  const reports = reportsPage(t), report = studentReportPage(t), schedulePg = schedulePage(t);
  t.openReport = (id) => { reports.focus(id); t.shell.show("report"); };
  t.openProfile = (scs, focus) => report.open(scs, focus);
  const setHw = (n) => t.shell.setBadge("homework", n);
  const homeworkPage = async (el) => { const api = await renderTeacherHomework(el, { db, user, teacherId: tid, nameOf: t.nameOf, courses: t.courses, sets: hwSets, sessions, onChange: () => setHw(api.toCheck()) }); setHw(api.toCheck()); };

  const myCourses = [...new Set(Object.keys(students).map((sc) => t.courseOf[sc]?.courseId).filter(Boolean))];
  t.shell = mountAppShell({
    root, brandSub: "Teacher", identity: { name: me.name, sub: myCourses.slice(0, 2).join(" & ") || "Teacher" }, initial: reports.linked ? "report" : "dashboard",
    topRight: (api) => [todayChip(), h("button", { class: "btn btn-primary btn-xs", type: "button", "data-goto": "report", onclick: () => api.show("report") }, "Class reports")],
    groups: [{ items: [
      { key: "dashboard", label: "Today", icon: "grid", tab: "Today", refresh: true, render: (el) => todayPage(t, el) },
      { key: "schedule", label: "My schedule", icon: "calendar", tab: "Schedule", refresh: true, render: schedulePg },
      { key: "report", label: "Class reports", icon: "check", tab: "Reports", refresh: true, render: reports.render },
      { key: "students", label: "My students", icon: "users", tab: "Students", refresh: true, render: (el) => studentsPage(t, el) },
      { key: "profile", label: "Student report", hidden: true, navAs: report.navAs, refresh: true, render: report.render },
      { key: "homework", label: "Homework", icon: "pen", refresh: true, render: homeworkPage },
      { key: "payroll", label: "My pay", icon: "dollar", refresh: true, render: (el) => payPage(t, el) },
      { key: "materials", label: "Materials", title: "Teaching materials", icon: "book", render: (el) => renderMaterials(el, materials) },
      { key: "notices", label: "News", icon: "bell", badgeKind: "rose", render: (el) => renderNoticeFeed(el, { db, uid: user.uid, role: "teacher", onUnread: (n) => t.shell.setBadge("notices", n) }) } ] }],
  });
  t.refreshBadges(); t.shell.setBadge("notices", unreadOf(notices)); setHw(hwSubs.filter((x) => x.submittedAt && x.status !== "returned").length);
  return t.shell;
}
