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
    const pick = h("select", { class: "input-control", id: "dsPick", style: "width:auto;min-width:240px", onchange: () => open(pick.value) }, students.map((x) => h("option", { value: x.id, selected: x.id === sc }, `${x.fullName || x.id} (${x.id}${courseOf[x.id]?.courseId ? " · " + courseOf[x.id].courseId : ""})`)));
    main.replaceChildren(h("div", { class: "page-toolbar" }, h("div", { class: "filter-group" }, h("button", { class: "btn btn-secondary btn-xs", type: "button", onclick: back }, "← Danh sách"), h("b", { style: "margin-left:6px" }, "Đang xem hồ sơ:"), pick)), box);
    mountDossier({ db, user: auth.currentUser, role: "admin", students: byId, sessions, courseOf: { ...courseOf }, evaluations, teachers, onChange: () => {} }, [sc], box, { head: true, closeLabel: "← Danh sách", onClose: back });
  };
  const back = async () => { wanted = null; main.replaceChildren(); await renderDossiers(main, { db, alive, setBadge }); };

  const qbox = h("div", { class: "card", id: "evalQueue" });
  const paintQueue = () => {
    setBadge("dossiers", queue.length);
    qbox.replaceChildren(h("div", { class: "card-header" }, h("div", { class: "card-text" }, h("h3", { class: "card-title" }, "Đánh giá chờ duyệt (RC Evaluation)"), h("div", { class: "card-desc" }, "Giáo viên đã nộp sau khi đủ 10 buổi RC. Duyệt để học viên và agency xem.")), pill(`${queue.length} chờ duyệt`, queue.length ? "amber" : "slate")),
      h("div", { class: "card-body action-list" }, queue.length ? queue.sort((a, b) => (a.date || "").localeCompare(b.date || "")).map((e) => h("div", { class: "eval-pending-card", "data-eval": e.id },
        h("div", { style: "display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center" }, h("div", {}, h("a", { class: "link-entity", href: "#", onclick: (ev) => { ev.preventDefault(); open(e.sc); } }, byId[e.sc]?.fullName || e.sc),
          h("span", { class: "note", style: "margin-left:8px" }, `${e.kind || kindOf(e.rcNo)} · ${dmy(e.date)} · ${teachers[e.teacherId] || e.teacherId || ""}`)), pill(`${e.total ?? ""}${e.level ? " · " + e.level : ""}`, "amber")),
        h("div", { class: "page-actions" }, h("button", { class: "btn btn-soft btn-xs", type: "button", onclick: () => open(e.sc) }, "Xem hồ sơ"),
          h("button", { class: "btn btn-emerald btn-xs", type: "button", "data-approve": e.id, onclick: async (ev) => { ev.target.disabled = true; try { await updateDoc(doc(db, "evaluations", e.id || evalId(e.sc, e.rcNo)), { status: "Approved" }); queue = queue.filter((x) => x.id !== e.id); paintQueue(); } catch (err) { ev.target.disabled = false; ev.target.textContent = "Lỗi: " + (err.code || err.message); } } }, "Duyệt và công bố")))) : h("p", { class: "note" }, "Không có đánh giá nào đang chờ duyệt.")));
  };

  const search = h("input", { type: "search", id: "dsSearch", class: "input-control", placeholder: "Tên hoặc mã học viên", style: "width:240px" });
  const uniq = (xs) => [...new Set(xs.filter(Boolean))].sort();
  const sel = (id, label, opts) => h("select", { id, class: "input-control" }, h("option", { value: "" }, label), opts.map(([v, l]) => h("option", { value: v }, l)));
  const tsel = sel("dsTeacher", "Mọi giáo viên", Object.entries(teachers).sort((a, b) => a[1].localeCompare(b[1]))), csel = sel("dsCourse", "Mọi khóa", uniq(enrolls.map((e) => e.courseId)).map((c) => [c, c])), asel = sel("dsAgency", "Mọi agency", uniq(students.map((s) => s.agencyId)).map((a) => [a, a]));
  const count = h("span", { class: "pill pill-slate", id: "dsCount" }), tbody = h("tbody", {});
  const paint = () => {
    const q = normName(search.value), rows = students.filter((s) => (!q || normName(`${s.fullName || ""} ${s.id}`).includes(q)) && (!tsel.value || (s.teacherIds || []).includes(tsel.value)) && (!csel.value || courseOf[s.id]?.courseId === csel.value) && (!asel.value || s.agencyId === asel.value));
    count.textContent = `${rows.length}/${students.length} học viên`;
    if (!rows.length) { tbody.replaceChildren(h("tr", {}, h("td", { colspan: "5", class: "table-empty" }, "Không có học viên nào."))); return; }
    tbody.replaceChildren(...rows.slice(0, 300).map((s) => h("tr", { "data-sc": s.id },
      h("td", {}, h("button", { type: "button", class: "name-link", onclick: () => open(s.id) }, s.fullName || s.id), h("div", { class: "cell-sub mono" }, s.id)),
      h("td", {}, courseOf[s.id]?.courseId ? pill(courseOf[s.id].courseId, "blue") : "—"),
      h("td", {}, (s.teacherIds || []).map((t) => teachers[t] || t).join(", ") || "—"), h("td", {}, s.agencyId || "—"),
      h("td", { class: "actions-cell" }, h("button", { class: "btn btn-soft btn-xs", type: "button", "data-open": s.id, onclick: () => open(s.id) }, "Mở hồ sơ")))));
  };
  for (const el of [tsel, csel, asel]) el.onchange = paint; search.oninput = paint;
  const quick = h("select", { class: "input-control", style: "width:auto;min-width:220px", onchange: () => quick.value && open(quick.value) }, h("option", { value: "" }, "Mở nhanh hồ sơ..."), students.map((x) => h("option", { value: x.id }, `${x.fullName || x.id} (${x.id})`)));
  main.replaceChildren(h("div", { class: "page-toolbar" }, h("div", { class: "filter-group" }, search, tsel, csel, asel), h("div", { class: "actions" }, quick)),
    h("div", { class: "overview-split", style: "grid-template-columns:minmax(0,1.6fr) minmax(0,1fr);align-items:start" },
      h("div", { class: "card" }, h("div", { class: "card-header" }, h("div", { class: "card-text" }, h("h3", { class: "card-title" }, "Danh sách hồ sơ học viên"), h("div", { class: "card-desc" }, "Bấm tên học viên để mở Hồ sơ lớp: General, RC 1-n và Evaluation")), count),
        h("div", { class: "table-wrap" }, h("table", { class: "data-table" }, h("thead", {}, h("tr", {}, ["Học viên", "Khóa", "Giáo viên", "Agency", ""].map((t) => h("th", {}, t)))), tbody))),
      qbox));
  paintQueue(); paint();
  if (wanted) { const sc = wanted; wanted = null; await open(sc); }
}
