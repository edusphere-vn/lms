// Khung giao diện chung cho mọi vai trò: thanh bên (thương hiệu, thẻ người dùng, điều hướng theo nhóm, đổi mật khẩu, đăng xuất), thanh trên (tiêu đề) và vùng nội dung.
// Mỗi trang (view-section) được vẽ một lần rồi chỉ ẩn/hiện, trừ trang đặt refresh:true thì vẽ lại mỗi lần mở.
import { auth, signOut } from "./firebase.js";
import { openPasswordDialog } from "./account.js";
import { h, initials, todayIso, dayName, shortDate } from "./dom.js";
import { icon } from "./icons.js";

const leave = () => signOut(auth);
// A refused read means the rules published in Firebase are older than this page: say what to do, not only the code.
const loadError = (e) => (e.code === "permission-denied" ? "This page is not open for your account yet (permission-denied). Admin: open Settings > Database access to see what to publish." : "Could not load: " + (e.code || e.message));
// The page could not start: say why, and always leave a way out.
export function showStartError(root, e) {
  const text = ["unavailable", "auth/network-request-failed"].includes(e.code) ? "No connection to the server. Check your internet, then try again." : loadError(e);
  root.replaceChildren(h("div", { class: "card start-error" }, h("p", { class: "msg err", role: "alert" }, text), h("div", { class: "page-actions" },
    h("button", { class: "btn btn-primary", type: "button", onclick: () => location.reload() }, "Try again"), h("button", { class: "btn btn-secondary", id: "out", type: "button", onclick: leave }, "Sign out"))));
}

const DRAWER = "(max-width: 1023px)";   // below this width the side menu slides in over the page (same breakpoint as theme.css)
// On phones a table row becomes a card: every cell carries its column name, which theme.css prints above the value.
function labelCells(host) {
  for (const table of host.querySelectorAll("table.data-table")) {
    const names = [...table.querySelectorAll(":scope > thead th")].map((th) => th.textContent.trim());
    for (const cell of table.querySelectorAll(":scope > tbody > tr > td:not([data-label])")) if (cell.colSpan === 1) cell.dataset.label = names[cell.cellIndex] || "";
  }
}
// On phones a toolbar with two or more select boxes keeps them behind one "Filters" button, so the list starts on the first screen.
// The button names how many are in use; wider screens never show it.
function foldFilters(host) {
  for (const group of host.querySelectorAll(".page-toolbar .filter-group:not([data-folds])")) {
    const selects = [...group.querySelectorAll(":scope > select")]; group.dataset.folds = "";
    if (selects.length < 2) continue;
    const text = h("span"), count = () => { const n = selects.filter((s) => s.value).length; text.textContent = n ? `Filters (${n})` : "Filters"; };
    const btn = h("button", { type: "button", class: "btn btn-secondary filter-toggle", "aria-expanded": "false", onclick: () => btn.setAttribute("aria-expanded", String(group.classList.toggle("show-filters"))) }, icon("filter"), text);
    group.addEventListener("change", count); count(); group.append(btn);
  }
}
// Three grey lines while a page loads; they only show when loading takes longer than a moment (theme.css delays them).
const skeleton = () => h("div", { class: "skeleton", role: "status", "data-loading": "" }, h("span", { class: "sr-only" }, "Loading..."), h("i"), h("i"), h("i"));

