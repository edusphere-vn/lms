// Trang danh mục của admin (giáo viên, học viên, agency, khóa học, tài liệu, thông báo): bảng tìm kiếm và lọc,
// form thêm/sửa, xóa (kèm chuyển dữ liệu liên quan), tạo tài khoản và đặt lại mật khẩu (qua Worker).
// Bấm tên học viên mở Hồ sơ lớp; bấm tên giáo viên / agency mở ngăn kéo danh sách học viên của họ.
import { auth, db, collection, getDocs, doc, getDoc, setDoc, query, where, arrayRemove, arrayUnion } from "./firebase.js";
import { rowsOf, callApi, writeInBatches } from "./data.js";
import { openImport } from "./import-students.js";
import { requestOpen } from "./dossiers-admin.js";
import { slotsForName, DAYS, normName } from "./grid-core.js";
import { MINUTE_OPTIONS, STAGES, stageOf, isDemo, DEMO_STATUS, demoStatusOf } from "./demo-core.js";
import { PACKAGE_STATUSES, pkgStatus, isOverdueOngoing } from "./package-core.js";
import { openDemoDialog, openEnrollDialog, openRescheduleDialog, openCancelDemoDialog } from "./admin-demo.js";
import { h, dmy, pill, safeUrl, toast, todayIso } from "./dom.js";

const dlg = document.getElementById("dlg");
const genPassword = () => { const a = new Uint32Array(10); crypto.getRandomValues(a); return Array.from(a, (n) => "abcdefghjkmnpqrstuvwxyz23456789"[n % 31]).join(""); };

const STATUS = [["Active", "Đang hoạt động"], ["Hold", "Tạm hoãn (Hold)"], ["Inactive", "Ngưng"]];
const ENTITIES = {
  teachers: { title: "Giáo viên", coll: "teachers", id: "teacherId", role: "teacher", account: true, fields: [
    { k: "teacherId", label: "Mã GV", req: true }, { k: "name", label: "Tên", req: true },
    { k: "shift", label: "Ca làm việc", type: "select", options: [["", "—"], ["morning", "Sáng"], ["afternoon", "Chiều tối"], ["evening", "Chỉ tối"], ["mixed", "Linh hoạt"]] },
    { k: "rate25", label: "Lương buổi 25p", type: "number" }, { k: "rate50", label: "Lương buổi 50p", type: "number" },
    { k: "rate100", label: "Lương buổi 100p", type: "number" },
    { k: "rateAbsent25", label: "Vắng 25p", type: "number" }, { k: "rateAbsent50", label: "Vắng 50p", type: "number" }, { k: "rateAbsent100", label: "Vắng 100p", type: "number" },
    { k: "status", label: "Trạng thái", type: "select", options: STATUS } ] },
  students: { title: "Học viên", coll: "students", id: "sc", role: "student", account: true, fields: [
    { k: "sc", label: "Mã SC", req: true }, { k: "fullName", label: "Họ tên", req: true },
    { k: "agencyId", label: "Agency", type: "select", options: () => [["", "—"], ...(cache.agencies || []).map((a) => [a.agencyId, a.name || a.agencyId])] },
    { k: "meetLink", label: "Link Meet" },
    { k: "stage", label: "Giai đoạn", type: "select", options: STAGES, def: "demo" },   // Demo: học thử, chưa vào danh sách Enrolled; "Chốt đăng ký" chuyển thành Enrolled
    { k: "minutes", label: "Thời lượng buổi học", type: "select", num: true, options: [["", "—"], ...MINUTE_OPTIONS.map((m) => [String(m), `${m} phút`])] },
    { k: "teacherIds", label: "Giáo viên", type: "teachers" },
    { k: "targetScore", label: "Mục tiêu (vd. IELTS 7.0)", hide: true }, { k: "objectives", label: "Mục tiêu chi tiết", type: "textarea", hide: true },
    { k: "status", label: "Trạng thái", type: "select", options: STATUS } ] },
  agencies: { title: "Agency", coll: "agencies", id: "agencyId", role: "agency", account: true, fields: [
    { k: "agencyId", label: "Mã agency", req: true }, { k: "name", label: "Tên", req: true }, { k: "contact", label: "Liên hệ" }, { k: "commissionRate", label: "Hoa hồng agency (%), để trống = 15", type: "number" } ] },
  materials: { title: "Tài liệu", coll: "materials", id: "materialId", fields: [
    { k: "materialId", label: "Mã tài liệu", req: true }, { k: "title", label: "Tên tài liệu", req: true }, { k: "url", label: "Link (https://...)", req: true },
    { k: "courseId", label: "Khóa học", type: "select", options: () => [["", "Mọi khóa"], ...(cache.courses || []).map((c) => [c.courseId, c.name || c.courseId])] },
    { k: "type", label: "Loại tài liệu", type: "select", options: [["", "—"], ["Giáo trình", "Giáo trình"], ["Slide", "Slide"], ["Phiếu từ vựng", "Phiếu từ vựng"], ["Bài tập", "Bài tập"]] }, { k: "level", label: "Cấp độ / chủ đề" }, { k: "forStudents", label: "Học viên được xem", type: "bool" }, { k: "note", label: "Ghi chú" } ] },
  notices: { title: "Thông báo", coll: "notices", id: "noticeId", fields: [
    { k: "noticeId", label: "Mã thông báo", req: true }, { k: "title", label: "Tiêu đề", req: true }, { k: "content", label: "Nội dung", type: "textarea", req: true },
    { k: "target", label: "Gửi tới", type: "select", options: [["all", "Tất cả"], ["teacher", "Giáo viên"], ["student", "Học viên"], ["agency", "Agency"]] }, { k: "active", label: "Đang hiển thị", type: "bool", def: true } ] },
  courses: { title: "Khóa học", coll: "courses", id: "courseId", fields: [
    { k: "courseId", label: "Mã khóa", req: true }, { k: "name", label: "Tên", req: true },
    { k: "scale", label: "Thang điểm", type: "select", options: [["CEFR100", "CEFR (100 điểm)"], ["IELTS_BAND", "IELTS band"]] },
    { k: "status", label: "Trạng thái", type: "select", options: STATUS } ] },
};
const cache = {};     // cache[collection] = [docs]
// Số trên menu: học viên Demo chưa vào danh sách Enrolled nên không tính.
const badgeCount = (coll) => (cache[coll] || []).filter((r) => coll !== "students" || !isDemo(r)).length;
const teacherName = (id) => (cache.teachers || []).find((t) => t.teacherId === id)?.name || id;
let accounts = [];     // users/*
let shell = null;      // khung giao diện (appshell), nhận từ trang khi vẽ
const render = () => shell.refresh();   // vẽ lại trang đang mở (dùng sau khi lưu/xóa)

