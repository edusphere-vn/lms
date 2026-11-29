// Cổng học viên theo file mẫu: Lịch học (buổi sắp tới, link Meet thật), Báo cáo, Học phí (mới), Tài liệu, Thông báo.
import { collection, getDocs, getDoc, doc, query, where } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";
import { mountAppShell, todayChip } from "./appshell.js";
import { renderNoticeFeed, loadNotices, unreadOf } from "./notices-feed.js";
import { renderMaterials } from "./materials-view.js";
import { renderReportPanel } from "./report-view.js";
import { buildReport } from "./report-core.js";
import { rcOf } from "./dossier.js";
import { paidOf, debtOf, statusOf, isOverdue, STATUS_TEXT } from "./tuition-core.js";
import { h, dm, dmy, vnd, pill, toast, todayIso, safeUrl, initials, endTime } from "./dom.js";

const docs = async (q) => (await getDocs(q)).docs.map((d) => ({ id: d.id, ...d.data() }));
const dayShort = (iso) => { const d = new Date(iso + "T00:00:00").getDay(); return d === 0 ? "CN" : "T" + (d + 1); };
const STATUS_PILL = { paid: "emerald", partial: "amber", pending: "rose" };
async function copy(text) { try { await navigator.clipboard.writeText(text); toast("Đã sao chép link lớp học"); } catch { toast("Không sao chép được, hãy chép thủ công: " + text); } }

