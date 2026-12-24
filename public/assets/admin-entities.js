// Trang danh mục của admin (giáo viên, học viên, agency, khóa học, tài liệu, thông báo): bảng tìm kiếm và lọc,
// form thêm/sửa, xóa (kèm chuyển dữ liệu liên quan), tạo tài khoản và đặt lại mật khẩu (qua Worker).
// Bấm tên học viên mở Hồ sơ lớp; bấm tên giáo viên / agency mở ngăn kéo danh sách học viên của họ.
import { auth, db, collection, getDocs, doc, getDoc, setDoc, query, where, arrayRemove, arrayUnion } from "./firebase.js";
import { rowsOf, soft, callApi, writeInBatches } from "./data.js";
import { openImport } from "./import-students.js";
import { requestOpen } from "./dossiers-admin.js";
import { slotsForName, DAYS, normName } from "./grid-core.js";
import { MINUTE_OPTIONS, STAGES, stageOf, isDemo, DEMO_STATUS, demoStatusOf } from "./demo-core.js";
import { PACKAGE_STATUSES, pkgStatus, pkgPill, isOngoing, isOverdueOngoing, currentPackage } from "./package-core.js";
import { openDemoDialog, openEnrollDialog, openExtendDialog, openRescheduleDialog, openCancelDemoDialog } from "./admin-demo.js";
import { h, dmy, pill, safeUrl, toast, todayIso, addDays, plural, copyText } from "./dom.js";
import { MATERIAL_TYPES, typeLabel } from "./materials-view.js";
import { openClassMaterials } from "./class-materials.js";
import { icon } from "./icons.js";

const dlg = document.getElementById("dlg");
const genPassword = () => { const a = new Uint32Array(10); crypto.getRandomValues(a); return Array.from(a, (n) => "abcdefghjkmnpqrstuvwxyz23456789"[n % 31]).join(""); };

const STATUS = [["Active", "Active"], ["Hold", "On hold"], ["Inactive", "Inactive"]];
const ENTITIES = {
  teachers: { title: "Teachers", one: "teacher", coll: "teachers", id: "teacherId", role: "teacher", account: true, fields: [
    { k: "teacherId", label: "Teacher ID", req: true }, { k: "name", label: "Name", req: true },
    { k: "shift", label: "Shift", type: "select", options: [["", "—"], ["morning", "Morning"], ["afternoon", "Afternoon & evening"], ["evening", "Evening only"], ["mixed", "Flexible"]] },
    { k: "rate25", label: "Pay, 25-min class", type: "number" }, { k: "rate50", label: "Pay, 50-min class", type: "number" },
    { k: "rate100", label: "Pay, 100-min class", type: "number" },
    { k: "rateAbsent25", label: "Absent, 25 min", type: "number" }, { k: "rateAbsent50", label: "Absent, 50 min", type: "number" }, { k: "rateAbsent100", label: "Absent, 100 min", type: "number" },
    { k: "status", label: "Status", type: "select", options: STATUS } ] },
  students: { title: "Students", one: "student", coll: "students", id: "sc", role: "student", account: true, fields: [
    { k: "sc", label: "SC code", req: true }, { k: "fullName", label: "Full name", req: true },
    { k: "agencyId", label: "Agency", type: "select", options: () => [["", "—"], ...(cache.agencies || []).map((a) => [a.agencyId, a.name || a.agencyId])] },
    { k: "meetLink", label: "Meet link" },
    { k: "stage", label: "Stage", type: "select", options: STAGES, def: "demo" },   // Demo: học thử, chưa vào danh sách Enrolled; "Chốt đăng ký" chuyển thành Enrolled
    { k: "minutes", label: "Class length", type: "select", num: true, noFilter: true, options: [["", "—"], ...MINUTE_OPTIONS.map((m) => [String(m), `${m} min`])] },
    { k: "teacherIds", label: "Teachers", type: "teachers" },
    { k: "targetScore", label: "Target (e.g. IELTS 7.0)", hide: true }, { k: "objectives", label: "Goals in detail", type: "textarea", hide: true },
    { k: "status", label: "Status", type: "select", options: STATUS } ] },
  agencies: { title: "Agencies", one: "agency", coll: "agencies", id: "agencyId", role: "agency", account: true, fields: [
    { k: "agencyId", label: "Agency ID", req: true }, { k: "name", label: "Name", req: true }, { k: "contact", label: "Contact" }, { k: "commissionRate", label: "Agency commission (%), empty = 15", type: "number" } ] },
  materials: { title: "Materials", one: "material", coll: "materials", id: "materialId", autoId: "M", fields: [
    { k: "title", label: "Title", req: true }, { k: "url", label: "Link (https://...)", req: true },
    { k: "courseId", label: "Course", type: "select", options: () => [["", "All courses"], ...(cache.courses || []).map((c) => [c.courseId, c.name || c.courseId])] },
    { k: "type", label: "Type", type: "select", options: [["", "—"], ...MATERIAL_TYPES] }, { k: "level", label: "Level / topic" }, { k: "forStudents", label: "Students can see it", type: "bool" }, { k: "note", label: "Note" } ] },
  notices: { title: "News", one: "notice", coll: "notices", id: "noticeId", autoId: "N", fields: [
    { k: "title", label: "Title", req: true }, { k: "content", label: "Message", type: "textarea", req: true },
    { k: "target", label: "Send to", type: "select", options: [["all", "Everyone"], ["teacher", "Teachers"], ["student", "Students"], ["agency", "Agencies"]] }, { k: "active", label: "Showing", type: "bool", def: true } ] },
  courses: { title: "Courses", one: "course", coll: "courses", id: "courseId", fields: [
    { k: "courseId", label: "Course ID", req: true }, { k: "name", label: "Name", req: true },
    { k: "scale", label: "Score scale", type: "select", options: [["CEFR100", "CEFR (out of 100)"], ["IELTS_BAND", "IELTS band"]] },
    { k: "status", label: "Status", type: "select", options: STATUS } ] },
};
const cache = {};     // cache[collection] = [docs]
// Số trên menu: học viên Demo chưa vào danh sách Enrolled nên không tính.
const badgeCount = (coll) => (cache[coll] || []).filter((r) => coll !== "students" || !isDemo(r)).length;
const teacherName = (id) => (cache.teachers || []).find((t) => t.teacherId === id)?.name || id;
let packages = {};     // gói học hiện tại của từng học viên: { [sc]: enrollment }
let accounts = [];     // users/*
let shell = null;      // khung giao diện (appshell), nhận từ trang khi vẽ
const render = () => shell.refresh();   // vẽ lại trang đang mở (dùng sau khi lưu/xóa)