async function load(coll) {
  const snap = await getDocs(collection(db, coll));
  cache[coll] = snap.docs.map((d) => ({ ...d.data(), [ENTITIES[coll]?.id || "id"]: d.id }));
  cache[coll].sort((a, b) => String(a[ENTITIES[coll]?.id] ?? "").localeCompare(String(b[ENTITIES[coll]?.id] ?? "")));
  if (coll === "students") for (const s of cache.students) s.stage = stageOf(s);   // học viên cũ chưa có giai đoạn = đã chính thức
}
async function loadAccounts() { accounts = (await getDocs(collection(db, "users"))).docs.map((d) => ({ uid: d.id, ...d.data() })); }
const accountFor = (ent, id) => accounts.find((u) => u.role === ent.role && u[ent.role === "teacher" ? "teacherId" : ent.role === "student" ? "sc" : "agencyId"] === id);

// ---------- hiển thị bảng ----------
const display = (f, v) => {
  if (v == null || v === "") return "";
  if (f.type === "bool") return v ? "Có" : "Không";
  if (f.type === "tags") return Array.isArray(v) ? v.join(", ") : v;
  if (f.type === "teachers") return (Array.isArray(v) ? v : []).map(teacherName).join(", ");
  if (f.type === "select") { const o = (typeof f.options === "function" ? f.options() : f.options).find(([val]) => val === String(v)); return o ? o[1] : v; }
  return v;
};
// Cột hiển thị trong bảng của từng danh mục (giống file mẫu: cột tên in đậm kèm dòng phụ, nhãn trạng thái dạng pill)
const STATUS_PILL = { Active: ["Đang hoạt động", "emerald"], Hold: ["Tạm hoãn", "amber"], Inactive: ["Ngưng", "slate"] };
const statusPill = (v) => { const [t, k] = STATUS_PILL[v] || [v || "Đang hoạt động", v ? "slate" : "emerald"]; return pill(t, k); };
const SHIFT = { morning: "Sáng", afternoon: "Chiều tối", evening: "Chỉ tối", mixed: "Linh hoạt" };
const money = (n) => (n ? Number(n).toLocaleString("vi-VN") : "—");
const LIST = {
  teachers: { head: "Danh sách Giáo viên 1-1", desc: "Bấm vào tên giáo viên để xem danh sách học viên đang phụ trách", unit: "giáo viên", cols: [
    ["Giáo viên", (r, ent) => [nameLink(ent, r, r.name || r.teacherId), h("div", { class: "cell-sub" }, r.teacherId)]],
    ["Tài khoản đăng nhập", (r, ent, acc) => acc ? h("span", { class: "mono" }, acc.username) : h("span", { class: "note" }, "Chưa có")],
    ["Ca làm việc", (r) => r.shift ? pill(SHIFT[r.shift] || r.shift, "blue") : "—"],
    ["Đơn giá 25p / 50p / 100p", (r) => h("span", { class: "mono" }, `${money(r.rate25)} / ${money(r.rate50)} / ${money(r.rate100)}`)],
    ["Số HV phụ trách", (r, ent) => countPill(ent, r)],
    ["Trạng thái", (r) => statusPill(r.status)] ] },
  students: { head: "Danh sách Học viên 1-1", desc: "Bấm vào tên học viên để mở Hồ sơ lớp, báo cáo buổi và RC Evaluation", unit: "học viên", cols: [
    ["Học viên", (r, ent, acc) => [nameLink(ent, r, r.fullName || r.sc), h("div", { class: "cell-sub" }, [r.sc, acc?.username].filter(Boolean).join(" · "))]],
    ["Giai đoạn", (r) => isDemo(r) ? demoCell(r) : pill("Enrolled", "emerald")],
    ["Thời lượng", (r) => r.minutes ? h("span", { class: "mono" }, `${r.minutes} phút`) : h("span", { class: "note" }, "—")],
    ["Giáo viên", (r) => (r.teacherIds || []).map(teacherName).join(", ") || "—"],
    ["Agency", (r) => (cache.agencies || []).find((a) => a.agencyId === r.agencyId)?.name || r.agencyId || "—"],
    ["Link Meet", (r) => r.meetLink ? h("a", { href: r.meetLink, target: "_blank", rel: "noopener", class: "pill pill-blue" }, "Mở link") : h("span", { class: "note" }, "Chưa có")],
    ["Trạng thái", (r) => statusPill(r.status)] ] },
  agencies: { head: "Danh sách Agency đối tác", desc: "Bấm vào tên agency để xem toàn bộ học viên do agency giới thiệu", unit: "agency", cols: [
    ["Tên agency", (r, ent) => [nameLink(ent, r, r.name || r.agencyId), h("div", { class: "cell-sub" }, r.agencyId)]],
    ["Liên hệ", (r) => r.contact || "—"],
    ["Hoa hồng", (r) => pill(`${r.commissionRate ?? 15}%`, "amber", "mono")],
    ["Số học viên", (r, ent) => countPill(ent, r)] ] },
  courses: { head: "Danh sách Khóa học", desc: "Khóa học quyết định thang điểm Evaluation (CEFR 100 điểm hoặc IELTS band)", unit: "khóa", cols: [
    ["Khóa học", (r) => [h("div", { class: "cell-main" }, r.name || r.courseId), h("div", { class: "cell-sub mono" }, r.courseId)]],
    ["Thang điểm", (r) => pill(r.scale === "IELTS_BAND" ? "IELTS band" : "CEFR (100 điểm)", "blue")],
    ["Trạng thái", (r) => statusPill(r.status)] ] },
  materials: { head: "Kho Tài liệu giảng dạy", desc: "Giáo trình, slide, phiếu từ vựng và bài tập cho giáo viên và học viên", unit: "mục", cols: [
    ["Tiêu đề", (r) => [h("div", { class: "cell-main" }, r.title || r.materialId), h("div", { class: "cell-sub" }, [r.materialId, r.level].filter(Boolean).join(" · "))]],
    ["Phân loại", (r) => pill(r.type || "Tài liệu", "blue")],
    ["Khóa học", (r) => (cache.courses || []).find((c) => c.courseId === r.courseId)?.name || r.courseId || "Mọi khóa"],
    ["Trạng thái", (r) => r.forStudents ? pill("Học viên xem được", "emerald") : pill("Chỉ giáo viên", "slate")],
    ["Link", (r) => safeUrl(r.url) ? h("a", { href: r.url, target: "_blank", rel: "noopener", class: "btn btn-secondary btn-xs" }, "Mở") : "—"] ] },
  notices: { head: "Thông báo hệ thống", desc: "Thông báo gửi tới giáo viên, học viên và agency", unit: "mục", cols: [
    ["Tiêu đề", (r) => [h("div", { class: "cell-main" }, r.title || r.noticeId), h("div", { class: "cell-sub", style: "max-width:420px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis" }, r.content || "")]],
    ["Đối tượng", (r) => pill({ all: "Tất cả", teacher: "Giáo viên", student: "Học viên", agency: "Agency" }[r.target] || "Tất cả", "blue")],
    ["Ngày đăng", (r) => r.createdAt ? dmy(new Date(r.createdAt.seconds ? r.createdAt.seconds * 1000 : r.createdAt).toISOString().slice(0, 10)) : "—"],
    ["Trạng thái", (r) => r.active === false ? pill("Đã ẩn", "slate") : pill("Đang hiển thị", "emerald")] ] },
};
// Học viên demo: nhãn Demo kèm trạng thái lớp demo (chưa xếp / đã xếp / đã đổi lịch / đã hủy) và ngày giờ buổi demo.
const demoCell = (r) => { const st = demoStatusOf(r), [t, k] = DEMO_STATUS[st];
  return [pill("Demo", "amber"), h("div", { class: "cell-sub", "data-demo-status": st || "none" }, pill(t, k), st && st !== "cancelled" && r.demoAt ? ` ${dmy(r.demoAt.slice(0, 10))} ${r.demoAt.slice(11)}` : "")]; };
