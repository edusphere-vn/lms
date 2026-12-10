// Cổng agency theo file mẫu: Học viên (thẻ chọn nhanh + báo cáo chỉ đọc), Tài chính (học phí, công nợ, hoa hồng), Thông báo.
import { collection, getDoc, doc, query, where } from "./firebase.js";
import { docs, soft, latestEnrollment, requireClaim } from "./data.js";
import { mountAppShell, todayChip } from "./appshell.js";
import { renderNoticeFeed, loadNotices, unreadOf } from "./notices-feed.js";
import { renderReportPanel } from "./report-view.js";
import { buildReport } from "./report-core.js";
import { paidOf, debtOf, statusOf, isOverdue, rateOf, commissionOf, totalsOf, STATUS_TEXT, STATUS_PILL, lastPayment } from "./tuition-core.js";
import { h, dmy, vnd, pill, todayIso, initials, downloadText, csvCell, norm } from "./dom.js";


export async function startAgency({ db, user, profile, root, onSignOut }) {
  const { agencyId } = await requireClaim(user, "agency", "agencyId");
  root.replaceChildren(h("p", { class: "note", style: "padding:24px" }, "Loading..."));
  const [students, sessions, evaluations, enrollments, tuition, agDoc, notices] = await Promise.all([
    docs(query(collection(db, "students"), where("agencyId", "==", agencyId))), docs(query(collection(db, "sessions"), where("agencyIds", "array-contains", agencyId))),
    docs(query(collection(db, "evaluations"), where("agencyId", "==", agencyId), where("status", "==", "Approved"))), docs(query(collection(db, "enrollments"), where("agencyId", "==", agencyId))),
    soft(docs(query(collection(db, "tuition"), where("agencyId", "==", agencyId))), []), soft(getDoc(doc(db, "agencies", agencyId)), null), soft(loadNotices(db, user.uid, "agency"), { list: [], read: {} })]);
  const ag = agDoc?.data?.() || {}, agName = ag.name || profile.displayName || agencyId, rate = rateOf(ag), today = todayIso();
  students.sort((a, b) => (a.fullName || a.id).localeCompare(b.fullName || b.id));
  const byId = Object.fromEntries(students.map((s) => [s.id, s])), courseOf = latestEnrollment(enrollments);
  const teachers = Object.assign({}, ...students.map((s) => s.teacherNames || {}));
  const ctx = { db, user, role: "agency", students: byId, sessions, courseOf, evaluations, teachers };
  const dlg = document.getElementById("dlg");
  let selected = students[0]?.id || "", tab = "sessions", shell = null;

  const hero = h("div", { class: "student-hero-bar", id: "agencyHero" }, h("div", { style: "display:flex;align-items:center;gap:14px;flex-wrap:wrap" }, h("div", { class: "stu-initials", style: "width:46px;height:46px;font-size:15px" }, initials(agName)),
    h("div", {}, h("div", { style: "display:flex;align-items:center;gap:8px;flex-wrap:wrap" }, h("strong", { style: "font-size:16px" }, agName), pill(agencyId, "slate", "mono"), pill(`Commission: ${rate}%`, "amber", "mono"), pill(`${students.length} students`, "indigo", "mono")),
      ag.contact ? h("div", { class: "note", style: "margin-top:3px" }, "Contact: ", h("strong", { style: "color:var(--text-primary)" }, ag.contact)) : null)));

  // ---- Học viên ----
  function studentsPage(el) {
    if (!students.length) { el.replaceChildren(h("div", { class: "card", style: "padding:32px;text-align:center" }, h("h3", { style: "margin:0 0 6px" }, "No students yet"), h("p", { class: "note" }, "Your students will appear here."))); return; }
    const panel = h("div", { id: "agencyProfile" }), grid = h("div", { class: "agency-student-grid", id: "agencyStudentCards" }), sel = h("select", { id: "agStudent", class: "input-control", style: "width:auto;min-width:240px;font-weight:600" }, students.map((s) => h("option", { value: s.id }, `${s.fullName || s.id} (${s.id})`)));
    const search = h("input", { type: "search", id: "agSearch", class: "input-control", placeholder: "Search by name or code...", style: "width:240px" });
    const pick = (sc) => { selected = sc; sel.value = sc; paintCards(); paintPanel(); };
    function paintCards() {
      const q = norm(search.value);
      grid.replaceChildren(...students.filter((s) => !q || norm(`${s.fullName || ""} ${s.id}`).includes(q)).map((s) => { const r = buildReport({ sc: s.id, sessions, evaluations }), approved = evaluations.filter((e) => e.sc === s.id).sort((a, b) => b.rcNo - a.rcNo), isSel = s.id === selected;
        return h("div", { class: "agency-stu-card" + (isSel ? " selected" : ""), "data-sc": s.id, onclick: () => pick(s.id) },
          h("div", { style: "display:flex;align-items:flex-start;justify-content:space-between;gap:8px" }, h("div", { style: "display:flex;align-items:center;gap:10px" }, h("div", { class: "stu-initials", style: "width:36px;height:36px;font-size:12.5px" }, initials(s.fullName || s.id)),
            h("div", {}, h("div", { style: "font-weight:700;font-size:14px" }, s.fullName || s.id), h("div", { class: "mono note" }, `${s.id}${Object.values(s.teacherNames || {})[0] ? " · Teacher: " + Object.values(s.teacherNames)[0] : ""}`))), isSel ? pill("Viewing", "indigo") : null),
          h("div", { class: "note" }, courseOf[s.id]?.courseId || "No course yet"),
          h("div", { class: "rc-box" }, h("div", { class: "row" }, h("span", {}, `Cycle RC${r.rcNo}`), h("span", { class: "mono", style: "font-weight:700" }, `${r.inRc}/10`)),
            h("div", { class: "rc-track", style: "margin-top:6px" }, h("div", { class: "rc-fill" + (r.inRc >= 10 ? " done" : ""), style: `width:${Math.min(100, r.inRc * 10)}%` }))),
          h("div", { style: "display:flex;justify-content:space-between;align-items:center;gap:8px" }, h("span", { class: "mono note" }, courseOf[s.id]?.sessions ? `${Math.max(0, courseOf[s.id].sessions - r.counted)}/${courseOf[s.id].sessions} left` : `${r.counted} classes taken`),
            approved.length ? pill(`RC${approved[0].rcNo} test approved`, "emerald") : r.inRc >= 10 ? pill("Test waiting for approval", "amber") : pill(`In RC${r.rcNo}`, "slate")));
      }));
    }
    let paintPanel = function () { if (selected) renderReportPanel(panel, ctx, selected, tab, { agency: true, pkg: courseOf[selected]?.sessions }); };
    search.oninput = paintCards; sel.onchange = () => pick(sel.value);
    const banner = h("div", { class: "readonly-banner" }), paintBanner = () => banner.replaceChildren(pill("Read only", "indigo"), h("div", {}, "Viewing the report of ", h("strong", {}, `${byId[selected]?.fullName || selected} (${selected})`), " from ", h("strong", {}, agName), ". Read only, the same report the student sees."));
    el.replaceChildren(h("div", { class: "page-toolbar" }, h("div", {}, h("h2", { style: "font-size:15px;font-weight:700;margin:0" }, "Your students"), h("p", { class: "note", style: "margin:2px 0 0" }, "Pick a student card or use the list to open their report")), h("div", { class: "filter-group", style: "flex:0 1 auto" }, search, h("span", { class: "note" }, "Student:"), sel)), grid, banner, panel);
    const pp = paintPanel; paintPanel = () => { paintBanner(); pp(); };
    paintCards(); paintPanel();
  }

  // ---- Tài chính ----
  function financePage(el) {
    const recs = tuition.filter((r) => byId[r.sc]), t = totalsOf(recs, rate);
    const kpi = (label, val, sub, badge, kind, extra = "") => h("div", { class: "kpi-card" }, h("div", { class: "kpi-label" }, h("span", {}, label), pill(badge, kind)), h("div", { class: "kpi-value mono", style: extra }, val), h("div", { class: "kpi-sub" }, sub));
    const search = h("input", { type: "search", id: "agFinSearch", class: "input-control", placeholder: "Search students...", style: "width:240px" });
    const st = h("select", { id: "agFinStatus", class: "input-control" }, [["", "Any status"], ["paid", "Paid"], ["partial", "Partly paid"], ["pending", "Waiting for payment"]].map(([v, l]) => h("option", { value: v }, l)));
    const tbody = h("tbody", {}), badge = h("span", {});
    const view = () => { const q = norm(search.value); return recs.filter((r) => (!q || norm(`${byId[r.sc]?.fullName || ""} ${r.sc}`).includes(q)) && (!st.value || statusOf(r) === st.value)); };
    const paint = () => {
      const list = view(); badge.replaceChildren(pill(`${list.length} students`, "slate"));
      tbody.replaceChildren(...(list.length ? list.map((r) => { const s = statusOf(r), c = commissionOf(r, rate);
        return h("tr", { "data-tuition": r.id }, h("td", {}, h("strong", {}, byId[r.sc]?.fullName || r.sc), h("div", { class: "mono note" }, r.sc)), h("td", {}, r.packageLabel || r.courseId || ""), h("td", { class: "mono", style: "font-weight:600" }, vnd(r.totalFee)),
          h("td", {}, h("div", { class: "mono", style: "font-weight:700;color:var(--accent-primary)" }, vnd(c.estimated)), h("div", { class: "mono note", style: "color:var(--emerald)" }, "On money received: " + vnd(c.reconciled))),
          h("td", { class: "mono", style: "color:var(--emerald);font-weight:600" }, vnd(paidOf(r))), h("td", { class: "mono", style: debtOf(r) ? "color:var(--rose);font-weight:600" : "" }, vnd(debtOf(r))),
          h("td", { class: "mono note" }, h("div", {}, lastPayment(r) ? "Paid: " + dmy(lastPayment(r)) : "Not paid"), h("div", {}, r.dueDate ? "Due: " + dmy(r.dueDate) : "")), h("td", {}, pill(STATUS_TEXT[s], STATUS_PILL[s]), isOverdue(r, today) ? [" ", pill("Overdue", "amber")] : null),
          h("td", { style: "text-align:right" }, h("button", { class: "btn btn-secondary btn-xs", type: "button", "data-detail": r.id, onclick: () => detail(r) }, "Details")));
      }) : [h("tr", {}, h("td", { colspan: "9", class: "note", style: "text-align:center;padding:24px" }, recs.length ? "Nothing matches this filter." : "No fee data yet."))]));
    };
    function detail(r) {
      const c = commissionOf(r, rate), box = (label, val, style = "") => h("div", { style: "padding:12px;background:var(--bg-canvas);border:1px solid var(--border-color);border-radius:var(--radius-sm)" }, h("div", { class: "note" }, label), h("div", { class: "mono", style: "font-weight:700;font-size:15px;margin-top:2px;" + style }, val));
      dlg.replaceChildren(h("div", {}, h("h3", {}, `Fees and commission: ${byId[r.sc]?.fullName || r.sc} (${r.sc})`),
        h("div", { style: "display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:10px 0" }, box("Package fee", vnd(r.totalFee)), box("Paid", vnd(paidOf(r)), "color:var(--emerald)"), box("Still owing", vnd(debtOf(r)), debtOf(r) ? "color:var(--rose)" : "")),
        h("div", { style: "padding:14px;background:var(--accent-soft);border:1px solid var(--accent-border);border-radius:var(--radius-sm);font-size:13px;margin-bottom:12px" }, h("div", { style: "font-weight:700;color:var(--accent-primary);margin-bottom:4px" }, `Commission for ${agName} (${rate}%):`),
          h("div", {}, "• Estimate on the full fee: ", h("span", { class: "mono" }, `${vnd(r.totalFee)} × ${rate}% = `, h("strong", {}, vnd(c.estimated)))), h("div", {}, "• On money actually received: ", h("span", { class: "mono" }, `${vnd(paidOf(r))} × ${rate}% = `, h("strong", { style: "color:var(--emerald)" }, vnd(c.reconciled))))),
        h("div", { style: "font-size:12.5px;font-weight:700;margin-bottom:8px" }, "Payments:"),
        (r.installments || []).length ? (r.installments || []).map((i) => h("div", { class: "action-item", style: "margin-bottom:8px" }, h("div", {}, h("div", { style: "display:flex;gap:8px;align-items:center" }, i.receiptNo ? pill(i.receiptNo, "emerald", "mono") : null, h("strong", { class: "mono" }, dmy(i.date))), h("div", { class: "note" }, [i.method, i.note].filter(Boolean).join(" · "))), h("div", { class: "mono", style: "font-weight:700;color:var(--emerald)" }, "+" + vnd(i.amount)))) : h("div", { class: "msg err" }, "No payments recorded yet."),
        h("div", { class: "row" }, h("button", { class: "s", type: "button", onclick: () => dlg.close() }, "Close"))));
      dlg.showModal();
    }
    const csv = () => downloadText(`fees-${agencyId}-${today}.csv`, [["Code", "Student", "Package", "Total fee", `Commission ${rate}% estimate`, "Commission on money received", "Paid", "Owing", "Due date", "Status"].map(csvCell).join(",")]
      .concat(view().map((r) => { const c = commissionOf(r, rate); return [r.sc, byId[r.sc]?.fullName || "", r.packageLabel || "", r.totalFee || 0, c.estimated, c.reconciled, paidOf(r), debtOf(r), r.dueDate || "", STATUS_TEXT[statusOf(r)]].map(csvCell).join(","); })).join("\n"));
    search.oninput = paint; st.onchange = paint;
    el.replaceChildren(h("div", { class: "kpi-strip", id: "agFinKpis" }, kpi("Total fees", vnd(t.totalFee), `${recs.length} packages`, "Total", "indigo"), kpi("Paid", vnd(t.paid), `${t.ratio}% of total fees received`, "Received", "emerald", "color:var(--emerald)"),
      kpi("Still owing", vnd(t.debt), "Not paid", "Owing", "rose", t.debt ? "color:var(--rose)" : ""), kpi(`Agency commission (${rate}%)`, vnd(t.reconciled), `On money received · estimate on all fees: ${vnd(t.estimated)}`, "Commission", "amber")),
      h("div", { class: "card" }, h("div", { class: "card-header" }, h("div", {}, h("h3", { class: "card-title" }, `Fees and commission (${rate}%)`), h("p", { class: "card-subtitle" }, "What each student owes, and your commission")), h("div", { class: "page-actions" }, badge, h("button", { class: "btn btn-secondary btn-xs", id: "agFinCsv", type: "button", onclick: csv }, "Download CSV"))),
        h("div", { class: "toolbar-row", style: "padding:12px 16px" }, h("div", { class: "filter-group" }, search, st)),
        h("div", { class: "table-wrap" }, h("table", { class: "data-table" }, h("thead", {}, h("tr", {}, ["Students", "Package", "Total fee", `Commission ${rate}%`, "Paid", "Owing", "Paid on / due", "Status", ""].map((x) => h("th", {}, x)))), tbody))));
    paint();
  }

  shell = mountAppShell({
    root, brandSub: "Agency", identity: { portal: "Agency", name: agName, sub: `${agencyId} · ${students.length} HV · HH ${rate}%`, subMono: true, who: "Agency" }, onSignOut, hero, initial: "students",
    topRight: (api) => [todayChip(), h("button", { class: "btn btn-primary btn-xs", type: "button", onclick: () => api.show("finance") }, `See fees & commission ${rate}%`)],
    groups: [{ label: "", items: [
      { key: "students", label: "Student reports", title: "Student reports", crumb: "Student reports", icon: "users", badgeKind: "indigo", refresh: true, render: (el) => studentsPage(el) },
      { key: "finance", label: "Fees & commission", title: "Fees & commission", icon: "dollar", refresh: true, render: (el) => financePage(el) },
      { key: "notices", label: "News", title: "News", icon: "bell", badgeKind: "rose", render: (el) => renderNoticeFeed(el, { db, uid: user.uid, role: "agency", onUnread: (n) => shell.setBadge("notices", n) }) } ] }],
  });
  shell.setBadge("notices", unreadOf(notices));
  return shell;
}
