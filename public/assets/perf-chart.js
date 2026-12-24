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
// The sentence on top of a student's report: how far the total went up since the first test, or the latest score.
export function progressHeadline(points, spec) {
  const a = points[0], b = points[points.length - 1], up = points.length > 1 ? +(b.total - a.total).toFixed(1) : 0;
  return up > 0 ? `Up ${up} ${spec.ielts ? "band" : "point"}${up === 1 ? "" : "s"} since ${a.no === 0 ? "the entrance test" : a.kind}` : `Latest test: ${spec.ielts ? `band ${b.total}` : `${b.total}/${spec.totalMax}`}`;
}
// Level lines inside the y range.
export function levelLines(spec, lo, hi) {
  return Object.values(RUBRICS).filter((r) => r.scale === spec.scale && r.min > lo && r.min < hi).map((r) => ({ value: r.min, level: r.level }));
}

const NS = "http://www.w3.org/2000/svg";
const s = (tag, attrs = {}, ...kids) => { const el = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v); for (const c of kids.flat(Infinity)) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c))); return el; };
const fmtDate = (d) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : "");

export function renderProgress(evaluations, spec, { title } = {}) {
  const pts = progressSeries(evaluations, spec), max = spec.ielts ? 9 : spec.totalMax;
  const wrap = h("section", { class: "perf", id: "perfChart" }, h("div", { class: "perf-head" },
    h("h4", {}, title || (spec.ielts ? "Band score by test" : `Total score by test (out of ${spec.totalMax})`)),
    h("span", { class: "perf-key note" }, h("i", { class: "perf-key-line" }), "Score", h("i", { class: "perf-key-dash" }), "CEFR level")));
  if (!pts.length) { wrap.append(h("p", { class: "note perf-empty", "data-perf-empty": "" }, "The chart appears after the first test score is approved.")); return wrap; }
  const totals = pts.map((p) => p.total), step = spec.ielts ? 1 : 10;
  const lo = Math.max(0, Math.floor((Math.min(...totals) - step / 2) / step) * step), hi = Math.min(max, Math.ceil((Math.max(...totals) + step / 2) / step) * step);
  const ticks = []; for (let v = lo; v <= hi + 1e-9; v += step) ticks.push(+v.toFixed(1));
  const tip = h("div", { class: "perf-tip", hidden: true }), plot = h("div", { class: "perf-plot" });
  // Drawn at the real pixel width (no scaling), so text stays 11-12px whatever the column width.
  const draw = (W, HH = 230) => {
    if (!W) return;
    const H = Math.max(200, Math.min(340, HH)), L = 30, R = 34, T = 22, B = 28, inner = W - L - R;
    const x = (i) => L + (pts.length === 1 ? inner / 2 : (i * inner) / (pts.length - 1)), y = (v) => T + ((hi - v) / (hi - lo || 1)) * (H - T - B);
    const last = pts[pts.length - 1], line = pts.map((p, i) => `${x(i)},${y(p.total)}`).join(" ");
    const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: "perf-svg", role: "img", "aria-label": `${spec.ielts ? "Band" : "Total"} score by test: ` + pts.map((p) => `${p.kind} ${p.total}`).join(", ") },
      ticks.map((v) => [s("line", { x1: L, x2: W - R, y1: y(v), y2: y(v), class: v === lo ? "perf-base" : "perf-grid" }), s("text", { x: L - 8, y: y(v) + 4, class: "perf-axis", "text-anchor": "end" }, v)]),
      levelLines(spec, lo, hi).map((l) => [s("line", { x1: L, x2: W - R, y1: y(l.value), y2: y(l.value), class: "perf-lvl-line" }), s("text", { x: W - R + 6, y: y(l.value) + 4, class: "perf-lvl" }, l.level)]),
      pts.length > 1 ? s("polygon", { points: `${x(0)},${y(lo)} ${line} ${x(pts.length - 1)},${y(lo)}`, class: "perf-area" }) : null,
      s("polyline", { points: line, class: "perf-line" }),
      pts.map((p, i) => s("text", { x: x(i), y: H - 8, class: "perf-axis", "text-anchor": pts.length > 1 && i === 0 ? "start" : pts.length > 1 && i === pts.length - 1 ? "end" : "middle" }, p.kind)),
      s("text", { x: x(pts.length - 1), y: y(last.total) - 12, class: "perf-last", "text-anchor": pts.length > 1 ? "end" : "middle" }, `${last.total}${last.level ? " · " + last.level : ""}`),
      pts.map((p, i) => { const g = s("g", { class: "perf-pt", tabindex: "0", "data-point": p.kind }, s("circle", { cx: x(i), cy: y(p.total), r: 14, class: "perf-hit" }), s("circle", { cx: x(i), cy: y(p.total), r: 4.5, class: "perf-dot" }));
        const show = () => { tip.hidden = false; tip.replaceChildren(h("span", {}, `${p.kind}${p.date ? " · " + fmtDate(p.date) : ""}`), h("b", {}, `${p.total}${spec.ielts ? "" : "/" + max}${p.level ? " · " + p.level : ""}`)); tip.style.left = `${x(i)}px`; tip.style.top = `${y(p.total)}px`; };
        g.addEventListener("mouseenter", show); g.addEventListener("focus", show); g.addEventListener("mouseleave", () => { tip.hidden = true; }); g.addEventListener("blur", () => { tip.hidden = true; });
        return g; }));
    plot.replaceChildren(svg, tip);
  };
  let lastW = 0, lastH = 0;
  // The svg is absolutely placed (see .perf-svg), so the plot box takes the height of its card row and the chart fills it.
  const fit = () => { const w = Math.floor(plot.clientWidth), hh = Math.floor(plot.clientHeight); if (w && (w !== lastW || hh !== lastH)) { lastW = w; lastH = hh; draw(w, hh || 230); } };
  if (typeof ResizeObserver === "function") new ResizeObserver(fit).observe(plot);
  draw(560);   // first paint before layout; redrawn at the real width as soon as it is known
  queueMicrotask(fit);
  wrap.append(plot);
  return wrap;
}