const demoActions = (r) => { const st = demoStatusOf(r), base = { db, dlg, student: r, teachers: cache.teachers || [], reload: render };
  return [st === "scheduled" || st === "rescheduled"
    ? h("button", { class: "btn btn-soft btn-xs", type: "button", "data-redemo": r.sc, onclick: () => openRescheduleDialog(base) }, "Đổi lịch demo")
    : h("button", { class: "btn btn-soft btn-xs", type: "button", "data-demo": r.sc, onclick: () => openDemoDialog(base) }, st === "cancelled" ? "Mở lại: tạo lớp demo" : "Tạo lớp demo"),
  st !== "cancelled" ? h("button", { class: "btn btn-danger-soft btn-xs", type: "button", "data-cancel-demo": r.sc, onclick: () => openCancelDemoDialog(base) }, "Hủy demo") : null]; };
const nameLink = (ent, r, text) => h("button", { type: "button", class: "name-link", "data-drill": r[ent.id], title: ent.coll === "students" ? "Mở hồ sơ lớp" : "Xem học viên", onclick: () => openDrill(ent, r) }, text);
const countPill = (ent, r) => h("button", { type: "button", class: "pill pill-blue", "data-count": r[ent.id], onclick: () => openDrill(ent, r) }, `${studentsOf(ent, r[ent.id]).length} học viên`);

