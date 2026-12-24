// Student report for students and agencies: how far the student has come, a few numbers, then the same report form every account uses
// (General with the progress chart, then RC1, RC2...), read-only. Only approved test scores are shown.
import { buildReport } from "./report-core.js";
import { mountDossier } from "./dossier.js";
import { evalSpec } from "./eval-core.js";
import { progressSeries, progressHeadline, skillGains } from "./perf-chart.js";
import { h, dmy, kpi, plural } from "./dom.js";

function progressCard(approved, spec) {
  const points = progressSeries(approved, spec), last = points[points.length - 1];
  if (!last) return "";
  const gains = skillGains(points, spec), score = spec.ielts ? `band ${last.total}` : `${last.total}/${spec.totalMax}`;
  return h("section", { class: "card progress-card", id: "progressCard" }, h("div", {}, h("h2", {}, progressHeadline(points, spec)), h("p", { class: "note" }, [`${last.kind}: ${score}`, last.level && `level ${last.level}`, last.date && dmy(last.date)].filter(Boolean).join(", "))),
    gains.length ? h("dl", {}, gains.map((g) => h("div", {}, h("dt", {}, g.skill), h("dd", { class: g.to > g.from ? "good" : null }, g.from === g.to ? `${g.to}` : `${g.from} to ${g.to}`)))) : null);
}

// ctx: { db, user, role, students, sessions, courseOf, evaluations (approved), teachers }
// opts.use: packageUse() of the running package (agency view shows how many classes are left)
export function renderReportPanel(el, ctx, sc, opts = {}) {
  const { sessions, evaluations } = ctx, r = buildReport({ sc, sessions, evaluations });
  const approved = evaluations.filter((e) => e.sc === sc && e.status === "Approved");
  const rate = r.counted ? Math.round((r.present / r.counted) * 100) : 100;
  const box = h("div", { class: "card", id: "reportsCard", "data-sc": sc });
  el.replaceChildren(progressCard(approved, evalSpec(ctx.courseOf[sc]?.courseId)),
    h("div", { class: "kpi-strip", id: "reportKpis" },
      kpi("Classes taken", `${r.counted}`, opts.use ? `${opts.use.left} of ${opts.use.total} left in the package` : "Present and absent classes"),
      kpi("Attendance", `${rate}%`, `${r.present} present, ${r.absent} absent`),
      kpi("Current cycle", `RC${r.rcNo}, ${r.inRc}/10`, `${plural(Math.floor(r.counted / 10), "cycle")} finished`),
      kpi("Tests approved", approved.length, "Scores appear after the centre approves them")),
    box);
  mountDossier(ctx, [sc], box, { head: false });
}
