// Trang "Lương" của admin theo file mẫu: chọn tháng, bảng tổng hợp theo giáo viên (kèm phụ cấp admin nhập), xuất CSV, chốt lương.
// Kỳ lương từ ngày 1 đến cuối tháng. Có mặt trả đủ, học viên Vắng trả mức vắng, Hủy bằng 0 (đã có buổi bù). Lớp nhóm tính theo buổi.
import { collection, getDocs, doc, setDoc, writeBatch, query, where } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";
import { computePayroll, monthRange, payrollCsv } from "./payroll-core.js";
import { h, pill, toast, downloadText, vnd } from "./dom.js";

export async function renderPayroll(main, { db, alive = () => true }) {
  const now = new Date(), prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const ym = h("input", { type: "month", id: "payMonth", class: "input-control", value: `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, "0")}`, style: "width:auto" });
  const go = h("button", { class: "btn btn-primary", id: "payGo", type: "button" }, "Tính lương"), msg = h("div", { class: "msg", role: "status" }), out = h("div", {}), lockBadge = h("span", {});
  main.replaceChildren(h("div", { class: "toolbar-row" }, h("div", { class: "filter-group" }, ym, lockBadge), h("div", { class: "filter-group" }, go)),
    h("p", { class: "note", style: "margin:0 0 12px" }, "Kỳ lương từ ngày 1 đến cuối tháng. Có mặt trả đủ, học viên Vắng trả mức vắng, Hủy bằng 0 (đã có buổi bù). Lớp nhóm tính theo buổi, chỉ cần một học viên Có mặt là trả đủ. Đơn giá theo từng giáo viên, để trống thì lấy đơn giá chung."), msg, out);
  const say = (t, cls = "") => { msg.className = "msg " + cls; msg.textContent = t; };
  go.onclick = async () => {
    out.replaceChildren(); if (!ym.value) { say("Chọn tháng.", "err"); return; }
    say("Đang tính..."); const { from, to } = monthRange(ym.value), month = ym.value;
    try {
      const [ss, ts, cs, al] = await Promise.all([getDocs(query(collection(db, "sessions"), where("date", ">=", from), where("date", "<=", to))), getDocs(collection(db, "teachers")), getDocs(collection(db, "config")),
        getDocs(query(collection(db, "allowances"), where("ym", "==", month))).catch(() => ({ docs: [] }))]);
      if (!alive()) return;
      const sessions = ss.docs.map((d) => ({ id: d.id, ...d.data() })), teachers = ts.docs.map((d) => ({ id: d.id, name: d.data().name || d.id, ...d.data() }));
      const allowances = Object.fromEntries(al.docs.map((d) => [d.data().teacherId, d.data()]));
      const config = Object.fromEntries(cs.docs.map((d) => [d.id, d.data()]));
      const compute = () => computePayroll({ sessions, teachers, config, allowances });
      let rows = compute();
      const open = () => rows.reduce((a, r) => a + r.lines.filter((l) => !l.locked).length, 0);
      lockBadge.replaceChildren(pill(sessions.length && !open() ? "Đã chốt lương" : "Chưa chốt lương", sessions.length && !open() ? "emerald" : "amber"));
      const grand = h("div", { class: "tabular", id: "payTotal", style: "font-weight:700;font-size:15px;color:var(--accent-primary)" }), tbody = h("tbody", {});
      const paint = () => {
        const sum = rows.reduce((a, r) => a + r.grand, 0), unrep = rows.reduce((a, r) => a + r.unreported, 0);
        grand.textContent = `Tổng chi: ${sum.toLocaleString("vi-VN")} (gồm phụ cấp ${rows.reduce((a, r) => a + r.allowance, 0).toLocaleString("vi-VN")})`;
        tbody.replaceChildren(...rows.map((r) => h("tr", { "data-teacher": r.teacherId },
          h("td", {}, h("details", {}, h("summary", {}, r.name), h("table", { class: "mini" }, h("tbody", {}, r.lines.map((l) => h("tr", {}, h("td", {}, l.date), h("td", {}, l.time), h("td", {}, `${l.minutes}p`), h("td", {}, l.scs.join(", ")), h("td", {}, l.status || "Chưa điểm danh"), h("td", {}, l.amount, l.locked ? " (đã chốt)" : ""))))))),
          h("td", {}, r.present), h("td", {}, r.absent), h("td", {}, r.cancelled), h("td", {}, r.unreported), h("td", {}, r.total.toLocaleString("vi-VN")),
          h("td", {}, h("input", { type: "number", min: "0", step: "any", "data-allow": r.teacherId, value: r.allowance || "", placeholder: "0", style: "width:110px", onchange: async (e) => {
            const amount = Math.max(0, Number(e.target.value) || 0);
            try { await setDoc(doc(db, "allowances", `${r.teacherId}_${month}`), { teacherId: r.teacherId, ym: month, amount, updatedAt: Date.now() }); allowances[r.teacherId] = { ...(allowances[r.teacherId] || {}), teacherId: r.teacherId, amount }; rows = compute(); paint(); toast("Đã lưu phụ cấp"); }
            catch (err) { toast("Không lưu được phụ cấp: " + (err.code || err.message)); } } })),
          h("td", { style: "text-align:right" }, h("strong", {}, r.grand.toLocaleString("vi-VN"))))));
        note.textContent = unrep ? `Có ${unrep} buổi chưa điểm danh (tính 0, nên kiểm trước khi chốt).` : "";
      };
      const note = h("p", { class: "note", style: "padding:0 16px" });
      const csv = h("button", { class: "btn btn-secondary", id: "payCsv", type: "button", onclick: () => downloadText(`luong-${month}.csv`, payrollCsv(rows, month)) }, "Xuất CSV");
      const ok = h("input", { type: "checkbox", id: "payOk" }), lock = h("button", { class: "btn btn-primary", id: "payLock", type: "button", disabled: true }, `Chốt lương (${open()} buổi)`);
      ok.onchange = () => { lock.disabled = !ok.checked || !open(); };
      lock.onclick = async () => {
        lock.disabled = true; say("Đang chốt...");
        try {
          const ids = rows.flatMap((r) => r.lines.filter((l) => !l.locked).map((l) => l.id));
          for (let i = 0; i < ids.length; i += 400) { const b = writeBatch(db); for (const id of ids.slice(i, i + 400)) b.update(doc(db, "sessions", id), { locked: true }); await b.commit(); }
          say(`Đã chốt ${ids.length} buổi. Giáo viên không sửa được các buổi này nữa.`, "ok"); go.click();
        } catch (e) { say("Không chốt được: " + (e.code || e.message), "err"); lock.disabled = false; }
      };
      out.replaceChildren(
        h("div", { class: "card" }, h("div", { class: "card-header" }, h("div", {}, h("h2", { class: "card-title" }, "Bảng tổng hợp thù lao giảng dạy"), h("p", { class: "card-subtitle" }, `${rows.length} giáo viên, ${sessions.length} buổi trong kỳ`)), grand),
          h("div", { class: "table-wrap" }, h("table", { class: "data-table" }, h("thead", {}, h("tr", {}, ["Giáo viên", "Có mặt", "Vắng", "Hủy", "Chưa điểm danh", "Lương buổi", "Phụ cấp", "Tổng thực nhận"].map((t, i) => h("th", { style: i === 7 ? "text-align:right" : "" }, t)))), tbody)), note),
        h("div", { class: "toolbar-row", style: "margin-top:14px" }, csv, h("label", { class: "inline" }, ok, " Tôi đã kiểm tra, chốt lương kỳ này "), lock));
      paint(); say("");
    } catch (e) { say("Không tính được: " + (e.code || e.message), "err"); }
  };
  ym.onchange = () => go.click(); go.click();
}
