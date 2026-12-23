// Khung giao diện chung cho mọi vai trò: thanh bên (thương hiệu, thẻ người dùng, điều hướng theo nhóm, đổi mật khẩu, đăng xuất), thanh trên (tiêu đề) và vùng nội dung.
// Mỗi trang (view-section) được vẽ một lần rồi chỉ ẩn/hiện, trừ trang đặt refresh:true thì vẽ lại mỗi lần mở.
import { auth, signOut } from "./firebase.js";
import { openPasswordDialog } from "./account.js";
import { h, initials, todayIso, dayName, shortDate } from "./dom.js";

const leave = () => signOut(auth);
// A refused read means the rules published in Firebase are older than this page: say what to do, not only the code.
const loadError = (e) => (e.code === "permission-denied" ? "This page is not open for your account yet (permission-denied). Admin: open Settings > Database access to see what to publish." : "Could not load: " + (e.code || e.message));
// The page could not start: say why, and always leave a way out.
export function showStartError(root, e) {
  const text = ["unavailable", "auth/network-request-failed"].includes(e.code) ? "No connection to the server. Check your internet, then try again." : loadError(e);
  root.replaceChildren(h("div", { class: "card start-error" }, h("p", { class: "msg err", role: "alert" }, text), h("div", { class: "page-actions" },
    h("button", { class: "btn btn-primary", type: "button", onclick: () => location.reload() }, "Try again"), h("button", { class: "btn btn-secondary", id: "out", type: "button", onclick: leave }, "Sign out"))));
}

// Biểu tượng menu (lấy từ file mẫu)
const ICONS = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  table: '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="3" y1="10" x2="21" y2="10"/><line x1="9" y1="4" x2="9" y2="22"/><line x1="15" y1="4" x2="15" y2="22"/>',
  check: '<polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>',
  dollar: '<line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',
  db: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/>',
  book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
  bell: '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="3" y1="10" x2="21" y2="10"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="16" y1="2" x2="16" y2="6"/>',
  users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  card: '<rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/>',
  pen: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>',
};
export function icon(name, size) {
  const t = document.createElement("template");
  t.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"${size ? ` width="${size}" height="${size}"` : ""}>${ICONS[name] || ""}</svg>`;
  return t.content.firstChild;
}

