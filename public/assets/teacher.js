// Cổng giáo viên theo file mẫu: Tổng quan, Lịch dạy (lưới chỉ xem), Báo cáo tuần, Lương, Tài liệu, Thông báo; hồ sơ lớp mở thành một trang riêng.
import { collection, getDocs, getDoc, doc, query, where, updateDoc } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";
import { DAYS, normName, splitNames, slotsForName } from "./grid-core.js";
import { mountAppShell, todayChip } from "./appshell.js";
import { renderGridView } from "./grid-view.js";
import { renderNoticeFeed, loadNotices, unreadOf } from "./notices-feed.js";
import { renderMaterials } from "./materials-view.js";
import { computePayroll, monthRange, ratesFor } from "./payroll-core.js";
import { sessionStatus } from "./sessions-filter.js";
import { isCounted } from "./rc-core.js";
import { mountDossier, STATUSES, rcOf, refreshRc } from "./dossier.js";
import { API_BASE } from "./firebase.js";
import { h, dm, dmy, iso, endTime, vnd, pill, toast, downloadText, csvCell, safeUrl, initials } from "./dom.js";

const mondayOf = (d) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
const docs = async (q) => (await getDocs(q)).docs.map((d) => ({ id: d.id, ...d.data() }));
const STAT_PILL = { Present: ["Có mặt", "emerald"], Absent: ["Vắng", "amber"], Cancelled: ["Hủy", "rose"], mixed: ["Hỗn hợp", "indigo"], "": ["Chưa điểm danh", "slate"] };
const DSHORT = ["Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7", "Chủ nhật"];
const dayShort = (d) => (d === 6 ? "CN" : "T" + (d + 2));