// Trang danh mục (giáo viên, học viên, agency, khóa học, tài liệu, thông báo): hàng tìm kiếm + lọc, thẻ chứa bảng; bấm tên để mở hồ sơ hoặc ngăn kéo danh sách học viên
async function renderEntity(main, key, alive) {
  const ent = ENTITIES[key], list = LIST[key];
  await Promise.all([load(ent.coll), ent.coll === "students" ? Promise.all([load("agencies"), load("teachers"), load("courses")]) : null, ["teachers", "agencies"].includes(ent.coll) ? load("students") : null, ent.coll === "materials" ? load("courses") : null, ent.account ? loadAccounts() : null]);
  if (!alive()) return;
  if (["teachers", "students", "agencies"].includes(ent.coll)) shell.setBadge(ent.coll, badgeCount(ent.coll));
  const cols = ent.fields.filter((f) => !f.hide);
  const rows = cache[ent.coll];
  // bo loc: o tim kiem (khong dau) + moi truong dang chon (select) la mot bo loc, rieng hoc vien co loc theo giao vien
  const search = h("input", { type: "search", id: "tblSearch", class: "input-control", placeholder: "Tìm kiếm theo tên, mã, tài khoản..." });
  const filters = cols.filter((f) => f.type === "select").map((f) => { const opts = (typeof f.options === "function" ? f.options() : f.options).filter(([v]) => v !== "");
    return { f, el: h("select", { "data-filter": f.k, class: "input-control" }, h("option", { value: "" }, `${f.label}: tất cả`), opts.map(([v, l]) => h("option", { value: v }, l))) }; });
  const tfilter = ent.fields.some((f) => f.type === "teachers") ? h("select", { "data-filter": "teacherIds", class: "input-control" }, h("option", { value: "" }, "Giáo viên: tất cả"), (cache.teachers || []).map((t) => h("option", { value: t.teacherId }, t.name || t.teacherId))) : null;
  const tbody = h("tbody", {}), count = h("span", { class: "pill pill-slate", id: "tblCount" });
  const paint = () => {
    const q = normName(search.value);
    const vis = rows.filter((r) => (!q || normName([r[ent.id], ...cols.map((f) => display(f, r[f.k])), accountFor(ent, r[ent.id])?.username].join(" ")).includes(q))
      && filters.every(({ f, el }) => !el.value || String(r[f.k] ?? "") === el.value) && (!tfilter || !tfilter.value || (r.teacherIds || []).includes(tfilter.value)));
    count.textContent = vis.length === rows.length ? `${rows.length} ${list.unit}` : `Hiện ${vis.length}/${rows.length}`;
    tbody.replaceChildren(...(vis.length ? vis.map((r) => {
      const acc = ent.account ? accountFor(ent, r[ent.id]) : null;
      return h("tr", { "data-id": r[ent.id] }, list.cols.map(([, cell]) => h("td", {}, cell(r, ent, acc))),
        h("td", { class: "actions-cell" }, ent.coll === "students" && isDemo(r) ? [
            ...demoActions(r),
            h("button", { class: "btn btn-primary btn-xs", type: "button", "data-enroll": r[ent.id], onclick: () => openEnrollDialog({ db, dlg, student: r, teachers: cache.teachers || [], courses: cache.courses || [], reload: render }) }, "Chốt đăng ký")] : null,
          h("button", { class: "btn btn-secondary btn-xs", type: "button", onclick: () => openForm(ent, r) }, "Sửa"),
          ent.account ? h("button", { class: "btn btn-secondary btn-xs", type: "button", onclick: () => openAccount(ent, r, acc) }, acc ? "Đặt lại mật khẩu" : "Tạo tài khoản") : null,
          h("button", { class: "btn btn-danger-soft btn-xs", type: "button", "data-del": r[ent.id], onclick: () => openDelete(ent, r, acc) }, "Xóa")));
    }) : [h("tr", {}, h("td", { colspan: list.cols.length + 1, class: "table-empty" }, rows.length ? "Không có kết quả phù hợp bộ lọc." : "Chưa có dữ liệu. Bấm nút thêm ở góc phải để tạo mục đầu tiên."))]));
  };
  search.oninput = paint; for (const { el } of filters) el.onchange = paint; if (tfilter) tfilter.onchange = paint;
  main.append(
    h("div", { class: "page-toolbar" }, h("div", { class: "filter-group" }, search, filters.map((x) => x.el), tfilter),
      h("div", { class: "actions" }, ent.coll === "students" ? h("button", { class: "btn btn-secondary", type: "button", id: "importBtn", onclick: () => openImport({ db, h, dlg, reload: render }) }, "Nhập từ Excel/CSV") : null,
        h("button", { class: "btn btn-primary", type: "button", id: "add", onclick: () => openForm(ent) }, ent.account ? `+ Tạo tài khoản ${ent.title}` : ent.coll === "notices" ? "+ Tạo thông báo" : `+ Thêm ${ent.title.toLowerCase()}`))),
    h("div", { class: "card", "data-entity": ent.title }, h("div", { class: "card-header" }, h("div", { class: "card-text" }, h("h3", { class: "card-title" }, list.head), h("div", { class: "card-desc" }, list.desc)), count),
      h("div", { class: "table-wrap" }, h("table", { class: "data-table" }, h("thead", {}, h("tr", {}, list.cols.map(([label]) => h("th", {}, label)), h("th", { class: "right" }, ent.account ? "Tài khoản" : "Thao tác"))), tbody))));
  paint();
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
      h("div", { class: "modal-header" }, h("div", {}, h("h3", { class: "modal-title" }, `Học viên của ${ent.coll === "teachers" ? "giáo viên" : "agency"} ${r.name || id}`), h("p", { class: "note" }, `${list.length} học viên`)), h("button", { class: "btn btn-xs btn-secondary", type: "button", id: "rosterClose", onclick: close }, "✕")),
      h("div", { class: "modal-body", style: "flex:1;overflow:auto" }, list.length ? list.map((s) => h("div", { class: "action-item", "data-roster-sc": s.sc },
        h("div", {}, h("a", { class: "link-entity", href: "#", onclick: (e) => { e.preventDefault(); open(s.sc); } }, s.fullName || s.sc), h("div", { class: "note" }, [s.sc, courseOf[s.sc], ent.coll === "agencies" ? (s.teacherIds || []).map(teacherName).join(", ") : s.agencyId].filter(Boolean).join(" · "))),
        h("button", { class: "btn btn-soft btn-xs", type: "button", onclick: () => open(s.sc) }, "Mở hồ sơ lớp"))) : h("p", { class: "note" }, "Chưa có học viên nào được gán.")),
      h("div", { class: "modal-footer" }, h("button", { class: "btn btn-secondary", type: "button", onclick: close }, "Đóng"))));
  document.body.append(back);
}

