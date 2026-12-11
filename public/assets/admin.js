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
const lifecycle = () => { const steps = [["schedule", "Schedule → classes"], ["sessions", "Teacher reports each class"], ["sessions", "Cycle counts itself (10 classes)"], ["dossiers", "End of cycle → test"], ["dossiers", "Admin approves → student sees it"]];
  return h("div", { class: "lifecycle-bar" }, h("span", { class: "lifecycle-label" }, "Class flow:"), steps.map(([k, t], i) => [i ? h("span", { class: "lc-arrow" }, "→") : null, h("button", { type: "button", class: "lc-step", onclick: () => shell.show(k) }, h("span", { class: "lc-step-num" }, String(i + 1)), t)])); };
onAuthStateChanged(auth, async (u) => {
  if (!u) { location.replace("index.html"); return; }
  const profile = (await getDoc(doc(db, "users", u.uid))).data();
  if (profile?.role !== "admin") { location.replace("app.html"); return; }
  const ctx = (el, alive) => ({ db, h, alive, dlg, reload: () => shell.refresh() });
  document.body.classList.add("font-inter");
  shell = mountAppShell({
    root: document.getElementById("app"), brandSub: "1-on-1 English LMS", identity: { portal: "Edusphere", who: "Admin" }, theme: "blue", footerNote: "Cycle = 10 classes",
    onSignOut: () => signOut(auth), initial: "dashboard", banner: lifecycle(),
    groups: [
      { label: "Classes", items: [
        { key: "dashboard", label: "Overview", title: "Overview", icon: "grid", refresh: true, render: (el, api, alive) => renderDashboard(el, { ...ctx(el, alive), go: (k) => api.show(k), setBadge: api.setBadge }) },
        { key: "schedule", label: "Teacher schedules", title: "Teacher schedules", icon: "table", refresh: true, onLeave: leaveSchedule, render: (el, api, alive) => renderSchedule(el, ctx(el, alive)) },
        { key: "sessions", label: "Classes", title: "Classes & reports", icon: "check", badgeKind: "slate", refresh: true, render: (el, api, alive) => renderSessions(el, { ...ctx(el, alive), go: (k) => api.show(k) }) },
        { key: "dossiers", label: "Student reports", title: "Student reports & tests", icon: "file", refresh: true, render: (el, api, alive) => renderDossiers(el, { ...ctx(el, alive), setBadge: api.setBadge }) },
        { key: "payroll", label: "Payroll", title: "Teacher payroll", icon: "dollar", refresh: true, render: (el, api, alive) => renderPayroll(el, ctx(el, alive)) } ] },
      { label: "Lists", sub: true, items: [...["teachers", "students", "agencies", "courses", "materials", "notices"].map((key) => entityPage(key)), { key: "tuition", label: "Fees", title: "Fees", crumb: "Lists / Fees", refresh: true, render: (el, api, alive) => renderTuition(el, ctx(el, alive)) }] },
      { label: "Data", items: [
        { key: "system", label: "Settings", title: "Settings, import & backup", icon: "db", refresh: true, render: async (el, api, alive) => { await renderSystem(el, ctx(el, alive)); } } ] },
    ],
  });
  loadCounts(shell);   // số lượng trên menu như file mẫu
  // Mỗi ngày một lần: nối thêm buổi học của ngày mới vào cửa sổ 14 ngày từ lưới lịch (chỉ ghi phần thay đổi).
  dailySync(db).then((r) => { if (r && changeCount(r)) toast(`Classes synced today: ${r.create.length} new, ${r.update.length} changed, ${r.remove.length} removed`); }).catch((e) => console.warn("dailySync", e));
  getDocs(query(collection(db, "evaluations"), where("status", "==", "Submitted"))).then((x) => shell.setBadge("dossiers", x.size)).catch(() => {});   // số đánh giá chờ duyệt hiện trên menu
});
