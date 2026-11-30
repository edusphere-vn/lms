// Trang admin.html: chỉ tài khoản có vai trò admin. Dựng khung giao diện và nối các trang quản trị.
import { auth, db, onAuthStateChanged, signOut, collection, getDocs, doc, getDoc, query, where } from "./firebase.js";
import { renderSchedule, leaveSchedule } from "./schedule.js";
import { renderPayroll } from "./payroll.js";
import { renderSessions } from "./sessions-admin.js";
import { renderDossiers } from "./dossiers-admin.js";
import { renderDashboard } from "./dashboard-admin.js";
import { renderTuition } from "./tuition-admin.js";
import { entityPage, loadCounts } from "./admin-entities.js";
import { renderSystem } from "./admin-system.js";
import { h, toast } from "./dom.js";
import { dailySync, changeCount } from "./session-sync.js";
import { mountAppShell } from "./appshell.js";

const dlg = document.getElementById("dlg");
dlg.addEventListener("close", () => { dlg.className = ""; });
let shell = null;      // khung giao diện (appshell)

// Thanh "Vòng đời lớp 1-1" dưới thanh trên (như file mẫu): bấm từng bước để mở trang tương ứng
const lifecycle = () => { const steps = [["schedule", "Xếp lịch lưới → Tạo buổi học"], ["sessions", "GV điểm danh & báo cáo buổi"], ["sessions", "Tự tính RC (10 buổi Có mặt/Vắng)"], ["dossiers", "Hết RC → GV nhập Evaluation"], ["dossiers", "Admin duyệt → HV & Agency thấy"]];
  return h("div", { class: "lifecycle-bar" }, h("span", { class: "lifecycle-label" }, "Vòng đời lớp 1-1:"), steps.map(([k, t], i) => [i ? h("span", { class: "lc-arrow" }, "→") : null, h("button", { type: "button", class: "lc-step", onclick: () => shell.show(k) }, h("span", { class: "lc-step-num" }, String(i + 1)), t)])); };
onAuthStateChanged(auth, async (u) => {
  if (!u) { location.replace("index.html"); return; }
  const profile = (await getDoc(doc(db, "users", u.uid))).data();
  if (profile?.role !== "admin") { location.replace("app.html"); return; }
  const ctx = (el, alive) => ({ db, h, alive, dlg, reload: () => shell.refresh() });
  document.body.classList.add("font-inter");
  shell = mountAppShell({
    root: document.getElementById("app"), brandSub: "LMS & Quản trị Tiếng Anh 1-1", identity: { portal: "Edusphere", who: "Admin" }, theme: "blue", footerNote: "Chu kỳ RC tự động: 10 buổi/kỳ",
    onSignOut: () => signOut(auth), initial: "dashboard", banner: lifecycle(),
    groups: [
      { label: "Vận hành lớp học", items: [
        { key: "dashboard", label: "1. Tổng quan", title: "Tổng quan vận hành", icon: "grid", refresh: true, render: (el, api, alive) => renderDashboard(el, { ...ctx(el, alive), go: (k) => api.show(k), setBadge: api.setBadge }) },
        { key: "schedule", label: "2. Lịch giáo viên", title: "Lịch giáo viên (Lưới kiểu Sheets)", icon: "table", refresh: true, onLeave: leaveSchedule, render: (el, api, alive) => renderSchedule(el, ctx(el, alive)) },
        { key: "sessions", label: "3. Buổi học", title: "Quản lý Buổi học & Điểm danh RC", icon: "check", badgeKind: "slate", refresh: true, render: (el, api, alive) => renderSessions(el, { ...ctx(el, alive), go: (k) => api.show(k) }) },
        { key: "dossiers", label: "4. Hồ sơ học viên", title: "Hồ sơ học viên & Đánh giá RC", icon: "file", refresh: true, render: (el, api, alive) => renderDossiers(el, { ...ctx(el, alive), setBadge: api.setBadge }) },
        { key: "payroll", label: "5. Lương", title: "Tính & Chốt lương giáo viên", icon: "dollar", refresh: true, render: (el, api, alive) => renderPayroll(el, ctx(el, alive)) } ] },
      { label: "6. Quản lý danh mục", sub: true, items: [...["teachers", "students", "agencies", "courses", "materials", "notices"].map((key) => entityPage(key)), { key: "tuition", label: "Học phí", title: "Quản lý Học phí", crumb: "Quản lý / Học phí", refresh: true, render: (el, api, alive) => renderTuition(el, ctx(el, alive)) }] },
      { label: "Dữ liệu & Lưu trữ", items: [
        { key: "system", label: "7. Hệ thống", title: "Hệ thống, Nhập dữ liệu & Sao lưu", icon: "db", refresh: true, render: async (el, api, alive) => { await renderSystem(el, ctx(el, alive)); } } ] },
    ],
  });
  loadCounts(shell);   // số lượng trên menu như file mẫu
  // Mỗi ngày một lần: nối thêm buổi học của ngày mới vào cửa sổ 14 ngày từ lưới lịch (chỉ ghi phần thay đổi).
  dailySync(db).then((r) => { if (r && changeCount(r)) toast(`Đồng bộ buổi học hôm nay: ${r.create.length} mới, ${r.update.length} sửa, ${r.remove.length} xóa`); }).catch((e) => console.warn("dailySync", e));
  getDocs(query(collection(db, "evaluations"), where("status", "==", "Submitted"))).then((x) => shell.setBadge("dossiers", x.size)).catch(() => {});   // số đánh giá chờ duyệt hiện trên menu
});
