// Tab "Buổi học": admin xem buổi học và báo cáo, lọc theo giáo viên, học viên, ngày, trạng thái.
import { collection, getDocs, query, where, updateDoc, doc } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";
import { normName } from "./grid-core.js";
import { filterSessions, sessionStatus } from "./sessions-filter.js";
import { h, dmy, iso, toast, pill, endTime } from "./dom.js";
import { auth } from "./firebase.js";
import { refreshRc, STATUSES } from "./dossier.js";
import { requestOpen } from "./dossiers-admin.js";

const STAT = { Present: "Có mặt", Absent: "Vắng", Cancelled: "Hủy", "": "Chưa điểm danh", mixed: "Hỗn hợp" };

export async function renderSessions(main, { db, alive = () => true, go = () => {} }) {
  const [ts, ss] = await Promise.all([getDocs(collection(db, "teachers")), getDocs(collection(db, "students"))]);
  if (!alive()) return;
  const teachers = ts.docs.map((d) => ({ id: d.id, name: d.data().name || d.id })), names = Object.fromEntries(ss.docs.map((d) => [d.id, d.data().fullName || d.id]));
  const today = new Date(), from0 = new Date(today); from0.setDate(from0.getDate() - ((today.getDay() + 6) % 7)); const to0 = new Date(from0); to0.setDate(to0.getDate() + 6);
  const inp = (id, type, v, extra = {}) => h("input", { id, type, value: v, class: "input-control", style: "width:auto", ...extra });
  const from = inp("seFrom", "date", iso(from0), { title: "Từ ngày" }), to = inp("seTo", "date", iso(to0), { title: "Đến ngày" }), stu = inp("seStudent", "search", "", { placeholder: "Tên hoặc mã học viên" });
  const tsel = h("select", { id: "seTeacher", class: "input-control" }, h("option", { value: "" }, "Tất cả giáo viên"), teachers.map((t) => h("option", { value: t.id }, t.name)));
  const ssel = h("select", { id: "seStatus", class: "input-control" }, [["", "Tất cả trạng thái"], ["none", "Chưa điểm danh"], ["Present", "Có mặt"], ["Absent", "Vắng"], ["Cancelled", "Hủy"]].map(([v, l]) => h("option", { value: v }, l)));
  const msg = h("div", { class: "msg", role: "status" }), load = h("button", { class: "btn btn-primary", id: "seLoad", type: "button" }, "Xem");
  const reset = h("button", { class: "btn btn-secondary", type: "button", onclick: () => { tsel.value = ""; ssel.value = ""; stu.value = ""; from.value = iso(from0); to.value = iso(to0); load.click(); } }, "Đặt lại lọc");
  const count = h("span", { class: "pill pill-blue" }), tbody = h("tbody", {});
  main.append(h("div", { class: "page-toolbar" }, h("div", { class: "filter-group" }, from, h("span", { class: "note" }, "đến"), to, tsel, stu, ssel, reset), h("div", { class: "actions" }, load)), msg,
    h("div", { class: "card" }, h("div", { class: "card-header" }, h("div", { class: "card-text" }, h("h3", { class: "card-title" }, "Danh sách buổi học & Điểm danh tự động tính RC"),
      h("div", { class: "card-desc" }, "Đổi trạng thái sang ", h("b", {}, "Có mặt"), " hoặc ", h("b", {}, "Vắng"), " để tự động cộng dồn chu kỳ RC (10 buổi). Buổi ", h("b", {}, "Hủy"), " và ", h("b", {}, "Học bù"), " không tính vào RC.")), count),
      h("div", { class: "table-wrap" }, h("table", { class: "data-table" }, h("thead", {}, h("tr", {}, ["Ngày / giờ", "Học viên", "Giáo viên", "Loại buổi", "Trạng thái điểm danh", "Tiến độ RC", "Báo cáo"].map((t, i) => h("th", { class: i === 6 ? "right" : "" }, t)))), tbody))));
  let data = [];
  // điểm danh nhanh ngay trên bảng (buổi một học viên, chưa chốt lương); xong nhờ Worker tính lại số RC
  const statusCell = (s) => {
    if ((s.scs || []).length !== 1 || s.locked) return STAT[sessionStatus(s)] || "";
    const sc = s.scs[0], sel = h("select", { class: "att-select", "data-att": s.id, style: "width:auto;padding:4px 8px" }, STATUSES.map(([v, l]) => h("option", { value: v, selected: v === (s.attendance?.[sc] || "") }, l.replace(/ \(.*\)$/, ""))));
    sel.onchange = async () => {
      sel.disabled = true;
      try { const attendance = { ...(s.attendance || {}), [sc]: sel.value }; await updateDoc(doc(db, "sessions", s.id), { attendance, reportedAt: Date.now() }); s.attendance = attendance; toast("Đã lưu điểm danh"); if (await refreshRc(auth.currentUser, s) && alive()) paint(); }
      catch (e) { toast("Không lưu được: " + (e.code || e.message)); sel.value = s.attendance?.[sc] || ""; }
      sel.disabled = false;
    };
    return sel;
  };
  const paint = () => {
    const rows = filterSessions(data, { teacherId: tsel.value, student: stu.value, status: ssel.value }, { names, normName });
    count.textContent = `${rows.length} buổi` + (rows.length > 400 ? " (hiện 400)" : "");
    const open = (s) => { requestOpen(s.scs[0]); go("dossiers"); };
    tbody.replaceChildren(...(rows.length ? rows.slice(0, 400).map((s) => h("tr", { "data-session": s.id },
      h("td", {}, h("div", { class: "cell-main" }, dmy(s.date)), h("div", { class: "cell-sub mono" }, s.time ? `${s.time}-${endTime(s.time, s.minutes || 25)}` : "Chưa rõ giờ")),
      h("td", {}, (s.scs || []).map((sc, i) => [i ? ", " : "", h("button", { type: "button", class: "name-link", onclick: () => { requestOpen(sc); go("dossiers"); } }, names[sc] || sc)]), h("div", { class: "cell-sub" }, `${s.minutes || 25} phút` + ((s.scs || []).length > 1 ? " · lớp nhóm" : ""))),
      h("td", {}, teachers.find((t) => t.id === s.teacherId)?.name || s.teacherId || ""),
      h("td", {}, s.makeupOf ? pill("Học bù (0 RC)", "amber") : pill("Chính khóa", "blue")),
      h("td", {}, statusCell(s)),
      h("td", {}, s.rcNo ? pill(`RC #${s.rcNo}: ${s.rcSeq}/10`, s.rcSeq >= 10 ? "emerald" : s.rcSeq >= 9 ? "amber" : "slate") : h("span", { class: "note" }, "—")),
      h("td", { class: "actions-cell" }, (s.scs || []).length === 1 ? h("button", { class: s.topic || s.lesson || s.feedback ? "btn btn-secondary btn-xs" : "btn btn-soft btn-xs", type: "button", title: s.topic || "", onclick: () => open(s) }, s.topic || s.lesson || s.feedback ? "Sửa báo cáo" : "Viết báo cáo") : null,
        s.rcSeq >= 10 && (s.scs || []).length === 1 ? h("button", { class: "btn btn-xs", style: "background:var(--emerald);color:#fff", type: "button", onclick: () => open(s) }, `Evaluation RC #${s.rcNo}`) : null)))
      : [h("tr", {}, h("td", { colspan: 7, class: "table-empty" }, "Không có buổi học nào trong khoảng này."))]));
  };
  load.onclick = async () => {
    if (!from.value || !to.value || from.value > to.value) { msg.className = "msg err"; msg.textContent = "Khoảng ngày không hợp lệ."; return; }
    msg.className = "msg"; msg.textContent = "Đang tải...";
    try { const snap = await getDocs(query(collection(db, "sessions"), where("date", ">=", from.value), where("date", "<=", to.value))); if (!alive()) return; data = snap.docs.map((d) => ({ id: d.id, ...d.data() })); msg.textContent = ""; paint(); }
    catch (e) { msg.className = "msg err"; msg.textContent = "Không tải được: " + (e.code || e.message); }
  };
  for (const el of [tsel, ssel]) el.onchange = paint; stu.oninput = paint; for (const el of [from, to]) el.onchange = () => load.click();
  load.click();
}
