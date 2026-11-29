// Quản lý → Học phí (admin): mỗi gói học một bản ghi gồm tổng học phí, các đợt đã đóng (số biên lai, ngày, số tiền) và hạn đóng.
// Học viên xem học phí của mình, agency xem của học viên mình (kèm hoa hồng); giáo viên không xem được.
import { collection, getDocs, doc, setDoc, deleteDoc } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";
import { h, dmy, vnd, pill, toast, todayIso, downloadText, csvCell, norm } from "./dom.js";
import { paidOf, debtOf, statusOf, isOverdue, STATUS_TEXT, totalsOf, validateTuition, lastPayment } from "./tuition-core.js";

export const STATUS_PILL = { paid: "emerald", partial: "amber", pending: "rose" };

export async function renderTuition(main, { db, dlg, alive = () => true }) {
  const [tu, ss, es, ags] = await Promise.all([getDocs(collection(db, "tuition")), getDocs(collection(db, "students")), getDocs(collection(db, "enrollments")), getDocs(collection(db, "agencies"))]);
  if (!alive()) return;
  const students = Object.fromEntries(ss.docs.map((d) => [d.id, { sc: d.id, ...d.data() }])), agencies = Object.fromEntries(ags.docs.map((d) => [d.id, d.data().name || d.id]));
  const enrolls = es.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.startDate || "").localeCompare(a.startDate || ""));
  let rows = tu.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (students[a.sc]?.fullName || a.sc).localeCompare(students[b.sc]?.fullName || b.sc));
  const today = todayIso();
  const search = h("input", { type: "search", id: "tuSearch", class: "input-control", placeholder: "Tên hoặc mã học viên", style: "width:240px" });
  const st = h("select", { id: "tuStatus", style: "width:auto" }, [["", "Mọi trạng thái"], ["paid", STATUS_TEXT.paid], ["partial", STATUS_TEXT.partial], ["pending", STATUS_TEXT.pending], ["overdue", "Quá hạn"]].map(([v, l]) => h("option", { value: v }, l)));
  const ag = h("select", { id: "tuAgency", style: "width:auto" }, h("option", { value: "" }, "Mọi agency"), Object.entries(agencies).map(([v, l]) => h("option", { value: v }, l)));
  const kpis = h("div", { class: "kpi-grid", id: "tuKpis" }), tbody = h("tbody", {}), count = h("span", { class: "note", id: "tuCount" });
  const view = () => { const q = norm(search.value); return rows.filter((r) => (!q || norm(`${students[r.sc]?.fullName || ""} ${r.sc}`).includes(q)) && (!ag.value || r.agencyId === ag.value)
    && (!st.value || (st.value === "overdue" ? isOverdue(r, today) : statusOf(r) === st.value))); };
  const kpi = (label, val, sub, kind) => h("div", { class: "kpi-card" }, h("div", { class: "kpi-top", style: "display:flex;justify-content:space-between" }, h("span", { class: "kpi-label" }, label), pill(sub, kind)), h("div", { class: "kpi-val" }, val));
  const paint = () => {
    const list = view(), t = totalsOf(rows), od = rows.filter((r) => isOverdue(r, today)).length;
    kpis.replaceChildren(kpi("Tổng học phí các gói", vnd(t.totalFee), `${rows.length} gói`, "indigo"), kpi("Đã thu", vnd(t.paid), `${t.ratio}%`, "emerald"), kpi("Công nợ", vnd(t.debt), "Còn phải thu", "rose"), kpi("Quá hạn đóng", od, "gói", od ? "amber" : "slate"));
    count.textContent = `${list.length}/${rows.length} bản ghi`;
    tbody.replaceChildren(...(list.length ? list.map((r) => { const s = statusOf(r), over = isOverdue(r, today);
      return h("tr", { "data-tuition": r.id },
        h("td", {}, h("strong", {}, students[r.sc]?.fullName || r.sc), h("div", { class: "note mono" }, r.sc)), h("td", {}, r.packageLabel || r.courseId || ""), h("td", { class: "mono" }, vnd(r.totalFee)), h("td", { class: "mono", style: "color:var(--emerald)" }, vnd(paidOf(r))),
        h("td", { class: "mono", style: debtOf(r) ? "color:var(--rose)" : "" }, vnd(debtOf(r))), h("td", { class: "mono" }, r.dueDate ? dmy(r.dueDate) : "—"), h("td", {}, pill(STATUS_TEXT[s], STATUS_PILL[s]), over ? [" ", pill("Quá hạn", "amber")] : null),
        h("td", { class: "act" }, h("button", { class: "btn btn-secondary btn-xs", type: "button", "data-edit": r.id, onclick: () => openForm(r) }, "Sửa"), h("button", { class: "btn btn-secondary btn-xs", type: "button", onclick: () => del(r) }, "Xóa")));
    }) : [h("tr", {}, h("td", { colspan: "8", class: "note" }, rows.length ? "Không có bản ghi nào khớp bộ lọc." : "Chưa có dữ liệu học phí. Bấm “+ Thêm học phí” để nhập."))]));
  };
  for (const el of [st, ag]) el.onchange = paint; search.oninput = paint;
  const csv = () => downloadText(`hoc-phi-${today}.csv`, [["Mã HV", "Học viên", "Agency", "Gói", "Tổng học phí", "Đã đóng", "Còn nợ", "Hạn đóng", "Lần đóng gần nhất", "Trạng thái"].map(csvCell).join(",")]
    .concat(view().map((r) => [r.sc, students[r.sc]?.fullName || "", r.agencyId || "", r.packageLabel || "", r.totalFee || 0, paidOf(r), debtOf(r), r.dueDate || "", lastPayment(r), STATUS_TEXT[statusOf(r)]].map(csvCell).join(","))).join("\n"));

  async function del(r) {
    dlg.replaceChildren(h("h3", {}, "Xóa bản ghi học phí"), h("p", {}, `Xóa học phí của ${students[r.sc]?.fullName || r.sc} (${r.packageLabel || r.id}), gồm ${(r.installments || []).length} đợt đã đóng? Không thể hoàn tác.`),
      h("div", { class: "row" }, h("button", { class: "s", type: "button", onclick: () => dlg.close() }, "Hủy"), h("button", { class: "p danger", type: "button", id: "tuDelGo", onclick: async () => { await deleteDoc(doc(db, "tuition", r.id)); rows = rows.filter((x) => x.id !== r.id); dlg.close(); paint(); toast("Đã xóa"); } }, "Xóa")));
    dlg.showModal();
  }
  function openForm(rec) {
    const editing = !!rec, msg = h("div", { class: "msg err", role: "alert" }), insts = (rec?.installments || []).map((i) => ({ ...i }));
    const stu = h("select", { id: "tuStudent", disabled: editing }, h("option", { value: "" }, "— chọn học viên —"), Object.values(students).sort((a, b) => (a.fullName || a.sc).localeCompare(b.fullName || b.sc)).map((s) => h("option", { value: s.sc, selected: s.sc === rec?.sc }, `${s.fullName || s.sc} (${s.sc})`)));
    const enr = h("select", { id: "tuEnroll", disabled: editing });
    const fillEnr = () => { const list = enrolls.filter((e) => e.sc === stu.value); enr.replaceChildren(...(list.length ? list : [{ id: `${stu.value}_1` }]).map((e) => h("option", { value: e.id, selected: e.id === rec?.id }, e.courseId ? `${e.courseId} · ${dmy(e.startDate) || "?"} → ${dmy(e.endDate) || "?"}` : "Gói học (chưa có trong danh sách gói)"))); if (!editing) pkg.value = pkg.value || enrolls.find((e) => e.sc === stu.value)?.courseId || ""; };
    const pkg = h("input", { id: "tuPackage", value: rec?.packageLabel || "", placeholder: "Vd. IELTS Speaking 1-1 (gói 30 buổi)" });
    const fee = h("input", { id: "tuFee", type: "number", min: "0", step: "any", value: rec?.totalFee ?? "" }), due = h("input", { id: "tuDue", type: "date", value: rec?.dueDate || "" });
    const list = h("div", { id: "tuInst" }), sum = h("p", { class: "note", id: "tuSum" });
    const paintInst = () => {
      list.replaceChildren(...insts.map((i, k) => h("div", { class: "action-item", "data-inst": k, style: "flex-wrap:wrap" },
        h("input", { placeholder: "Số biên lai", value: i.receiptNo || "", style: "width:130px", oninput: (e) => { i.receiptNo = e.target.value; } }), h("input", { type: "date", value: i.date || "", style: "width:150px", oninput: (e) => { i.date = e.target.value; } }),
        h("input", { type: "number", min: "0", step: "any", placeholder: "Số tiền", value: i.amount ?? "", style: "width:140px", oninput: (e) => { i.amount = e.target.value === "" ? "" : Number(e.target.value); recalc(); } }),
        h("input", { placeholder: "Hình thức (chuyển khoản...)", value: i.method || "", style: "flex:1;min-width:140px", oninput: (e) => { i.method = e.target.value; } }), h("input", { placeholder: "Ghi chú", value: i.note || "", style: "flex:1;min-width:120px", oninput: (e) => { i.note = e.target.value; } }),
        h("button", { class: "btn btn-secondary btn-xs", type: "button", onclick: () => { insts.splice(k, 1); paintInst(); } }, "✕"))));
      recalc();
    };
    const recalc = () => { const probe = { totalFee: Number(fee.value) || 0, installments: insts }; sum.textContent = `Đã đóng ${vnd(paidOf(probe))} · còn nợ ${vnd(debtOf(probe))} · ${STATUS_TEXT[statusOf(probe)]}`; };
    fee.oninput = recalc; stu.onchange = fillEnr;
    const form = h("form", { method: "dialog" }, h("h3", {}, editing ? "Sửa học phí" : "Thêm học phí"),
      h("label", {}, "Học viên"), stu, h("label", {}, "Gói học"), enr, h("label", {}, "Tên gói (hiện cho học viên)"), pkg, h("label", {}, "Tổng học phí của gói (đồng)"), fee, h("label", {}, "Hạn đóng"), due,
      h("h4", {}, "Các đợt đã đóng"), list, h("button", { class: "btn btn-soft btn-xs", type: "button", id: "tuAddInst", onclick: () => { insts.push({ receiptNo: "", date: todayIso(), amount: "", method: "", note: "" }); paintInst(); } }, "+ Thêm đợt đóng"), sum, msg,
      h("div", { class: "row" }, h("button", { type: "button", class: "s", onclick: () => dlg.close() }, "Hủy"), h("button", { type: "submit", class: "p" }, "Lưu")));
    form.addEventListener("submit", async (e) => {
      e.preventDefault(); msg.textContent = "";
      if (!stu.value) { msg.textContent = "Chọn học viên."; return; }
      const data = { sc: stu.value, agencyId: students[stu.value]?.agencyId || "", packageLabel: pkg.value.trim(), courseId: enrolls.find((x) => x.id === enr.value)?.courseId || "", totalFee: Number(fee.value) || 0, dueDate: due.value || "",
        installments: insts.map((i) => ({ receiptNo: String(i.receiptNo || "").trim(), date: i.date || "", amount: Number(i.amount) || 0, method: String(i.method || "").trim(), note: String(i.note || "").trim() })), updatedAt: Date.now() };
      const errs = validateTuition(data); if (errs.length) { msg.textContent = errs[0]; return; }
      const id = editing ? rec.id : enr.value;
      if (!editing && rows.some((r) => r.id === id)) { msg.textContent = "Gói học này đã có bản ghi học phí, hãy bấm Sửa ở danh sách."; return; }
      try { await setDoc(doc(db, "tuition", id), data); const i = rows.findIndex((r) => r.id === id); if (i >= 0) rows[i] = { id, ...data }; else rows.push({ id, ...data }); dlg.close(); paint(); toast("Đã lưu học phí"); }
      catch (err) { msg.textContent = "Không lưu được: " + (err.code || err.message); }
    });
    dlg.replaceChildren(form); dlg.showModal(); fillEnr(); paintInst();
  }
  main.replaceChildren(h("div", { class: "bar" }, h("h2", {}, "Học phí"), h("div", { class: "page-actions" }, h("button", { class: "btn btn-secondary", id: "tuCsv", type: "button", onclick: csv }, "Xuất CSV"), h("button", { class: "btn btn-primary", id: "tuAdd", type: "button", onclick: () => openForm() }, "+ Thêm học phí"))),
    kpis, h("div", { class: "card" }, h("div", { class: "toolbar-row", style: "padding:14px 16px" }, h("div", { class: "filter-group" }, search, st, ag), count),
      h("div", { class: "table-wrap" }, h("table", { class: "data-table" }, h("thead", {}, h("tr", {}, ["Học viên", "Gói", "Tổng học phí", "Đã đóng", "Còn nợ", "Hạn đóng", "Trạng thái", ""].map((t) => h("th", {}, t)))), tbody))));
  paint();
}