// groups: [{ label, sub, items: [{ key, label, title, icon, tab, badgeKind, refresh, hidden, navAs, onLeave, render(el, api, alive) }] }]
// tab: the short name of a page that also sits in the bar at the bottom of a phone (at most four; the fifth button opens the full menu).
export function mountAppShell({ root, brandSub, identity, groups, topRight, hero, initial }) {
  const items = groups.flatMap((g) => g.items), byKey = Object.fromEntries(items.map((i) => [i.key, i]));
  const pages = {}, rendered = new Set(), badges = {}, seq = {};
  const title = h("h1", { class: "topbar-title" });
  const backdrop = h("div", { class: "sidebar-backdrop", onclick: () => toggle(false) });
  const badge = (i) => h("span", { class: "nav-badge " + (i.badgeKind || "amber"), "data-badge": i.key, hidden: true });
  const navBtn = (i, sub) => h("button", { type: "button", class: "nav-item" + (sub ? " nav-sub-item" : ""), "data-nav": i.key, "data-tab": i.key, onclick: () => show(i.key) },
    i.icon ? icon(i.icon) : null, i.label, badge(i));
  const roleCard = identity ? h("div", { class: "sidebar-role-card" }, h("div", { class: "role-avatar" }, initials(identity.name)),
    h("div", { class: "grow" }, h("div", { class: "role-name ellipsis" }, identity.name),
      h("div", { class: "role-sub" }, identity.sub || ""))) : null;
  const footer = h("div", { class: "sidebar-footer" }, h("button", { class: "linkbtn", id: "changePassword", type: "button", onclick: openPasswordDialog }, "Change password"), h("button", { class: "btn btn-secondary btn-xs", id: "out", type: "button", onclick: leave }, "Sign out"));
  const closeMenu = h("button", { class: "mobile-menu-btn", type: "button", "aria-label": "Close menu", onclick: () => toggle(false) }, icon("close"));
  const sidebar = h("aside", { class: "sidebar", id: "sideMenu", "aria-label": "Main menu" },
    h("div", { class: "sidebar-brand" }, h("a", { class: "brand-lockup", href: "#", onclick: (e) => { e.preventDefault(); show(initial || items[0].key); } }, h("div", { class: "brand-mark" }, "E"), h("div", {}, h("span", { class: "brand-name" }, "Edusphere"), h("span", { class: "brand-sub" }, brandSub))),
      closeMenu),
    roleCard,
    h("nav", { class: "sidebar-nav", id: "appNav", "aria-label": "Pages" }, groups.map((g) => [g.label ? h("div", { class: "nav-group-label" }, g.label) : null, g.items.filter((i) => !i.hidden).map((i) => navBtn(i, g.sub))])),
    footer);
  const openMenu = (cls, ...kids) => h("button", { class: cls, type: "button", "aria-controls": "sideMenu", "aria-expanded": "false", onclick: () => toggle(true) }, kids);
  const topMenu = openMenu("mobile-menu-btn", icon("menu"), h("span", { class: "sr-only" }, "Open menu")), moreTab = openMenu("tab-item", icon("menu"), h("span", {}, "More"));
  const tabs = items.filter((i) => i.tab && !i.hidden).slice(0, 4);
  const tabbar = h("nav", { class: "tabbar", "aria-label": "Main pages" }, tabs.map((i) => h("button", { type: "button", class: "tab-item", "data-bar": i.key, onclick: () => show(i.key) }, icon(i.icon), h("span", {}, i.tab), badge(i))), moreTab);
  const host = h("main", { class: "main-content", id: "main", tabindex: "-1" });
  const right = h("div", { class: "topbar-right", id: "topRight" });
  const wrapper = h("div", { class: "main-wrapper" },
    h("header", { class: "topbar" }, h("div", { class: "topbar-inner" }, h("div", { class: "topbar-left" }, topMenu, title), right)), host);
  root.replaceChildren(h("div", { class: "app-shell" }, h("button", { type: "button", class: "skip-link", onclick: () => host.focus() }, "Skip to the page"), backdrop, sidebar, wrapper, tabbar));
  if (hero) host.append(hero);   // thanh thông tin cố định đầu trang (vd. thẻ học viên)
  for (const i of items) { pages[i.key] = h("section", { class: "view-section", "data-page": i.key, id: "view-" + i.key }); host.append(pages[i.key]); }

  new MutationObserver(() => { labelCells(host); foldFilters(host); }).observe(host, { childList: true, subtree: true });

  // The slide-in menu: while it is open the page behind it cannot be reached, while it is closed its own buttons cannot. Esc closes it.
  const drawer = matchMedia(DRAWER);
  let opener = null;
  function toggle(open) {
    const was = sidebar.classList.contains("open");
    if (open && !was) opener = document.activeElement;
    sidebar.classList.toggle("open", open); backdrop.classList.toggle("open", open);
    sidebar.inert = drawer.matches && !open; wrapper.inert = tabbar.inert = open;
    for (const b of [topMenu, moreTab]) b.setAttribute("aria-expanded", String(open));
    if (open) closeMenu.focus(); else if (was) opener?.focus?.();
  }
  drawer.addEventListener("change", () => toggle(false));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && sidebar.classList.contains("open")) toggle(false); });
  function setBadge(key, value) { badges[key] = value; for (const el of root.querySelectorAll(`[data-badge="${key}"]`)) { el.textContent = value ?? ""; el.hidden = value == null || value === "" || value === 0; } }
  async function paint(key) {
    const item = byKey[key], el = pages[key], my = (seq[key] = (seq[key] || 0) + 1), loading = skeleton();
    el.replaceChildren(loading);
    try { await item.render(el, api, () => my === seq[key]); if (my === seq[key]) loading.remove(); } catch (e) { if (my === seq[key]) el.replaceChildren(h("p", { class: "msg err", role: "alert" }, loadError(e))); console.error(e); }
  }
  // from: "link" adds a step the browser's Back button can undo, "back" is that button itself, "start" is the first page
  async function show(key, from = "link") {
    if (!byKey[key]) key = initial || items[0].key;
    const item = byKey[key];
    if (api.current && api.current !== key) { const prev = byKey[api.current]; prev.onLeave?.(); if (prev.refresh) { seq[prev.key] = (seq[prev.key] || 0) + 1; pages[prev.key].replaceChildren(); rendered.delete(prev.key); } }   // trang vẽ lại mỗi lần mở thì dọn khi rời đi (tránh trùng id với trang khác)
    const navKey = (typeof item.navAs === "function" ? item.navAs() : item.navAs) || key;   // trang ẩn (vd. hồ sơ lớp) sáng mục menu của trang cha
    for (const i of items) { pages[i.key].classList.toggle("active", i.key === key); for (const b of root.querySelectorAll(`[data-nav="${i.key}"], [data-bar="${i.key}"]`)) { b.classList.toggle("active", i.key === navKey); if (i.key === navKey) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); } }
    moreTab.classList.toggle("active", !tabs.some((i) => i.key === navKey)); host.dataset.page = key;
    title.textContent = item.title || item.label; document.title = `${title.textContent} - Edusphere LMS`; toggle(false);
    try { if (from !== "back") history[from === "link" && api.current && api.current !== key ? "pushState" : "replaceState"](null, "", location.pathname + location.search + "#" + key); } catch { /* khong sao */ }
    window.scrollTo?.(0, 0);
    for (const b of right.querySelectorAll("[data-goto]")) b.hidden = b.dataset.goto === key;
    api.current = key;   // đặt trước khi vẽ: trang vẽ chậm không được ghi đè trang mở sau nó
    if (item.refresh || !rendered.has(key)) { rendered.add(key); await paint(key); }
  }
  // vẽ lại một trang (kể cả trang đang ẩn) hoặc đánh dấu để lần mở sau vẽ lại
  function refresh(key = api.current) { if (key === api.current) return paint(key); rendered.delete(key); }
  const api = { show: (key) => show(key), refresh, setBadge, page: (k) => pages[k], current: null, host, right };
  const tr = typeof topRight === "function" ? topRight(api) : topRight;
  if (tr) right.replaceChildren(...[].concat(tr).filter(Boolean));
  const hash = location.hash.slice(1);
  show(byKey[hash] && !byKey[hash].hidden ? hash : initial || items[0].key, "start");
  // Back and Forward move between pages. With a dialog open, Back only closes the dialog.
  addEventListener("popstate", () => {
    const dlg = document.querySelector("dialog[open]");
    if (dlg) { dlg.close(); history.pushState(null, "", location.pathname + location.search + "#" + api.current); return; }
    const key = location.hash.slice(1); if (byKey[key] && key !== api.current) show(key, "back");
  });
  return api;
}

// "Wed, Dec 23" on the right of the top bar (Vietnam date, like every class time)
export const todayChip = () => h("span", { class: "today-chip" }, `${dayName(todayIso())}, ${shortDate(todayIso())}`);
