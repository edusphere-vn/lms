// Cổng học viên theo file mẫu: Lịch học (buổi sắp tới, link Meet thật), Báo cáo, Học phí (mới), Tài liệu, Thông báo.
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
import { paidOf, debtOf, statusOf, isOverdue, STATUS_TEXT, STATUS_PILL } from "./tuition-core.js";
import { h, dmy, vnd, pill, toast, todayIso, safeUrl, initials, endTime, copyText } from "./dom.js";

const dayShort = (iso) => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(iso + "T00:00:00").getDay()];
const copy = async (text) => toast(await copyText(text) ? "Class link copied" : "Could not copy. Copy it yourself: " + text);

export async function startStudent({ db, user, profile, root, onSignOut }) {
  const { sc } = await requireClaim(user, "student", "sc");
  root.replaceChildren(h("p", { class: "note", style: "padding:24px" }, "Loading..."));
  const [sessions, evaluations, enrollments, tuition, meDoc, notices] = await Promise.all([
    docs(query(collection(db, "sessions"), where("scs", "array-contains", sc))), docs(query(collection(db, "evaluations"), where("sc", "==", sc), where("status", "==", "Approved"))), docs(query(collection(db, "enrollments"), where("sc", "==", sc))),
    soft(docs(query(collection(db, "tuition"), where("sc", "==", sc))), []), soft(getDoc(doc(db, "students", sc)), null), soft(loadNotices(db, user.uid, "student"), { list: [], read: {} })]);
  const me = meDoc?.data?.() || {}, name = me.fullName || profile.displayName || sc, teachers = me.teacherNames || {};
  const myCourses = new Set(enrollments.map((e) => e.courseId).filter(Boolean));
  const materials = (await soft(docs(query(collection(db, "materials"), where("forStudents", "==", true))), [])).filter((m) => !m.courseId || myCourses.has(m.courseId));
  const courseOf = latestEnrollment(enrollments);
  const ctx = { db, user, role: "student", students: { [sc]: { ...me, id: sc } }, sessions, courseOf, evaluations, teachers };
  const today = todayIso(), rep = buildReport({ sc, sessions, evaluations }), meet = safeUrl(me.meetLink), teacherList = Object.values(teachers).join(", ");
  let shell = null;
  const hwTodo = studentTodo(sessions, await soft(loadStudentSubs(db, sc), []), sc);
  // links the admin or the teacher set for this student's class (the same ones every new class shows)
  const classMats = itemsFor(me, "");
  const classMatCard = () => h("div", { class: "card", id: "classMaterials", style: "margin-bottom:20px" }, h("div", { class: "card-header" }, h("div", {}, h("h3", { class: "card-title" }, "Class materials"), h("p", { class: "card-subtitle" }, "Books and links your teacher uses in class")), h("span", { class: "pill pill-slate mono" }, `${classMats.length}`)),
    h("div", { class: "card-body" }, materialLinks(classMats, { empty: "Your teacher has not added materials yet." })));

  const hero = h("div", { class: "student-hero-bar", id: "studentHero" }, h("div", { style: "display:flex;align-items:center;gap:14px;flex-wrap:wrap" }, h("div", { class: "stu-initials", style: "width:46px;height:46px;font-size:15px" }, initials(name)),
    h("div", {}, h("div", { style: "display:flex;align-items:center;gap:8px;flex-wrap:wrap" }, h("strong", { style: "font-size:16px" }, name), pill(sc, "slate", "mono"), courseOf[sc]?.courseId ? pill(courseOf[sc].courseId, "indigo") : null),
      h("div", { class: "note", style: "margin-top:3px" }, teacherList ? ["Teacher: ", h("strong", { style: "color:var(--text-primary)" }, teacherList), " · "] : null, "Now: ", h("strong", { class: "mono", style: "color:var(--accent-primary)" }, `RC${rep.rcNo} · ${rep.inRc}/10`)))));

  // ---- Lịch học ----
  function schedulePage(el) {
    const upcoming = sessions.filter((x) => x.date >= today && !["Present", "Absent", "Cancelled"].includes(x.attendance?.[sc])).sort((a, b) => (a.date + (a.time || "")).localeCompare(b.date + (b.time || "")));
    const next = upcoming[0], isToday = next?.date === today;
    const room = (extra = {}) => meet ? h("a", { class: "btn btn-primary btn-xs", href: meet, target: "_blank", rel: "noopener noreferrer", ...extra }, "▶ Join class now") : h("button", { class: "btn btn-secondary btn-xs", type: "button", disabled: true }, "No class link yet");
    const spotlight = next ? h("div", { class: "next-session-spotlight", id: "nextSession" },
      h("div", {}, h("div", { style: "display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px" }, pill(isToday ? "● Today" : "Next class", isToday ? "emerald" : "indigo"), pill(next.makeupOf ? "Make-up" : rcOf(next, sc) ? `RC${rcOf(next, sc).no}` : "Regular", next.makeupOf ? "amber" : "slate", "mono")),
        h("h2", { style: "font-size:19px;font-weight:700;margin:0 0 6px" }, next.topic || courseOf[sc]?.courseId || "1-on-1 class"),
        h("div", { class: "note", style: "display:flex;gap:16px;flex-wrap:wrap" }, h("span", {}, "Time: ", h("strong", { class: "mono", style: "color:var(--text-primary)" }, `${dmy(next.date)}${next.time ? " · " + next.time + "-" + endTime(next.time, next.minutes || 25) : ""}`)), teachers[next.teacherId] ? h("span", {}, "Teacher: ", h("strong", { style: "color:var(--text-primary)" }, teachers[next.teacherId])) : null)),
      h("div", { class: "room-link-box" }, h("div", { style: "display:flex;justify-content:space-between;align-items:center;font-size:12px" }, h("span", { style: "font-weight:600;color:var(--text-secondary)" }, "Online class link"), pill(meet ? "Ready" : "No link", meet ? "emerald" : "slate")),
        h("div", { class: "room-url-display", title: meet || "" }, meet || "The centre has not added your Meet link yet"), h("div", { style: "display:flex;gap:8px;flex-wrap:wrap" }, room({ id: "joinNow", style: "flex:1;text-align:center" }), meet ? h("button", { class: "btn btn-secondary btn-xs", type: "button", id: "copyLink", onclick: () => copy(meet) }, "Copy link") : null))) :
      h("div", { class: "greeting-banner", id: "nextSession" }, h("div", {}, h("h3", { style: "font-size:15.5px;font-weight:700;margin:0" }, "No upcoming classes yet"), h("p", { class: "note", style: "margin:2px 0 0" }, "New classes appear here when the centre schedules them.")), meet ? room() : null);
    const rows = upcoming.slice(0, 14);
    // lịch cố định hằng tuần suy ra từ các buổi sắp tới (học viên không đọc được lưới lịch của giáo viên)
    const fixed = [...new Set(upcoming.filter((x) => !x.makeupOf && x.time).slice(0, 20).map((x) => `${dayShort(x.date)} ${x.time}`))].slice(0, 6);
    el.replaceChildren(spotlight, ...(classMats.length ? [classMatCard()] : []),
      h("div", { class: "card", style: "margin-bottom:20px" }, h("div", { class: "card-header" }, h("div", {}, h("h3", { class: "card-title" }, "Upcoming classes"), h("p", { class: "card-subtitle" }, "Updates when the centre schedules classes")), pill(`${upcoming.length} upcoming`, "indigo", "mono")),
        rows.length ? h("div", { class: "table-wrap", id: "upcoming" }, h("table", { class: "data-table" }, h("thead", {}, h("tr", {}, ["Date and time", "Course", "Teacher", "Type", "Class link"].map((t, i) => h("th", { style: i === 4 ? "text-align:right" : "" }, t)))),
          h("tbody", {}, rows.map((x) => h("tr", {}, h("td", { class: "mono", style: "font-weight:600" }, `${dmy(x.date)}${x.time ? " · " + x.time : ""}${x.minutes ? ` (${x.minutes} min)` : ""}`), h("td", {}, x.topic || courseOf[sc]?.courseId || ""), h("td", {}, teachers[x.teacherId] || teacherList || "—"),
            h("td", {}, pill(x.kind === "demo" ? "Trial · not counted" : x.makeupOf ? "Make-up · not counted" : rcOf(x, sc) ? `RC${rcOf(x, sc).no} · class ${rcOf(x, sc).seq}/10` : "Regular", x.makeupOf || x.kind === "demo" ? "amber" : "indigo", "mono")), h("td", { style: "text-align:right" }, meet ? h("a", { class: "btn btn-soft btn-xs", href: meet, target: "_blank", rel: "noopener noreferrer" }, "Join") : "—")))))) : h("div", { class: "card-body" }, h("p", { class: "note" }, "No upcoming classes."))),
      h("div", { class: "card" }, h("div", { class: "card-header" }, h("div", {}, h("h3", { class: "card-title" }, "Weekly times"), h("p", { class: "card-subtitle" }, "Your regular weekly times")), pill(fixed.join(" · ") || "None yet", "slate", "mono")),
        h("div", { class: "card-body note" }, fixed.length ? ["Your regular class times are ", h("strong", { class: "mono", style: "color:var(--text-primary)" }, fixed.join(", ")), teacherList ? ` with ${teacherList}.` : "."] : "Times appear when the centre creates your classes.", meet ? [" ", h("button", { class: "btn btn-secondary btn-xs", type: "button", onclick: () => copy(meet) }, "Copy class link")] : null)));
  }

  // ---- Học phí ----
  function tuitionPage(el) {
    const recs = [...tuition].sort((a, b) => (b.dueDate || "").localeCompare(a.dueDate || ""));
    const total = recs.reduce((a, r) => a + (Number(r.totalFee) || 0), 0), paid = recs.reduce((a, r) => a + paidOf(r), 0), debt = recs.reduce((a, r) => a + debtOf(r), 0), all = statusOf({ totalFee: total, installments: recs.flatMap((r) => r.installments || []) });
    const kpi = (label, val, sub, badge, kind, extra = "") => h("div", { class: "kpi-card" }, h("div", { class: "kpi-label" }, h("span", {}, label), pill(badge, kind)), h("div", { class: "kpi-value mono", style: extra }, val), h("div", { class: "kpi-sub" }, sub));
    if (!recs.length) { el.replaceChildren(h("div", { class: "card", id: "tuitionEmpty", style: "padding:32px;text-align:center" }, h("h3", { style: "margin:0 0 6px" }, "No fee details yet"), h("p", { class: "note" }, "The centre will add your fees and payments here."))); return; }
    el.replaceChildren(
      h("div", { class: "kpi-strip", id: "tuitionKpis" }, kpi("Total fees", vnd(total), `${recs.length} packages`, "Package", "indigo"), kpi("Paid", vnd(paid), `${total ? Math.round(paid / total * 100) : 0}% of total fees`, "Paid", "emerald", "color:var(--emerald)"),
        kpi("Left to pay", vnd(debt), debt ? "To pay" : "Nothing owing", debt ? "Owing" : "Paid in full", debt ? "rose" : "emerald", debt ? "color:var(--rose)" : ""), kpi("Status", STATUS_TEXT[all], all === "paid" ? "Your fees are fully paid" : "See each package below", all === "paid" ? "Complete" : "Not complete", STATUS_PILL[all])),
      ...recs.map((r) => { const st = statusOf(r), over = isOverdue(r, today), pct = Number(r.totalFee) ? Math.min(100, Math.round(paidOf(r) / Number(r.totalFee) * 100)) : 0;
        return h("div", { class: "card", style: "margin-bottom:16px", "data-tuition": r.id },
          h("div", { class: "card-header" }, h("div", {}, h("h3", { class: "card-title" }, r.packageLabel || r.courseId || "Package"), h("p", { class: "card-subtitle" }, r.dueDate ? `Due: ${dmy(r.dueDate)}` : "No due date")), h("div", { class: "pillrow" }, pill(STATUS_TEXT[st], STATUS_PILL[st]), over ? pill("Overdue", "amber") : null)),
          h("div", { class: "card-body" }, h("div", { style: "display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px" },
            h("div", { class: "kv", style: "display:block" }, h("span", { class: "k" }, "Total fees"), h("div", { class: "mono", style: "font-weight:700" }, vnd(r.totalFee))), h("div", { class: "kv", style: "display:block" }, h("span", { class: "k" }, "Paid"), h("div", { class: "mono", style: "font-weight:700;color:var(--emerald)" }, vnd(paidOf(r)))),
            h("div", { class: "kv", style: "display:block" }, h("span", { class: "k" }, "Left to pay"), h("div", { class: "mono", style: "font-weight:700;" + (debtOf(r) ? "color:var(--rose)" : "") }, vnd(debtOf(r))))),
            h("div", { class: "fee-bar" }, h("div", { style: `width:${pct}%` })), h("div", { class: "note" }, `${pct}% paid`),
            h("h4", { style: "margin:16px 0 8px;font-size:12px;text-transform:uppercase;letter-spacing:.05em;color:var(--text-secondary)" }, "Payments"),
            (r.installments || []).length ? h("div", { style: "display:flex;flex-direction:column;gap:8px" }, r.installments.map((i) => h("div", { class: "receipt-item action-item", "data-receipt": i.receiptNo || "" },
              h("div", {}, h("div", { style: "display:flex;align-items:center;gap:8px" }, i.receiptNo ? pill(i.receiptNo, "emerald", "mono") : null, h("strong", { class: "mono" }, dmy(i.date))), (i.method || i.note) ? h("div", { class: "note", style: "margin-top:4px" }, [i.method, i.note].filter(Boolean).join(" · ")) : null),
              h("div", { class: "mono", style: "font-weight:700;color:var(--emerald)" }, "+" + vnd(i.amount)))))
              : h("div", { class: "msg err", style: "margin:0" }, "No payments recorded yet.")));
      }));
  }

  shell = mountAppShell({
    root, brandSub: "Student", identity: { portal: "Student", name, sub: `${sc} · RC${rep.rcNo} (${rep.inRc}/10)`, subMono: true, who: "Student" }, onSignOut, hero, initial: "schedule",
    topRight: (api) => [todayChip(), meet ? h("a", { class: "btn btn-primary btn-xs", href: meet, target: "_blank", rel: "noopener noreferrer" }, "▶ Join class") : h("button", { class: "btn btn-primary btn-xs", type: "button", onclick: () => api.show("schedule") }, "▶ Join class")],
    groups: [{ label: "", items: [
      { key: "schedule", label: "My classes", title: "My classes", icon: "calendar", badgeKind: "indigo", refresh: true, render: (el) => schedulePage(el) },
      { key: "reports", label: "My report", title: "My report", crumb: "My report", icon: "file", render: (el) => renderReportPanel(el, ctx, sc) },
      { key: "homework", label: "Homework", title: "Homework", icon: "pen", badgeKind: "amber", refresh: true, render: async (el) => { const api = await renderStudentHomework(el, { db, user, sc, sessions, teachers, onChange: () => shell.setBadge("homework", api.todo()) }); shell.setBadge("homework", api.todo()); } },
      { key: "tuition", label: "Fees", title: "Fees & payments", icon: "card", refresh: true, render: (el) => tuitionPage(el) },
      { key: "materials", label: "Materials", title: "Learning materials", icon: "book", render: (el) => { const lib = h("div", {}); renderMaterials(lib, materials); el.replaceChildren(classMatCard(), lib); } },
      { key: "notices", label: "News", title: "News", icon: "bell", badgeKind: "rose", render: (el) => renderNoticeFeed(el, { db, uid: user.uid, role: "student", onUnread: (n) => shell.setBadge("notices", n) }) } ] }],
  });
  shell.setBadge("notices", unreadOf(notices)); shell.setBadge("homework", hwTodo);
  const owing = tuition.some((r) => debtOf(r) > 0); if (owing) shell.setBadge("tuition", "!");
  return shell;
}