// ---------- form thêm/sửa ----------
function openForm(ent, row) {
  const editing = !!row, msg = h("div", { class: "msg err", role: "alert" });
  const inputs = {};
  const form = h("form", { method: "dialog" }, h("h3", {}, `${editing ? "Sửa" : "Thêm"} ${ent.title.toLowerCase()}`),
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
          [...sel].filter((id) => !(cache.teachers || []).some((t) => t.teacherId === id)).map((id) => h("label", { class: "inline" }, h("input", { type: "checkbox", value: id, checked: true }), ` ${id} (không còn trong danh sách)`)));
      }
      else { input = h("input", { type: f.type === "number" ? "number" : "text", step: f.type === "number" ? "any" : null, value: val ?? "", required: !!f.req, disabled: editing && f.k === ent.id }); }
      inputs[f.k] = input;
      return [h("label", {}, f.label), input];
    }),
    msg,
    h("div", { class: "row" }, h("button", { type: "button", class: "s", onclick: () => dlg.close() }, "Hủy"), h("button", { type: "submit", class: "p" }, "Lưu")));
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
    if (ent.coll === "materials" && !/^https:\/\/\S+$/.test(data.url || "")) { msg.textContent = "Link phải bắt đầu bằng https:// và không có khoảng trắng."; return; }
    if (ent.coll === "notices" && !editing) data.createdAt = Date.now();
    const id = String(data[ent.id] ?? row?.[ent.id] ?? "").trim();
    if (!id || /[\/\s]/.test(id)) { msg.textContent = "Mã không được để trống, không chứa khoảng trắng hoặc dấu /."; return; }
    if (!editing && cache[ent.coll].some((r) => r[ent.id] === id)) { msg.textContent = "Mã này đã tồn tại."; return; }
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
    catch (err) { msg.textContent = "Không lưu được: " + (err.code || err.message); }
  });
  dlg.replaceChildren(form); dlg.showModal();
  if (editing && ent.coll === "students") appendStudentInfo(form, row);
}

