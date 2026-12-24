// Cổng agency: Student reports (danh sách bên trái, báo cáo chỉ đọc bên phải), Fees & commission, News.
import { collection, getDoc, doc, query, where } from "./firebase.js";
import { docs, soft, latestEnrollment, requireClaim } from "./data.js";
import { mountAppShell, todayChip } from "./appshell.js";
import { renderNoticeFeed, loadNotices, unreadOf } from "./notices-feed.js";
import { renderReportPanel } from "./report-view.js";
import { packageUse, LOW_LEFT } from "./package-core.js";
import { buildReport } from "./report-core.js";
import { paidOf, debtOf, statusOf, isOverdue, rateOf, commissionOf, totalsOf, STATUS_TEXT, STATUS_PILL, lastPayment } from "./tuition-core.js";
import { h, dmy, vnd, pill, kpi, todayIso, downloadText, csvCell, norm, plural, cycleStrip, absentNote } from "./dom.js";

export async function startAgency({ db, user, profile, root }) {
  const { agencyId } = await requireClaim(user, "agency", "agencyId");
  root.replaceChildren(h("p", { class: "note pad-page" }, "Loading..."));
  const [students, sessions, evaluations, enrollments, tuition, agDoc, notices] = await Promise.all([
    docs(query(collection(db, "students"), where("agencyId", "==", agencyId))), docs(query(collection(db, "sessions"), where("agencyIds", "array-contains", agencyId))),
    docs(query(collection(db, "evaluations"), where("agencyId", "==", agencyId), where("status", "==", "Approved"))), docs(query(collection(db, "enrollments"), where("agencyId", "==", agencyId))),
    soft(docs(query(collection(db, "tuition"), where("agencyId", "==", agencyId))), []), soft(getDoc(doc(db, "agencies", agencyId)), null), soft(loadNotices(db, user.uid, "agency"), { list: [], read: {} })]);
  const ag = agDoc?.data?.() || {}, agName = ag.name || profile.displayName || agencyId, rate = rateOf(ag), today = todayIso();
  students.sort((a, b) => (a.fullName || a.id).localeCompare(b.fullName || b.id));
  const byId = Object.fromEntries(students.map((s) => [s.id, s])), courseOf = latestEnrollment(enrollments), useOf = (sc) => packageUse(enrollments.filter((e) => e.sc === sc), sessions, sc);
  const teachers = Object.assign({}, ...students.map((s) => s.teacherNames || {}));
  const ctx = { db, user, role: "agency", students: byId, sessions, courseOf, evaluations, teachers };
  const dlg = document.getElementById("dlg");
  let selected = students[0]?.id || "", shell = null;

  // ---- Học viên: danh sách (lọc theo tên) và báo cáo của người đang chọn ----
  function studentsPage(el) {
    if (!students.length) { el.replaceChildren(h("div", { class: "card" }, h("h3", {}, "No students yet"), h("p", { class: "note" }, "Your students will appear here."))); return; }
    const panel = h("div", { class: "agency-report", id: "agencyProfile" }), list = h("div", { class: "agency-list", id: "agencyStudentCards" });
    const search = h("input", { type: "search", id: "agSearch", class: "input-control", placeholder: "Search by name or code", oninput: paintList });
    const testState = (s, r) => { const done = evaluations.filter((e) => e.sc === s.id).sort((x, y) => y.rcNo - x.rcNo)[0]; return r.inRc >= 10 && done?.rcNo !== r.rcNo ? h("span", { class: "warn" }, "Test not out yet") : done ? h("span", { class: "good" }, `RC${done.rcNo} test published`) : null; };
    const row = (s) => { const r = buildReport({ sc: s.id, sessions, evaluations }), use = useOf(s.id);
      return h("button", { type: "button", class: "agency-stu-card" + (s.id === selected ? " selected" : ""), "data-sc": s.id, "aria-pressed": String(s.id === selected), onclick: () => { selected = s.id; paintList(); paintPanel(); if (matchMedia("(max-width: 1023px)").matches) panel.scrollIntoView({ block: "start" }); } },
        h("span", { class: "spread" }, h("b", { class: "ellipsis" }, s.fullName || s.id), h("span", { class: "note mono" }, `RC${r.rcNo}, ${r.inRc}/10`, absentNote(r.marks))), cycleStrip(r.inRc, r.marks, { no: r.rcNo }),
        h("span", { class: "note ellipsis" }, [s.id, courseOf[s.id]?.courseId].filter(Boolean).join(", ")), h("span", { class: "note spread" }, h("span", { class: use && use.left <= LOW_LEFT ? "warn" : null }, use ? `${use.left} of ${use.total} left` : plural(r.counted, "class", "classes")), testState(s, r))); };
    function paintList() { const q = norm(search.value), shown = students.filter((s) => !q || norm(`${s.fullName || ""} ${s.id}`).includes(q)); list.replaceChildren(...(shown.length ? shown.map(row) : [h("p", { class: "note" }, "No student matches this search.")])); }
    function paintPanel() {
      const body = h("div", {}), s = byId[selected];
      panel.replaceChildren(h("div", { class: "block-head" }, h("h2", {}, s.fullName || s.id), h("span", { class: "note" }, [Object.values(s.teacherNames || {}).length && `Teacher: ${Object.values(s.teacherNames).join(", ")}`, "The same report the student sees"].filter(Boolean).join(". "))), body);
      renderReportPanel(body, ctx, selected, { use: useOf(selected) });
    }
    el.replaceChildren(h("div", { class: "agency-split" }, h("div", { class: "agency-side" }, students.length > 5 ? search : null, list), panel));
    paintList(); paintPanel();
  }

  // ---- Tài chính ----
  function financePage(el) {
    const recs = tuition.filter((r) => byId[r.sc]), t = totalsOf(recs, rate);
    const search = h("input", { type: "search", id: "agFinSearch", class: "input-control", placeholder: "Search students" });
    const st = h("select", { id: "agFinStatus", "aria-label": "Payment status", class: "input-control" }, [["", "Any status"], ["paid", "Paid"], ["partial", "Partly paid"], ["pending", "Waiting for payment"]].map(([v, l]) => h("option", { value: v }, l)));
    const tbody = h("tbody", {}), badge = h("span", {});
    const view = () => { const q = norm(search.value); return recs.filter((r) => (!q || norm(`${byId[r.sc]?.fullName || ""} ${r.sc}`).includes(q)) && (!st.value || statusOf(r) === st.value)); };
    const paint = () => {
      const list = view(); badge.replaceChildren(pill(plural(list.length, "package"), "slate"));
      tbody.replaceChildren(...(list.length ? list.map((r) => { const s = statusOf(r), c = commissionOf(r, rate);
        return h("tr", { "data-tuition": r.id }, h("td", {}, h("div", { class: "cell-main" }, byId[r.sc]?.fullName || r.sc), h("div", { class: "cell-sub" }, r.packageLabel || r.courseId || r.sc)), h("td", { class: "mono right" }, vnd(r.totalFee)),
          h("td", { class: "mono right good" }, vnd(paidOf(r))), h("td", { class: "mono right" + (debtOf(r) ? " bad" : "") }, vnd(debtOf(r))),
          h("td", { class: "right" }, h("div", { class: "mono cell-main" }, vnd(c.reconciled)), h("div", { class: "cell-sub mono" }, `of ${vnd(c.estimated)}`)),
          h("td", {}, pill(STATUS_TEXT[s], STATUS_PILL[s]), isOverdue(r, today) ? [" ", pill("Overdue", "amber")] : null, h("div", { class: "cell-sub" }, [lastPayment(r) && `Paid ${dmy(lastPayment(r))}`, r.dueDate && `Due ${dmy(r.dueDate)}`].filter(Boolean).join(", "))),
          h("td", { class: "actions-cell" }, h("button", { class: "btn btn-secondary btn-xs", type: "button", "data-detail": r.id, onclick: () => detail(r) }, "Details")));
      }) : [h("tr", {}, h("td", { colspan: 7, class: "table-empty" }, recs.length ? "Nothing matches this filter." : "No fee data yet."))]));
    };
    function detail(r) {
      const c = commissionOf(r, rate), line = (label, value, cls = "") => h("div", { class: "spread" }, h("span", {}, label), h("b", { class: `mono ${cls}`.trim() }, value));
      dlg.replaceChildren(h("h3", {}, byId[r.sc]?.fullName || r.sc), h("p", { class: "note" }, r.packageLabel || r.courseId || r.sc),
        h("div", { class: "sum-lines" }, line("Package fee", vnd(r.totalFee)), line("Paid", vnd(paidOf(r)), "good"), line("Still owing", vnd(debtOf(r)), debtOf(r) ? "bad" : "")),
        h("h4", {}, "Your commission"), h("div", { class: "sum-lines" }, line(`Received ${vnd(paidOf(r))} × ${rate}%`, vnd(c.reconciled)), line(`When fully paid ${vnd(r.totalFee)} × ${rate}%`, vnd(c.estimated))),
        h("h4", {}, "Payments"), (r.installments || []).length ? h("div", { class: "action-list" }, r.installments.map((i) => h("div", { class: "receipt-item" }, h("div", {}, h("b", { class: "mono" }, dmy(i.date)), h("div", { class: "note" }, [i.receiptNo && `Receipt ${i.receiptNo}`, i.method, i.note].filter(Boolean).join(", "))), h("b", { class: "mono good" }, "+" + vnd(i.amount))))) : h("p", { class: "note" }, "No payments recorded yet."),
        h("div", { class: "row" }, h("button", { class: "s", type: "button", onclick: () => dlg.close() }, "Close")));
      dlg.showModal();
    }
    const csv = () => downloadText(`fees-${agencyId}-${today}.csv`, [["Code", "Student", "Package", "Total fee", `Commission ${rate}% estimate`, "Commission on money received", "Paid", "Owing", "Due date", "Status"].map(csvCell).join(",")]
      .concat(view().map((r) => { const c = commissionOf(r, rate); return [r.sc, byId[r.sc]?.fullName || "", r.packageLabel || "", r.totalFee || 0, c.estimated, c.reconciled, paidOf(r), debtOf(r), r.dueDate || "", STATUS_TEXT[statusOf(r)]].map(csvCell).join(","); })).join("\n"));
    search.oninput = paint; st.onchange = paint;
    el.replaceChildren(h("div", { class: "kpi-strip", id: "agFinKpis" }, kpi("Total fees", vnd(t.totalFee), plural(recs.length, "package")), kpi("Paid", vnd(t.paid), `${t.ratio}% of total fees`), kpi("Still owing", vnd(t.debt), t.debt ? "Not paid yet" : "Nothing owing", { tone: t.debt ? "warn" : "" }),
        kpi(`Agency commission (${rate}%)`, vnd(t.reconciled), `On money received. ${vnd(t.estimated)} when all fees are paid`)),
      h("div", { class: "page-toolbar" }, h("div", { class: "filter-group" }, search, st, badge), h("div", { class: "actions" }, h("button", { class: "btn btn-secondary", id: "agFinCsv", type: "button", onclick: csv }, "Download CSV"))),
      h("div", { class: "card" }, h("div", { class: "table-wrap" }, h("table", { class: "data-table" }, h("thead", {}, h("tr", {}, ["Student", "Total fee", "Paid", "Owing", "Commission so far", "Status", "Actions"].map((x, i) => h("th", { class: i > 0 && i < 5 ? "right" : "" }, x)))), tbody))));
    paint();
  }

  shell = mountAppShell({
    root, brandSub: "Agency", identity: { name: agName, sub: `${plural(students.length, "student")}, ${rate}% commission` }, initial: "students",
    topRight: (api) => [todayChip(), h("button", { class: "btn btn-primary btn-xs", type: "button", "data-goto": "finance", onclick: () => api.show("finance") }, "Fees & commission")],
    groups: [{ label: "", items: [
      { key: "students", label: "Student reports", icon: "users", tab: "Reports", refresh: true, render: studentsPage },
      { key: "finance", label: "Fees & commission", icon: "dollar", tab: "Fees", refresh: true, render: financePage },
      { key: "notices", label: "News", icon: "bell", tab: "News", badgeKind: "rose", render: (el) => renderNoticeFeed(el, { db, uid: user.uid, role: "agency", onUnread: (n) => shell.setBadge("notices", n) }) } ] }],
  });
  shell.setBadge("notices", unreadOf(notices));
}
