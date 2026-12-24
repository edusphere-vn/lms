// Cổng học viên: My classes (buổi sắp tới, homework cần làm, link Meet), My report, Homework, Fees, Materials, News.
import { collection, getDoc, doc, query, where } from "./firebase.js";
import { docs, soft, latestEnrollment, requireClaim } from "./data.js";
import { mountAppShell, todayChip } from "./appshell.js";
import { renderNoticeFeed, loadNotices, unreadOf } from "./notices-feed.js";
import { renderMaterials } from "./materials-view.js";
import { renderReportPanel } from "./report-view.js";
import { itemsFor } from "./class-materials-core.js";
import { materialLinks } from "./class-materials.js";
import { renderStudentHomework, loadStudentSubs, studentTodo } from "./homework.js";
import { buildReport } from "./report-core.js";
import { rcOf } from "./dossier.js";
import { paidOf, debtOf, statusOf, isOverdue, totalsOf, STATUS_TEXT, STATUS_PILL } from "./tuition-core.js";
import { loadHolidays, holidayStrip } from "./holidays.js";
import { LEAVE_STATUS } from "./leave-core.js";
import { loadLeaves, leaveList, askStudentLeave } from "./leave.js";
import { classPhase } from "./time-core.js";
import { h, dmy, dm, dayName, vnd, pill, kpi, plural, byTime, toast, todayIso, safeUrl, initials, endTime, copyText, cycleStrip, absentNote } from "./dom.js";

const copy = async (text) => toast(await copyText(text) ? "Class link copied" : "Could not copy. Copy it yourself: " + text);