// Trạng thái gói học: Đang diễn ra (On Going) / Tạm dừng (Hold) / Dừng (End) / Hủy. Đổi là lưu ngay.
function pkgSelect(e) {
  const cur = pkgStatus(e.status), known = PACKAGE_STATUSES.some(([v]) => v === cur);
  const sel = h("select", { class: "input-control", "data-pkg": e.id, "aria-label": "Trạng thái gói học" }, known ? null : h("option", { value: cur }, cur), PACKAGE_STATUSES.map(([v, l]) => h("option", { value: v, selected: v === cur }, l)));
  sel.onchange = async () => {
    sel.disabled = true;
    try { await setDoc(doc(db, "enrollments", e.id), { status: sel.value, statusAt: Date.now() }, { merge: true }); e.status = sel.value; toast("Đã đổi trạng thái gói học"); }
    catch (err) { sel.value = pkgStatus(e.status); toast("Không lưu được: " + (err.code || err.message)); }
    sel.disabled = false;
  };
  return sel;
}
// Gói học và lịch tuần (chỉ đọc) của học viên, lấy từ enrollments và lưới lịch (khớp theo tên).
async function appendStudentInfo(form, row) {
  const box = h("div", { class: "info", id: "stuInfo" }, h("p", { class: "note" }, "Đang tải gói học và lịch tuần..."));
  form.insertBefore(box, form.querySelector(".msg"));
  try {
    const [en, sch] = await Promise.all([getDocs(query(collection(db, "enrollments"), where("sc", "==", row.sc))), getDocs(collection(db, "schedule"))]);
    const all = Object.fromEntries(sch.docs.map((d) => [d.id, d.data().cells || {}]));
    const pk = rowsOf(en).sort((a, b) => String(b.startDate).localeCompare(String(a.startDate)));
    const slots = slotsForName(all, row.fullName);
    box.replaceChildren(
      h("h4", {}, `Gói học (${pk.length})`),
      pk.length ? h("table", { class: "mini" }, pk.map((e) => h("tr", {}, h("td", {}, e.courseId || "?"), h("td", {}, e.kind || ""), h("td", {}, teacherName(e.teacherId) || e.teacherName || ""), h("td", {}, `${e.startDate || "?"} → ${e.endDate || "?"}`), h("td", {}, e.sessions ? `${e.sessions} buổi` : ""), h("td", {}, pkgSelect(e)), h("td", { class: "note" }, [(e.flags || []).length ? "cần kiểm" : "", isOverdueOngoing(e, todayIso()) ? " đã qua ngày kết thúc" : ""].join(""))))) : h("p", { class: "note" }, "Chưa có gói học."),
      h("h4", {}, "Lịch tuần trên lưới (chỉ xem, sửa ở tab Lịch giáo viên)"),
      slots.length ? h("ul", {}, slots.map((x) => h("li", {}, `${DAYS[x.day]} ${x.from}-${x.to} · ${teacherName(x.teacherId)}`))) : h("p", { class: "note" }, "Chưa thấy tên học viên này trên lưới lịch (khớp theo họ tên)."));
  } catch (e) { box.replaceChildren(h("p", { class: "msg err" }, "Không tải được: " + (e.code || e.message))); }
}