async function load(coll) {
  const snap = await getDocs(collection(db, coll));
  cache[coll] = snap.docs.map((d) => ({ ...d.data(), [ENTITIES[coll]?.id || "id"]: d.id }));
  cache[coll].sort((a, b) => String(a[ENTITIES[coll]?.id] ?? "").localeCompare(String(b[ENTITIES[coll]?.id] ?? "")));
  if (coll === "students") for (const s of cache.students) s.stage = stageOf(s);   // học viên cũ chưa có giai đoạn = đã chính thức
}
async function loadPackages() {
  const bySc = {}; for (const e of await soft(getDocs(collection(db, "enrollments")).then((x) => rowsOf(x)), [])) (bySc[e.sc] = bySc[e.sc] || []).push(e);
  packages = Object.fromEntries(Object.entries(bySc).map(([sc, list]) => [sc, currentPackage(list)]));
}
// Học viên khớp tên hoặc mã (ô tìm nhanh trên thanh đầu trang); không có chữ thì trả về tất cả.
export const studentRows = (text = "") => (cache.students || []).filter((s) => normName(`${s.fullName || ""} ${s.sc}`).includes(normName(text)));
async function loadAccounts() { accounts = (await getDocs(collection(db, "users"))).docs.map((d) => ({ uid: d.id, ...d.data() })); }
const accountFor = (ent, id) => accounts.find((u) => u.role === ent.role && u[ent.role === "teacher" ? "teacherId" : ent.role === "student" ? "sc" : "agencyId"] === id);

