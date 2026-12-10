// Progress chart for the student report (General tab): total score of each test (Entrance, Exam 1, Exam 2...)
// with the CEFR level lines, plus how much each skill moved from the first test to the latest one.
// Same chart for every account: student, agency, teacher and admin.
import { h } from "./dom.js";
import { kindOf, totalOf, levelOf } from "./eval-core.js";
import { RUBRICS } from "./defaults.js";

// Points to draw: one per test that has a total, in test order. (No DOM; tested with node.)
export function progressSeries(evaluations, spec) {
  return evaluations.map((e) => ({ no: e.rcNo, kind: e.kind || kindOf(e.rcNo), date: e.date || "", total: totalOf(e, spec), scores: e.scores || {}, level: "" }))
    .filter((p) => p.total != null && !Number.isNaN(Number(p.total)) && Number(p.total) <= (spec.ielts ? 9 : spec.totalMax || 100)).sort((a, b) => a.no - b.no)
    .map((p) => ({ ...p, total: Number(p.total), level: levelOf(spec.scale, Number(p.total)) }));
}
// First and latest score of each skill.
export function skillGains(points, spec) {
  if (points.length < 2) return [];
  const a = points[0], b = points[points.length - 1];
  return spec.criteria.filter((k) => a.scores[k] != null && b.scores[k] != null).map((k) => ({ skill: k, from: Number(a.scores[k]), to: Number(b.scores[k]) }));
}
// Level lines inside the y range.
export function levelLines(spec, lo, hi) {
  return Object.values(RUBRICS).filter((r) => r.scale === spec.scale && r.min > lo && r.min < hi).map((r) => ({ value: r.min, level: r.level }));
}

const NS = "http://www.w3.org/2000/svg";
const s = (tag, attrs = {}, ...kids) => { const el = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v); for (const c of kids.flat(Infinity)) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c))); return el; };
const fmtDate = (d) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : "");

export function renderProgress(evaluations, spec) {
  const pts = progressSeries(evaluations, spec), unit = spec.ielts ? "Band" : `out of ${spec.totalMax}`;
  const wrap = h("section", { class: "card perf", id: "perfChart" }, h("div", { class: "perf-head" }, h("h3", {}, spec.ielts ? "Band score by test" : `Total score by test (${unit})`), h("span", { class: "note" }, "Each test ends a 10-class report cycle. Dashed lines are CEFR levels.")));
  if (!pts.length) { wrap.append(h("p", { class: "note", "data-perf-empty": "" }, "The chart appears after the first test score is approved.")); return wrap; }
  const max = spec.ielts ? 9 : spec.totalMax, totals = pts.map((p) => p.total);
  const step = spec.ielts ? 1 : 10, lo = Math.max(0, Math.floor((Math.min(...totals) - step) / step) * step), hi = Math.min(max, Math.ceil((Math.max(...totals) + step) / step) * step);
  const W = 640, H = 220, L = 34, R = 40, T = 14, B = 30, x = (i) => L + (pts.length === 1 ? (W - L - R) / 2 : (i * (W - L - R)) / (pts.length - 1)), y = (v) => T + ((hi - v) / (hi - lo || 1)) * (H - T - B);
  const tip = h("div", { class: "perf-tip", hidden: true });
  const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, class: "perf-svg", role: "img", "aria-label": `${spec.ielts ? "Band" : "Total"} score by test: ` + pts.map((p) => `${p.kind} ${p.total}`).join(", ") },
    levelLines(spec, lo, hi).map((l) => [s("line", { x1: L, x2: W - R, y1: y(l.value), y2: y(l.value), class: "perf-grid" }), s("text", { x: W - R + 6, y: y(l.value) + 4, class: "perf-lvl" }, l.level)]),
    [lo, hi].map((v) => s("text", { x: L - 6, y: y(v) + 4, class: "perf-axis", "text-anchor": "end" }, v)),
    s("line", { x1: L, x2: W - R, y1: H - B, y2: H - B, class: "perf-base" }),
    s("polyline", { points: pts.map((p, i) => `${x(i)},${y(p.total)}`).join(" "), class: "perf-line" }),
    pts.map((p, i) => s("text", { x: x(i), y: H - 10, class: "perf-axis", "text-anchor": "middle" }, p.kind)),
    s("text", { x: x(pts.length - 1), y: y(pts[pts.length - 1].total) - 12, class: "perf-last", "text-anchor": "middle" }, `${pts[pts.length - 1].total}${pts[pts.length - 1].level ? " · " + pts[pts.length - 1].level : ""}`),
    pts.map((p, i) => { const g = s("g", { class: "perf-pt", tabindex: "0", "data-point": p.kind }, s("circle", { cx: x(i), cy: y(p.total), r: 14, class: "perf-hit" }), s("circle", { cx: x(i), cy: y(p.total), r: 5, class: "perf-dot" }));
      const show = () => { tip.hidden = false; tip.replaceChildren(h("span", {}, `${p.kind} · ${fmtDate(p.date)}`), h("b", {}, `${p.total}${spec.ielts ? "" : "/" + max}${p.level ? " · " + p.level : ""}`)); tip.style.left = `${(x(i) / W) * 100}%`; tip.style.top = `${(y(p.total) / H) * 100}%`; };
      g.addEventListener("mouseenter", show); g.addEventListener("focus", show); g.addEventListener("mouseleave", () => { tip.hidden = true; }); g.addEventListener("blur", () => { tip.hidden = true; });
      return g; }));
  wrap.append(h("div", { class: "perf-plot" }, svg, tip));
  const gains = skillGains(pts, spec);
  if (gains.length) {
    const top = spec.max || 20;
    wrap.append(h("div", { class: "perf-skills", id: "perfSkills" }, h("h4", {}, `Skills (out of ${top}): ${pts[0].kind} → ${pts[pts.length - 1].kind}`),
      gains.map((g) => h("div", { class: "perf-skill", "data-skill": g.skill }, h("span", { class: "perf-skill-name" }, g.skill),
        h("span", { class: "perf-bar" }, h("span", { class: "perf-from", style: `width:${(Math.min(g.from, g.to) / top) * 100}%` }), h("span", { class: g.to >= g.from ? "perf-gain" : "perf-drop", style: `width:${(Math.abs(g.to - g.from) / top) * 100}%` })),
        h("span", { class: "perf-skill-val mono" }, `${g.from} → `, h("b", {}, g.to)))),
      h("div", { class: "perf-legend note" }, h("span", {}, h("i", { class: "perf-from" }), pts[0].kind), h("span", {}, h("i", { class: "perf-gain" }), "Gain"))));
  }
  return wrap;
}
