// Trang admin.html: chỉ tài khoản có vai trò admin. Dựng khung giao diện và nối các trang quản trị.
import { auth, db, onAuthStateChanged, collection, doc, getDoc, query, where } from "./firebase.js";
import { renderSchedule, leaveSchedule } from "./schedule.js";
import { renderPayroll } from "./payroll.js";
import { renderQuality } from "./quality.js";
import { loadPayQuestions } from "./pay-questions.js";
import { renderSessions } from "./sessions-admin.js";
import { renderDossiers, requestOpen } from "./dossiers-admin.js";
import { renderDashboard } from "./dashboard-admin.js";
import { renderTuition } from "./tuition-admin.js";
import { entityPage, loadCounts, studentRows } from "./admin-entities.js";
import { renderSystem } from "./admin-system.js";
import { renderSets } from "./homework.js";
import { docs } from "./data.js";
import { h, toast } from "./dom.js";
import { dailySync, changeCount } from "./session-sync.js";
import { mountAppShell, showStartError } from "./appshell.js";
import { icon } from "./icons.js";

const root = document.getElementById("app"), dlg = document.getElementById("dlg");
dlg.addEventListener("close", () => { dlg.className = ""; });
let shell = null;      // khung giao diện (appshell)

// Tìm học viên từ mọi trang: gõ tên hoặc mã, chọn là mở hồ sơ.
function studentFinder() {
  const list = h("datalist", { id: "findList" }), label = (s) => `${s.fullName || s.sc} (${s.sc})`;
  const open = (sc) => { input.value = ""; input.blur(); setOpen(false); requestOpen(sc); shell.show("dossiers"); };
  const input = h("input", { type: "search", id: "findStudent", class: "input-control", list: "findList", placeholder: "Find a student", "aria-label": "Find a student by name or code",
    onfocus: () => list.replaceChildren(...studentRows().map((s) => h("option", { value: label(s) }))),
    oninput: () => { const s = studentRows().find((x) => label(x) === input.value); if (s) open(s.sc); },
    onkeydown: (e) => { if (e.key !== "Enter") return; const s = studentRows(input.value)[0]; if (s) open(s.sc); else if (input.value.trim()) toast("No student matches this name or code"); } });
  // on a phone the box hides behind a search button, so the page keeps its height
  const box = h("div", { class: "finder" }, input, list);
  const toggle = h("button", { type: "button", class: "finder-toggle", "aria-label": "Find a student", "aria-expanded": "false", onclick: () => setOpen(!box.classList.contains("open")) }, icon("search"));
  const setOpen = (on) => { box.classList.toggle("open", on); toggle.setAttribute("aria-expanded", String(on)); toggle.replaceChildren(icon(on ? "close" : "search")); if (on) input.focus(); };
  input.addEventListener("keydown", (e) => { if (e.key === "Escape") setOpen(false); });
  return [box, toggle];
}
// Bộ câu hỏi Homework của trung tâm: soạn một lần, mọi giáo viên giao được cho lớp mình.
async function homeworkPage(el) {
  const [sets, courses, teachers] = await Promise.all(["hw_sets", "courses", "teachers"].map((c) => docs(collection(db, c))));
  renderSets(el, { db, sets, courses: courses.map((c) => ({ id: c.id, name: c.name || c.id })), teachers: Object.fromEntries(teachers.map((t) => [t.id, t.name || t.id])), hint: "Question sets from the centre appear in every teacher's list. You can also edit the ones teachers wrote." });
}

onAuthStateChanged(auth, async (u) => {
  if (!u) { location.replace("index.html"); return; }
  try {
    const profile = (await getDoc(doc(db, "users", u.uid))).data();
    if (profile?.role !== "admin") { location.replace("app.html"); return; }
    start();
  } catch (e) { console.error(e); showStartError(root, e); }
});

function start() {
  // mỗi trang nhận cùng một ngữ cảnh: dữ liệu, hộp thoại chung, vẽ lại, chuyển trang, số trên menu
  const page = (render) => (el, api, alive) => render(el, { db, h, alive, dlg, reload: () => shell.refresh(), go: api.show, setBadge: api.setBadge });
  shell = mountAppShell({
    root, brandSub: "Admin", initial: "dashboard", topRight: studentFinder,
    groups: [
      { label: "Classes", items: [
        { key: "dashboard", label: "Overview", icon: "grid", tab: "Overview", refresh: true, render: page(renderDashboard) },
        { key: "schedule", label: "Teacher schedules", icon: "table", refresh: true, onLeave: leaveSchedule, render: page(renderSchedule) },
        { key: "sessions", label: "Classes", title: "Classes & reports", icon: "check", tab: "Classes", refresh: true, render: page(renderSessions) },
        { key: "dossiers", label: "Student reports", title: "Student reports & tests", icon: "file", tab: "Reports", refresh: true, render: page(renderDossiers) },
        { key: "payroll", label: "Payroll", title: "Teacher payroll", icon: "dollar", refresh: true, render: page(renderPayroll) },
        { key: "quality", label: "Teacher quality", icon: "chart", refresh: true, render: page(renderQuality) } ] },
      { label: "Lists", sub: true, items: [...["students", "teachers", "agencies", "courses"].map(entityPage), { key: "tuition", label: "Fees", icon: "card", tab: "Fees", refresh: true, render: page(renderTuition) }] },
      { label: "Content", sub: true, items: [entityPage("materials"), { key: "homework", label: "Homework", icon: "pen", title: "Homework question sets", refresh: true, render: homeworkPage }, entityPage("notices")] },
      { label: "Data", items: [{ key: "system", label: "Settings", title: "Settings, import & backup", icon: "db", refresh: true, render: page(renderSystem) }] },
    ],
  });
  loadCounts(shell);   // số lượng trên menu
  // Mỗi ngày một lần: nối thêm buổi học của ngày mới vào cửa sổ 14 ngày từ lưới lịch (chỉ ghi phần thay đổi).
  dailySync(db).then((r) => { if (r && changeCount(r)) toast(`Classes synced today: ${r.create.length} new, ${r.update.length} changed, ${r.remove.length} removed`); }).catch((e) => console.warn("dailySync", e));
  loadPayQuestions(db, { status: "open" }).then((x) => shell.setBadge("payroll", x.length));
  docs(query(collection(db, "evaluations"), where("status", "==", "Submitted"))).then((x) => shell.setBadge("dossiers", x.length)).catch(() => {});   // số đánh giá chờ duyệt hiện trên menu
}
