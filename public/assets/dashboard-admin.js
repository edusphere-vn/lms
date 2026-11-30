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
    ...done10.map((x) => ({ tone: "emerald", node: [link(x.sc), ` đã đủ 10 buổi RC${x.no}, chờ giáo viên nhập Evaluation`], act: ["Mở hồ sơ", () => { requestOpen(x.sc); go("dossiers"); }] })),
    ...near9.map((x) => ({ tone: "amber", node: [link(x.sc), ` đã học 9/10 buổi RC${x.no}, sắp đến mốc Evaluation`], act: ["Mở hồ sơ", () => { requestOpen(x.sc); go("dossiers"); }] })),
    unreported ? { tone: "rose", node: [h("strong", {}, unreported), " buổi quá hạn chưa điểm danh trong tháng này"], act: ["Xem buổi học", () => go("sessions")] } : null,
    makeups ? { tone: "amber", node: [h("strong", {}, makeups), " buổi hủy chưa có buổi học bù trong tháng này"], act: ["Mở RC và học bù", () => go("schedule")] } : null,
    overdueE ? { tone: "amber", node: [h("strong", {}, overdueE), " gói học đã qua ngày kết thúc nhưng vẫn ở trạng thái Đang diễn ra (chuyển sang Dừng hoặc gia hạn)"], act: ["Xem học viên", () => go("students")] } : null,
    { tone: "slate", node: ["Kỳ lương tháng này kết thúc ngày ", h("strong", {}, dm(last))], act: ["Tính lương", () => go("payroll")] },
  ].filter(Boolean);
  const evBox = h("div", { class: "action-list", id: "overviewPendingEvals" }), evBadge = h("span", {});
  const paintEvals = () => {
    setBadge("dossiers", pending.length);
    evBadge.replaceChildren(pill(`${pending.length} chờ duyệt`, pending.length ? "amber" : "slate"));
    evBox.replaceChildren(...(pending.length ? pending.map((e) => h("div", { class: "eval-pending-card", "data-eval": e.id },
      h("div", { style: "display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap" }, h("div", {}, link(e.sc), h("div", { class: "note" }, `${e.kind || kindOf(e.rcNo)} · ${dmy(e.date)} · ${teachers[e.teacherId] || e.teacherId || ""}`)), pill(`${e.total ?? ""}${e.level ? " · " + e.level : ""}`, "amber")),
      h("div", { class: "page-actions" }, h("button", { class: "btn btn-soft btn-xs", type: "button", onclick: () => { requestOpen(e.sc); go("dossiers"); } }, "Xem hồ sơ"),
        h("button", { class: "btn btn-emerald btn-xs", type: "button", "data-approve": e.id, onclick: async (ev) => { ev.target.disabled = true; try { await updateDoc(doc(db, "evaluations", e.id || evalId(e.sc, e.rcNo)), { status: "Approved" }); pending = pending.filter((x) => x.id !== e.id); paintEvals(); } catch (err) { ev.target.disabled = false; ev.target.textContent = "Lỗi: " + (err.code || err.message); } } }, "Duyệt và công bố"))))
      : [h("p", { class: "note" }, "Không có đánh giá nào đang chờ duyệt.")]));
  };
  main.replaceChildren(
    h("div", { class: "kpi-grid", id: "dashStats" }, kpi("Học viên đang học", activeS, `Với ${activeT} giáo viên, ${activeE} gói học đang chạy${demoS ? `, ${demoS} đang học thử` : ""}`, "1-on-1"), kpi("Buổi học hôm nay", todays.length, "Gồm chính khóa và học bù", dmy(today), "emerald"),
      kpi("RC chạm mốc 10 buổi", done10.length, "Đủ điều kiện nhập Evaluation", "Chu kỳ RC"), kpi("Đánh giá chờ duyệt", pending.length, "Chờ admin duyệt công khai cho học viên và agency", "Chờ duyệt", "amber")),
    h("div", { class: "overview-split" },
      h("div", { class: "card" }, h("div", { class: "card-header" }, h("div", {}, h("h2", { class: "card-title" }, "Việc cần xử lý ưu tiên"), h("p", { class: "card-subtitle" }, "Mốc RC 9/10 buổi, buổi chưa điểm danh và học bù")), pill(`${todo.length} việc`, "slate")),
        h("div", { class: "card-body" }, h("div", { class: "action-list", id: "overviewTodoList" }, todo.map((t) => h("div", { class: "action-item" }, h("div", {}, t.node), h("button", { class: "btn btn-soft btn-xs", type: "button", onclick: t.act[1] }, t.act[0])))))),
      h("div", { class: "card" }, h("div", { class: "card-header" }, h("div", {}, h("h2", { class: "card-title" }, "Đánh giá chờ duyệt (RC Evaluation)"), h("p", { class: "card-subtitle" }, "Giáo viên đã nộp: duyệt để học viên và agency xem")), evBadge), h("div", { class: "card-body" }, evBox))),
    h("div", { class: "card", style: "margin-top:20px" }, h("div", { class: "card-header" }, h("h2", { class: "card-title" }, `Buổi học hôm nay (${todays.length})`), h("span", { class: "note" }, `${counted} buổi tính / ${sessions.length} buổi trong tháng`)),
      todays.length ? h("div", { class: "table-wrap" }, h("table", { class: "data-table" }, h("thead", {}, h("tr", {}, ["Giờ", "Giáo viên", "Học viên", "Trạng thái"].map((t) => h("th", {}, t)))),
        h("tbody", {}, todays.map((s) => { const [l, c] = attendancePill(sessionStatus(s)); return h("tr", {}, h("td", {}, `${s.time || ""} (${s.minutes || 25}p)`), h("td", {}, teachers[s.teacherId] || s.teacherId || ""), h("td", {}, (s.scs || []).map((x) => students[x] || x).join(", ")), h("td", {}, pill(l, c))); })))) : h("div", { class: "card-body" }, h("p", { class: "note" }, "Hôm nay không có buổi học nào."))));
  paintEvals();
}