// ---------- xóa (kèm chuyển sang mục khác nếu đang được dùng) ----------
const refOf = { agencies: { students: "agencyId", enrollments: "agencyId", billing: "agencyId", tuition: "agencyId" }, courses: { enrollments: "courseId" }, teachers: { enrollments: "teacherId" } };
const countWhere = async (coll, field, op, val) => (await getDocs(query(collection(db, coll), where(field, op, val)))).size;
async function openDelete(ent, row, acc) {
  const id = row[ent.id], label = row.name || row.fullName || id, msg = h("div", { class: "msg", role: "status" });
  const body = h("div", {}, h("p", { class: "note" }, "Đang kiểm tra dữ liệu liên quan..."));
  dlg.replaceChildren(h("h3", {}, `Xóa ${ent.title.toLowerCase()}: ${label}`), body, msg); dlg.showModal();
  try {
    const uses = [];   // [mo ta, so luong]
    if (ent.coll === "agencies") { uses.push(["học viên", await countWhere("students", "agencyId", "==", id)], ["gói học", await countWhere("enrollments", "agencyId", "==", id)]); }
    if (ent.coll === "courses") uses.push(["gói học", await countWhere("enrollments", "courseId", "==", id)]);
    if (ent.coll === "teachers") {
      uses.push(["gói học", await countWhere("enrollments", "teacherId", "==", id)], ["học viên đang gắn giáo viên này", await countWhere("students", "teacherIds", "array-contains", id)]);
      const sd = await getDoc(doc(db, "schedule", id)); uses.push(["ô trên lưới lịch", Object.keys(sd.data()?.cells || {}).length]);
    }
    let pkgs = 0;
    if (ent.coll === "students") { pkgs = await countWhere("enrollments", "sc", "==", id); uses.push(["gói học (sẽ bị xóa theo)", pkgs], ["bản ghi thu tiền (sẽ bị xóa theo)", await countWhere("billing", "sc", "==", id)]); }
    const used = uses.filter(([, n]) => n > 0), hard = used.filter(([t]) => !t.startsWith("ô trên lưới"));
    const needsTarget = ent.coll !== "students" && hard.length > 0, offerTarget = ent.coll !== "students" && used.length > 0;   // lich luoi: chuyen sang GV khac la tuy chon
    const others = (cache[ent.coll] || []).filter((r) => r[ent.id] !== id);
    const target = h("select", { id: "delTarget" }, h("option", { value: "" }, "— chọn —"), others.map((r) => h("option", { value: r[ent.id] }, `${r.name || r.fullName} (${r[ent.id]})`)));
    const ok = h("input", { type: "checkbox", id: "delOk" });
    const go = h("button", { type: "button", class: "p danger", id: "delGo" }, "Xóa");
    body.replaceChildren(...[
      used.length ? h("p", {}, "Đang được dùng bởi: ", used.map(([t, n]) => `${n} ${t}`).join(", "), ".") : h("p", {}, "Không có dữ liệu nào đang dùng mục này."),
      offerTarget ? [h("label", {}, `Chuyển các dữ liệu trên sang ${ent.title.toLowerCase()} khác trước khi xóa ${needsTarget ? "(bắt buộc)" : "(không bắt buộc; để trống thì lịch trên lưới bị xóa theo)"}`), target] : null,
      acc ? h("p", { class: "note" }, `Tài khoản đăng nhập "${acc.username}" cũng sẽ bị xóa.`) : null,
      h("label", { class: "inline" }, ok, " Tôi hiểu việc xóa không thể hoàn tác."),
      h("div", { class: "row" }, h("button", { type: "button", class: "s", onclick: () => dlg.close() }, "Hủy"), go)].flat().filter(Boolean));
    go.onclick = async () => {
      if (!ok.checked) { msg.className = "msg err"; msg.textContent = "Hãy tích ô xác nhận."; return; }
      if (needsTarget && !target.value) { msg.className = "msg err"; msg.textContent = "Hãy chọn mục để chuyển dữ liệu sang."; return; }
      go.disabled = true; msg.className = "msg"; msg.textContent = "Đang xóa...";
      try {
        const note = await doDelete(ent, id, target.value, acc); await render();
        if (note) { msg.className = "msg err"; msg.textContent = note; go.remove(); } else dlg.close();
      }
      catch (e) { msg.className = "msg err"; msg.textContent = "Không xóa được: " + (e.code || e.message); go.disabled = false; }
    };
  } catch (e) { body.replaceChildren(h("p", { class: "msg err" }, "Không kiểm tra được: " + (e.code || e.message))); }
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
  if (acc) { try { await adminApi("/api/users/delete", { uid: acc.uid }); } catch (e) { note = `Dữ liệu đã xóa, nhưng tài khoản đăng nhập "${acc.username}" chưa xóa được (${e.message}). Nếu báo "Không tìm thấy", Worker cần được cập nhật bản mới.`; } }
  await commitOps(ops);
  return note;
}

