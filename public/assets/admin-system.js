// Trang Hệ thống của admin: nhập báo cáo cũ, nhập học viên, sao lưu JSON, nạp cấu hình mặc định, cập nhật tên giáo viên cho học viên.
import { db, collection, getDocs, doc, writeBatch } from "./firebase.js";
import { commitOps } from "./admin-entities.js";
import { CONFIG, COURSES, RUBRICS } from "./defaults.js";
import { openImport } from "./import-students.js";
import { renderReports } from "./reports-import.js";
import { h } from "./dom.js";

export async function renderSystem(main, c) {
  const { dlg, reload: render } = c;
  const msg = h("div", { class: "msg", role: "status" }), out = h("div", { style: "margin-top:18px" });
  const sysCard = (title, desc, ...body) => h("div", { class: "card" }, h("div", { class: "card-header" }, h("div", { class: "card-text" }, h("h3", { class: "card-title" }, title), h("div", { class: "card-desc" }, desc))), h("div", { class: "card-body" }, ...body.filter(Boolean)));
  const run = (fn) => async (e) => { const b = e.currentTarget; b.disabled = true; msg.className = "msg"; msg.textContent = "Đang xử lý..."; try { msg.className = "msg ok"; msg.textContent = await fn(); } catch (err) { msg.className = "msg err"; msg.textContent = "Lỗi: " + (err.code || err.message); } b.disabled = false; };
  const repBody = h("div", {});
  const grid = h("div", { class: "system-cards" },
    sysCard("Nhập báo cáo cũ từ Google Drive", "Đồng bộ file nhận xét buổi học lưu trữ trước đó", repBody),
    sysCard("Nhập học viên từ Excel / CSV", "Tạo hàng loạt hồ sơ học viên và tự động gán giáo viên",
      h("div", { class: "dropzone" }, h("div", { style: "font-weight:700;margin-bottom:4px" }, "Chọn tệp .xlsx hoặc .csv"), h("div", { class: "note", style: "margin-bottom:10px" }, "Theo file SL-Going: mã SC, họ tên, giáo viên, agency, gói học"),
        h("button", { class: "btn btn-secondary", id: "sysImportBtn", type: "button", onclick: () => openImport({ db, h, dlg, reload: render }) }, "Mở trình nhập học viên"))),
    sysCard("Sao lưu toàn bộ dữ liệu (JSON)", "Xuất bản sao lưu đầy đủ lịch, buổi học, RC, lương và danh mục",
      h("div", { class: "info-box" }, "Bao gồm: ", h("b", {}, "Giáo viên, Học viên, Agency, Gói học, Học phí, Lưới lịch, Tất cả buổi học, Evaluation, Phụ cấp và Cấu hình"), ". Không gồm mật khẩu."),
      h("button", { class: "btn btn-primary", id: "backupBtn", type: "button", style: "width:100%", onclick: run(async () => {
        const out = {}; for (const c of ["teachers", "students", "agencies", "courses", "enrollments", "billing", "tuition", "allowances", "schedule", "sessions", "evaluations", "config"]) out[c] = Object.fromEntries((await getDocs(collection(db, c))).docs.map((d) => [d.id, d.data()]));
        const a = h("a", { href: URL.createObjectURL(new Blob([JSON.stringify(out)], { type: "application/json" })), download: `lms-backup-${new Date().toISOString().slice(0, 10)}.json` }); document.body.append(a); a.click(); a.remove();
        return "Đã tải bản sao lưu."; }) }, "Tải xuống bản sao lưu JSON"),
      h("p", { class: "note" }, "Sao lưu tự động mỗi đêm ra Google Sheet: xem docs/HUONG_DAN_SAO_LUU.md.")),
    sysCard("Cấu hình mặc định", "10 buổi/RC, đơn giá lương tạm thời, khóa học, bảng quy đổi CEFR/IELTS",
      h("p", { class: "note" }, "Chỉ ghi những mục chưa có, không đè dữ liệu đã sửa."),
      h("button", { class: "btn btn-secondary", id: "seed", type: "button", onclick: run(async () => `Đã thêm ${await seedDefaults()} mục mới.`) }, "Nạp dữ liệu mặc định")),
    sysCard("Tên giáo viên cho học viên", "Học viên và agency thấy tên giáo viên phụ trách",
      h("p", { class: "note" }, "Bấm một lần để cập nhật cho toàn bộ học viên hiện có. Về sau hệ thống tự cập nhật khi bạn sửa học viên hoặc đổi tên giáo viên."),
      h("button", { class: "btn btn-secondary", id: "backfillNames", type: "button", onclick: run(async () => {
        const [ts, ss] = await Promise.all([getDocs(collection(db, "teachers")), getDocs(collection(db, "students"))]), names = Object.fromEntries(ts.docs.map((d) => [d.id, d.data().name || d.id]));
        await commitOps(ss.docs.map((d) => (b) => b.update(d.ref, { teacherNames: Object.fromEntries((d.data().teacherIds || []).map((t) => [t, names[t] || t])) })));
        return `Đã cập nhật tên giáo viên cho ${ss.size} học viên.`; }) }, "Cập nhật tên giáo viên cho học viên")));
  main.append(msg, grid, out);
  await renderReports(repBody, { ...c, outHost: out });
}
async function seedDefaults() {
  const plan = [["config", CONFIG], ["courses", COURSES], ["rubrics", RUBRICS]];
  let added = 0; const batch = writeBatch(db);
  for (const [coll, items] of plan) {
    const existing = new Set((await getDocs(collection(db, coll))).docs.map((d) => d.id));
    for (const [id, data] of Object.entries(items)) if (!existing.has(id)) { batch.set(doc(db, coll, id), data); added++; }
  }
  if (added) await batch.commit();
  return added;
}
