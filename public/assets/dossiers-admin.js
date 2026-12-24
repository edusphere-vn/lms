// Trang "Hồ sơ học viên" của admin: danh sách lọc được, hàng chờ duyệt đánh giá cuối RC, và hồ sơ lớp mở ngay trong trang (General, RC1-n, Evaluation).
// Từ nơi khác (bảng Học viên, ngăn kéo giáo viên / agency) gọi requestOpen(sc) rồi chuyển sang trang này.
import { auth, collection, getDocs, query, where } from "./firebase.js";
import { normName } from "./grid-core.js";
import { mountDossier } from "./dossier.js";
import { approvalQueue } from "./approvals.js";
import { docs, rowsOf, latestEnrollment } from "./data.js";
import { h, pill } from "./dom.js";
import { icon } from "./icons.js";

let wanted = null;
export const requestOpen = (sc) => { wanted = sc; };

export async function renderDossiers(main, { db, alive = () => true, setBadge = () => {} }) {
  const [ts, ss, es, subs] = await Promise.all([getDocs(collection(db, "teachers")), getDocs(collection(db, "students")), getDocs(collection(db, "enrollments")), docs(query(collection(db, "evaluations"), where("status", "==", "Submitted")))]);
  if (!alive()) return;
  const teachers = Object.fromEntries(ts.docs.map((d) => [d.id, d.data().name || d.id]));
  const students = rowsOf(ss).sort((a, b) => (a.fullName || a.id).localeCompare(b.fullName || b.id));
  const byId = Object.fromEntries(students.map((s) => [s.id, s]));
  const enrolls = rowsOf(es), courseOf = latestEnrollment(enrolls);

  // mở hồ sơ lớp của một học viên ngay trong trang
  const open = async (sc) => {
    const [sessions, evaluations] = await Promise.all([docs(query(collection(db, "sessions"), where("scs", "array-contains", sc))), docs(query(collection(db, "evaluations"), where("sc", "==", sc)))]);
    if (!alive()) return;
    const box = h("div", {});
    main.replaceChildren(box);
    mountDossier({ db, user: auth.currentUser, role: "admin", students: byId, sessions, courseOf: { ...courseOf }, evaluations, teachers, onChange: () => {} }, [sc], box, { head: true, closeLabel: [icon("left"), "All students"], onClose: back });
  };
  const back = async () => { wanted = null; main.replaceChildren(); await renderDossiers(main, { db, alive, setBadge }); };

  const qbox = approvalQueue({ db, id: "evalQueue", evals: subs, studentName: (sc) => byId[sc]?.fullName || sc, teacherName: (id) => teachers[id] || id || "", open: (sc) => open(sc), onCount: (n) => setBadge("dossiers", n) });

  const search = h("input", { type: "search", id: "dsSearch", class: "input-control", placeholder: "Student name or code" });
  const uniq = (xs) => [...new Set(xs.filter(Boolean))].sort();
  const sel = (id, label, opts) => h("select", { id, class: "input-control", "aria-label": label.replace("All ", "Filter by ") }, h("option", { value: "" }, label), opts.map(([v, l]) => h("option", { value: v }, l)));
  const tsel = sel("dsTeacher", "All teachers", Object.entries(teachers).sort((a, b) => a[1].localeCompare(b[1]))), csel = sel("dsCourse", "All courses", uniq(enrolls.map((e) => e.courseId)).map((c) => [c, c])), asel = sel("dsAgency", "All agencies", uniq(students.map((s) => s.agencyId)).map((a) => [a, a]));
  const count = h("span", { class: "pill pill-slate", id: "dsCount" }), tbody = h("tbody", {});
  const paint = () => {
    const q = normName(search.value), rows = students.filter((s) => (!q || normName(`${s.fullName || ""} ${s.id}`).includes(q)) && (!tsel.value || (s.teacherIds || []).includes(tsel.value)) && (!csel.value || courseOf[s.id]?.courseId === csel.value) && (!asel.value || s.agencyId === asel.value));
    count.textContent = `${rows.length} of ${students.length} students`;
    if (!rows.length) { tbody.replaceChildren(h("tr", {}, h("td", { colspan: "5", class: "table-empty" }, "No students."))); return; }
    tbody.replaceChildren(...rows.slice(0, 300).map((s) => h("tr", { "data-sc": s.id },
      h("td", {}, h("button", { type: "button", class: "name-link", onclick: () => open(s.id) }, s.fullName || s.id), h("div", { class: "cell-sub mono" }, s.id)),
      h("td", {}, courseOf[s.id]?.courseId ? pill(courseOf[s.id].courseId, "blue") : "—"),
      h("td", {}, (s.teacherIds || []).map((t) => teachers[t] || t).join(", ") || "—"), h("td", {}, s.agencyId || "—"),
      h("td", { class: "actions-cell" }, h("button", { class: "btn btn-soft btn-xs", type: "button", "data-open": s.id, onclick: () => open(s.id) }, "Open report")))));
  };
  for (const el of [tsel, csel, asel]) el.onchange = paint; search.oninput = paint;
  main.replaceChildren(h("div", { class: "page-toolbar" }, h("div", { class: "filter-group" }, search, tsel, csel, asel)),
    h("div", { class: "overview-split wide-left" },
      h("div", { class: "card" }, h("div", { class: "card-header" }, h("div", { class: "card-text" }, h("h2", { class: "card-title" }, "Student reports"), h("div", { class: "card-desc" }, "Click a student to open their report: General, RC1..n and tests")), count),
        h("div", { class: "table-wrap" }, h("table", { class: "data-table" }, h("thead", {}, h("tr", {}, ["Student", "Course", "Teacher", "Agency", "Actions"].map((t) => h("th", {}, t)))), tbody))),
      qbox));
  paint();
  if (wanted) { const sc = wanted; wanted = null; await open(sc); }
}
