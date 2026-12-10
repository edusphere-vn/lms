// Trang Tổng quan của admin theo file mẫu: 4 chỉ số, việc cần xử lý, đánh giá chờ duyệt (duyệt ngay tại đây), buổi học hôm nay.
import { collection, getDocs, query, where, updateDoc, doc } from "./firebase.js";
import { pendingMakeups } from "./rc-core.js";
import { sessionStatus, attendancePill } from "./sessions-filter.js";
import { evalId, kindOf } from "./eval-core.js";
import { rowsOf } from "./data.js";
import { isDemo } from "./demo-core.js";
import { isOngoing, isOverdueOngoing } from "./package-core.js";
import { h, dmy, dm, iso, pill } from "./dom.js";
import { requestOpen } from "./dossiers-admin.js";


export async function renderDashboard(main, { db, alive = () => true, go = () => {}, setBadge = () => {} }) {
  const now = new Date(), today = iso(now), ym = today.slice(0, 7), first = `${ym}-01`, last = iso(new Date(now.getFullYear(), now.getMonth() + 1, 0));
  const back60 = iso(new Date(now.getTime() - 60 * 864e5));
  const safe = (p) => p.catch(() => ({ docs: [], size: 0 }));
  const [ts, ss, es, ms, recent, evs] = await Promise.all([getDocs(collection(db, "teachers")), getDocs(collection(db, "students")), getDocs(collection(db, "enrollments")),
    getDocs(query(collection(db, "sessions"), where("date", ">=", first), where("date", "<=", last))), safe(getDocs(query(collection(db, "sessions"), where("date", ">=", back60), where("date", "<=", today)))), safe(getDocs(collection(db, "evaluations")))]);
  if (!alive()) return;
  const teachers = Object.fromEntries(ts.docs.map((d) => [d.id, d.data().name || d.id])), students = Object.fromEntries(ss.docs.map((d) => [d.id, d.data().fullName || d.id]));
  const sessions = rowsOf(ms), evals = rowsOf(evs);
  let pending = evals.filter((e) => e.status === "Submitted");
  const activeT = ts.docs.filter((d) => (d.data().status || "Active") === "Active").length, activeS = ss.docs.filter((d) => (d.data().status || "Active") === "Active" && !isDemo(d.data())).length, demoS = ss.docs.filter((d) => (d.data().status || "Active") === "Active" && isDemo(d.data())).length;   // Demo chưa là học viên chính thức
  const enr = rowsOf(es), activeE = enr.filter(isOngoing).length, overdueE = enr.filter((e) => isOverdueOngoing(e, today)).length;   // gói Đang diễn ra mà đã qua ngày kết thúc
  const counted = sessions.filter((s) => s.kind !== "demo" && ["Present", "Absent"].includes(sessionStatus(s))).length;
  const unreported = sessions.filter((s) => s.date < today && sessionStatus(s) === "").length, makeups = pendingMakeups(sessions).length;
  const todays = sessions.filter((s) => s.date === today).sort((a, b) => (a.time || "").localeCompare(b.time || ""));
  // RC chạm mốc: buổi thứ 10 (hoặc 9) trong 60 ngày gần đây mà học viên chưa có đánh giá cho RC đó
  const hasEval = new Set(evals.filter((e) => e.status !== "Draft" || e.scores).map((e) => `${e.sc}|${e.rcNo}`));
  const reach = (seq) => [...new Map(recent.docs.flatMap((d) => Object.entries(d.data().rc || {}).filter(([, r]) => r.seq === seq).map(([sc, r]) => [`${sc}|${r.no}`, { sc, no: r.no }]))).values()];
  const done10 = reach(10).filter((x) => !hasEval.has(`${x.sc}|${x.no}`)), near9 = reach(9).filter((x) => !hasEval.has(`${x.sc}|${x.no}`) && !done10.some((y) => y.sc === x.sc));

  const kpi = (label, val, sub, badge, kind = "indigo") => h("div", { class: "kpi-card" }, h("div", { class: "kpi-top", style: "display:flex;justify-content:space-between;align-items:center" }, h("span", { class: "kpi-label" }, label), pill(badge, kind)), h("div", { class: "kpi-val", style: "font-size:28px;font-weight:800" }, val), h("div", { class: "kpi-sub note" }, sub));
  const link = (sc) => h("a", { class: "link-entity", href: "#", onclick: (e) => { e.preventDefault(); requestOpen(sc); go("dossiers"); } }, students[sc] || sc);
  const todo = [
    ...done10.map((x) => ({ tone: "emerald", node: [link(x.sc), ` finished 10 classes of cycle ${x.no}; waiting for the teacher's test`], act: ["Open report", () => { requestOpen(x.sc); go("dossiers"); }] })),
    ...near9.map((x) => ({ tone: "amber", node: [link(x.sc), ` has done 9 of 10 classes in cycle ${x.no}; test is next`], act: ["Open report", () => { requestOpen(x.sc); go("dossiers"); }] })),
    unreported ? { tone: "rose", node: [h("strong", {}, unreported), " past classes this month are not marked yet"], act: ["See classes", () => go("sessions")] } : null,
    makeups ? { tone: "amber", node: [h("strong", {}, makeups), " cancelled classes this month have no make-up yet"], act: ["Open cycles & make-ups", () => go("schedule")] } : null,
    overdueE ? { tone: "amber", node: [h("strong", {}, overdueE), " packages are past their end date but still On going (end or extend them)"], act: ["See students", () => go("students")] } : null,
    { tone: "slate", node: ["This month's pay period ends ", h("strong", {}, dm(last))], act: ["Payroll", () => go("payroll")] },
  ].filter(Boolean);
  const evBox = h("div", { class: "action-list", id: "overviewPendingEvals" }), evBadge = h("span", {});
  const paintEvals = () => {
    setBadge("dossiers", pending.length);
    evBadge.replaceChildren(pill(`${pending.length} waiting`, pending.length ? "amber" : "slate"));
    evBox.replaceChildren(...(pending.length ? pending.map((e) => h("div", { class: "eval-pending-card", "data-eval": e.id },
      h("div", { style: "display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap" }, h("div", {}, link(e.sc), h("div", { class: "note" }, `${e.kind || kindOf(e.rcNo)} · ${dmy(e.date)} · ${teachers[e.teacherId] || e.teacherId || ""}`)), pill(`${e.total ?? ""}${e.level ? " · " + e.level : ""}`, "amber")),
      h("div", { class: "page-actions" }, h("button", { class: "btn btn-soft btn-xs", type: "button", onclick: () => { requestOpen(e.sc); go("dossiers"); } }, "Open report"),
        h("button", { class: "btn btn-emerald btn-xs", type: "button", "data-approve": e.id, onclick: async (ev) => { ev.target.disabled = true; try { await updateDoc(doc(db, "evaluations", e.id || evalId(e.sc, e.rcNo)), { status: "Approved" }); pending = pending.filter((x) => x.id !== e.id); paintEvals(); } catch (err) { ev.target.disabled = false; ev.target.textContent = "Error: " + (err.code || err.message); } } }, "Approve & publish"))))
      : [h("p", { class: "note" }, "No tests waiting for approval.")]));
  };
  main.replaceChildren(
    h("div", { class: "kpi-grid", id: "dashStats" }, kpi("Active students", activeS, `${activeT} teachers, ${activeE} running packages${demoS ? `, ${demoS} on trial` : ""}`, "1-on-1"), kpi("Classes today", todays.length, "Regular and make-up classes", dmy(today), "emerald"),
      kpi("Cycles at 10 classes", done10.length, "Ready for the test", "Cycles"), kpi("Tests to approve", pending.length, "Approve to show them to students and agencies", "Waiting", "amber")),
    h("div", { class: "overview-split" },
      h("div", { class: "card" }, h("div", { class: "card-header" }, h("div", {}, h("h2", { class: "card-title" }, "To do first"), h("p", { class: "card-subtitle" }, "Cycles near the test, unmarked classes and make-ups")), pill(`${todo.length} items`, "slate")),
        h("div", { class: "card-body" }, h("div", { class: "action-list", id: "overviewTodoList" }, todo.map((t) => h("div", { class: "action-item" }, h("div", {}, t.node), h("button", { class: "btn btn-soft btn-xs", type: "button", onclick: t.act[1] }, t.act[0])))))),
      h("div", { class: "card" }, h("div", { class: "card-header" }, h("div", {}, h("h2", { class: "card-title" }, "Tests waiting for approval"), h("p", { class: "card-subtitle" }, "Sent by teachers: approve so students and agencies can see them")), evBadge), h("div", { class: "card-body" }, evBox))),
    h("div", { class: "card", style: "margin-top:20px" }, h("div", { class: "card-header" }, h("h2", { class: "card-title" }, `Classes today (${todays.length})`), h("span", { class: "note" }, `${counted} counted / ${sessions.length} classes this month`)),
      todays.length ? h("div", { class: "table-wrap" }, h("table", { class: "data-table" }, h("thead", {}, h("tr", {}, ["Time", "Teacher", "Student", "Status"].map((t) => h("th", {}, t)))),
        h("tbody", {}, todays.map((s) => { const [l, c] = attendancePill(sessionStatus(s)); return h("tr", {}, h("td", {}, `${s.time || ""} (${s.minutes || 25}p)`), h("td", {}, teachers[s.teacherId] || s.teacherId || ""), h("td", {}, (s.scs || []).map((x) => students[x] || x).join(", ")), h("td", {}, pill(l, c))); })))) : h("div", { class: "card-body" }, h("p", { class: "note" }, "No classes today."))));
  paintEvals();
}