// ---------- hiển thị bảng ----------
const display = (f, v) => {
  if (v == null || v === "") return "";
  if (f.type === "bool") return v ? "Yes" : "No";
  if (f.type === "tags") return Array.isArray(v) ? v.join(", ") : v;
  if (f.type === "teachers") return (Array.isArray(v) ? v : []).map(teacherName).join(", ");
  if (f.type === "select") { const o = (typeof f.options === "function" ? f.options() : f.options).find(([val]) => val === String(v)); return o ? o[1] : v; }
  return v;
};
// Cột hiển thị trong bảng của từng danh mục (giống file mẫu: cột tên in đậm kèm dòng phụ, nhãn trạng thái dạng pill)
const STATUS_PILL = { Active: ["Active", "emerald"], Hold: ["On hold", "amber"], Inactive: ["Inactive", "slate"] };
const statusPill = (v) => { const [t, k] = STATUS_PILL[v] || [v || "Active", v ? "slate" : "emerald"]; return pill(t, k); };
const SHIFT = { morning: "Morning", afternoon: "Afternoon & evening", evening: "Evening only", mixed: "Flexible" };
const money = (n) => (n ? Number(n).toLocaleString("en-US") : "—");
const LIST = {
  teachers: { head: "Teachers", desc: "Click a teacher to see their students", unit: "teachers", cols: [
    ["Teacher", (r, ent) => [nameLink(ent, r, r.name || r.teacherId), h("div", { class: "cell-sub" }, r.teacherId)]],
    ["Login", (r, ent, acc) => acc ? h("span", { class: "mono" }, acc.username) : h("span", { class: "note" }, "None")],
    ["Shift", (r) => r.shift ? pill(SHIFT[r.shift] || r.shift, "blue") : "—"],
    ["Pay 25 / 50 / 100 min", (r) => h("span", { class: "mono" }, `${money(r.rate25)} / ${money(r.rate50)} / ${money(r.rate100)}`)],
    ["Students", (r, ent) => countPill(ent, r)],
    ["Status", (r) => statusPill(r.status)] ] },
  students: { head: "Students", desc: "Click a student to open their report", unit: "students", cols: [
    ["Student", (r, ent, acc) => [nameLink(ent, r, r.fullName || r.sc), h("div", { class: "cell-sub" }, [r.sc, acc?.username].filter(Boolean).join(" · "))]],
    ["Stage", (r) => isDemo(r) ? demoCell(r) : pill("Enrolled", "emerald")],
    ["Package", (r) => packageCell(r)],
    ["Teachers", (r) => (r.teacherIds || []).map(teacherName).join(", ") || "—"],
    ["Agency", (r) => (cache.agencies || []).find((a) => a.agencyId === r.agencyId)?.name || r.agencyId || "—"],
    ["Meet link", (r) => r.meetLink ? h("a", { href: r.meetLink, target: "_blank", rel: "noopener", class: "pill pill-blue" }, "Open") : h("span", { class: "note" }, "None")],
    ["Status", (r) => statusPill(r.status)] ] },
  agencies: { head: "Agencies", desc: "Click an agency to see the students it sent", unit: "agencies", cols: [
    ["Agency", (r, ent) => [nameLink(ent, r, r.name || r.agencyId), h("div", { class: "cell-sub" }, r.agencyId)]],
    ["Contact", (r) => r.contact || "—"],
    ["Commission", (r) => pill(`${r.commissionRate ?? 15}%`, "amber", "mono")],
    ["Students", (r, ent) => countPill(ent, r)] ] },
  courses: { head: "Courses", desc: "The course sets the test scale (CEFR out of 100 or IELTS band)", unit: "courses", cols: [
    ["Course", (r) => [h("div", { class: "cell-main" }, r.name || r.courseId), h("div", { class: "cell-sub mono" }, r.courseId)]],
    ["Scale", (r) => pill(r.scale === "IELTS_BAND" ? "IELTS band" : "CEFR (out of 100)", "blue")],
    ["Status", (r) => statusPill(r.status)] ] },
  materials: { head: "Materials", desc: "Books, slides, word lists and homework for teachers and students", unit: "items", cols: [
    ["Title", (r) => [h("div", { class: "cell-main" }, r.title || r.materialId), h("div", { class: "cell-sub" }, [r.materialId, r.level].filter(Boolean).join(" · "))]],
    ["Type", (r) => pill(typeLabel(r.type), "blue")],
    ["Course", (r) => (cache.courses || []).find((c) => c.courseId === r.courseId)?.name || r.courseId || "All courses"],
    ["Status", (r) => r.forStudents ? pill("Students can see", "emerald") : pill("Teachers only", "slate")],
    ["Link", (r) => safeUrl(r.url) ? h("a", { href: r.url, target: "_blank", rel: "noopener", class: "btn btn-secondary btn-xs" }, "Open") : "—"] ] },
  notices: { head: "News", desc: "Notices for teachers, students and agencies", unit: "items", cols: [
    ["Title", (r) => [h("div", { class: "cell-main" }, r.title || r.noticeId), h("div", { class: "cell-sub" }, r.content || "")]],
    ["Audience", (r) => pill({ all: "Everyone", teacher: "Teachers", student: "Students", agency: "Agencies" }[r.target] || "Everyone", "blue")],
    ["Posted", (r) => r.createdAt ? dmy(new Date(r.createdAt.seconds ? r.createdAt.seconds * 1000 : r.createdAt).toISOString().slice(0, 10)) : "—"],
    ["Status", (r) => r.active === false ? pill("Hidden", "slate") : pill("Showing", "emerald")] ] },
};
// Gói học hiện tại: khóa học, thời lượng, ngày kết thúc; gói đang chạy mà đã quá hạn thì nhắc.
const packageCell = (r) => { const p = packages[r.sc], len = r.minutes ? `${r.minutes} min` : "", today = todayIso();
  if (!p) return len ? h("span", { class: "cell-sub" }, len) : h("span", { class: "note" }, "None");
  const [label, tone] = pkgPill(p.status);
  return [h("div", { class: "cell-main" }, p.courseId || "No course", " ", isOverdueOngoing(p, today) ? pill("Past end date", "rose") : isOngoing(p) ? null : pill(label, tone)), h("div", { class: "cell-sub" }, [len, p.endDate ? `ends ${dmy(p.endDate)}` : ""].filter(Boolean).join(", "))]; };
const PACKAGE_FILTERS = [["ongoing", "On going"], ["soon", "Ends in 14 days"], ["overdue", "Past end date"], ["Hold", "On hold"], ["none", "No package"]];
function packageMatches(r, key) {
  const p = packages[r.sc], today = todayIso();
  if (key === "none") return !p;
  if (!p) return false;
  return key === "ongoing" ? isOngoing(p) : key === "overdue" ? isOverdueOngoing(p, today) : key === "soon" ? isOngoing(p) && p.endDate >= today && p.endDate <= addDays(today, 14) : pkgStatus(p.status) === key;
}
// Trang khác hẹn trước bộ lọc rồi mở trang Students, vd. { pkg: "overdue" }
let wantedFilter = null;
export const requestStudents = (filter) => { wantedFilter = filter; };
// Học viên demo: nhãn Demo kèm trạng thái lớp demo (chưa xếp / đã xếp / đã đổi lịch / đã hủy) và ngày giờ buổi demo.
const demoCell = (r) => { const st = demoStatusOf(r), [t, k] = DEMO_STATUS[st];
  return [pill("Demo", "amber"), h("div", { class: "cell-sub", "data-demo-status": st || "none" }, pill(t, k), st && st !== "cancelled" && r.demoAt ? ` ${dmy(r.demoAt.slice(0, 10))} ${r.demoAt.slice(11)}` : "")]; };
const demoActions = (r) => { const st = demoStatusOf(r), base = { db, dlg, student: r, teachers: cache.teachers || [], reload: render };
  return [st === "scheduled" || st === "rescheduled"
    ? h("button", { type: "button", "data-redemo": r.sc, onclick: () => openRescheduleDialog(base) }, "Move trial")
    : h("button", { type: "button", "data-demo": r.sc, onclick: () => openDemoDialog(base) }, st === "cancelled" ? "Reopen: book trial" : "Book trial"),
  st !== "cancelled" ? h("button", { class: "danger", type: "button", "data-cancel-demo": r.sc, onclick: () => openCancelDemoDialog(base) }, "Cancel trial") : null]; };
// Less-used row actions sit in a small "⋯" menu so each row stays one line.
const rowMenu = (id, items) => h("details", { class: "row-menu", "data-menu": id }, h("summary", { "aria-label": "More actions", title: "More actions" }, icon("more")),
  h("div", { class: "row-menu-list", onclick: (e) => { if (e.target.closest("button")) e.currentTarget.parentElement.open = false; } }, items.filter(Boolean)));