export async function startTeacher({ db, profile, root, user, onSignOut }) {
  // Mã giáo viên lấy từ quyền (claim) trong token, vì luật Firestore cũng đọc từ đó
  const claims = user ? (await user.getIdTokenResult()).claims : {}, tid = claims.teacherId || profile.teacherId;
  if (user && (claims.role !== "teacher" || !claims.teacherId)) throw new Error("Tài khoản chưa có quyền giáo viên (thiếu claim). Nhờ admin bấm Đặt lại mật khẩu hoặc tạo lại tài khoản.");
  if (claims.teacherId && profile.teacherId && claims.teacherId !== profile.teacherId) throw new Error(`Mã giáo viên của tài khoản không khớp (${claims.teacherId} và ${profile.teacherId}). Nhờ admin tạo lại tài khoản.`);
  root.replaceChildren(h("p", { class: "note", style: "padding:24px" }, "Đang tải lịch..."));
  const step = (name, p) => p.catch((e) => { throw Object.assign(new Error(`${name}: ${e.code || e.message} (mã giáo viên ${tid})`), { code: e.code }); });
  const soft = (p, d) => p.catch(() => d);
  const [sSnap, eSnap] = await Promise.all([step("học viên", getDocs(query(collection(db, "students"), where("teacherIds", "array-contains", tid)))), step("buổi học", getDocs(query(collection(db, "sessions"), where("teacherId", "==", tid))))]);
  // phần phụ (không bắt buộc, lỗi thì bỏ qua): lịch cố định, đơn giá, tài liệu, gói học, đánh giá, phụ cấp, thông báo
  const uid = user?.uid || "", [schedDoc, teacherDoc, cfgSnap, matSnap, enrolls, evals, allowances, notices] = await Promise.all([soft(getDoc(doc(db, "schedule", tid)), null), soft(getDoc(doc(db, "teachers", tid)), null), soft(getDocs(collection(db, "config")), { docs: [] }),
    soft(getDocs(collection(db, "materials")), { docs: [] }), soft(docs(query(collection(db, "enrollments"), where("teacherId", "==", tid))), []), soft(docs(query(collection(db, "evaluations"), where("teacherId", "==", tid))), []),
    soft(docs(query(collection(db, "allowances"), where("teacherId", "==", tid))), []), uid ? soft(loadNotices(db, uid, "teacher"), { list: [], read: {} }) : { list: [], read: {} }]);
  const cells = schedDoc?.data?.()?.cells || {}, config = Object.fromEntries(cfgSnap.docs.map((d) => [d.id, d.data()])), me = { id: tid, name: teacherDoc?.data?.()?.name || profile.displayName || tid, ...(teacherDoc?.data?.() || {}) };
  const materials = matSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const students = Object.fromEntries(sSnap.docs.map((d) => [d.id, d.data()]));
  const sessions = eSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const courseOf = {}; for (const e of [...enrolls].sort((a, b) => (a.startDate || "").localeCompare(b.startDate || ""))) courseOf[e.sc] = e;   // gói mới nhất thắng
  const ctx = { db, user, role: "teacher", teacherId: tid, teachers: { [tid]: me.name }, students, sessions, courseOf, evaluations: evals, me, onChange: () => { refreshBadges(); } };
  const nameOf = (sc) => students[sc]?.fullName || sc, today = iso(new Date());
  const allowanceOf = (ym) => allowances.find((a) => a.ym === ym)?.amount || 0;
  const byMonth = (ym) => { const { from, to } = monthRange(ym); return sessions.filter((x) => x.date >= from && x.date <= to); };
  const sum = (ym) => computePayroll({ sessions: byMonth(ym), teachers: [me], config })[0] || { total: 0, present: 0, absent: 0, cancelled: 0, unreported: 0, lines: [] };
  const statPill = (s) => { const [l, c] = STAT_PILL[sessionStatus(s)] || STAT_PILL[""]; return pill(l, c); };
  let shell = null, prof = { scs: [], focus: null, back: "dashboard", tab: null };
  const openProfile = (scs, focus, back = shell.current || "dashboard") => { prof = { scs, focus, back }; shell.show("profile"); };

  // điểm danh nhanh ngay trên bảng: chỉ buổi một học viên và chưa chốt lương; xong nhờ Worker tính lại số RC
  const attSelect = (s) => {
    if ((s.scs || []).length !== 1 || s.locked) return statPill(s);
    const sc = s.scs[0], sel = h("select", { class: "att-select", "data-att": s.id, style: "width:auto;padding:4px 8px" }, STATUSES.map(([v, l]) => h("option", { value: v, selected: v === (s.attendance?.[sc] || "") }, l.replace(/ \(.*\)$/, ""))));
    sel.onchange = async () => {
      sel.disabled = true;
      try { const attendance = { ...(s.attendance || {}), [sc]: sel.value }; await updateDoc(doc(db, "sessions", s.id), { attendance, reportedAt: Date.now() }); s.attendance = attendance; s.reportedAt = Date.now(); toast("Đã lưu điểm danh"); await refreshRc(user, s); ctx.onChange(); shell.refresh(); }
      catch (e) { toast("Không lưu được: " + (e.code || e.message)); sel.value = s.attendance?.[sc] || ""; }
      sel.disabled = false;
    };
    return sel;
  };
  const link = (sc, tab) => h("a", { class: "student-link", href: "#", onclick: (e) => { e.preventDefault(); openProfile([sc]); } }, nameOf(sc));

  // RC theo từng học viên: số buổi tính trong RC hiện tại, RC đủ 10 buổi mà chưa có đánh giá
  function rcState() {
    const latest = {}, taught = {}, cnt = new Map();
    for (const x of sessions) for (const sc of x.scs || []) {
      if (!isCounted(x.attendance?.[sc])) continue;
      taught[sc] = (taught[sc] || 0) + 1; const key = x.date + (x.time || "");
      if (!latest[sc] || key > latest[sc].date + (latest[sc].time || "")) latest[sc] = x;
      const r = rcOf(x, sc); if (!r) continue; const k = sc + "|" + r.no, c = cnt.get(k) || { sc, no: r.no, n: 0, last: x }; c.n++; if (key > c.last.date + (c.last.time || "")) c.last = x; cnt.set(k, c);
    }
    const due = [...cnt.values()].filter((c) => c.n >= 10 && !evals.some((e) => e.sc === c.sc && e.rcNo === c.no)).sort((a, b) => nameOf(a.sc).localeCompare(nameOf(b.sc)) || a.no - b.no);
    const near = Object.keys(students).map((sc) => ({ sc, r: latest[sc] ? rcOf(latest[sc], sc) : null })).filter((x) => x.r && x.r.seq === 9 && !due.some((d) => d.sc === x.sc));
    return { latest, taught, due, near };
  }
  const weekRange = () => { const m = mondayOf(new Date()); return [iso(m), iso(new Date(m.getFullYear(), m.getMonth(), m.getDate() + 6))]; };
  const pendingReports = () => { const [a, b] = weekRange(); return sessions.filter((s) => s.date >= a && s.date <= b && s.date <= today && !s.reportedAt).length; };
  function refreshBadges() { if (!shell) return; shell.setBadge("dashboard", rcState().due.length); shell.setBadge("report", pendingReports()); }

  // ---- Tổng quan ----
  function dashboardPage(el) {
    const ym = today.slice(0, 7), p = sum(ym), allow = allowanceOf(ym), rc = rcState();
    const todays = sessions.filter((x) => x.date === today).sort((a, b) => (a.time || "").localeCompare(b.time || ""));
    const marked = todays.filter((x) => sessionStatus(x) !== "").length, pend = pendingReports();
    const list = Object.keys(students).sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
    const reminders = [...rc.due.map((d) => ({ ready: true, sc: d.sc, no: d.no, n: 10, last: d.last })), ...rc.near.map((x) => ({ ready: false, sc: x.sc, no: x.r.no, n: 9, last: rc.latest[x.sc] }))];
    const kpi = (label, val, sub, badge, kind, extra = "") => h("div", { class: "kpi-card" }, h("div", { class: "kpi-label" }, h("span", {}, label), pill(badge, kind)), h("div", { class: "kpi-value mono", style: extra }, val), h("div", { class: "kpi-sub" }, sub));
    el.replaceChildren(
      h("div", { class: "greeting-banner" }, h("div", {}, h("h2", { style: "font-size:18px;font-weight:700;margin:0" }, `Xin chào, ${me.name}`),
        h("p", { class: "note", style: "margin:2px 0 0" }, "Hôm nay bạn có ", h("strong", {}, `${todays.length} buổi dạy`), rc.due.length ? [" và ", h("strong", {}, `${rc.due.length} học viên đã chạm mốc 10/10 buổi RC`), " cần viết đánh giá."] : ", mọi học viên chạm mốc RC đều đã có đánh giá.")),
        h("div", { class: "page-actions" }, h("button", { class: "btn btn-secondary btn-xs", type: "button", onclick: () => shell.show("schedule") }, "Xem lưới lịch dạy"), h("button", { class: "btn btn-primary btn-xs", type: "button", onclick: () => shell.show("report") }, "Điểm danh buổi hôm nay"))),
      h("div", { class: "kpi-strip", id: "tStats" }, kpi("Học viên phụ trách", list.length, "Lớp kèm cố định hằng tuần", "Active", "indigo"), kpi("Buổi dạy hôm nay", `${todays.length} buổi`, `Đã điểm danh ${marked}/${todays.length} buổi`, dm(today), "emerald"),
        kpi("Báo cáo tuần chưa xong", `${pend} buổi`, "Cần hoàn tất điểm danh và nhận xét", "Tuần này", "amber"), kpi(`Thu nhập tạm tính T${ym.slice(5)}`, vnd(p.total + allow), allow ? `Gồm phụ cấp ${vnd(allow)}` : "Tự cập nhật theo buổi đã dạy", "Tạm tính", "slate", "color:var(--accent-primary)")),
      h("div", { style: "margin-bottom:22px" }, h("div", { style: "display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;gap:8px;flex-wrap:wrap" }, h("h3", { style: "font-size:14.5px;font-weight:700;margin:0" }, "Nhắc RC cần đánh giá (mốc 10 buổi)"), h("span", { class: "note" }, "Nhắc khi học viên đạt 9/10 hoặc 10/10 buổi RC")),
        h("div", { class: "rc-alert-grid", id: "dueEvals" }, reminders.length ? reminders.map((r) => h("div", { class: "rc-alert-card" + (r.ready ? " urgent" : ""), "data-due": `${r.sc}_${r.no}` },
          h("div", {}, h("div", { style: "display:flex;align-items:center;gap:8px;flex-wrap:wrap" }, pill(`${r.n}/10 RC`, r.ready ? "amber" : "indigo", "mono"), h("strong", {}, `${nameOf(r.sc)} · RC${r.no}`)),
            h("div", { class: "note", style: "margin-top:4px" }, r.ready ? "Đã đủ 10 buổi, chờ bạn viết và gửi Evaluation" : "Sắp chạm mốc 10 buổi, hoàn tất điểm danh để mở Evaluation")),
          h("button", { class: "btn btn-xs " + (r.ready ? "btn-primary" : "btn-secondary"), type: "button", onclick: () => openProfile([r.sc], r.last?.id) }, r.ready ? "Viết Evaluation" : "Xem hồ sơ lớp"))) : [h("div", { class: "card", style: "padding:14px 18px;color:var(--emerald);background:var(--emerald-bg);border-color:var(--emerald-border);font-size:13px" }, "✓ Tất cả chu kỳ RC đến mốc đều đã có đánh giá.")])),
      h("div", { class: "card", style: "margin-bottom:24px" }, h("div", { class: "card-header" }, h("div", {}, h("h3", { class: "card-title" }, `Buổi dạy hôm nay (${dmy(today)})`), h("p", { class: "card-subtitle" }, "Bấm tên học viên để mở Hồ sơ lớp, hoặc chọn trạng thái điểm danh ngay trên dòng")), pill(`${todays.length} buổi`, "indigo", "mono")),
        todays.length ? h("div", { class: "table-wrap" }, h("table", { class: "data-table" }, h("thead", {}, h("tr", {}, ["Khung giờ", "Học viên", "Khóa học", "Chu kỳ RC", "Điểm danh", ""].map((t) => h("th", {}, t)))),
          h("tbody", {}, todays.map((x) => { const sc = x.scs[0], r = rcOf(x, sc) || (rc.latest[sc] ? rcOf(rc.latest[sc], sc) : null);
            return h("tr", { "data-id": x.id }, h("td", { class: "mono", style: "font-weight:600" }, x.time ? `${x.time}-${endTime(x.time, x.minutes || 25)}` : "—"), h("td", {}, x.scs.map((s) => link(s)), x.makeupOf ? [" ", pill("Học bù", "amber")] : null),
              h("td", {}, x.scs.map((s) => courseOf[s]?.courseId).filter(Boolean).join(", ")), h("td", {}, r ? pill(`RC${r.no} · ${r.seq}/10`, "indigo", "mono") : "—"), h("td", {}, attSelect(x)),
              h("td", { style: "text-align:right" }, h("button", { class: "btn btn-secondary btn-xs", type: "button", onclick: () => openProfile(x.scs, x.id) }, x.reportedAt ? "Sửa báo cáo" : "Báo cáo")));
          })))) : h("div", { class: "card-body" }, h("p", { class: "note" }, "Hôm nay không có buổi dạy nào."))),
      h("div", {}, h("div", { style: "margin-bottom:12px" }, h("h3", { style: "font-size:15px;font-weight:700;margin:0" }, `Thẻ học viên của tôi (${list.length})`), h("p", { class: "note", style: "margin:2px 0 0" }, "Tiến độ RC 10 buổi và truy cập nhanh Hồ sơ lớp hoặc Evaluation")),
        list.length ? h("div", { class: "student-cards-grid", id: "studentCards" }, list.map((sc) => {
          const st = students[sc], r = rc.latest[sc] ? rcOf(rc.latest[sc], sc) : null, seq = r?.seq || 0, dueHere = rc.due.find((d) => d.sc === sc), slots = slotsForName({ [tid]: cells }, nameOf(sc));
          return h("div", { class: "stu-card", "data-sc": sc },
            h("div", { class: "stu-card-top" }, h("div", { class: "stu-initials" }, initials(nameOf(sc))), h("div", { style: "min-width:0;flex:1" }, link(sc), h("div", { class: "note", style: "white-space:nowrap;overflow:hidden;text-overflow:ellipsis" }, `${sc}${courseOf[sc]?.courseId ? " · " + courseOf[sc].courseId : ""}`))),
            h("div", { class: "note", style: "display:flex;justify-content:space-between;gap:8px" }, h("span", {}, "Lịch cố định:"), h("strong", { class: "mono", style: "color:var(--text-primary);text-align:right" }, slots.length ? slots.map((x) => `${dayShort(x.day)} ${x.from}`).join(", ") : "—")),
            h("div", { class: "rc-progress-wrap" }, h("div", { style: "display:flex;justify-content:space-between;font-size:12px" }, h("span", { style: "font-weight:600" }, r ? `Tiến độ RC${r.no}` : "Chưa có buổi tính RC"), h("span", { class: "mono", style: "font-weight:700" }, `${seq}/10 buổi`)),
              h("div", { class: "rc-track" }, h("div", { class: "rc-fill" + (seq >= 10 ? " done" : seq >= 9 ? " near" : ""), style: `width:${Math.min(100, seq * 10)}%` })),
              h("div", { class: "note", style: "display:flex;justify-content:space-between" }, h("span", {}, dueHere ? `Chờ gửi Evaluation RC${dueHere.no}` : seq >= 10 ? "Đã đủ 10 buổi RC" : `${rc.taught[sc] || 0} buổi đã dạy`), rc.latest[sc] ? h("span", {}, `Gần nhất ${dm(rc.latest[sc].date)}`) : null)),
            h("div", { class: "stu-card-actions" }, h("button", { class: "btn btn-secondary btn-xs", style: "flex:1", type: "button", "data-open": sc, onclick: () => openProfile([sc]) }, "Hồ sơ lớp"),
              dueHere ? h("button", { class: "btn btn-amber btn-xs", style: "flex:1", type: "button", onclick: () => openProfile([sc], dueHere.last.id) }, "Viết Evaluation") : safeUrl(st.meetLink) ? h("a", { class: "btn btn-soft btn-xs", style: "flex:1;text-align:center", href: st.meetLink, target: "_blank", rel: "noopener noreferrer" }, "Vào lớp") : null));
        })) : h("p", { class: "note" }, "Chưa có học viên nào được gán cho bạn.")));
  }

  // ---- Lịch dạy: mặc định xem theo tuần dạng thẻ như file mẫu (từ các buổi học đã tạo); có thể chuyển sang lưới cố định 30 phút do admin xếp ----
  let schedWeek = mondayOf(new Date()), schedMode = "week";
  function schedulePage(el) {
    const hint = h("p", { class: "note", id: "gridHint", style: "margin:0" }, "Giờ Việt Nam. Bấm vào tên học viên trên lịch để mở hồ sơ lớp (General, RC1-n) và nhập báo cáo. Lịch do admin sắp xếp, bạn chỉ xem.");
    const pick = (text) => {
      const byName = new Map(Object.keys(students).map((sc) => [normName(nameOf(sc)), sc])), scs = splitNames(text).map((n) => byName.get(normName(n))).filter(Boolean);
      if (!scs.length) { hint.textContent = `Không tìm thấy học viên "${text}" trong danh sách của bạn. Nhờ admin kiểm tra lại tên trên lịch.`; hint.className = "msg err"; return; }
      hint.className = "note"; openProfile([...new Set(scs)]);
    };
    const weekOpts = () => { const base = mondayOf(new Date()); return Array.from({ length: 13 }, (_, i) => { const m = new Date(base); m.setDate(m.getDate() + (i - 8) * 7); const e = new Date(m); e.setDate(e.getDate() + 6); const rel = i === 8 ? "Tuần này" : i === 7 ? "Tuần trước" : i === 9 ? "Tuần sau" : "Tuần"; return [iso(m), `${rel}: ${dm(iso(m))} - ${dm(iso(e))}/${e.getFullYear()}`]; }); };
    const wsel = h("select", { class: "input-control", id: "schedWeek", style: "width:auto", onchange: () => { schedWeek = new Date(wsel.value + "T00:00:00"); paint(); } }, weekOpts().map(([v, l]) => h("option", { value: v, selected: v === iso(schedWeek) }, l)));
    const seg = (mode, label, id) => h("button", { type: "button", id, class: "btn btn-xs " + (schedMode === mode ? "btn-primary" : "btn-secondary"), onclick: () => { schedMode = mode; schedulePage(el); } }, label);
    const body = h("div", {});
    function paint() {
      if (schedMode === "fixed") { body.replaceChildren(h("div", { class: "card" }, h("div", { class: "grid-caption" }, hint, h("span", { class: "mono" }, "Lưới cố định · 30 phút")), h("div", { class: "card-body" }, renderGridView(cells, { h, onPick: pick })))); return; }
      const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(schedWeek); d.setDate(d.getDate() + i); return iso(d); });
      const inWeek = sessions.filter((x) => x.date >= days[0] && x.date <= days[6]);
      const times = [...new Set(inWeek.map((x) => x.time || "—"))].sort();
      const card = (x) => { const sc = x.scs[0], r = rcOf(x, sc);
        return h("button", { type: "button", class: "slot-card" + (x.makeupOf ? " makeup" : ""), "data-slot": x.id, title: x.scs.map(nameOf).join(", "), onclick: () => openProfile(x.scs, x.id) },
          h("div", { class: "sc-name" }, x.scs.map(nameOf).join(", ")), h("div", { class: "sc-sub" }, [courseOf[sc]?.courseId, `${x.minutes || 25} phút`].filter(Boolean).join(" · ")),
          h("div", { class: "sc-rc" }, x.makeupOf ? "Học bù" : r ? `RC #${r.no} · ${r.seq}/10` : (STAT_PILL[sessionStatus(x)] || STAT_PILL[""])[0])); };
      body.replaceChildren(h("div", { class: "card" }, h("div", { class: "grid-caption" }, h("span", {}, h("b", { style: "color:var(--text-primary)" }, "Lưới lịch dạy · Chế độ chỉ xem · Đồng bộ từ Admin"), " — Bấm vào tên học viên để mở Hồ sơ lớp."), h("span", { class: "mono" }, "Read-only Grid")),
        inWeek.length ? h("div", { class: "week-grid-wrap" }, h("table", { class: "week-grid", id: "weekGrid" },
          h("thead", {}, h("tr", {}, h("th", { style: "width:92px" }, "Khung giờ"), days.map((d, i) => h("th", { class: d === today ? "today" : "" }, `${DSHORT[i]} `, h("span", { class: "mono" }, `(${dm(d)})`))))),
          h("tbody", {}, times.map((t) => h("tr", {}, h("td", { class: "time" }, t), days.map((d) => h("td", { class: "slot" }, inWeek.filter((x) => x.date === d && (x.time || "—") === t).map(card))))))))
          : h("div", { class: "card-body empty" }, h("p", { class: "note" }, "Tuần này chưa có buổi học nào được tạo. Xem ", h("button", { type: "button", class: "linkbtn", onclick: () => { schedMode = "fixed"; schedulePage(el); } }, "lưới lịch cố định"), " do admin xếp."))));
    }
    el.replaceChildren(h("div", { class: "page-toolbar" }, h("div", { class: "filter-group" }, schedMode === "week" ? wsel : null, seg("week", "Theo tuần", "viewWeek"), seg("fixed", "Lưới cố định 30 phút", "viewFixed")),
      h("div", { class: "actions" }, h("span", { class: "pill pill-blue" }, "Lớp cố định (tính RC)"), h("span", { class: "pill pill-amber" }, "Học bù (0 RC)"))), body);
    paint();
  }

  // ---- Báo cáo tuần ----
  const q = new URLSearchParams(location.search).get("week");
  let week = /^\d{4}-\d{2}-\d{2}$/.test(q || "") ? mondayOf(new Date(Number(q.slice(0, 4)), Number(q.slice(5, 7)) - 1, Number(q.slice(8)))) : mondayOf(new Date());
  function reportPage(el) {
    const box = h("div", { id: "weeklyReports" }), fsearch = h("input", { type: "search", id: "tSearch", class: "input-control", placeholder: "Tìm học viên...", style: "width:200px", oninput: () => paint() });
    const fstat = h("select", { id: "tStatus", class: "input-control", onchange: () => paint() }, [["", "Tất cả trạng thái"], ["todo", "Chưa báo cáo"], ["done", "Đã báo cáo"], ["unmarked", "Chưa điểm danh"], ["Present", "Có mặt"], ["Absent", "Vắng"], ["makeup", "Học bù"]].map(([v, l]) => h("option", { value: v }, l)));
    const count = h("span", { class: "pill pill-slate mono", id: "weekCount" }), label = h("strong", { id: "weekLabel", class: "mono", style: "font-size:12.5px" });
    const bar = h("div", { class: "page-toolbar" }, h("div", { class: "filter-group" }, h("span", { style: "display:inline-flex;gap:8px;align-items:center;flex-wrap:nowrap" }, h("button", { class: "btn btn-secondary btn-xs", id: "prevWeek", type: "button", title: "Tuần trước", onclick: () => { week.setDate(week.getDate() - 7); paint(); } }, "←"), label,
      h("button", { class: "btn btn-secondary btn-xs", id: "nextWeek", type: "button", title: "Tuần sau", onclick: () => { week.setDate(week.getDate() + 7); paint(); } }, "→"), h("button", { class: "btn btn-secondary btn-xs", type: "button", onclick: () => { week = mondayOf(new Date()); paint(); } }, "Tuần này")), fsearch, fstat), count);
    // một thẻ cho mỗi buổi: điểm danh + 3 ô báo cáo (Progress, Academic Performance, Class Participation) lưu ngay; "Báo cáo chi tiết" mở hồ sơ lớp
    const card = (s) => {
      const r = rcOf(s, s.scs[0]), single = s.scs.length === 1 && !s.locked, msg = h("span", { class: "note" });
      const inp = (key, label, ph) => h("div", {}, h("label", {}, label), h("input", { type: "text", class: "input-control", "data-f": key, value: s[key] || "", placeholder: ph, disabled: !single }));
      const el2 = h("div", { class: "report-card srow" + (s.reportedAt ? " done" : ""), "data-id": s.id },
        h("div", { class: "report-card-head" }, h("span", { class: "date-chip" }, `${dmy(s.date)} · ${s.time ? `${s.time}-${endTime(s.time, s.minutes || 25)}` : "Chưa rõ giờ"}`),
          s.scs.map((sc) => h("button", { type: "button", class: "name-link", style: "font-size:14.5px", onclick: () => openProfile(s.scs, s.id) }, nameOf(sc))),
          r ? pill(`RC #${r.no} · ${r.seq}/10`, r.seq >= 10 ? "emerald" : "blue", "mono") : null, s.makeupOf ? pill("Học bù (0 RC)", "amber") : null, s.locked ? h("span", { class: "tag" }, "Đã chốt lương") : null,
          s.reportedAt ? pill("Đã báo cáo", "emerald") : pill("Chưa báo cáo", "amber"),
          h("div", { class: "att" }, h("span", {}, "Điểm danh:"), attSelect(s))),
        h("div", { class: "report-fields" }, inp("topic", "Progress (giáo trình / chủ đề)", "Ví dụ: OXFORD DISCOVERY 1"), inp("lesson", "Academic Performance (bài học)", "Nội dung bài học, từ vựng, ngữ pháp"), inp("feedback", "Class Participation (nhận xét)", "Nhận xét tiến bộ và lỗi cần sửa..."),
          h("div", { style: "display:flex;gap:6px;flex-wrap:wrap" }, single ? h("button", { class: "btn btn-soft", type: "button", "data-ai-draft": s.id, title: "AI viết nháp nhận xét, bạn đọc và sửa trước khi lưu", onclick: async (e) => {
            const b = e.currentTarget; b.disabled = true; msg.className = "note"; msg.textContent = "AI đang viết nháp...";
            try {
              const tok = await user.getIdToken(), r = await fetch(`${API_BASE}/api/reports/draft-comment`, { method: "POST", headers: { authorization: `Bearer ${tok}`, "content-type": "application/json" }, body: JSON.stringify({ sessionId: s.id }) });
              const out = await r.json(); if (!r.ok) throw new Error(out.error || "lỗi");
              const box = el2.querySelector("[data-f=feedback]"); box.value = out.draft; msg.className = "note"; msg.textContent = "Đây là nháp của AI. Hãy đọc, sửa rồi bấm Lưu.";
            } catch (err) { msg.className = "msg err"; msg.textContent = "Không lấy được nháp: " + err.message; }
            b.disabled = false; } }, "✨ Nháp AI") : null,
            single ? h("button", { class: "btn btn-primary", type: "button", "data-quicksave": s.id, onclick: async (e) => {
            const b = e.currentTarget; b.disabled = true; msg.className = "note"; msg.textContent = "Đang lưu...";
            const data = { reportedAt: Date.now() }; for (const f of ["topic", "lesson", "feedback"]) data[f] = el2.querySelector(`[data-f=${f}]`).value.trim();
            try { await updateDoc(doc(db, "sessions", s.id), data); Object.assign(s, data); toast("Đã lưu báo cáo buổi " + dm(s.date)); refreshBadges(); paint(); }
            catch (err) { msg.className = "msg err"; msg.textContent = "Không lưu được: " + (err.code || err.message); b.disabled = false; } } }, "Lưu") : null,
            h("button", { class: "btn btn-secondary", type: "button", title: "Mở hồ sơ lớp để báo cáo đầy đủ", onclick: () => openProfile(s.scs, s.id) }, "Báo cáo chi tiết"))), msg);
      return el2;
    };
    function paint() {
      const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(week); d.setDate(d.getDate() + i); return iso(d); }), fq = normName(fsearch.value);
      const inWeek = sessions.filter((s) => s.date >= days[0] && s.date <= days[6]);
      const ok = (s) => { const v = fstat.value, st = sessionStatus(s); return !v || (v === "done" ? !!s.reportedAt : v === "todo" ? !s.reportedAt : v === "unmarked" ? st === "" : v === "makeup" ? !!s.makeupOf : st === v); };
      const shown = inWeek.filter((s) => (!fq || normName(s.scs.map(nameOf).join(" ") + " " + s.scs.join(" ")).includes(fq)) && ok(s)).sort((a, b) => (b.date + (b.time || "")).localeCompare(a.date + (a.time || "")));
      label.textContent = `${dm(days[0])} - ${dm(days[6])}/${days[6].slice(0, 4)}`; count.textContent = `${inWeek.length} buổi học, đã báo cáo ${inWeek.filter((s) => s.reportedAt).length}`;
      box.replaceChildren(...(shown.length ? shown.map(card) : [h("div", { class: "card empty" }, h("p", { class: "note", style: "margin:0" }, inWeek.length ? "Không có buổi nào khớp bộ lọc." : "Không có buổi học nào trong tuần này."))]));
    }
    ctx.onChange = () => { refreshBadges(); if (el.classList.contains("active")) paint(); };
    el.replaceChildren(bar, box); paint();
  }

  // ---- Lương ----
  function payrollPage(el) {
    const mon = h("input", { type: "month", id: "payMonth", class: "input-control", value: today.slice(0, 7), style: "width:auto", onchange: () => paint() }), out = h("div", {}), status = h("span", {});
    let cur = null;
    function paint() {
      const ym = mon.value || today.slice(0, 7), p = sum(ym), allow = allowanceOf(ym), r = ratesFor(config, me), locked = p.lines.length > 0 && p.lines.every((l) => l.locked); cur = { ym, p, allow };
      status.replaceChildren(pill(locked ? "Admin đã chốt lương" : "Tạm tính · Chờ admin chốt", locked ? "emerald" : "amber"));
      const kpi = (label, val, sub, badge, kind, extra = "") => h("div", { class: "kpi-card" }, h("div", { class: "kpi-label" }, h("span", {}, label), pill(badge, kind)), h("div", { class: "kpi-value mono", style: extra }, val), h("div", { class: "kpi-sub" }, sub));
      out.replaceChildren(h("div", { class: "kpi-strip", id: "payStats" }, kpi("Tổng buổi tính lương", `${p.present + p.absent} buổi`, `${p.present} có mặt, ${p.absent} học viên vắng`, "Billable", "indigo"), kpi("Đơn giá / buổi", `${r.r25.toLocaleString("vi-VN")} / ${r.r50.toLocaleString("vi-VN")}`, `Buổi 25 phút / 50 phút (vắng ${r.a25} / ${r.a50})`, "1-on-1", "slate"),
        kpi("Thưởng / phụ cấp", vnd(allow), "Do admin nhập theo tháng", "Phụ cấp", "emerald"), kpi("Tổng tạm tính", vnd(p.total + allow), "Chưa khấu trừ thuế (nếu có)", "VND", "amber", "color:var(--accent-primary)")),
        h("div", { class: "card" }, h("div", { class: "card-header" }, h("div", {}, h("h3", { class: "card-title" }, `Bảng kê buổi dạy tháng ${ym.slice(5)}/${ym.slice(0, 4)}`), h("p", { class: "card-subtitle", id: "payHint" }, "Buổi chưa điểm danh sẽ được tính ngay sau khi bạn điểm danh. Số chính thức do admin chốt cuối kỳ (từ ngày 1 đến cuối tháng).")), h("span", { class: "mono", style: "font-weight:700;color:var(--accent-primary)" }, vnd(p.total + allow))),
          p.lines.length ? h("div", { class: "table-wrap" }, h("table", { class: "data-table" }, h("thead", {}, h("tr", {}, ["Ngày", "Giờ", "Học viên", "Khóa học", "Phút", "Trạng thái", "Lương"].map((t, i) => h("th", { style: i === 6 ? "text-align:right" : "" }, t)))),
            h("tbody", {}, p.lines.map((l) => h("tr", { "data-id": l.id }, h("td", {}, dmy(l.date)), h("td", {}, l.time), h("td", {}, l.scs.map(nameOf).join(", ")), h("td", {}, l.scs.map((sc) => courseOf[sc]?.courseId).filter(Boolean).join(", ")), h("td", {}, l.minutes),
              h("td", {}, pill((STAT_PILL[l.status] || STAT_PILL[""])[0], (STAT_PILL[l.status] || STAT_PILL[""])[1]), l.locked ? [" ", h("span", { class: "tag" }, "Đã chốt")] : null), h("td", { style: "text-align:right" }, l.amount.toLocaleString("vi-VN"))))),
            h("tfoot", {}, allow ? h("tr", {}, h("td", { colspan: "6" }, "Phụ cấp"), h("td", { style: "text-align:right" }, allow.toLocaleString("vi-VN"))) : null, h("tr", {}, h("td", { colspan: "6" }, h("strong", {}, "Tổng")), h("td", { style: "text-align:right" }, h("strong", {}, (p.total + allow).toLocaleString("vi-VN"))))))) : h("div", { class: "card-body" }, h("p", { class: "note" }, "Tháng này chưa có buổi học nào."))));
    }
    const csv = () => downloadText(`luong-${cur.ym}.csv`, [["Ngày", "Giờ", "Học viên", "Phút", "Trạng thái", "Lương"].map(csvCell).join(",")].concat(cur.p.lines.map((l) => [l.date, l.time, l.scs.map(nameOf).join("+"), l.minutes, l.status || "Chưa điểm danh", l.amount].map(csvCell).join(",")), [["", "", "", "", "Phụ cấp", cur.allow], ["", "", "", "", "Tổng", cur.p.total + cur.allow]].map((r) => r.map(csvCell).join(","))).join("\n"));
    el.replaceChildren(h("div", { class: "page-toolbar" }, h("div", { class: "filter-group" }, mon, status), h("button", { class: "btn btn-secondary", id: "payCsv", type: "button", onclick: csv }, "Xuất bảng kê CSV")), out); paint();
  }

  // ---- Hồ sơ lớp (trang riêng, mở từ lịch, thẻ học viên, báo cáo tuần) ----
  function profilePage(el) {
    if (!prof.scs.length) { el.replaceChildren(h("p", { class: "note" }, "Chọn một học viên ở Tổng quan hoặc Lịch dạy để mở hồ sơ lớp."), h("button", { class: "btn btn-secondary btn-xs", type: "button", onclick: () => shell.show("dashboard") }, "Về Tổng quan")); return; }
    const back = prof.back === "profile" ? "dashboard" : prof.back;
    mountDossier(ctx, prof.scs, el, { head: true, focusId: prof.focus, closeLabel: "← Quay lại", onClose: () => shell.show(back) });
  }

  const myCourses = [...new Set(Object.keys(students).map((sc) => courseOf[sc]?.courseId).filter(Boolean))];
  shell = mountAppShell({
    root, brandSub: "Teacher Workspace · LMS 1-1", theme: "blue", identity: { portal: "Cổng Giáo viên", name: me.name, sub: `${myCourses.slice(0, 2).join(" & ") || "Giáo viên"} · 1-on-1`, who: "Giáo viên" }, onSignOut, initial: q ? "report" : "dashboard",
    topRight: (api) => [todayChip(), h("button", { class: "btn btn-primary btn-xs", type: "button", onclick: () => api.show("report") }, "+ Nhập báo cáo tuần")],
    groups: [{ label: "Không gian giảng dạy", items: [
      { key: "dashboard", label: "Tổng quan", title: "Tổng quan giảng dạy", icon: "grid", refresh: true, render: (el) => dashboardPage(el) },
      { key: "schedule", label: "Lịch dạy", title: "Lịch dạy hàng tuần", icon: "table", render: (el) => schedulePage(el) },
      { key: "report", label: "Báo cáo tuần", title: "Báo cáo tuần & Điểm danh", icon: "check", refresh: true, render: (el) => reportPage(el) },
      { key: "profile", label: "Hồ sơ lớp", title: "Hồ sơ lớp học 1-1", hidden: true, navAs: () => (prof.back === "profile" ? "dashboard" : prof.back), refresh: true, render: (el) => profilePage(el) },
      { key: "payroll", label: "Tính lương", title: "Tính lương & Bảng kê buổi dạy", icon: "dollar", refresh: true, render: (el) => payrollPage(el) } ] },
    { label: "Tài nguyên & Tin tức", items: [
      { key: "materials", label: "Tài liệu", title: "Thư viện tài liệu giảng dạy", icon: "book", render: (el) => renderMaterials(el, materials) },
      { key: "notices", label: "Thông báo", title: "Thông báo & Nhắc việc", icon: "bell", badgeKind: "rose", render: (el) => renderNoticeFeed(el, { db, uid, role: "teacher", onUnread: (n) => shell.setBadge("notices", n) }) } ] }],
  });
  refreshBadges(); shell.setBadge("notices", unreadOf(notices));
  return shell;
}
