// Hộp thoại "Đồng bộ buổi học từ lịch": biến lưới lịch tuần lặp lại thành các buổi có ngày cụ thể để giáo viên điểm danh và nhập báo cáo.
// Chỉ ghi phần thay đổi (xem session-sync.js). Thường không cần bấm: lưới được lưu là tự đồng bộ giáo viên đó, và mỗi ngày tự nối thêm ngày mới.
import { collection, getDocs } from "./firebase.js";
import { planSync, applySync, changeCount, syncWindow, SYNC_DAYS } from "./session-sync.js";

export function openGenerate({ db, h, dlg }) {
  const win = syncWindow();
  const from = h("input", { type: "date", id: "genFrom", value: win.from, style: "width:auto" }), to = h("input", { type: "date", id: "genTo", value: win.to, style: "width:auto" });
  const msg = h("div", { class: "msg", role: "status" }), out = h("div", {});
  const preview = h("button", { type: "button", class: "s", id: "genPreview" }, "Xem trước");
  dlg.className = "wide";
  dlg.replaceChildren(h("h3", {}, "Đồng bộ buổi học từ lịch giáo viên"),
    h("p", { class: "note" }, `Mỗi cụm ô liền nhau của một học viên trên lưới (1 ô = 25 phút) thành một buổi học. Chỉ ghi phần thay đổi: buổi mới, buổi đổi giờ, buổi không còn trên lưới. `
      + `Buổi đã qua, đã điểm danh hoặc báo cáo, học bù và demo được giữ nguyên. Hệ thống tự đồng bộ ${SYNC_DAYS} ngày tới mỗi khi lưới được lưu, nên chỉ cần bấm tay khi muốn xem lại hoặc đồng bộ xa hơn.`),
    h("label", { class: "inline" }, "Từ ngày ", from, " đến ngày ", to, preview), msg, out,
    h("div", { class: "row" }, h("button", { type: "button", class: "s", onclick: () => dlg.close() }, "Đóng")));
  dlg.showModal();
  const say = (t, cls = "") => { msg.className = "msg " + cls; msg.textContent = t; };
  preview.onclick = async () => {
    out.replaceChildren(); say("Đang tính...");
    if (!from.value || !to.value || from.value > to.value) { say("Khoảng ngày không hợp lệ.", "err"); return; }
    if ((new Date(to.value) - new Date(from.value)) / 86400000 > 62) { say("Chỉ đồng bộ tối đa khoảng 2 tháng mỗi lần.", "err"); return; }
    try {
      const [plan, tc] = await Promise.all([planSync(db, { from: from.value, to: to.value }), getDocs(collection(db, "teachers"))]);
      const names = Object.fromEntries(tc.docs.map((d) => [d.id, d.data().name || d.id])), n = changeCount(plan);
      const perTeacher = {}; for (const p of [...plan.create, ...plan.update]) perTeacher[p.data.teacherId] = (perTeacher[p.data.teacherId] || 0) + 1;
      const go = h("button", { type: "button", class: "p", id: "genGo", disabled: !n }, n ? `Ghi ${n} thay đổi` : "Không có gì thay đổi");
      out.replaceChildren(...[
        h("p", { id: "genSummary" }, `Sẽ tạo ${plan.create.length} buổi học, sửa ${plan.update.length}, xóa ${plan.remove.length}. Bỏ qua ${plan.unchanged} buổi đã có không đổi`
          + (plan.kept ? `, giữ nguyên ${plan.kept} buổi đã dùng tới.` : ".")),
        Object.keys(perTeacher).length ? h("div", { class: "wrap" }, h("table", {}, h("tbody", {}, Object.entries(perTeacher).map(([t, k]) => h("tr", {}, h("td", {}, names[t] || t), h("td", {}, `${k} buổi tạo/sửa`)))))) : null,
        plan.unresolved.length ? [h("h4", {}, "Tên trên lưới chưa khớp được học viên (các buổi này chưa được tạo)"),
          h("ul", {}, plan.unresolved.map((u) => h("li", {}, `${names[u.teacherId] || u.teacherId}: "${u.name}" (${u.reason === "ambiguous" ? "trùng tên với nhiều học viên" : "không có học viên này"})`)))] : null,
        h("div", { class: "row" }, go)].flat().filter(Boolean));
      go.onclick = async () => {
        go.disabled = true; say("Đang ghi...");
        try { await applySync(db, plan); say(`Xong. Đã tạo ${plan.create.length}, sửa ${plan.update.length}, xóa ${plan.remove.length} buổi học.`, "ok"); }
        catch (e) { say("Không ghi được: " + (e.code || e.message), "err"); go.disabled = false; }
      };
      say("");
    } catch (e) { say("Không tính được: " + (e.code || e.message), "err"); }
  };
}
