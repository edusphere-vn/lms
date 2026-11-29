// Trang "Lương" của admin theo file mẫu: chọn tháng, bảng tổng hợp theo giáo viên (kèm phụ cấp admin nhập), xuất CSV, chốt lương.
// Kỳ lương từ ngày 1 đến cuối tháng. Có mặt trả đủ, học viên Vắng trả mức vắng, Hủy bằng 0 (đã có buổi bù). Lớp nhóm tính theo buổi.
import { collection, getDocs, doc, setDoc, writeBatch, query, where } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";
import { computePayroll, monthRange, payrollCsv } from "./payroll-core.js";
import { h, pill, toast, downloadText, vnd } from "./dom.js";

export async function renderPayroll(main, { db, alive = () => true }) {
  const now = new Date(), prev = now.getDate() >= 25 ? now : new Date(now.getFullYear(), now.getMonth() - 1, 1);   // cuối tháng mặc định tháng này, đầu tháng mặc định tháng trước (kỳ cần chốt)
  const ym = h("input", { type: "month", id: "payMonth", class: "input-control", value: `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, "0")}`, style: "width:auto" });
  const go = h("button", { class: "btn btn-secondary", id: "payGo", type: "button" }, "Tính lại"), msg = h("div", { class: "msg", role: "status" }), out = h("div", {}), lockBadge = h("span", {}), acts = h("div", { class: "actions" }, go);
  main.replaceChildren(h("div", { class: "page-toolbar" }, h("div", { class: "filter-group" }, ym, lockBadge), acts), msg, out);
  const say = (t, cls = "") => { msg.className = "msg " + cls; msg.textContent = t; };
  go.onclick = async () => {
    out.replaceChildren(); acts.replaceChildren(go); if (!ym.value) { say("Chọn tháng.", "err"); return; }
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
        grand.textContent = `Tổng chi: ${sum.toLocaleString("vi-VN")}đ (gồm phụ cấp ${rows.reduce((a, r) => a + r.allowance, 0).toLocaleString("vi-VN")}đ)`;
        if (!rows.length) { tbody.replaceChildren(h("tr", {}, h("td", { colspan: 9, class: "table-empty" }, "Tháng này chưa có buổi dạy nào."))); note.textContent = ""; return; }
        tbody.replaceChildren(...rows.map((r) => h("tr", { "data-teacher": r.teacherId },
          h("td", {}, h("details", {}, h("summary", { class: "cell-main", style: "cursor:pointer" }, r.name), h("table", { class: "mini" }, h("tbody", {}, r.lines.map((l) => h("tr", {}, h("td", {}, l.date), h("td", {}, l.time), h("td", {}, `${l.minutes}p`), h("td", {}, l.scs.join(", ")), h("td", {}, l.status || "Chưa điểm danh"), h("td", {}, l.amount, l.locked ? " (đã chốt)" : "")))))), h("div", { class: "cell-sub" }, r.teacherId)),
          h("td", {}, `${r.present} buổi`), h("td", {}, `${r.absent} buổi`), h("td", {}, `${r.cancelled} buổi`), h("td", {}, r.unreported ? pill(`${r.unreported} buổi`, "amber") : "0"), h("td", { class: "cell-main" }, `${r.present + r.absent} buổi`), h("td", { class: "mono" }, r.total.toLocaleString("vi-VN") + "đ"),
          h("td", {}, h("input", { type: "number", min: "0", step: "any", "data-allow": r.teacherId, value: r.allowance || "", placeholder: "0", class: "input-control", style: "width:120px", onchange: async (e) => {
            const amount = Math.max(0, Number(e.target.value) || 0);
            try { await setDoc(doc(db, "allowances", `${r.teacherId}_${month}`), { teacherId: r.teacherId, ym: month, amount, updatedAt: Date.now() }); allowances[r.teacherId] = { ...(allowances[r.teacherId] || {}), teacherId: r.teacherId, amount }; rows = compute(); paint(); toast("Đã lưu phụ cấp"); }
            catch (err) { toast("Không lưu được phụ cấp: " + (err.code || err.message)); } } })),
          h("td", { class: "right mono", style: "color:var(--accent-primary);font-weight:700" }, r.grand.toLocaleString("vi-VN") + "đ"))));
        note.textContent = unrep ? `Có ${unrep} buổi chưa điểm danh (tính 0, nên kiểm trước khi chốt).` : "";
      };
      const note = h("p", { class: "note", style: "padding:0 16px" });
      const csv = h("button", { class: "btn btn-secondary", id: "payCsv", type: "button", onclick: () => downloadText(`luong-${month}.csv`, payrollCsv(rows, month)) }, "Xuất CSV");
      let armed = false;
      const lock = h("button", { class: "btn btn-primary", id: "payLock", type: "button", disabled: !open() }, open() ? "Chốt lương tháng" : "Đã chốt lương");
      lock.onclick = async () => {
        if (!armed) { armed = true; lock.textContent = `Bấm lần nữa để chốt ${open()} buổi`; setTimeout(() => { if (armed) { armed = false; lock.textContent = "Chốt lương tháng"; } }, 5000); return; }
        armed = false; lock.disabled = true; say("Đang chốt...");
        try {
          const ids = rows.flatMap((r) => r.lines.filter((l) => !l.locked).map((l) => l.id));
          for (let i = 0; i < ids.length; i += 400) { const b = writeBatch(db); for (const id of ids.slice(i, i + 400)) b.update(doc(db, "sessions", id), { locked: true }); await b.commit(); }
          say(`Đã chốt ${ids.length} buổi. Giáo viên không sửa được các buổi này nữa.`, "ok"); go.click();
        } catch (e) { say("Không chốt được: " + (e.code || e.message), "err"); lock.disabled = false; }
      };
      acts.replaceChildren(go, csv, lock);
      out.replaceChildren(
        h("div", { class: "card" }, h("div", { class: "card-header" }, h("div", { class: "card-text" }, h("h3", { class: "card-title" }, "Bảng tổng hợp thù lao giảng dạy 1-1"), h("div", { class: "card-desc" }, `Kỳ lương từ ngày 1 đến cuối tháng: ${rows.length} giáo viên, ${sessions.length} buổi. Có mặt trả đủ, học viên Vắng trả mức vắng, Hủy bằng 0. Bấm tên giáo viên để xem từng buổi.`)), grand),
          h("div", { class: "table-wrap" }, h("table", { class: "data-table" }, h("thead", {}, h("tr", {}, ["Giáo viên", "Có mặt", "Vắng (tính lương)", "Hủy", "Chưa điểm danh", "Tổng buổi", "Lương buổi", "Phụ cấp", "Tổng thực nhận"].map((t, i) => h("th", { class: i === 8 ? "right" : "" }, t)))), tbody)), note));
      paint(); say("");
    } catch (e) { say("Không tính được: " + (e.code || e.message), "err"); }
  };
  ym.onchange = () => go.click(); go.click();
}
