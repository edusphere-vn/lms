// Hiển thị chỉ đọc một phiếu đánh giá cuối RC (bảng điểm, nhận xét từng tiêu chí, General Review). Dùng trong hồ sơ lớp và trang Báo cáo của học viên / agency.
import { h, dmy } from "./dom.js";
import { kindOf, totalOf, levelOf } from "./eval-core.js";

export function evalTable(ev, sp) {
  const keys = Object.keys(ev.scores || {}).filter((k) => k !== "Band Score"), cols = keys.length ? keys : sp.criteria, tot = totalOf(ev, sp);
  return h("div", { class: "wrap", tabindex: "0", role: "region", "aria-label": "Test scores" }, h("table", { class: "evtable" }, h("thead", {}, h("tr", {}, ["Date", ...cols, sp.ielts ? "Band Score" : "Total", "Level"].map((t) => h("th", {}, t)))),
    h("tbody", {}, h("tr", {}, h("td", {}, dmy(ev.date)), cols.map((k) => h("td", {}, ev.scores?.[k] ?? "")), h("td", {}, h("strong", {}, tot ?? "")), h("td", {}, h("strong", {}, ev.level || levelOf(sp.scale, tot)))))));
}
// badge: phần tử trạng thái (chỉ giáo viên / admin thấy), null với học viên và agency
export function evaluationView(ev, no, sp, badge = null) {
  const cm = ev.comments || {}, keys = Object.keys(cm).filter((k) => k !== "General Review");
  return h("section", { class: "evaluation", "data-eval": no }, h("div", { class: "evhead" }, h("h4", {}, `EVALUATION · ${ev.kind || kindOf(no)}`), badge),
    evalTable(ev, sp), keys.map((k) => h("div", { class: "fv" }, h("span", { class: "k" }, k), h("p", {}, cm[k]))),
    cm["General Review"] ? h("div", { class: "fv" }, h("span", { class: "k" }, "General Review"), h("p", {}, cm["General Review"])) : null);
}
