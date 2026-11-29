// Cổng agency theo file mẫu: Học viên (thẻ chọn nhanh + báo cáo chỉ đọc), Tài chính (học phí, công nợ, hoa hồng), Thông báo.
import { collection, getDocs, getDoc, doc, query, where } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";
import { mountAppShell, todayChip } from "./appshell.js";
import { renderNoticeFeed, loadNotices, unreadOf } from "./notices-feed.js";
import { renderReportPanel } from "./report-view.js";
import { buildReport } from "./report-core.js";
import { paidOf, debtOf, statusOf, isOverdue, rateOf, commissionOf, totalsOf, STATUS_TEXT, lastPayment } from "./tuition-core.js";
import { h, dmy, vnd, pill, todayIso, initials, downloadText, csvCell, norm } from "./dom.js";

const docs = async (q) => (await getDocs(q)).docs.map((d) => ({ id: d.id, ...d.data() }));
const STATUS_PILL = { paid: "emerald", partial: "amber", pending: "rose" };

export async function startAgency({ db, user, profile, root, onSignOut }) {
  const claims = (await user.getIdTokenResult()).claims, agencyId = claims.agencyId || profile.agencyId;
  if (claims.role !== "agency" || !claims.agencyId) throw new Error("Tài khoản chưa có quyền agency (thiếu claim). Nhờ admin bấm Đặt lại mật khẩu.");
  root.replaceChildren(h("p", { class: "note", style: "padding:24px" }, "Đang tải..."));
  const soft = (p, d) => p.catch(() => d);
  const [students, sessions, evaluations, enrollments, tuition, agDoc, notices] = await Promise.all([
    docs(query(collection(db, "students"), where("agencyId", "==", agencyId))), docs(query(collection(db, "sessions"), where("agencyIds", "array-contains", agencyId))),
    docs(query(collection(db, "evaluations"), where("agencyId", "==", agencyId), where("status", "==", "Approved"))), docs(query(collection(db, "enrollments"), where("agencyId", "==", agencyId))),
    soft(docs(query(collection(db, "tuition"), where("agencyId", "==", agencyId))), []), soft(getDoc(doc(db, "agencies", agencyId)), null), soft(loadNotices(db, user.uid, "agency"), { list: [], read: {} })]);
  const ag = agDoc?.data?.() || {}, agName = ag.name || profile.displayName || agencyId, rate = rateOf(ag), today = todayIso();
  students.sort((a, b) => (a.fullName || a.id).localeCompare(b.fullName || b.id));
  const byId = Object.fromEntries(students.map((s) => [s.id, s])), courseOf = {};
  for (const e of [...enrollments].sort((a, b) => (a.startDate || "").localeCompare(b.startDate || ""))) courseOf[e.sc] = e;
  const teachers = Object.assign({}, ...students.map((s) => s.teacherNames || {}));
  const ctx = { db, user, role: "agency", students: byId, sessions, courseOf, evaluations, teachers };
  const dlg = document.getElementById("dlg");
  let selected = students[0]?.id || "", tab = "sessions", shell = null;

  const hero = h("div", { class: "student-hero-bar", id: "agencyHero" }, h("div", { style: "display:flex;align-items:center;gap:14px;flex-wrap:wrap" }, h("div", { class: "stu-initials", style: "width:46px;height:46px;font-size:15px" }, initials(agName)),
    h("div", {}, h("div", { style: "display:flex;align-items:center;gap:8px;flex-wrap:wrap" }, h("strong", { style: "font-size:16px" }, agName), pill(agencyId, "slate", "mono"), pill(`Chiết khấu hoa hồng: ${rate}%`, "amber", "mono"), pill(`${students.length} học viên đang theo học`, "indigo", "mono")),
      ag.contact ? h("div", { class: "note", style: "margin-top:3px" }, "Người phụ trách đối tác: ", h("strong", { style: "color:var(--text-primary)" }, ag.contact)) : null)));

  // ---- Học viên ----
  function studentsPage(el) {
    if (!students.length) { el.replaceChildren(h("div", { class: "card", style: "padding:32px;text-align:center" }, h("h3", { style: "margin:0 0 6px" }, "Chưa có học viên nào"), h("p", { class: "note" }, "Học viên thuộc đối tác của bạn sẽ hiện ở đây."))); return; }
    const panel = h("div", { id: "agencyProfile" }), grid = h("div", { class: "agency-student-grid", id: "agencyStudentCards" }), sel = h("select", { id: "agStudent", class: "input-control", style: "width:auto;min-width:240px;font-weight:600" }, students.map((s) => h("option", { value: s.id }, `${s.fullName || s.id} (${s.id})`)));
    const search = h("input", { type: "search", id: "agSearch", class: "input-control", placeholder: "Tìm học viên theo tên hoặc mã...", style: "width:240px" });
    const pick = (sc) => { selected = sc; sel.value = sc; paintCards(); paintPanel(); };
    function paintCards() {
      const q = norm(search.value);
      grid.replaceChildren(...students.filter((s) => !q || norm(`${s.fullName || ""} ${s.id}`).includes(q)).map((s) => { const r = buildReport({ sc: s.id, sessions, evaluations }), approved = evaluations.filter((e) => e.sc === s.id).sort((a, b) => b.rcNo - a.rcNo), isSel = s.id === selected;
        return h("div", { class: "agency-stu-card" + (isSel ? " selected" : ""), "data-sc": s.id, onclick: () => pick(s.id) },
          h("div", { style: "display:flex;align-items:flex-start;justify-content:space-between;gap:8px" }, h("div", { style: "display:flex;align-items:center;gap:10px" }, h("div", { class: "stu-initials", style: "width:36px;height:36px;font-size:12.5px" }, initials(s.fullName || s.id)),
            h("div", {}, h("div", { style: "font-weight:700;font-size:14px" }, s.fullName || s.id), h("div", { class: "mono note" }, `${s.id}${Object.values(s.teacherNames || {})[0] ? " · GV: " + Object.values(s.teacherNames)[0] : ""}`))), isSel ? pill("Đang xem", "indigo") : null),
          h("div", { class: "note" }, courseOf[s.id]?.courseId || "Chưa gán khóa"),
          h("div", { class: "rc-box" }, h("div", { class: "row" }, h("span", {}, `Chu kỳ RC #${r.rcNo}`), h("span", { class: "mono", style: "font-weight:700" }, `${r.inRc}/10 buổi`)),
            h("div", { class: "rc-track", style: "margin-top:6px" }, h("div", { class: "rc-fill" + (r.inRc >= 10 ? " done" : ""), style: `width:${Math.min(100, r.inRc * 10)}%` }))),
          h("div", { style: "display:flex;justify-content:space-between;align-items:center;gap:8px" }, h("span", { class: "mono note" }, courseOf[s.id]?.sessions ? `Còn ${Math.max(0, courseOf[s.id].sessions - r.counted)}/${courseOf[s.id].sessions} buổi` : `${r.counted} buổi đã học`),
            approved.length ? pill(`✓ Đã duyệt RC #${approved[0].rcNo}`, "emerald") : r.inRc >= 10 ? pill("⏳ Chờ Admin duyệt", "amber") : pill(`Đang học RC #${r.rcNo}`, "slate")));
      }));
    }
    let paintPanel = function () { if (selected) renderReportPanel(panel, ctx, selected, tab, { agency: true, pkg: courseOf[selected]?.sessions }); };
    search.oninput = paintCards; sel.onchange = () => pick(sel.value);
    const banner = h("div", { class: "readonly-banner" }), paintBanner = () => banner.replaceChildren(pill("Chế độ Chỉ xem (Read-only) · Đối tác Agency", "indigo"), h("div", {}, "Đang xem hồ sơ học tập của học viên ", h("strong", {}, `${byId[selected]?.fullName || selected} (${selected})`), " thuộc đối tác ", h("strong", {}, agName), ". Dữ liệu chỉ xem, đồng bộ với Cổng Học viên."));
    el.replaceChildren(h("div", { class: "page-toolbar" }, h("div", {}, h("h2", { style: "font-size:15px;font-weight:700;margin:0" }, "Danh sách học viên thuộc đối tác Agency"), h("p", { class: "note", style: "margin:2px 0 0" }, "Chọn thẻ học viên bên dưới hoặc dùng danh sách chọn nhanh để xem hồ sơ học tập chi tiết")), h("div", { class: "filter-group", style: "flex:0 1 auto" }, search, h("span", { class: "note" }, "Chọn nhanh:"), sel)), grid, banner, panel);
    const pp = paintPanel; paintPanel = () => { paintBanner(); pp(); };
    paintCards(); paintPanel();
  }

  // ---- Tài chính ----
  function financePage(el) {
    const recs = tuition.filter((r) => byId[r.sc]), t = totalsOf(recs, rate);
    const kpi = (label, val, sub, badge, kind, extra = "") => h("div", { class: "kpi-card" }, h("div", { class: "kpi-label" }, h("span", {}, label), pill(badge, kind)), h("div", { class: "kpi-value mono", style: extra }, val), h("div", { class: "kpi-sub" }, sub));
    const search = h("input", { type: "search", id: "agFinSearch", class: "input-control", placeholder: "Tìm học viên...", style: "width:240px" });
    const st = h("select", { id: "agFinStatus", class: "input-control" }, [["", "Mọi trạng thái"], ["paid", "Đã thanh toán"], ["partial", "Thanh toán một phần"], ["pending", "Chờ thanh toán"]].map(([v, l]) => h("option", { value: v }, l)));
    const tbody = h("tbody", {}), badge = h("span", {});
    const view = () => { const q = norm(search.value); return recs.filter((r) => (!q || norm(`${byId[r.sc]?.fullName || ""} ${r.sc}`).includes(q)) && (!st.value || statusOf(r) === st.value)); };
    const paint = () => {
      const list = view(); badge.replaceChildren(pill(`${list.length} học viên`, "slate"));
      tbody.replaceChildren(...(list.length ? list.map((r) => { const s = statusOf(r), c = commissionOf(r, rate);
        return h("tr", { "data-tuition": r.id }, h("td", {}, h("strong", {}, byId[r.sc]?.fullName || r.sc), h("div", { class: "mono note" }, r.sc)), h("td", {}, r.packageLabel || r.courseId || ""), h("td", { class: "mono", style: "font-weight:600" }, vnd(r.totalFee)),
          h("td", {}, h("div", { class: "mono", style: "font-weight:700;color:var(--accent-primary)" }, vnd(c.estimated)), h("div", { class: "mono note", style: "color:var(--emerald)" }, "Đối soát: " + vnd(c.reconciled))),
          h("td", { class: "mono", style: "color:var(--emerald);font-weight:600" }, vnd(paidOf(r))), h("td", { class: "mono", style: debtOf(r) ? "color:var(--rose);font-weight:600" : "" }, vnd(debtOf(r))),
          h("td", { class: "mono note" }, h("div", {}, lastPayment(r) ? "TT: " + dmy(lastPayment(r)) : "Chưa đóng"), h("div", {}, r.dueDate ? "Hạn: " + dmy(r.dueDate) : "")), h("td", {}, pill(STATUS_TEXT[s], STATUS_PILL[s]), isOverdue(r, today) ? [" ", pill("Quá hạn", "amber")] : null),
          h("td", { style: "text-align:right" }, h("button", { class: "btn btn-secondary btn-xs", type: "button", "data-detail": r.id, onclick: () => detail(r) }, "Chi tiết")));
      }) : [h("tr", {}, h("td", { colspan: "9", class: "note", style: "text-align:center;padding:24px" }, recs.length ? "Không có dữ liệu khớp bộ lọc." : "Chưa có dữ liệu học phí."))]));
    };
    function detail(r) {
      const c = commissionOf(r, rate), box = (label, val, style = "") => h("div", { style: "padding:12px;background:var(--bg-canvas);border:1px solid var(--border-color);border-radius:var(--radius-sm)" }, h("div", { class: "note" }, label), h("div", { class: "mono", style: "font-weight:700;font-size:15px;margin-top:2px;" + style }, val));
      dlg.replaceChildren(h("div", {}, h("h3", {}, `Biên lai học phí và hoa hồng: ${byId[r.sc]?.fullName || r.sc} (${r.sc})`),
        h("div", { style: "display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:10px 0" }, box("Tổng học phí gói", vnd(r.totalFee)), box("Đã thanh toán", vnd(paidOf(r)), "color:var(--emerald)"), box("Công nợ còn lại", vnd(debtOf(r)), debtOf(r) ? "color:var(--rose)" : "")),
        h("div", { style: "padding:14px;background:var(--accent-soft);border:1px solid var(--accent-border);border-radius:var(--radius-sm);font-size:13px;margin-bottom:12px" }, h("div", { style: "font-weight:700;color:var(--accent-primary);margin-bottom:4px" }, `Công thức hoa hồng đối tác ${agName} (${rate}%):`),
          h("div", {}, "• Tạm tính trên tổng gói: ", h("span", { class: "mono" }, `${vnd(r.totalFee)} × ${rate}% = `, h("strong", {}, vnd(c.estimated)))), h("div", {}, "• Đối soát trên số tiền thực thu: ", h("span", { class: "mono" }, `${vnd(paidOf(r))} × ${rate}% = `, h("strong", { style: "color:var(--emerald)" }, vnd(c.reconciled))))),
        h("div", { style: "font-size:12.5px;font-weight:700;margin-bottom:8px" }, "Lịch sử đóng học phí từng đợt:"),
        (r.installments || []).length ? (r.installments || []).map((i) => h("div", { class: "action-item", style: "margin-bottom:8px" }, h("div", {}, h("div", { style: "display:flex;gap:8px;align-items:center" }, i.receiptNo ? pill(i.receiptNo, "emerald", "mono") : null, h("strong", { class: "mono" }, dmy(i.date))), h("div", { class: "note" }, [i.method, i.note].filter(Boolean).join(" · "))), h("div", { class: "mono", style: "font-weight:700;color:var(--emerald)" }, "+" + vnd(i.amount)))) : h("div", { class: "msg err" }, "Chưa ghi nhận đợt thanh toán nào."),
        h("div", { class: "row" }, h("button", { class: "s", type: "button", onclick: () => dlg.close() }, "Đóng"))));
      dlg.showModal();
    }
    const csv = () => downloadText(`tai-chinh-${agencyId}-${today}.csv`, [["Mã HV", "Học viên", "Gói", "Tổng học phí", `Hoa hồng ${rate}% tạm tính`, "Hoa hồng đối soát", "Đã thanh toán", "Còn nợ", "Hạn đóng", "Trạng thái"].map(csvCell).join(",")]
      .concat(view().map((r) => { const c = commissionOf(r, rate); return [r.sc, byId[r.sc]?.fullName || "", r.packageLabel || "", r.totalFee || 0, c.estimated, c.reconciled, paidOf(r), debtOf(r), r.dueDate || "", STATUS_TEXT[statusOf(r)]].map(csvCell).join(","); })).join("\n"));
    search.oninput = paint; st.onchange = paint;
    el.replaceChildren(h("div", { class: "kpi-strip", id: "agFinKpis" }, kpi("Tổng học phí phát sinh", vnd(t.totalFee), `Tổng hợp ${recs.length} gói học`, "Tổng", "indigo"), kpi("Đã thanh toán", vnd(t.paid), `Đã thu ${t.ratio}% tổng học phí`, "Đã thu", "emerald", "color:var(--emerald)"),
      kpi("Công nợ còn lại", vnd(t.debt), "Chưa thanh toán", "Công nợ", "rose", t.debt ? "color:var(--rose)" : ""), kpi(`Hoa hồng agency (${rate}%)`, vnd(t.reconciled), `Đã đối soát · Tạm tính tổng: ${vnd(t.estimated)}`, "Commission", "amber")),
      h("div", { class: "card" }, h("div", { class: "card-header" }, h("div", {}, h("h3", { class: "card-title" }, `Bảng học phí và chiết khấu hoa hồng (${rate}%)`), h("p", { class: "card-subtitle" }, "Công nợ từng học viên và đối soát hoa hồng")), h("div", { class: "page-actions" }, badge, h("button", { class: "btn btn-secondary btn-xs", id: "agFinCsv", type: "button", onclick: csv }, "Xuất CSV"))),
        h("div", { class: "toolbar-row", style: "padding:12px 16px" }, h("div", { class: "filter-group" }, search, st)),
        h("div", { class: "table-wrap" }, h("table", { class: "data-table" }, h("thead", {}, h("tr", {}, ["Học viên", "Gói học", "Tổng học phí", `Hoa hồng ${rate}%`, "Đã thanh toán", "Công nợ", "Ngày thanh toán / Hạn", "Trạng thái", ""].map((x) => h("th", {}, x)))), tbody))));
    paint();
  }

  shell = mountAppShell({
    root, brandSub: "Agency Portal · Đối tác", identity: { portal: "Cổng Agency", name: agName, sub: `${agencyId} · ${students.length} HV · HH ${rate}%`, subMono: true, who: "Agency" }, onSignOut, hero, initial: "students",
    topRight: (api) => [todayChip(), h("button", { class: "btn btn-primary btn-xs", type: "button", onclick: () => api.show("finance") }, `Xem công nợ & Hoa hồng ${rate}%`)],
    groups: [{ label: "Cổng đối tác Agency", items: [
      { key: "students", label: "Hồ sơ học viên", title: "Hồ sơ học viên thuộc Agency (Chỉ xem)", crumb: "Hồ sơ học viên", icon: "users", badgeKind: "indigo", refresh: true, render: (el) => studentsPage(el) },
      { key: "finance", label: "Tài chính - Học phí", title: "Tài chính, Công nợ & Hoa hồng", icon: "dollar", refresh: true, render: (el) => financePage(el) },
      { key: "notices", label: "Thông báo", title: "Thông báo", icon: "bell", badgeKind: "rose", render: (el) => renderNoticeFeed(el, { db, uid: user.uid, role: "agency", onUnread: (n) => shell.setBadge("notices", n) }) } ] }],
  });
  shell.setBadge("notices", unreadOf(notices));
  return shell;
}