document.addEventListener("click", (e) => { for (const m of document.querySelectorAll("details.row-menu[open]")) if (!m.contains(e.target)) m.open = false; });
const nameLink = (ent, r, text) => h("button", { type: "button", class: "name-link", "data-drill": r[ent.id], title: ent.coll === "students" ? "Open report" : "See students", onclick: () => openDrill(ent, r) }, text);
const countPill = (ent, r) => h("button", { type: "button", class: "pill pill-blue", "data-count": r[ent.id], onclick: () => openDrill(ent, r) }, plural(studentsOf(ent, r[ent.id]).length, "student"));

// Trang danh mục (giáo viên, học viên, agency, khóa học, tài liệu, thông báo): hàng tìm kiếm + lọc, thẻ chứa bảng; bấm tên để mở hồ sơ hoặc ngăn kéo danh sách học viên
async function renderEntity(main, key, alive) {
  const ent = ENTITIES[key], list = LIST[key];
  await Promise.all([load(ent.coll), ent.coll === "students" ? Promise.all([load("agencies"), load("teachers"), load("courses"), loadPackages()]) : null, ["teachers", "agencies"].includes(ent.coll) ? load("students") : null, ent.coll === "materials" ? load("courses") : null, ent.account ? loadAccounts() : null]);
  if (!alive()) return;
  if (["teachers", "students", "agencies"].includes(ent.coll)) shell.setBadge(ent.coll, badgeCount(ent.coll));
  const cols = ent.fields.filter((f) => !f.hide);
  const rows = cache[ent.coll];
  // bo loc: o tim kiem (khong dau) + moi truong dang chon (select) la mot bo loc, rieng hoc vien co loc theo giao vien
  const search = h("input", { type: "search", id: "tblSearch", class: "input-control", placeholder: "Search name, code, login..." });
  const filters = cols.filter((f) => f.type === "select" && !f.noFilter).map((f) => { const opts = (typeof f.options === "function" ? f.options() : f.options).filter(([v]) => v !== "");
    return { f, el: h("select", { "data-filter": f.k, "aria-label": f.label, class: "input-control" }, h("option", { value: "" }, `${f.label}: all`), opts.map(([v, l]) => h("option", { value: v }, l))) }; });
  const tfilter = ent.fields.some((f) => f.type === "teachers") ? h("select", { "data-filter": "teacherIds", "aria-label": "Teacher", class: "input-control" }, h("option", { value: "" }, "Teacher: all"), (cache.teachers || []).map((t) => h("option", { value: t.teacherId }, t.name || t.teacherId))) : null;
  const pfilter = ent.coll === "students" ? h("select", { "data-filter": "package", "aria-label": "Package", class: "input-control" }, h("option", { value: "" }, "Package: all"), PACKAGE_FILTERS.map(([v, l]) => h("option", { value: v }, l))) : null;
  if (pfilter && wantedFilter) { pfilter.value = wantedFilter.pkg || ""; wantedFilter = null; }
  const tbody = h("tbody", {}), count = h("span", { class: "pill pill-slate", id: "tblCount" });
  const paint = () => {
    const q = normName(search.value);
    const vis = rows.filter((r) => (!q || normName([r[ent.id], ...cols.map((f) => display(f, r[f.k])), accountFor(ent, r[ent.id])?.username].join(" ")).includes(q))
      && filters.every(({ f, el }) => !el.value || String(r[f.k] ?? "") === el.value) && (!tfilter || !tfilter.value || (r.teacherIds || []).includes(tfilter.value)) && (!pfilter?.value || packageMatches(r, pfilter.value)));
    count.textContent = vis.length === rows.length ? `${rows.length} ${list.unit}` : `${vis.length} of ${rows.length} ${list.unit}`;
    tbody.replaceChildren(...(vis.length ? vis.map((r) => {
      const acc = ent.account ? accountFor(ent, r[ent.id]) : null;
      return h("tr", { "data-id": r[ent.id] }, list.cols.map(([, cell]) => h("td", {}, cell(r, ent, acc))),
        h("td", { class: "actions-cell" }, ent.coll === "students" && isDemo(r)
            ? h("button", { class: "btn btn-primary btn-xs", type: "button", "data-enroll": r[ent.id], onclick: () => openEnrollDialog({ db, dlg, student: r, teachers: cache.teachers || [], courses: cache.courses || [], reload: render }) }, "Enroll") : null,
          h("button", { class: "btn btn-secondary btn-xs", type: "button", onclick: () => openForm(ent, r) }, "Edit"),
          rowMenu(r[ent.id], [
            ...(ent.coll === "students" && isDemo(r) ? demoActions(r) : []),
            ent.coll === "students" && !isDemo(r) ? h("button", { type: "button", "data-extend": r.sc, onclick: () => openExtendDialog({ db, dlg, student: r, current: packages[r.sc], teachers: cache.teachers || [], courses: cache.courses || [], reload: render }) }, "New package") : null,
            ent.coll === "students" ? h("button", { type: "button", "data-class-mats": r.sc, onclick: () => openStudentMaterials(r) }, `Class materials${(r.classMaterials || []).length ? ` (${r.classMaterials.length})` : ""}`) : null,
            ent.account ? h("button", { type: "button", "data-account": r[ent.id], onclick: () => openAccount(ent, r, acc) }, acc ? "Reset password" : "Create login") : null,
            h("button", { class: "danger", type: "button", "data-del": r[ent.id], onclick: () => openDelete(ent, r, acc) }, "Delete")])));
    }) : [h("tr", {}, h("td", { colspan: list.cols.length + 1, class: "table-empty" }, rows.length ? "Nothing matches the filters." : "Nothing here yet. Use the add button on the right to create the first one."))]));
  };
  search.oninput = paint; for (const { el } of filters) el.onchange = paint; for (const el of [tfilter, pfilter]) if (el) el.onchange = paint;
  main.append(
    h("div", { class: "page-toolbar" }, h("div", { class: "filter-group" }, search, filters.map((x) => x.el), tfilter, pfilter),
      h("div", { class: "actions" }, ent.coll === "students" ? h("button", { class: "btn btn-secondary", type: "button", id: "importBtn", onclick: () => openImport({ db, h, dlg, reload: render }) }, "Import from Excel/CSV") : null,
        h("button", { class: "btn btn-primary", type: "button", id: "add", onclick: () => openForm(ent) }, `+ Add ${ent.one}`))),
    h("div", { class: "card", "data-entity": ent.title }, h("div", { class: "card-header" }, h("div", { class: "card-text" }, h("h2", { class: "card-title" }, list.head), h("div", { class: "card-desc" }, list.desc)), count),
      h("div", { class: "table-wrap" }, h("table", { class: "data-table" }, h("thead", {}, h("tr", {}, list.cols.map(([label]) => h("th", {}, label)), h("th", { class: "right" }, "Actions"))), tbody))));
  paint();
}

