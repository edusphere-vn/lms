// Thư viện tài liệu dạng thẻ (giáo viên xem hết, học viên chỉ xem tài liệu admin cho phép): tìm kiếm và lọc theo loại.
import { h, pill, safeUrl, norm } from "./dom.js";
export const MATERIAL_TYPES = ["Giáo trình", "Slide", "Phiếu từ vựng", "Bài tập"];

export function renderMaterials(el, materials) {
  const list = materials.filter((m) => safeUrl(m.url)).sort((a, b) => (a.title || "").localeCompare(b.title || ""));
  const search = h("input", { type: "search", id: "matSearch", class: "input-control", placeholder: "Tìm giáo trình, slide, bài tập...", style: "width:260px" });
  const types = [...new Set([...MATERIAL_TYPES, ...list.map((m) => m.type).filter(Boolean)])].filter((t) => list.some((m) => m.type === t));
  const sel = h("select", { id: "matType", style: "width:auto" }, h("option", { value: "" }, "Tất cả loại"), types.map((t) => h("option", { value: t }, t)));
  const count = h("span", {}), grid = h("div", { class: "materials-grid", id: "materials" });
  const paint = () => {
    const q = norm(search.value), shown = list.filter((m) => (!q || norm(`${m.title} ${m.note || ""} ${m.level || ""} ${m.courseId || ""}`).includes(q)) && (!sel.value || m.type === sel.value));
    count.replaceChildren(pill(`${shown.length} tài liệu`, "slate"));
    grid.replaceChildren(...(shown.length ? shown.map((m) => h("div", { class: "material-card", "data-material": m.id },
      h("div", {}, h("div", { style: "display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px" }, pill(m.type || "Tài liệu", "indigo"), m.courseId ? h("span", { class: "mono note" }, m.courseId) : null),
        h("h4", { style: "font-size:14.5px;font-weight:700;line-height:1.4;margin:0 0 6px" }, m.title || m.id), m.note ? h("p", { class: "note", style: "line-height:1.5;margin:0" }, m.note) : null),
      h("div", {}, h("div", { class: "note", style: "margin-bottom:10px" }, m.level ? `Cấp độ / chủ đề: ${m.level}` : " "),
        h("a", { class: "btn btn-soft btn-xs", href: m.url, target: "_blank", rel: "noopener noreferrer", style: "display:block;text-align:center" }, "Mở tài liệu")))) : [h("p", { class: "note" }, list.length ? "Không có tài liệu khớp bộ lọc." : "Chưa có tài liệu.")]));
  };
  search.oninput = paint; sel.onchange = paint;
  el.replaceChildren(h("div", { class: "toolbar-row" }, h("div", { class: "filter-group" }, search, sel), count), grid); paint();
}
