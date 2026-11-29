// Khung giao diện chung cho mọi vai trò: thanh bên (thương hiệu, thẻ người dùng, điều hướng theo nhóm), thanh trên (breadcrumb + tiêu đề) và vùng nội dung.
// Mỗi trang (view-section) được vẽ một lần rồi chỉ ẩn/hiện, trừ trang đặt refresh:true thì vẽ lại mỗi lần mở.
import { h, initials } from "./dom.js";

// groups: [{ label, items: [{ key, label, title, refresh, badge, render(el, api) }] }]
export function mountAppShell({ root, brandSub, identity, groups, onSignOut, topRight, banner, hero, initial }) {
  const items = groups.flatMap((g) => g.items), byKey = Object.fromEntries(items.map((i) => [i.key, i]));
  const pages = {}, rendered = new Set(), badges = {}, seq = {};
  const crumbRoot = h("span", {}, identity.portal), crumbPage = h("span", {}), title = h("h1", { class: "topbar-title" });
  const backdrop = h("div", { class: "sidebar-backdrop", onclick: () => toggle(false) });
  const sidebar = h("aside", { class: "sidebar", "aria-label": "Điều hướng chính" },
    h("div", { class: "sidebar-brand" }, h("a", { class: "brand-lockup", href: "#", onclick: (e) => { e.preventDefault(); show(initial || items[0].key); } }, h("div", { class: "brand-mark" }, "E"), h("div", {}, h("span", { class: "brand-name" }, "Edusphere"), h("span", { class: "brand-sub" }, brandSub))),
      h("button", { class: "mobile-menu-btn", type: "button", "aria-label": "Đóng menu", onclick: () => toggle(false) }, "✕")),
    identity.name ? h("div", { class: "sidebar-role-card" }, h("div", { class: "role-avatar" }, initials(identity.name)), h("div", { style: "min-width:0" }, h("div", { class: "role-name", style: "font-weight:700;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis" }, identity.name), h("div", { class: "note" }, identity.sub || ""))) : null,
    h("nav", { class: "sidebar-nav", id: "appNav" }, groups.map((g) => [g.label ? h("div", { class: "nav-group-label" }, g.label) : null, g.items.filter((i) => !i.hidden).map((i) => h("button", { type: "button", class: "nav-item", "data-nav": i.key, "data-tab": i.key, onclick: () => show(i.key) }, i.label, h("span", { class: "nav-badge amber", "data-badge": i.key, hidden: true })))])),
    h("div", { class: "sidebar-footer" }, h("div", { class: "role-switch-header" }, h("span", {}, identity.who || ""), h("span", { class: "mono", style: "color:var(--emerald)" }, "● Live")), h("button", { class: "btn btn-secondary btn-xs", id: "out", type: "button", onclick: onSignOut }, "Đăng xuất")));
  const host = h("main", { class: "main-content", id: "main" });
  const wrapper = h("div", { class: "main-wrapper" },
    h("header", { class: "topbar" }, h("div", { class: "topbar-inner" }, h("div", { class: "topbar-left" }, h("button", { class: "mobile-menu-btn", type: "button", "aria-label": "Mở menu", onclick: () => toggle(true) }, "☰"), h("div", {}, h("div", { class: "breadcrumb" }, crumbRoot, h("span", {}, "/"), crumbPage), title)), h("div", { class: "topbar-right", id: "topRight" }, topRight || null)), banner || null), host);
  root.replaceChildren(h("div", { class: "app-shell" }, backdrop, sidebar, wrapper));
  if (hero) host.append(hero);   // thanh thông tin cố định đầu trang (vd. thẻ học viên)
  for (const i of items) { pages[i.key] = h("section", { class: "view-section", "data-page": i.key, id: "view-" + i.key }); host.append(pages[i.key]); }

  function toggle(open) { sidebar.classList.toggle("open", open); backdrop.classList.toggle("open", open); }
  function setBadge(key, value) { badges[key] = value; const el = sidebar.querySelector(`[data-badge="${key}"]`); if (el) { el.textContent = value ?? ""; el.hidden = value == null || value === "" || value === 0; } }
  async function paint(key) {
    const item = byKey[key], el = pages[key], my = (seq[key] = (seq[key] || 0) + 1), loading = h("p", { class: "note", "data-loading": "" }, "Đang tải...");
    el.replaceChildren(loading);
    try { await item.render(el, api, () => my === seq[key]); if (my === seq[key]) loading.remove(); } catch (e) { if (my === seq[key]) el.replaceChildren(h("p", { class: "msg err" }, "Không tải được: " + (e.code || e.message))); console.error(e); }
  }
  async function show(key) {
    if (!byKey[key]) key = initial || items[0].key;
    const item = byKey[key];
    if (api.current && api.current !== key) { const prev = byKey[api.current]; prev.onLeave?.(); if (prev.refresh) { seq[prev.key] = (seq[prev.key] || 0) + 1; pages[prev.key].replaceChildren(); rendered.delete(prev.key); } }   // trang vẽ lại mỗi lần mở thì dọn khi rời đi (tránh trùng id với trang khác)
    const navKey = (typeof item.navAs === "function" ? item.navAs() : item.navAs) || key;   // trang ẩn (vd. hồ sơ lớp) sáng mục menu của trang cha
    for (const i of items) { pages[i.key].classList.toggle("active", i.key === key); const b = sidebar.querySelector(`[data-nav="${i.key}"]`); if (b) { b.classList.toggle("active", i.key === navKey); b.setAttribute("aria-current", String(i.key === navKey)); } }
    crumbPage.textContent = item.label; title.textContent = item.title || item.label; toggle(false);
    try { history.replaceState(null, "", location.pathname + location.search + "#" + key); } catch { /* khong sao */ }
    if (item.refresh || !rendered.has(key)) { rendered.add(key); await paint(key); }
    api.current = key; window.scrollTo?.(0, 0);
  }
  // vẽ lại một trang (kể cả trang đang ẩn) hoặc đánh dấu để lần mở sau vẽ lại
  function refresh(key = api.current) { if (key === api.current) return paint(key); rendered.delete(key); }
  const api = { show, refresh, setBadge, page: (k) => pages[k], current: null, host };
  const hash = location.hash.slice(1);
  show(byKey[hash] && !byKey[hash].hidden ? hash : initial || items[0].key);
  return api;
}