export async function startStudent({ db, user, profile, root }) {
  const { sc } = await requireClaim(user, "student", "sc");
  root.replaceChildren(h("p", { class: "note pad-page" }, "Loading..."));
  const [sessions, evaluations, enrollments, tuition, meDoc, notices] = await Promise.all([
    docs(query(collection(db, "sessions"), where("scs", "array-contains", sc))), docs(query(collection(db, "evaluations"), where("sc", "==", sc), where("status", "==", "Approved"))), docs(query(collection(db, "enrollments"), where("sc", "==", sc))),
    soft(docs(query(collection(db, "tuition"), where("sc", "==", sc))), []), soft(getDoc(doc(db, "students", sc)), null), soft(loadNotices(db, user.uid, "student"), { list: [], read: {} })]);
  const me = meDoc?.data?.() || {}, name = me.fullName || profile.displayName || sc, teachers = me.teacherNames || {};
  const myCourses = new Set(enrollments.map((e) => e.courseId).filter(Boolean));
  const materials = (await soft(docs(query(collection(db, "materials"), where("forStudents", "==", true))), [])).filter((m) => !m.courseId || myCourses.has(m.courseId));
  const courseOf = latestEnrollment(enrollments);
  const ctx = { db, user, role: "student", students: { [sc]: { ...me, id: sc } }, sessions, courseOf, evaluations, teachers };
  const today = todayIso(), rep = buildReport({ sc, sessions, evaluations }), meet = safeUrl(me.meetLink), teacherList = Object.values(teachers).join(", ");
  const [holidays, leaves] = await Promise.all([loadHolidays(db), loadLeaves(db, { sc })]);
  let shell = null;
  let homework = studentTodo(sessions, await soft(loadStudentSubs(db, sc), []), sc);   // homework this student still has to do
  // links the admin or the teacher set for this student's class (the same ones every new class shows)
  const classMats = itemsFor(me, "");
  const classMatCard = () => h("div", { class: "card", id: "classMaterials" }, h("div", { class: "card-header" }, h("div", {}, h("h2", { class: "card-title" }, "Class materials"), h("p", { class: "card-subtitle" }, "Books and links your teacher uses in class")), pill(plural(classMats.length, "link"), "slate")),
    h("div", { class: "card-body" }, materialLinks(classMats, { empty: "Your teacher has not added materials yet." })));

  const cycleText = `RC${rep.rcNo}, ${rep.inRc}/10`;
  const hero = h("div", { class: "student-hero-bar", id: "studentHero" }, h("span", { class: "stu-initials" }, initials(name)),
    h("div", { class: "grow" }, h("strong", { class: "hero-name" }, name), h("div", { class: "note" }, [sc, courseOf[sc]?.courseId, teacherList && `Teacher: ${teacherList}`].filter(Boolean).join(", "))),
    h("div", { class: "hero-cycle" }, h("div", { class: "spread small" }, h("span", {}, "This cycle"), h("b", { class: "mono" }, cycleText, absentNote(rep.marks))), cycleStrip(rep.inRc, rep.marks, { no: rep.rcNo })));

  const typeOf = (x) => { const r = rcOf(x, sc); return x.kind === "demo" ? pill("Trial", "amber") : x.makeupOf ? pill("Make-up", "amber") : r ? pill(`RC${r.no}, class ${r.seq}/10`, "blue") : pill("Regular", "slate"); };
  const lessonOf = (x) => x.topic || courseOf[sc]?.courseId || "1-on-1 class";
  const timeOf = (x) => (x.time ? `${x.time}–${endTime(x.time, x.minutes || 25)}` : "Time not set");

  // ---- Lịch học ----
  function nextCard(next) {
    if (!next) return h("section", { class: "card next-class", id: "nextSession" }, h("div", { class: "grow" }, h("h2", {}, "No upcoming classes"), h("p", { class: "note" }, "New classes appear here when the centre schedules them.")), meet ? h("a", { class: "btn btn-secondary", href: meet, target: "_blank", rel: "noopener noreferrer" }, "Open class link") : null);
    const phase = classPhase(next), isToday = next.date === today;
    return h("section", { class: `card next-class is-${phase}`, id: "nextSession" },
      h("div", { class: "next-when" }, h("span", {}, phase === "now" ? "On now" : isToday ? "Today" : `${dayName(next.date)} ${dm(next.date)}`), h("b", { class: "mono" }, next.time || "—"), h("span", { class: "note" }, `${next.minutes || 25} min`)),
      h("div", { class: "grow" }, h("h2", {}, lessonOf(next)), h("p", { class: "note" }, [`${dayName(next.date)} ${dmy(next.date)}, ${timeOf(next)} Vietnam time`, teachers[next.teacherId] && `Teacher ${teachers[next.teacherId]}`].filter(Boolean).join(". ")), typeOf(next)),
      meet ? h("div", { class: "page-actions" }, h("button", { class: "btn btn-secondary", type: "button", id: "copyLink", onclick: () => copy(meet) }, "Copy link"), h("a", { class: "btn btn-primary btn-lg", id: "joinNow", href: meet, target: "_blank", rel: "noopener noreferrer" }, "Join class")) : h("span", { class: "note" }, "The centre has not added your class link yet"));
  }
  const homeworkCard = () => h("section", { class: "card", id: "homeworkTodo" }, h("div", { class: "card-header" }, h("h2", { class: "card-title" }, "Homework to do"), pill(`${homework.length} open`, "amber")),
    h("div", { class: "card-body action-list" }, homework.map((x) => h("div", { class: "action-item" }, h("div", {}, h("b", {}, x.hw.title), h("div", { class: "note" + (x.hw.due && x.hw.due < today ? " bad" : "") }, x.hw.due ? `${x.hw.due < today ? "Was due" : "Due"} ${dayName(x.hw.due)} ${dmy(x.hw.due)}` : "No due date")), h("button", { class: "btn btn-primary btn-xs", type: "button", "data-do-hw": x.id, onclick: () => shell.show("homework") }, "Do homework")))));
  function schedulePage(el) {
    const upcoming = sessions.filter((x) => classPhase(x) !== "past" && !["Present", "Absent", "Cancelled"].includes(x.attendance?.[sc])).sort(byTime), rows = upcoming.slice(0, 14);
    // giờ học hằng tuần suy ra từ các buổi sắp tới (học viên không đọc được lưới lịch của giáo viên)
    const weekly = [...new Set(upcoming.filter((x) => !x.makeupOf && x.kind !== "demo" && x.time).slice(0, 20).map((x) => `${dayName(x.date)} ${x.time}`))].slice(0, 6);
    const again = () => schedulePage(el), asked = leaveList({ db, list: leaves, onDone: again });
    const leaveCell = (x) => { const r = leaves.find((l) => l.sessionId === x.id); return r ? pill(...LEAVE_STATUS[r.status]) : h("button", { type: "button", class: "btn btn-secondary btn-xs", "data-cant": x.id, onclick: () => askStudentLeave({ db, sc, session: x, list: leaves, onDone: again }) }, "Can't come"); };
    el.replaceChildren(...[holidayStrip(holidays), nextCard(upcoming[0]), homework.length ? homeworkCard() : null, classMats.length ? classMatCard() : null,
      h("section", { class: "card" }, h("div", { class: "card-header" }, h("div", {}, h("h2", { class: "card-title" }, "Upcoming classes"), h("p", { class: "card-subtitle" }, weekly.length ? `Your weekly times: ${weekly.join(", ")}` : "Updates when the centre schedules classes")), pill(plural(upcoming.length, "class", "classes"), "slate")),
        rows.length ? h("div", { class: "table-wrap", id: "upcoming" }, h("table", { class: "data-table" }, h("thead", {}, h("tr", {}, ["Date and time", "Lesson", "Teacher", "Type", "Leave"].map((x) => h("th", {}, x)))),
          h("tbody", {}, rows.map((x) => h("tr", {}, h("td", {}, h("div", { class: "cell-main" }, `${dayName(x.date)} ${dmy(x.date)}`), h("div", { class: "cell-sub mono" }, timeOf(x))), h("td", {}, lessonOf(x)), h("td", {}, teachers[x.teacherId] || teacherList || "—"), h("td", {}, typeOf(x)), h("td", {}, leaveCell(x))))))) : h("div", { class: "card-body note" }, "No upcoming classes.")),
      asked.length ? h("section", { class: "card", id: "myLeave" }, h("div", { class: "card-header" }, h("h2", { class: "card-title" }, "My leave requests")), h("div", { class: "card-body action-list" }, asked)) : null].filter(Boolean));
  }

  // ---- Học phí ----
  function tuitionPage(el) {
    const recs = [...tuition].sort((a, b) => (b.dueDate || "").localeCompare(a.dueDate || ""));
    if (!recs.length) { el.replaceChildren(h("div", { class: "card", id: "tuitionEmpty" }, h("h3", {}, "No fee details yet"), h("p", { class: "note" }, "The centre will add your fees and payments here."))); return; }
    const t = totalsOf(recs), all = statusOf({ totalFee: t.totalFee, installments: recs.flatMap((r) => r.installments || []) });
    const payment = (i) => h("div", { class: "receipt-item", "data-receipt": i.receiptNo || "" }, h("div", {}, h("b", { class: "mono" }, dmy(i.date)), h("div", { class: "note" }, [i.receiptNo && `Receipt ${i.receiptNo}`, i.method, i.note].filter(Boolean).join(", "))), h("b", { class: "mono good" }, "+" + vnd(i.amount)));
    const packageCard = (r) => { const st = statusOf(r), pct = Number(r.totalFee) ? Math.min(100, Math.round(paidOf(r) / Number(r.totalFee) * 100)) : 0;
      return h("section", { class: "card", "data-tuition": r.id },
        h("div", { class: "card-header" }, h("div", {}, h("h2", { class: "card-title" }, r.packageLabel || r.courseId || "Package"), h("p", { class: "card-subtitle" }, r.dueDate ? `Due ${dmy(r.dueDate)}` : "No due date")), h("div", { class: "pillrow" }, pill(STATUS_TEXT[st], STATUS_PILL[st]), isOverdue(r, today) ? pill("Overdue", "amber") : null)),
        h("div", { class: "card-body" }, h("div", { class: "spread" }, h("span", {}, h("b", { class: "mono" }, vnd(paidOf(r))), ` paid of ${vnd(r.totalFee)}`), debtOf(r) ? h("span", { class: "bad" }, `${vnd(debtOf(r))} left`) : h("span", { class: "good" }, "Paid in full")), h("div", { class: "fee-bar" }, h("div", { style: `width:${pct}%` })),
          h("h4", {}, "Payments"), (r.installments || []).length ? h("div", { class: "action-list" }, r.installments.map(payment)) : h("p", { class: "note" }, "No payments recorded yet."))); };
    el.replaceChildren(
      h("div", { class: "kpi-strip", id: "tuitionKpis" }, kpi("Total fees", vnd(t.totalFee), plural(recs.length, "package")), kpi("Paid", vnd(t.paid), `${t.ratio}% of total fees`), kpi("Left to pay", vnd(t.debt), t.debt ? "To pay" : "Nothing owing", { tone: t.debt ? "warn" : "" }), kpi("Status", STATUS_TEXT[all], all === "paid" ? "Complete" : "Not complete")),
      ...recs.map(packageCard));
  }

  shell = mountAppShell({
    root, brandSub: "Student", identity: { name, sub: sc }, hero, initial: "schedule",
    topRight: () => [todayChip(), meet ? h("a", { class: "btn btn-primary btn-xs", href: meet, target: "_blank", rel: "noopener noreferrer", "data-goto": "schedule" }, "Join class") : null],
    groups: [{ label: "", items: [
      { key: "schedule", label: "My classes", icon: "calendar", tab: "Classes", refresh: true, render: schedulePage },
      { key: "reports", label: "My report", icon: "file", tab: "Report", render: (el) => renderReportPanel(el, ctx, sc) },
      { key: "homework", label: "Homework", icon: "pen", tab: "Homework", badgeKind: "amber", refresh: true, render: async (el) => {
        const sync = (hw) => { homework = hw.todo(); shell.setBadge("homework", homework.length); };
        const hw = await renderStudentHomework(el, { db, user, sc, sessions, teachers, onChange: () => sync(hw) }); sync(hw); } },
      { key: "tuition", label: "Fees", title: "Fees & payments", icon: "card", tab: "Fees", refresh: true, render: tuitionPage },
      { key: "materials", label: "Materials", title: "Learning materials", icon: "book", render: (el) => { const lib = h("div", {}); renderMaterials(lib, materials); el.replaceChildren(classMatCard(), lib); } },
      { key: "notices", label: "News", icon: "bell", badgeKind: "rose", render: (el) => renderNoticeFeed(el, { db, uid: user.uid, role: "student", onUnread: (n) => shell.setBadge("notices", n) }) } ] }],
  });
  shell.setBadge("notices", unreadOf(notices)); shell.setBadge("homework", homework.length);
  if (tuition.some((r) => debtOf(r) > 0)) shell.setBadge("tuition", "!");
}