// Tài liệu lớp của học viên: admin gắn link (từ thư viện hoặc link riêng); các buổi chưa báo cáo dùng danh sách mới.
async function openStudentMaterials(r) {
  if (!cache.materials) { try { await load("materials"); } catch { cache.materials = []; } }
  openClassMaterials({ db, sc: r.sc, student: r, library: cache.materials.map((m) => ({ id: m.materialId, ...m })), teacherNames: Object.fromEntries((cache.teachers || []).map((t) => [t.teacherId, t.name || t.teacherId])), by: "admin",
    onSaved: () => { toast(`Class materials saved for ${r.fullName || r.sc}`); render(); } });
}

// ---------- bấm vào tên: học viên mở hồ sơ lớp, giáo viên / agency liệt kê học viên của họ ----------
const studentsOf = (ent, id) => (cache.students || []).filter((s) => (ent.coll === "teachers" ? (s.teacherIds || []).includes(id) : s.agencyId === id));
// mở hồ sơ lớp của học viên: chuyển sang trang Hồ sơ học viên và mở thẳng học viên đó
function openProfile(sc) { requestOpen(sc); shell.show("dossiers"); }
function openDrill(ent, r) {
  if (ent.coll === "students") return openProfile(r.sc);
  openRoster(ent, r);
}
// Ngăn kéo bên phải: danh sách học viên của một giáo viên / agency, bấm tên để mở hồ sơ lớp
async function openRoster(ent, r) {
  const id = r[ent.id], list = studentsOf(ent, id).sort((a, b) => (a.fullName || a.sc).localeCompare(b.fullName || b.sc));
  const [es] = await Promise.all([getDocs(collection(db, "enrollments")).catch(() => null)]);
  const courseOf = {}; for (const d of es?.docs || []) courseOf[d.data().sc] = d.data().courseId;
  const close = () => back.remove();
  const open = (sc) => { close(); openProfile(sc); };
  const back = h("div", { class: "drawer-backdrop open", id: "rosterDrawer", onclick: (e) => { if (e.target === back) close(); } },
    h("div", { class: "drawer-panel", role: "dialog", "aria-modal": "true" },
      h("div", { class: "modal-header" }, h("div", {}, h("h3", { class: "modal-title" }, `Students of ${r.name || id}`), h("p", { class: "note" }, plural(list.length, "student"))), h("button", { class: "btn btn-xs btn-secondary", type: "button", id: "rosterClose", "aria-label": "Close", onclick: close }, icon("close"))),
      h("div", { class: "modal-body grow" }, list.length ? list.map((s) => h("div", { class: "action-item", "data-roster-sc": s.sc },
        h("div", {}, h("a", { class: "link-entity", href: "#", onclick: (e) => { e.preventDefault(); open(s.sc); } }, s.fullName || s.sc), h("div", { class: "note" }, [s.sc, courseOf[s.sc], ent.coll === "agencies" ? (s.teacherIds || []).map(teacherName).join(", ") : s.agencyId].filter(Boolean).join(" · "))),
        h("button", { class: "btn btn-soft btn-xs", type: "button", onclick: () => open(s.sc) }, "Open report"))) : h("p", { class: "note" }, "No students assigned yet.")),
      h("div", { class: "modal-footer" }, h("button", { class: "btn btn-secondary", type: "button", onclick: close }, "Close"))));
  document.body.append(back);
}

