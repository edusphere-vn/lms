// Trang "Hồ sơ học viên" của admin: danh sách lọc được, hàng chờ duyệt đánh giá cuối RC, và hồ sơ lớp mở ngay trong trang (General, RC1-n, Evaluation).
// Từ nơi khác (bảng Học viên, ngăn kéo giáo viên / agency) gọi requestOpen(sc) rồi chuyển sang trang này.
import { collection, getDocs, getDoc, query, where, updateDoc, doc } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";
import { auth } from "./firebase.js";
import { normName } from "./grid-core.js";
import { mountDossier } from "./dossier.js";
import { evalId, kindOf } from "./eval-core.js";
import { h, dmy, pill } from "./dom.js";

const docs = async (q) => (await getDocs(q)).docs.map((d) => ({ id: d.id, ...d.data() }));
let wanted = null;
export const requestOpen = (sc) => { wanted = sc; };

export async function renderDossiers(main, { db, alive = () => true, setBadge = () => {} }) {
  const [ts, ss, es, subs] = await Promise.all([getDocs(collection(db, "teachers")), getDocs(collection(db, "students")), getDocs(collection(db, "enrollments")), docs(query(collection(db, "evaluations"), where("status", "==", "Submitted")))]);
  if (!alive()) return;
  const teachers = Object.fromEntries(ts.docs.map((d) => [d.id, d.data().name || d.id]));
  const students = ss.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (a.fullName || a.id).localeCompare(b.fullName || b.id));
  const byId = Object.fromEntries(students.map((s) => [s.id, s]));
  const enrolls = es.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (a.startDate || "").localeCompare(b.startDate || ""));
  const courseOf = {}; for (const e of enrolls) courseOf[e.sc] = e;
  let queue = subs;

  // mở hồ sơ lớp của một học viên ngay trong trang
  const open = async (sc) => {
    const [sessions, evaluations] = await Promise.all([docs(query(collection(db, "sessions"), where("scs", "array-contains", sc))), docs(query(collection(db, "evaluations"), where("sc", "==", sc)))]);
    if (!alive()) return;
    const box = h("div", {});
    main.replaceChildren(h("div", { class: "bar" }, h("h2", {}, "Hồ sơ học viên")), box);
    mountDossier({ db, user: auth.currentUser, role: "admin", students: byId, sessions, courseOf: { ...courseOf }, evaluations, teachers, onChange: () => {} }, [sc], box, { head: true, closeLabel: "← Danh sách", onClose: back });
  };
  const back = async () => { wanted = null; main.replaceChildren(); await renderDossiers(main, { db, alive, setBadge }); };

  const qbox = h("div", { class: "card", id: "evalQueue" });
  const paintQueue = () => {
    setBadge("dossiers", queue.length);
    qbox.replaceChildren(h("div", { class: "card-header" }, h("div", {}, h("h3", { class: "card-title" }, `Đánh giá chờ duyệt (${queue.length})`), h("p", { class: "card-subtitle" }, "Giáo viên đã gửi, duyệt xong học viên và agency mới thấy"))),
      h("div", { class: "card-body action-list" }, queue.length ? queue.sort((a, b) => (a.date || "").localeCompare(b.date || "")).map((e) => h("div", { class: "eval-pending-card", "data-eval": e.id },
        h("div", { style: "display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center" }, h("div", {}, h("a", { class: "link-entity", href: "#", onclick: (ev) => { ev.preventDefault(); open(e.sc); } }, byId[e.sc]?.fullName || e.sc),
          h("span", { class: "note", style: "margin-left:8px" }, `${e.kind || kindOf(e.rcNo)} · ${dmy(e.date)} · ${teachers[e.teacherId] || e.teacherId || ""}`)), pill(`${e.total ?? ""}${e.level ? " · " + e.level : ""}`, "amber")),
        h("div", { class: "page-actions" }, h("button", { class: "btn btn-soft btn-xs", type: "button", onclick: () => open(e.sc) }, "Xem hồ sơ"),
          h("button", { class: "btn btn-emerald btn-xs", type: "button", "data-approve": e.id, onclick: async (ev) => { ev.target.disabled = true; try { await updateDoc(doc(db, "evaluations", e.id || evalId(e.sc, e.rcNo)), { status: "Approved" }); queue = queue.filter((x) => x.id !== e.id); paintQueue(); } catch (err) { ev.target.disabled = false; ev.target.textContent = "Lỗi: " + (err.code || err.message); } } }, "Duyệt và công bố")))) : h("p", { class: "note" }, "Không có đánh giá nào đang chờ duyệt.")));
  };

  const search = h("input", { type: "search", id: "dsSearch", class: "input-control", placeholder: "Tên hoặc mã học viên", style: "width:240px" });
  const uniq = (xs) => [...new Set(xs.filter(Boolean))].sort();
  const sel = (id, label, opts) => h("select", { id, style: "width:auto" }, h("option", { value: "" }, label), opts.map(([v, l]) => h("option", { value: v }, l)));
  const tsel = sel("dsTeacher", "Mọi giáo viên", Object.entries(teachers).sort((a, b) => a[1].localeCompare(b[1]))), csel = sel("dsCourse", "Mọi khóa", uniq(enrolls.map((e) => e.courseId)).map((c) => [c, c])), asel = sel("dsAgency", "Mọi agency", uniq(students.map((s) => s.agencyId)).map((a) => [a, a]));
  const count = h("span", { class: "note", id: "dsCount" }), tbody = h("tbody", {});
  const paint = () => {
    const q = normName(search.value), rows = students.filter((s) => (!q || normName(`${s.fullName || ""} ${s.id}`).includes(q)) && (!tsel.value || (s.teacherIds || []).includes(tsel.value)) && (!csel.value || courseOf[s.id]?.courseId === csel.value) && (!asel.value || s.agencyId === asel.value));
    count.textContent = `${rows.length}/${students.length} học viên`;
    if (!rows.length) { tbody.replaceChildren(h("tr", {}, h("td", { colspan: "6", class: "note" }, "Không có học viên nào."))); return; }
    tbody.replaceChildren(...rows.slice(0, 300).map((s) => h("tr", { "data-sc": s.id }, h("td", {}, h("button", { type: "button", class: "linkbtn", onclick: () => open(s.id) }, s.fullName || s.id)), h("td", {}, s.id), h("td", {}, courseOf[s.id]?.courseId || ""), h("td", {}, (s.teacherIds || []).map((t) => teachers[t] || t).join(", ")), h("td", {}, s.agencyId || ""),
      h("td", { class: "act" }, h("button", { class: "btn btn-soft btn-xs", type: "button", "data-open": s.id, onclick: () => open(s.id) }, "Mở hồ sơ")))));
  };
  for (const el of [tsel, csel, asel]) el.onchange = paint; search.oninput = paint;
  main.replaceChildren(h("div", { class: "bar" }, h("h2", {}, "Hồ sơ học viên"), count), qbox,
    h("div", { class: "card" }, h("div", { class: "toolbar-row", style: "padding:14px 16px" }, h("div", { class: "filter-group" }, search, tsel, csel, asel)),
      h("div", { class: "table-wrap" }, h("table", { class: "data-table" }, h("thead", {}, h("tr", {}, ["Học viên", "Mã", "Khóa", "Giáo viên", "Agency", ""].map((t) => h("th", {}, t)))), tbody))));
  paintQueue(); paint();
  if (wanted) { const sc = wanted; wanted = null; await open(sc); }
}
