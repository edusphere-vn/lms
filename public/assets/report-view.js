// Trang Báo cáo chỉ đọc của học viên và agency (theo file mẫu): 4 chỉ số, rồi 3 tab con:
// 1. điểm danh và báo cáo từng buổi, 2. đánh giá cuối RC đã duyệt, 3. thông tin lớp học (General).
import { buildReport } from "./report-core.js";
import { mountDossier, rcOf } from "./dossier.js";
import { evaluationView } from "./eval-view.js";
import { evalSpec } from "./eval-core.js";
import { h, dm, dmy, pill } from "./dom.js";

const STAT = { Present: ["Có mặt", "emerald"], Absent: ["Vắng", "amber"], "": ["Chưa điểm danh", "slate"] };
// ctx: { db, user, role, students, sessions, courseOf, evaluations (đã duyệt), teachers }
// opts.agency: bộ chỉ số của agency (tiến độ gói và RC hiện tại thay cho tổng buổi / RC hoàn thành)
export function renderReportPanel(el, ctx, sc, initialTab = "sessions", opts = {}) {
  const { sessions, evaluations, courseOf, teachers = {} } = ctx, r = buildReport({ sc, sessions, evaluations });
  const approved = evaluations.filter((e) => e.sc === sc && e.status === "Approved").sort((a, b) => a.rcNo - b.rcNo);
  const makeups = r.items.filter((s) => s.makeupOf).length, rate = r.counted ? Math.round(r.present / r.counted * 100) : 100;
  let tab = initialTab, cycle = "", status = "";
  const kpi = (label, val, sub, badge, kind) => h("div", { class: "kpi-card" }, h("div", { class: "kpi-label" }, h("span", {}, label), pill(badge, kind)), h("div", { class: "kpi-value mono", "data-kpi": label }, val), h("div", { class: "kpi-sub" }, sub));
  const body = h("div", { id: "reportTabContent" }), tabs = h("div", { class: "sub-tabs", role: "tablist" });
  const TABS = [["sessions", "1. Điểm danh và báo cáo từng buổi"], ["evaluations", "2. Đánh giá đã duyệt (RC Evaluation)"], ["general", "3. Thông tin lớp học (General)"]];
  function paint() {
    tabs.replaceChildren(...TABS.map(([k, l]) => h("button", { type: "button", class: "sub-tab-btn" + (k === tab ? " active" : ""), "data-rtab": k, onclick: () => { tab = k; paint(); } }, l)));
    if (tab === "sessions") {
      const nos = [...new Set(r.items.map((s) => rcOf(s, sc)?.no).filter(Boolean))].sort((a, b) => a - b);
      const list = r.items.filter((s) => (!cycle || (cycle === "makeup" ? s.makeupOf : String(rcOf(s, sc)?.no) === cycle)) && (!status || s.status === status));
      body.replaceChildren(h("div", { class: "page-toolbar" }, h("div", { class: "filter-group" },
        h("select", { id: "repCycle", class: "input-control", onchange: (e) => { cycle = e.target.value; paint(); } }, h("option", { value: "" }, "Tất cả chu kỳ RC"), nos.map((n) => h("option", { value: n, selected: String(n) === cycle }, `Chu kỳ RC${n}`)), h("option", { value: "makeup", selected: cycle === "makeup" }, "Chỉ buổi học bù")),
        h("select", { id: "repStatus", class: "input-control", onchange: (e) => { status = e.target.value; paint(); } }, [["", "Tất cả trạng thái"], ["Present", "Có mặt"], ["Absent", "Vắng"]].map(([v, l]) => h("option", { value: v, selected: v === status }, l)))), pill(`${list.length} buổi học`, "slate", "mono")),
        h("div", { style: "display:flex;flex-direction:column;gap:12px", id: "sessionReports" }, list.length ? list.map((s) => { const rc = rcOf(s, sc), [l, c] = STAT[s.status] || STAT[""];
          return h("div", { class: "card", style: "padding:16px 20px", "data-session": s.id },
            h("div", { style: "display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding-bottom:10px;border-bottom:1px solid var(--border-color);margin-bottom:10px" },
              h("div", { style: "display:flex;align-items:center;gap:8px;flex-wrap:wrap" }, pill(s.makeupOf ? "Học bù - Không tính RC" : rc ? `RC #${rc.no} · Buổi ${rc.seq}/10` : "Buổi học", s.makeupOf ? "amber" : "indigo", "mono"), h("span", { class: "mono", style: "font-weight:600;font-size:12.5px" }, `${dmy(s.date)}${s.time ? " · " + s.time : ""}`), teachers[s.teacherId] ? h("span", { class: "note" }, `· GV: ${teachers[s.teacherId]}`) : null), pill(l, c)),
            s.topic ? h("div", { style: "font-weight:700;font-size:14px;margin-bottom:6px" }, s.topic) : null,
            s.lesson ? h("div", { class: "note", style: "margin-bottom:6px" }, h("strong", { style: "color:var(--text-primary)" }, "Nội dung buổi học: "), String(s.lesson).replace(/<[^>]*>/g, "")) : null,
            h("div", { class: "note", style: "margin-bottom:6px" }, h("strong", { style: "color:var(--text-primary)" }, "Nhận xét của giáo viên: "), s.feedback || "Giáo viên đang cập nhật nhận xét chi tiết."),
            s.homework ? h("div", { style: "font-size:12.5px;color:var(--accent-primary);background:var(--accent-soft);padding:7px 11px;border-radius:6px;border:1px solid var(--accent-border)" }, h("strong", {}, "Bài tập về nhà: "), s.homework) : null);
        }) : [h("p", { class: "note" }, "Chưa có buổi học nào được báo cáo.")]));
    } else if (tab === "evaluations") {
      body.replaceChildren(...(approved.length ? approved.map((e) => evaluationView(e, e.rcNo, evalSpec(courseOf[sc]?.courseId))) : [h("div", { class: "card", style: "padding:32px;text-align:center", "data-eval-empty": "" }, h("h3", { style: "font-size:15.5px;margin:0 0 6px" }, "Chưa có phiếu Đánh giá cuối chu kỳ RC nào được duyệt"),
        h("p", { class: "note", style: "max-width:520px;margin:0 auto" }, "Sau mỗi 10 buổi học chính thức (1 chu kỳ RC), giáo viên viết đánh giá tổng kết và gửi trung tâm phê duyệt trước khi hiển thị tại đây."))]));
    } else { const box = h("div", { class: "card", id: "reportsCard", "data-sc": sc }); body.replaceChildren(box); mountDossier(ctx, [sc], box, { only: "general" }); }
  }
  el.replaceChildren(...[opts.agency ? null : h("div", { class: "toolbar-row" }, h("div", { class: "filter-group" }, pill("Hồ sơ chỉ xem (Read-only)", "indigo"), h("span", { class: "note" }, "Điểm danh, báo cáo buổi học và đánh giá cuối RC do giáo viên nhập, đánh giá chỉ hiện sau khi trung tâm duyệt.")))].filter(Boolean),
    h("div", { class: "kpi-strip", id: "reportKpis" }, ...(opts.agency ? [kpi("Tiến độ khóa học", opts.pkg ? `${r.counted} / ${opts.pkg} buổi` : `${r.counted} buổi`, opts.pkg ? `Còn lại ${Math.max(0, opts.pkg - r.counted)} buổi trong gói` : "Chưa có số buổi của gói", "Course", "indigo"),
        kpi("Chu kỳ RC hiện tại", `RC${r.rcNo} (${r.inRc}/10)`, `Đã hoàn thành ${Math.floor(r.counted / 10)} chu kỳ RC`, "10 buổi/RC", "slate")]
        : [kpi("Tổng buổi đã học", `${r.counted} buổi`, `Gồm ${makeups} buổi học bù`, "Completed", "indigo"), kpi("Tỷ lệ chuyên cần", `${rate}%`, `${r.present} có mặt, ${r.absent} vắng`, "Attendance", "emerald")]),
      ...(opts.agency ? [kpi("Tỷ lệ chuyên cần", `${rate}%`, "Tính trên các buổi học chính thức", "Attendance", "emerald")] : [kpi("Chu kỳ RC hoàn thành", `${Math.floor(r.counted / 10)} RC`, `Đang ở RC${r.rcNo} (${r.inRc}/10)`, "10 buổi/RC", "slate")]),
      kpi("Đánh giá đã duyệt", `${approved.length} phiếu`, "Đồng bộ sau khi trung tâm duyệt", "Approved", "emerald")), tabs, body);
  paint();
}