// groups: [{ label, sub, items: [{ key, label, title, icon, badgeKind, refresh, hidden, navAs, onLeave, render(el, api, alive) }] }]
export function mountAppShell({ root, brandSub, identity, groups, topRight, hero, initial }) {
  const items = groups.flatMap((g) => g.items), byKey = Object.fromEntries(items.map((i) => [i.key, i]));
  const pages = {}, rendered = new Set(), badges = {}, seq = {};
  const title = h("h1", { class: "topbar-title" });
  const backdrop = h("div", { class: "sidebar-backdrop", onclick: () => toggle(false) });
  const navBtn = (i, sub) => h("button", { type: "button", class: "nav-item" + (sub ? " nav-sub-item" : ""), "data-nav": i.key, "data-tab": i.key, onclick: () => show(i.key) },
    i.icon && !sub ? icon(i.icon) : null, i.label, h("span", { class: "nav-badge " + (i.badgeKind || "amber"), "data-badge": i.key, hidden: true }));
  const roleCard = identity ? h("div", { class: "sidebar-role-card" }, h("div", { class: "role-avatar" }, initials(identity.name)),
    h("div", { class: "grow" }, h("div", { class: "role-name ellipsis" }, identity.name),
      h("div", { class: "role-sub" }, identity.sub || ""))) : null;
  const footer = h("div", { class: "sidebar-footer" }, h("button", { class: "linkbtn", id: "changePassword", type: "button", onclick: openPasswordDialog }, "Change password"), h("button", { class: "btn btn-secondary btn-xs", id: "out", type: "button", onclick: leave }, "Sign out"));
  const sidebar = h("aside", { class: "sidebar", "aria-label": "Main menu" },
    h("div", { class: "sidebar-brand" }, h("a", { class: "brand-lockup", href: "#", onclick: (e) => { e.preventDefault(); show(initial || items[0].key); } }, h("div", { class: "brand-mark" }, "E"), h("div", {}, h("span", { class: "brand-name" }, "Edusphere"), h("span", { class: "brand-sub" }, brandSub))),
      h("button", { class: "mobile-menu-btn", type: "button", "aria-label": "Close menu", onclick: () => toggle(false) }, "✕")),
    roleCard,
    h("nav", { class: "sidebar-nav", id: "appNav" }, groups.map((g) => [g.label ? h("div", { class: "nav-group-label" }, g.label) : null, g.items.filter((i) => !i.hidden).map((i) => navBtn(i, g.sub))])),
    footer);
  const host = h("main", { class: "main-content", id: "main" });
  const right = h("div", { class: "topbar-right", id: "topRight" });
  const wrapper = h("div", { class: "main-wrapper" },
    h("header", { class: "topbar" }, h("div", { class: "topbar-inner" }, h("div", { class: "topbar-left" }, h("button", { class: "mobile-menu-btn", type: "button", "aria-label": "Open menu", onclick: () => toggle(true) }, "☰"), title), right)), host);
  root.replaceChildren(h("div", { class: "app-shell" }, backdrop, sidebar, wrapper));
  if (hero) host.append(hero);   // thanh thông tin cố định đầu trang (vd. thẻ học viên)
  for (const i of items) { pages[i.key] = h("section", { class: "view-section", "data-page": i.key, id: "view-" + i.key }); host.append(pages[i.key]); }

  function toggle(open) { sidebar.classList.toggle("open", open); backdrop.classList.toggle("open", open); }
  function setBadge(key, value) { badges[key] = value; const el = sidebar.querySelector(`[data-badge="${key}"]`); if (el) { el.textContent = value ?? ""; el.hidden = value == null || value === "" || value === 0; } }
  async function paint(key) {
    const item = byKey[key], el = pages[key], my = (seq[key] = (seq[key] || 0) + 1), loading = h("p", { class: "note", "data-loading": "" }, "Loading...");
    el.replaceChildren(loading);
    try { await item.render(el, api, () => my === seq[key]); if (my === seq[key]) loading.remove(); } catch (e) { if (my === seq[key]) el.replaceChildren(h("p", { class: "msg err" }, loadError(e))); console.error(e); }
  }
  async function show(key) {
    if (!byKey[key]) key = initial || items[0].key;
    const item = byKey[key];
    if (api.current && api.current !== key) { const prev = byKey[api.current]; prev.onLeave?.(); if (prev.refresh) { seq[prev.key] = (seq[prev.key] || 0) + 1; pages[prev.key].replaceChildren(); rendered.delete(prev.key); } }   // trang vẽ lại mỗi lần mở thì dọn khi rời đi (tránh trùng id với trang khác)
    const navKey = (typeof item.navAs === "function" ? item.navAs() : item.navAs) || key;   // trang ẩn (vd. hồ sơ lớp) sáng mục menu của trang cha
    for (const i of items) { pages[i.key].classList.toggle("active", i.key === key); const b = sidebar.querySelector(`[data-nav="${i.key}"]`); if (b) { b.classList.toggle("active", i.key === navKey); b.setAttribute("aria-current", String(i.key === navKey)); } }
    title.textContent = item.title || item.label; toggle(false);
    try { history.replaceState(null, "", location.pathname + location.search + "#" + key); } catch { /* khong sao */ }
    window.scrollTo?.(0, 0);
    for (const b of right.querySelectorAll("[data-goto]")) b.hidden = b.dataset.goto === key;
    api.current = key;   // đặt trước khi vẽ: trang vẽ chậm không được ghi đè trang mở sau nó
    if (item.refresh || !rendered.has(key)) { rendered.add(key); await paint(key); }
  }
  // vẽ lại một trang (kể cả trang đang ẩn) hoặc đánh dấu để lần mở sau vẽ lại
  function refresh(key = api.current) { if (key === api.current) return paint(key); rendered.delete(key); }
  const api = { show, refresh, setBadge, page: (k) => pages[k], current: null, host, right };
  const tr = typeof topRight === "function" ? topRight(api) : topRight;
  if (tr) right.replaceChildren(...[].concat(tr).filter(Boolean));
  const hash = location.hash.slice(1);
  show(byKey[hash] && !byKey[hash].hidden ? hash : initial || items[0].key);
  return api;
}

// "Wed, Dec 23" on the right of the top bar (Vietnam date, like every class time)
export const todayChip = () => h("span", { class: "today-chip" }, `${dayName(todayIso())}, ${shortDate(todayIso())}`);