// ---------- form thêm/sửa ----------
// Mã tự tăng cho danh mục mà admin không cần đặt mã (tài liệu M1, M2...; thông báo N1, N2...)
const nextId = (ent) => ent.autoId + (Math.max(0, ...cache[ent.coll].map((r) => new RegExp(`^${ent.autoId}(\\d+)$`).exec(r[ent.id])?.[1]).filter(Boolean).map(Number)) + 1);
function openForm(ent, row) {
  const editing = !!row, msg = h("div", { class: "msg err", role: "alert" });
  const inputs = {};
  const form = h("form", { method: "dialog" }, h("h3", {}, `${editing ? "Edit" : "Add"} ${ent.one}`),
    ent.fields.map((f) => {
      const val = row?.[f.k];
      let input;
      if (f.type === "select") { input = h("select", {}, (typeof f.options === "function" ? f.options() : f.options).map(([v, l]) => h("option", { value: v, selected: v === String(val ?? f.def ?? "") }, l))); }
      else if (f.type === "bool") { input = h("input", { type: "checkbox", checked: (editing || val !== undefined) ? !!val : !!f.def }); }
      else if (f.type === "tags") { input = h("input", { value: Array.isArray(val) ? val.join(", ") : "" }); }
      else if (f.type === "textarea") { input = h("textarea", { rows: "5", required: !!f.req }, val ?? ""); }
      else if (f.type === "teachers") {
        const sel = new Set(Array.isArray(val) ? val : []);
        input = h("div", { class: "checklist", "data-field": f.k }, (cache.teachers || []).map((t) => h("label", { class: "inline" }, h("input", { type: "checkbox", value: t.teacherId, checked: sel.has(t.teacherId) }), ` ${t.name} (${t.teacherId})`)),
          [...sel].filter((id) => !(cache.teachers || []).some((t) => t.teacherId === id)).map((id) => h("label", { class: "inline" }, h("input", { type: "checkbox", value: id, checked: true }), ` ${id} (no longer in the list)`)));
      }
      else { input = h("input", { type: f.type === "number" ? "number" : "text", step: f.type === "number" ? "any" : null, value: val ?? "", required: !!f.req, disabled: editing && f.k === ent.id }); }
      inputs[f.k] = input;
      return [h("label", {}, f.label), input];
    }),
    msg,
    h("div", { class: "row" }, h("button", { type: "button", class: "s", onclick: () => dlg.close() }, "Cancel"), h("button", { type: "submit", class: "p" }, "Save")));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const data = {};
    for (const f of ent.fields) {
      const el = inputs[f.k];
      if (f.type === "bool") data[f.k] = el.checked;
      else if (f.type === "tags") data[f.k] = el.value.split(",").map((s) => s.trim()).filter(Boolean);
      else if (f.type === "teachers") data[f.k] = [...el.querySelectorAll("input:checked")].map((i) => i.value);
      else if (f.type === "number") { if (el.value !== "") data[f.k] = Number(el.value); }
      else if (f.num) { if (el.value !== "") data[f.k] = Number(el.value); }
      else if (el.value !== "" || editing) data[f.k] = el.value.trim();
    }
    if (ent.coll === "materials" && !/^https:\/\/\S+$/.test(data.url || "")) { msg.textContent = "The link must start with https:// and have no spaces."; return; }
    if (ent.coll === "notices" && !editing) data.createdAt = Date.now();
    const id = String(data[ent.id] ?? row?.[ent.id] ?? (ent.autoId ? nextId(ent) : "")).trim();
    if (!id || /[\/\s]/.test(id)) { msg.textContent = "The ID cannot be empty or contain spaces or /."; return; }
    if (!editing && cache[ent.coll].some((r) => r[ent.id] === id)) { msg.textContent = "This ID already exists."; return; }
    if (ent.coll === "students") data.teacherNames = Object.fromEntries((data.teacherIds || []).map((t) => [t, teacherName(t)]));   // học viên không đọc được bảng giáo viên nên lưu sẵn tên
    try {
      delete data[ent.id]; await setDoc(doc(db, ent.coll, id), data, { merge: true });
      if (ent.coll === "teachers" && editing && data.name && data.name !== row.name) {   // đổi tên giáo viên: cập nhật tên đã lưu sẵn ở học viên của họ
        const mine = await getDocs(query(collection(db, "students"), where("teacherIds", "array-contains", id)));
        await commitOps(mine.docs.map((d) => (b) => b.update(d.ref, { [`teacherNames.${id}`]: data.name })));
      }
      if (ent.coll === "students" && editing && (data.agencyId || "") !== (row.agencyId || "")) {   // đổi agency: cập nhật bản ghi học phí của học viên
        const tu = await getDocs(query(collection(db, "tuition"), where("sc", "==", id)));
        await commitOps(tu.docs.map((d) => (b) => b.update(d.ref, { agencyId: data.agencyId || "" })));
      }
      dlg.close(); await render();
    }
    catch (err) { msg.textContent = "Could not save: " + (err.code || err.message); }
  });
  dlg.replaceChildren(form); dlg.showModal();
  if (editing && ent.coll === "students") appendStudentInfo(form, row);
}

