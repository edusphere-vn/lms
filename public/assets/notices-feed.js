// Thông báo cho một vai trò, có trạng thái đã đọc / chưa đọc lưu theo từng tài khoản (noticeReads/{uid}).
// Dùng chung cho giáo viên, học viên, agency (admin tạo thông báo ở Quản lý → Thông báo).
import { collection, getDocs, getDoc, setDoc, doc, query, where } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";
import { h, pill } from "./dom.js";

export async function loadNotices(db, uid, role) {
  const [snap, rd] = await Promise.all([getDocs(query(collection(db, "notices"), where("active", "==", true), where("target", "in", ["all", role]))), getDoc(doc(db, "noticeReads", uid)).catch(() => null)]);
  const read = rd?.data?.()?.read || {};
  return { list: snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)), read };
}
export const unreadOf = ({ list, read }) => list.filter((n) => !read[n.id]).length;

// onUnread(n): gọi mỗi khi số chưa đọc đổi (để cập nhật chấm đỏ ở thanh bên)
export async function renderNoticeFeed(el, { db, uid, role, onUnread = () => {}, title = "Thông báo từ trung tâm" }) {
  const state = await loadNotices(db, uid, role);
  let filter = "all";
  const save = () => setDoc(doc(db, "noticeReads", uid), { read: state.read, updatedAt: Date.now() }).catch(() => {});
  const markRead = (ids) => { const now = Date.now(); let changed = false; for (const id of ids) if (!state.read[id]) { state.read[id] = now; changed = true; } if (changed) { save(); paint(); } };
  const badge = h("span", {}), feed = h("div", { id: "noticesList" }), bAll = h("button", { type: "button", class: "btn btn-xs", id: "nfAll", onclick: () => { filter = "all"; paint(); } }, "Tất cả thông báo"), bUn = h("button", { type: "button", class: "btn btn-xs", id: "nfUnread", onclick: () => { filter = "unread"; paint(); } }, "Chưa đọc");
  function paint() {
    const un = unreadOf(state); onUnread(un);
    badge.replaceChildren(pill(`${un} chưa đọc`, un ? "indigo" : "slate"));
    bAll.className = "btn btn-xs " + (filter === "all" ? "btn-primary" : "btn-secondary"); bUn.className = "btn btn-xs " + (filter === "unread" ? "btn-primary" : "btn-secondary");
    const list = filter === "unread" ? state.list.filter((n) => !state.read[n.id]) : state.list;
    feed.replaceChildren(...(list.length ? list.map((n) => { const unread = !state.read[n.id];
      return h("div", { class: "notif-item" + (unread ? " unread" : ""), "data-notice": n.id, style: "cursor:pointer", onclick: () => markRead([n.id]) },
        h("div", { style: "display:flex;gap:12px;align-items:flex-start" }, unread ? h("span", { class: "notif-dot" }) : h("span", { style: "width:8px" }),
          h("div", { style: "flex:1;min-width:0" }, h("div", { style: "display:flex;justify-content:space-between;gap:8px" }, h("strong", {}, n.title || ""), unread ? h("button", { type: "button", class: "btn btn-secondary btn-xs", style: "flex-shrink:0", onclick: (e) => { e.stopPropagation(); markRead([n.id]); } }, "Đánh dấu đã đọc") : null), h("p", { class: "note", style: "white-space:pre-wrap;margin:4px 0 0" }, n.content || ""), n.createdAt ? h("div", { class: "mono", style: "font-size:11px;color:var(--text-muted);margin-top:6px" }, new Date(n.createdAt).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" })) : null)));
    }) : [h("div", { class: "note", style: "padding:24px;text-align:center" }, filter === "unread" ? "Không có thông báo chưa đọc." : "Chưa có thông báo nào.")]));
  }
  el.replaceChildren(h("div", { class: "page-toolbar" }, h("div", { class: "filter-group" }, bAll, bUn), h("button", { type: "button", class: "btn btn-secondary btn-xs", id: "nfReadAll", onclick: () => markRead(state.list.map((n) => n.id)) }, "Đánh dấu tất cả đã đọc")),
    h("div", { class: "card" }, h("div", { class: "card-header" }, h("div", {}, h("h3", { class: "card-title" }, title), h("p", { class: "card-subtitle" }, "Bấm vào một thông báo để đánh dấu đã đọc")), badge), feed));
  paint();
}