// ---------- tạo tài khoản / đặt lại mật khẩu (qua Worker) ----------
const adminApi = (path, body) => callApi(auth.currentUser, path, body, { refreshToken: true });
function openAccount(ent, row, acc) {
  const id = row[ent.id], pw = genPassword(), msg = h("div", { class: "msg", role: "status" });
  const username = h("input", { value: acc?.username || String(id).toLowerCase(), disabled: !!acc, required: true });
  const password = h("input", { value: pw, required: true });
  const submit = h("button", { type: "submit", class: "p" }, acc ? "Đặt lại" : "Tạo tài khoản");
  const form = h("form", { method: "dialog" },
    h("h3", {}, `${acc ? "Đặt lại mật khẩu" : "Tạo tài khoản"}: ${row.name || row.fullName || id}`),
    h("label", {}, "Tên đăng nhập (chữ thường, số, . _ -)"), username,
    h("label", {}, "Mật khẩu tạm (người dùng bắt buộc đổi ở lần đăng nhập đầu)"), password, msg,
    h("div", { class: "row" }, h("button", { type: "button", class: "s", onclick: () => dlg.close() }, "Đóng"), submit));
  form.addEventListener("submit", async (e) => {
    e.preventDefault(); submit.disabled = true; msg.className = "msg"; msg.textContent = "Đang xử lý...";
    try {
      if (acc) await adminApi("/api/users/reset", { uid: acc.uid, password: password.value });
      else {
        const body = { username: username.value, password: password.value, role: ent.role, displayName: row.name || row.fullName || id };
        body[ent.role === "teacher" ? "teacherId" : ent.role === "student" ? "sc" : "agencyId"] = id;
        await adminApi("/api/users/create", body);
      }
      msg.className = "msg ok";
      msg.replaceChildren("Xong. Gửi cho người dùng: tên đăng nhập ", h("code", {}, username.value.trim().toLowerCase()), " và mật khẩu tạm ", h("code", {}, password.value), ".");
      submit.remove(); await loadAccounts();
    } catch (err) { msg.className = "msg err"; msg.textContent = err.message; submit.disabled = false; }
  });
  dlg.replaceChildren(form); dlg.showModal();
}

const ENTITY_TITLES = { teachers: "Quản lý Giáo viên", students: "Quản lý Học viên", agencies: "Quản lý Agency đối tác", courses: "Quản lý Khóa học", materials: "Quản lý Tài liệu học tập", notices: "Quản lý Thông báo hệ thống" };
export const entityPage = (key) => ({ key: key, label: ENTITIES[key].title, title: ENTITY_TITLES[key], crumb: "Quản lý / " + ENTITIES[key].title, badgeKind: "slate", refresh: true, render: (el, api, alive) => { shell = api; return renderEntity(el, key, alive); } });
// Số giáo viên / học viên / agency trên menu
export function loadCounts(api) {
  shell = api;
  Promise.all(["teachers", "students", "agencies"].map((c) => load(c).then(() => shell.setBadge(c, badgeCount(c))))).catch(() => {});
}