export async function startStudent({ db, user, profile, root, onSignOut }) {
  const claims = (await user.getIdTokenResult()).claims, sc = claims.sc || profile.sc;
  if (claims.role !== "student" || !claims.sc) throw new Error("Tài khoản chưa có quyền học viên (thiếu claim). Nhờ admin bấm Đặt lại mật khẩu.");
  root.replaceChildren(h("p", { class: "note", style: "padding:24px" }, "Đang tải..."));
  const soft = (p, d) => p.catch(() => d);
  const [sessions, evaluations, enrollments, tuition, meDoc, notices] = await Promise.all([
    docs(query(collection(db, "sessions"), where("scs", "array-contains", sc))), docs(query(collection(db, "evaluations"), where("sc", "==", sc), where("status", "==", "Approved"))), docs(query(collection(db, "enrollments"), where("sc", "==", sc))),
    soft(docs(query(collection(db, "tuition"), where("sc", "==", sc))), []), soft(getDoc(doc(db, "students", sc)), null), soft(loadNotices(db, user.uid, "student"), { list: [], read: {} })]);
  const me = meDoc?.data?.() || {}, name = me.fullName || profile.displayName || sc, teachers = me.teacherNames || {};
  const myCourses = new Set(enrollments.map((e) => e.courseId).filter(Boolean));
  const materials = (await soft(docs(query(collection(db, "materials"), where("forStudents", "==", true))), [])).filter((m) => !m.courseId || myCourses.has(m.courseId));
  const courseOf = {}; for (const e of [...enrollments].sort((a, b) => (a.startDate || "").localeCompare(b.startDate || ""))) courseOf[e.sc] = e;
  const ctx = { db, user, role: "student", students: { [sc]: { ...me, id: sc } }, sessions, courseOf, evaluations, teachers };
  const today = todayIso(), rep = buildReport({ sc, sessions, evaluations }), meet = safeUrl(me.meetLink), teacherList = Object.values(teachers).join(", ");
  let shell = null;

  const hero = h("div", { class: "student-hero-bar", id: "studentHero" }, h("div", { style: "display:flex;align-items:center;gap:14px;flex-wrap:wrap" }, h("div", { class: "stu-initials", style: "width:46px;height:46px;font-size:15px" }, initials(name)),
    h("div", {}, h("div", { style: "display:flex;align-items:center;gap:8px;flex-wrap:wrap" }, h("strong", { style: "font-size:16px" }, name), pill(sc, "slate", "mono"), courseOf[sc]?.courseId ? pill(courseOf[sc].courseId, "indigo") : null),
      h("div", { class: "note", style: "margin-top:3px" }, teacherList ? ["Giáo viên phụ trách: ", h("strong", { style: "color:var(--text-primary)" }, teacherList), " · "] : null, "Tiến độ hiện tại: ", h("strong", { class: "mono", style: "color:var(--accent-primary)" }, `RC${rep.rcNo} · ${rep.inRc}/10 buổi`)))));

  // ---- Lịch học ----
  function schedulePage(el) {
    const upcoming = sessions.filter((x) => x.date >= today && !["Present", "Absent", "Cancelled"].includes(x.attendance?.[sc])).sort((a, b) => (a.date + (a.time || "")).localeCompare(b.date + (b.time || "")));
    const next = upcoming[0], isToday = next?.date === today;
    const room = (extra = {}) => meet ? h("a", { class: "btn btn-primary btn-xs", href: meet, target: "_blank", rel: "noopener noreferrer", ...extra }, "▶ Vào lớp học ngay") : h("button", { class: "btn btn-secondary btn-xs", type: "button", disabled: true }, "Chưa có link lớp");
    const spotlight = next ? h("div", { class: "next-session-spotlight", id: "nextSession" },
      h("div", {}, h("div", { style: "display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px" }, pill(isToday ? "● Diễn ra hôm nay" : "Buổi học sắp tới", isToday ? "emerald" : "indigo"), pill(next.makeupOf ? "Học bù" : rcOf(next, sc) ? `RC${rcOf(next, sc).no}` : "Chính khóa", next.makeupOf ? "amber" : "slate", "mono")),
        h("h2", { style: "font-size:19px;font-weight:700;margin:0 0 6px" }, next.topic || courseOf[sc]?.courseId || "Buổi học 1-1"),
        h("div", { class: "note", style: "display:flex;gap:16px;flex-wrap:wrap" }, h("span", {}, "Thời gian: ", h("strong", { class: "mono", style: "color:var(--text-primary)" }, `${dmy(next.date)}${next.time ? " · " + next.time + "-" + endTime(next.time, next.minutes || 25) : ""}`)), teachers[next.teacherId] ? h("span", {}, "Giáo viên: ", h("strong", { style: "color:var(--text-primary)" }, teachers[next.teacherId])) : null)),
      h("div", { class: "room-link-box" }, h("div", { style: "display:flex;justify-content:space-between;align-items:center;font-size:12px" }, h("span", { style: "font-weight:600;color:var(--text-secondary)" }, "Link lớp học trực tuyến 1-1"), pill(meet ? "Phòng sẵn sàng" : "Chưa có link", meet ? "emerald" : "slate")),
        h("div", { class: "room-url-display", title: meet || "" }, meet || "Trung tâm chưa gắn link Meet cho bạn"), h("div", { style: "display:flex;gap:8px;flex-wrap:wrap" }, room({ id: "joinNow", style: "flex:1;text-align:center" }), meet ? h("button", { class: "btn btn-secondary btn-xs", type: "button", id: "copyLink", onclick: () => copy(meet) }, "Sao chép link") : null))) :
      h("div", { class: "greeting-banner", id: "nextSession" }, h("div", {}, h("h3", { style: "font-size:15.5px;font-weight:700;margin:0" }, "Chưa có buổi học sắp tới nào được tạo"), h("p", { class: "note", style: "margin:2px 0 0" }, "Khi trung tâm xếp lịch và tạo buổi học, buổi mới sẽ tự hiện ở đây.")), meet ? room() : null);
    const rows = upcoming.slice(0, 14);
    // lịch cố định hằng tuần suy ra từ các buổi sắp tới (học viên không đọc được lưới lịch của giáo viên)
    const fixed = [...new Set(upcoming.filter((x) => !x.makeupOf && x.time).slice(0, 20).map((x) => `${dayShort(x.date)} ${x.time}`))].slice(0, 6);
    el.replaceChildren(spotlight,
      h("div", { class: "card", style: "margin-bottom:20px" }, h("div", { class: "card-header" }, h("div", {}, h("h3", { class: "card-title" }, "Danh sách buổi học sắp tới"), h("p", { class: "card-subtitle" }, "Tự cập nhật khi trung tâm xếp lịch")), pill(`${upcoming.length} buổi sắp tới`, "indigo", "mono")),
        rows.length ? h("div", { class: "table-wrap", id: "upcoming" }, h("table", { class: "data-table" }, h("thead", {}, h("tr", {}, ["Ngày và giờ học", "Khóa học", "Giáo viên", "Phân loại", "Phòng học 1-1"].map((t, i) => h("th", { style: i === 4 ? "text-align:right" : "" }, t)))),
          h("tbody", {}, rows.map((x) => h("tr", {}, h("td", { class: "mono", style: "font-weight:600" }, `${dmy(x.date)}${x.time ? " · " + x.time : ""}${x.minutes ? ` (${x.minutes}p)` : ""}`), h("td", {}, x.topic || courseOf[sc]?.courseId || ""), h("td", {}, teachers[x.teacherId] || teacherList || "—"),
            h("td", {}, pill(x.makeupOf ? "Học bù · Không tính RC" : rcOf(x, sc) ? `Chính thức RC #${rcOf(x, sc).no} · Buổi ${rcOf(x, sc).seq}/10` : "Chính khóa", x.makeupOf ? "amber" : "indigo", "mono")), h("td", { style: "text-align:right" }, meet ? h("a", { class: "btn btn-soft btn-xs", href: meet, target: "_blank", rel: "noopener noreferrer" }, "Vào lớp") : "—")))))) : h("div", { class: "card-body" }, h("p", { class: "note" }, "Hiện chưa có buổi học sắp tới."))),
      h("div", { class: "card" }, h("div", { class: "card-header" }, h("div", {}, h("h3", { class: "card-title" }, "Lịch học cố định hằng tuần"), h("p", { class: "card-subtitle" }, "Khung giờ học 1-1 đã đăng ký với trung tâm")), pill(fixed.join(" · ") || "Chưa có", "slate", "mono")),
        h("div", { class: "card-body note" }, fixed.length ? ["Khung giờ học cố định của bạn là ", h("strong", { class: "mono", style: "color:var(--text-primary)" }, fixed.join(", ")), teacherList ? ` với giáo viên ${teacherList}.` : "."] : "Khung giờ sẽ hiện khi trung tâm tạo buổi học.", meet ? [" ", h("button", { class: "btn btn-secondary btn-xs", type: "button", onclick: () => copy(meet) }, "Sao chép link phòng học cố định")] : null)));
  }

  // ---- Học phí ----
  function tuitionPage(el) {
    const recs = [...tuition].sort((a, b) => (b.dueDate || "").localeCompare(a.dueDate || ""));
    const total = recs.reduce((a, r) => a + (Number(r.totalFee) || 0), 0), paid = recs.reduce((a, r) => a + paidOf(r), 0), debt = recs.reduce((a, r) => a + debtOf(r), 0), all = statusOf({ totalFee: total, installments: recs.flatMap((r) => r.installments || []) });
    const kpi = (label, val, sub, badge, kind, extra = "") => h("div", { class: "kpi-card" }, h("div", { class: "kpi-label" }, h("span", {}, label), pill(badge, kind)), h("div", { class: "kpi-value mono", style: extra }, val), h("div", { class: "kpi-sub" }, sub));
    if (!recs.length) { el.replaceChildren(h("div", { class: "card", id: "tuitionEmpty", style: "padding:32px;text-align:center" }, h("h3", { style: "margin:0 0 6px" }, "Chưa có thông tin học phí"), h("p", { class: "note" }, "Trung tâm sẽ cập nhật học phí và các đợt thanh toán của bạn tại đây."))); return; }
    el.replaceChildren(
      h("div", { class: "kpi-strip", id: "tuitionKpis" }, kpi("Tổng học phí", vnd(total), `${recs.length} gói học`, "Gói học", "indigo"), kpi("Đã thanh toán", vnd(paid), `${total ? Math.round(paid / total * 100) : 0}% tổng học phí`, "Đã đóng", "emerald", "color:var(--emerald)"),
        kpi("Còn lại", vnd(debt), debt ? "Cần thanh toán" : "Không còn khoản nợ", debt ? "Còn nợ" : "Đã đủ", debt ? "rose" : "emerald", debt ? "color:var(--rose)" : ""), kpi("Trạng thái", STATUS_TEXT[all], all === "paid" ? "Bạn đã hoàn thành học phí" : "Xem chi tiết từng gói bên dưới", all === "paid" ? "Hoàn thành" : "Chưa hoàn thành", STATUS_PILL[all])),
      ...recs.map((r) => { const st = statusOf(r), over = isOverdue(r, today), pct = Number(r.totalFee) ? Math.min(100, Math.round(paidOf(r) / Number(r.totalFee) * 100)) : 0;
        return h("div", { class: "card", style: "margin-bottom:16px", "data-tuition": r.id },
          h("div", { class: "card-header" }, h("div", {}, h("h3", { class: "card-title" }, r.packageLabel || r.courseId || "Gói học"), h("p", { class: "card-subtitle" }, r.dueDate ? `Hạn đóng: ${dmy(r.dueDate)}` : "Chưa đặt hạn đóng")), h("div", { class: "pillrow" }, pill(STATUS_TEXT[st], STATUS_PILL[st]), over ? pill("Quá hạn", "amber") : null)),
          h("div", { class: "card-body" }, h("div", { style: "display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px" },
            h("div", { class: "kv", style: "display:block" }, h("span", { class: "k" }, "Tổng học phí"), h("div", { class: "mono", style: "font-weight:700" }, vnd(r.totalFee))), h("div", { class: "kv", style: "display:block" }, h("span", { class: "k" }, "Đã thanh toán"), h("div", { class: "mono", style: "font-weight:700;color:var(--emerald)" }, vnd(paidOf(r)))),
            h("div", { class: "kv", style: "display:block" }, h("span", { class: "k" }, "Còn lại"), h("div", { class: "mono", style: "font-weight:700;" + (debtOf(r) ? "color:var(--rose)" : "") }, vnd(debtOf(r))))),
            h("div", { class: "fee-bar" }, h("div", { style: `width:${pct}%` })), h("div", { class: "note" }, `Đã đóng ${pct}%`),
            h("h4", { style: "margin:16px 0 8px;font-size:12px;text-transform:uppercase;letter-spacing:.05em;color:var(--text-secondary)" }, "Các đợt thanh toán"),
            (r.installments || []).length ? h("div", { style: "display:flex;flex-direction:column;gap:8px" }, r.installments.map((i) => h("div", { class: "receipt-item action-item", "data-receipt": i.receiptNo || "" },
              h("div", {}, h("div", { style: "display:flex;align-items:center;gap:8px" }, i.receiptNo ? pill(i.receiptNo, "emerald", "mono") : null, h("strong", { class: "mono" }, dmy(i.date))), (i.method || i.note) ? h("div", { class: "note", style: "margin-top:4px" }, [i.method, i.note].filter(Boolean).join(" · ")) : null),
              h("div", { class: "mono", style: "font-weight:700;color:var(--emerald)" }, "+" + vnd(i.amount)))))
              : h("div", { class: "msg err", style: "margin:0" }, "Chưa ghi nhận đợt thanh toán nào.")));
      }));
  }

  shell = mountAppShell({
    root, brandSub: "Student Portal · Học viên 1-1", identity: { portal: "Cổng Học viên", name, sub: `${sc} · RC${rep.rcNo} (${rep.inRc}/10)`, subMono: true, who: "Học viên" }, onSignOut, hero, initial: "schedule",
    topRight: (api) => [todayChip(), meet ? h("a", { class: "btn btn-primary btn-xs", href: meet, target: "_blank", rel: "noopener noreferrer" }, "▶ Vào lớp học 1-1") : h("button", { class: "btn btn-primary btn-xs", type: "button", onclick: () => api.show("schedule") }, "▶ Vào lớp học 1-1")],
    groups: [{ label: "Cổng học viên", items: [
      { key: "schedule", label: "Lịch học", title: "Lịch học & Phòng học trực tuyến", icon: "calendar", badgeKind: "indigo", refresh: true, render: (el) => schedulePage(el) },
      { key: "reports", label: "Báo cáo", title: "Hồ sơ học tập & Báo cáo RC", crumb: "Báo cáo (Chỉ xem)", icon: "file", render: (el) => renderReportPanel(el, ctx, sc) },
      { key: "tuition", label: "Học phí", title: "Học phí & Thanh toán", icon: "card", refresh: true, render: (el) => tuitionPage(el) },
      { key: "materials", label: "Tài liệu", title: "Tài liệu học tập", icon: "book", render: (el) => renderMaterials(el, materials) },
      { key: "notices", label: "Thông báo", title: "Thông báo", icon: "bell", badgeKind: "rose", render: (el) => renderNoticeFeed(el, { db, uid: user.uid, role: "student", onUnread: (n) => shell.setBadge("notices", n) }) } ] }],
  });
  shell.setBadge("notices", unreadOf(notices));
  const owing = tuition.some((r) => debtOf(r) > 0); if (owing) shell.setBadge("tuition", "!");
  return shell;
}