// Trạng thái gói học: Đang diễn ra (On Going) / Tạm dừng (Hold) / Dừng (End) / Hủy. Đổi là lưu ngay.
function pkgSelect(e) {
  const cur = pkgStatus(e.status), known = PACKAGE_STATUSES.some(([v]) => v === cur);
  const sel = h("select", { class: "input-control", "data-pkg": e.id, "aria-label": "Package status" }, known ? null : h("option", { value: cur }, cur), PACKAGE_STATUSES.map(([v, l]) => h("option", { value: v, selected: v === cur }, l)));
  sel.onchange = async () => {
    sel.disabled = true;
    try { await setDoc(doc(db, "enrollments", e.id), { status: sel.value, statusAt: Date.now() }, { merge: true }); e.status = sel.value; toast("Package status changed"); }
    catch (err) { sel.value = pkgStatus(e.status); toast("Could not save: " + (err.code || err.message)); }
    sel.disabled = false;
  };
  return sel;
}
// Gói học và lịch tuần (chỉ đọc) của học viên, lấy từ enrollments và lưới lịch (khớp theo tên).
async function appendStudentInfo(form, row) {
  const box = h("div", { class: "info", id: "stuInfo" }, h("p", { class: "note" }, "Loading packages and weekly schedule..."));
  form.insertBefore(box, form.querySelector(".msg"));
  try {
    const [en, sch] = await Promise.all([getDocs(query(collection(db, "enrollments"), where("sc", "==", row.sc))), getDocs(collection(db, "schedule"))]);
    const all = Object.fromEntries(sch.docs.map((d) => [d.id, d.data().cells || {}]));
    const pk = rowsOf(en).sort((a, b) => String(b.startDate).localeCompare(String(a.startDate)));
    const slots = slotsForName(all, row.fullName);
    box.replaceChildren(
      h("h4", {}, `Packages (${pk.length})`),
      pk.length ? h("table", { class: "mini" }, pk.map((e) => h("tr", {}, h("td", {}, e.courseId || "?"), h("td", {}, e.kind || ""), h("td", {}, teacherName(e.teacherId) || e.teacherName || ""), h("td", {}, `${e.startDate || "?"} → ${e.endDate || "?"}`), h("td", {}, e.sessions ? `${e.sessions} classes` : ""), h("td", {}, pkgSelect(e)), h("td", { class: "note" }, [(e.flags || []).length ? "check" : "", isOverdueOngoing(e, todayIso()) ? " past end date" : ""].join(""))))) : h("p", { class: "note" }, "No packages yet."),
      h("h4", {}, "Weekly slots on the grid (view only; edit under Teacher schedules)"),
      slots.length ? h("ul", {}, slots.map((x) => h("li", {}, `${DAYS[x.day]} ${x.from}-${x.to} · ${teacherName(x.teacherId)}`))) : h("p", { class: "note" }, "This name is not on the schedule grid yet (matched by full name)."));
  } catch (e) { box.replaceChildren(h("p", { class: "msg err" }, "Could not load: " + (e.code || e.message))); }
}

// ---------- xóa (kèm chuyển sang mục khác nếu đang được dùng) ----------
const refOf = { agencies: { students: "agencyId", enrollments: "agencyId", billing: "agencyId", tuition: "agencyId" }, courses: { enrollments: "courseId" }, teachers: { enrollments: "teacherId" } };
const countWhere = async (coll, field, op, val) => (await getDocs(query(collection(db, coll), where(field, op, val)))).size;
async function openDelete(ent, row, acc) {
  const id = row[ent.id], label = row.name || row.fullName || id, msg = h("div", { class: "msg", role: "status" });
  const body = h("div", {}, h("p", { class: "note" }, "Checking related data..."));
  dlg.replaceChildren(h("h3", {}, `Delete ${ent.one}: ${label}`), body, msg); dlg.showModal();
  try {
    const uses = [];   // [mo ta, so luong]
    if (ent.coll === "agencies") { uses.push(["students", await countWhere("students", "agencyId", "==", id)], ["packages", await countWhere("enrollments", "agencyId", "==", id)]); }
    if (ent.coll === "courses") uses.push(["packages", await countWhere("enrollments", "courseId", "==", id)]);
    if (ent.coll === "teachers") {
      uses.push(["packages", await countWhere("enrollments", "teacherId", "==", id)], ["students with this teacher", await countWhere("students", "teacherIds", "array-contains", id)]);
      const sd = await getDoc(doc(db, "schedule", id)); uses.push(["grid cells", Object.keys(sd.data()?.cells || {}).length]);
    }
    let pkgs = 0;
    if (ent.coll === "students") { pkgs = await countWhere("enrollments", "sc", "==", id); uses.push(["packages (deleted too)", pkgs], ["payment records (deleted too)", await countWhere("billing", "sc", "==", id)]); }
    const used = uses.filter(([, n]) => n > 0), hard = used.filter(([t]) => !t.startsWith("grid cells"));
    const needsTarget = ent.coll !== "students" && hard.length > 0, offerTarget = ent.coll !== "students" && used.length > 0;   // lich luoi: chuyen sang GV khac la tuy chon
    const others = (cache[ent.coll] || []).filter((r) => r[ent.id] !== id);
    const target = h("select", { id: "delTarget" }, h("option", { value: "" }, "— choose —"), others.map((r) => h("option", { value: r[ent.id] }, `${r.name || r.fullName} (${r[ent.id]})`)));
    const ok = h("input", { type: "checkbox", id: "delOk" });
    const go = h("button", { type: "button", class: "p danger", id: "delGo" }, "Delete");
    body.replaceChildren(...[
      used.length ? h("p", {}, "Used by: ", used.map(([t, n]) => `${n} ${t}`).join(", "), ".") : h("p", {}, "Nothing uses this item."),
      offerTarget ? [h("label", {}, `Move this data to another ${ent.one} before deleting ${needsTarget ? "(required)" : "(optional; if empty, the grid schedule is deleted too)"}`), target] : null,
      acc ? h("p", { class: "note" }, `The login "${acc.username}" will be deleted too.`) : null,
      h("label", { class: "inline" }, ok, " I understand this cannot be undone."),
      h("div", { class: "row" }, h("button", { type: "button", class: "s", onclick: () => dlg.close() }, "Cancel"), go)].flat().filter(Boolean));
    go.onclick = async () => {
      if (!ok.checked) { msg.className = "msg err"; msg.textContent = "Tick the box to confirm."; return; }
      if (needsTarget && !target.value) { msg.className = "msg err"; msg.textContent = "Choose where to move the data."; return; }
      go.disabled = true; msg.className = "msg"; msg.textContent = "Deleting...";
      try {
        const note = await doDelete(ent, id, target.value, acc); await render();
        if (note) { msg.className = "msg err"; msg.textContent = note; go.remove(); } else dlg.close();
      }
      catch (e) { msg.className = "msg err"; msg.textContent = "Could not delete: " + (e.code || e.message); go.disabled = false; }
    };
  } catch (e) { body.replaceChildren(h("p", { class: "msg err" }, "Could not check: " + (e.code || e.message))); }
}
export const commitOps = (ops) => writeInBatches(db, ops, (b, f) => f(b));   // ops: [(batch) => void], mỗi op một thao tác
async function doDelete(ent, id, to, acc) {
  const ops = [], docsOf = async (coll, field, op, val) => (await getDocs(query(collection(db, coll), where(field, op, val)))).docs;
  if (ent.coll === "agencies" || ent.coll === "courses" || ent.coll === "teachers") {
    for (const [coll, field] of Object.entries(refOf[ent.coll])) for (const d of await docsOf(coll, field, "==", id)) ops.push((b) => b.update(d.ref, { [field]: to }));
    if (ent.coll === "teachers" && to) {
      for (const d of await docsOf("students", "teacherIds", "array-contains", id)) ops.push((b) => b.update(d.ref, { teacherIds: arrayRemove(id) }), (b) => b.update(d.ref, { teacherIds: arrayUnion(to) }));   // mỗi op một thao tác để batch không quá 500
      const [src, dst] = await Promise.all([getDoc(doc(db, "schedule", id)), getDoc(doc(db, "schedule", to))]);
      if (src.exists() && Object.keys(src.data().cells || {}).length) ops.push((b) => b.set(doc(db, "schedule", to), { teacherId: to, cells: { ...src.data().cells, ...(dst.data()?.cells || {}) }, updatedAt: Date.now() }));   // lich cua giao vien dich duoc uu tien khi trung o
      if (src.exists()) ops.push((b) => b.delete(doc(db, "schedule", id)));
    }
  }
  if (ent.coll === "teachers" && !to) {   // khong chuyen: xoa lich theo
    for (const d of await docsOf("students", "teacherIds", "array-contains", id)) ops.push((b) => b.update(d.ref, { teacherIds: arrayRemove(id) }));
    const sd = await getDoc(doc(db, "schedule", id)); if (sd.exists()) ops.push((b) => b.delete(sd.ref)); }
  if (ent.coll === "students") for (const coll of ["enrollments", "billing", "tuition"]) for (const d of await docsOf(coll, "sc", "==", id)) ops.push((b) => b.delete(d.ref));
  ops.push((b) => b.delete(doc(db, ent.coll, id)));
  let note = "";
  if (acc) { try { await adminApi("/api/users/delete", { uid: acc.uid }); } catch (e) { note = `Data deleted, but the login "${acc.username}" could not be deleted (${e.message}). If it says "Not found", the Worker needs redeploying.`; } }
  await commitOps(ops);
  return note;
}

