// Thư viện tài liệu dạng thẻ (giáo viên xem hết, học viên chỉ xem tài liệu admin cho phép): tìm kiếm và lọc theo loại.
import { h, pill, safeUrl, norm, copyText } from "./dom.js";
// Stored values stay as they were first saved (Vietnamese); labels are English.
export const MATERIAL_TYPES = [["Giáo trình", "Book"], ["Slide", "Slides"], ["Phiếu từ vựng", "Word list"], ["Bài tập", "Homework"]];
export const typeLabel = (t) => (MATERIAL_TYPES.find(([v]) => v === t) || [t, t])[1] || "Material";

export function renderMaterials(el, materials) {
  const list = materials.filter((m) => safeUrl(m.url)).sort((a, b) => (a.title || "").localeCompare(b.title || ""));
  const search = h("input", { type: "search", id: "matSearch", class: "input-control", placeholder: "Search books, slides, homework...", style: "width:260px" });
  const types = [...new Set([...MATERIAL_TYPES.map(([v]) => v), ...list.map((m) => m.type).filter(Boolean)])].filter((t) => list.some((m) => m.type === t));
  const sel = h("select", { id: "matType", "aria-label": "Type of material", class: "input-control" }, h("option", { value: "" }, "All types"), types.map((t) => h("option", { value: t }, typeLabel(t))));
  const count = h("span", {}), grid = h("div", { class: "materials-grid", id: "materials" });
  const paint = () => {
    const q = norm(search.value), shown = list.filter((m) => (!q || norm(`${m.title} ${m.note || ""} ${m.level || ""} ${m.courseId || ""}`).includes(q)) && (!sel.value || m.type === sel.value));
    count.replaceChildren(pill(`${shown.length} materials`, "slate"));
    grid.replaceChildren(...(shown.length ? shown.map((m) => h("div", { class: "material-card", "data-material": m.id },
      h("div", { style: "display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px" }, pill(typeLabel(m.type), "blue"), h("span", { class: "mono note", style: "font-size:12px" }, m.courseId || "All courses")),
      h("h2", { style: "font-size:15px;font-weight:700;line-height:1.4;margin:0 0 6px;text-transform:none;letter-spacing:0;color:var(--text-primary)" }, m.title || m.id),
      m.note ? h("p", { class: "note", style: "line-height:1.55;margin:0" }, m.note) : null,
      h("div", { class: "material-meta" }, h("span", {}, "Level: ", h("b", {}, m.level || "All levels")), m.updatedAt ? h("span", { class: "mono" }, `Updated: ${new Date(m.updatedAt).toLocaleDateString("en-GB")}`) : null),
      h("div", { class: "material-actions" }, h("a", { class: "btn btn-secondary btn-xs", href: m.url, target: "_blank", rel: "noopener noreferrer", style: "justify-content:center" }, "Open"),
        h("button", { class: "btn btn-soft btn-xs", type: "button", onclick: async (e) => { const b = e.currentTarget; if (await copyText(m.url)) b.textContent = "Link copied"; else window.open(m.url, "_blank", "noopener"); } }, "Copy link")))) : [h("div", { class: "card empty", style: "grid-column:1/-1" }, h("p", { class: "note", style: "margin:0" }, list.length ? "No materials match this filter." : "No materials yet."))]));
  };
  search.oninput = paint; sel.onchange = paint;
  el.replaceChildren(h("div", { class: "page-toolbar" }, h("div", { class: "filter-group" }, search, sel), count), grid); paint();
}