// ---------- tạo tài khoản / đặt lại mật khẩu (qua Worker) ----------
const adminApi = (path, body) => callApi(auth.currentUser, path, body, { refreshToken: true });
function openAccount(ent, row, acc) {
  const id = row[ent.id], pw = genPassword(), msg = h("div", { class: "msg", role: "status" });
  const username = h("input", { value: acc?.username || String(id).toLowerCase(), disabled: !!acc, required: true });
  const password = h("input", { value: pw, required: true });
  const submit = h("button", { type: "submit", class: "p" }, acc ? "Reset" : "Create login");
  const form = h("form", { method: "dialog" },
    h("h3", {}, `${acc ? "Reset password" : "Create login"}: ${row.name || row.fullName || id}`),
    h("label", {}, "Username (lowercase letters, numbers, . _ -)"), username,
    h("label", {}, "Temporary password (must be changed at first login)"), password, msg,
    h("div", { class: "row" }, h("button", { type: "button", class: "s", onclick: () => dlg.close() }, "Close"), submit));
  form.addEventListener("submit", async (e) => {
    e.preventDefault(); submit.disabled = true; msg.className = "msg"; msg.textContent = "Working...";
    try {
      if (acc) await adminApi("/api/users/reset", { uid: acc.uid, password: password.value });
      else {
        const body = { username: username.value, password: password.value, role: ent.role, displayName: row.name || row.fullName || id };
        body[ent.role === "teacher" ? "teacherId" : ent.role === "student" ? "sc" : "agencyId"] = id;
        await adminApi("/api/users/create", body);
      }
      const text = `Edusphere LMS: ${location.origin}\nUsername: ${username.value.trim().toLowerCase()}\nTemporary password: ${password.value}\nYou will choose your own password at the first login.`;
      const copyBtn = h("button", { type: "button", class: "btn btn-secondary btn-xs", id: "copyLogin", onclick: async () => toast(await copyText(text) ? "Message copied" : "Could not copy. Select the text above instead.") }, "Copy message");
      msg.className = "msg ok";
      msg.replaceChildren("Done. Send the user: username ", h("code", {}, username.value.trim().toLowerCase()), " and temporary password ", h("code", {}, password.value), ". ", copyBtn);
      submit.remove(); await loadAccounts();
    } catch (err) { msg.className = "msg err"; msg.textContent = err.message; submit.disabled = false; }
  });
  dlg.replaceChildren(form); dlg.showModal();
}

const PAGE_ICONS = { students: "users", teachers: "user", agencies: "building", courses: "layers", materials: "book", notices: "bell" };
export const entityPage = (key) => ({ key, label: ENTITIES[key].title, icon: PAGE_ICONS[key], badgeKind: "slate", refresh: true, render: (el, api, alive) => { shell = api; return renderEntity(el, key, alive); } });
// Số giáo viên / học viên / agency trên menu
export function loadCounts(api) {
  shell = api;
  Promise.all(["teachers", "students", "agencies"].map((c) => load(c).then(() => shell.setBadge(c, badgeCount(c))))).catch(() => {});
}
