// Student report for students and agencies: a few numbers, then the same report form every account uses
// (General with the progress chart, then RC1, RC2...), read-only. Only approved test scores are shown.
import { buildReport } from "./report-core.js";
import { mountDossier } from "./dossier.js";
import { h } from "./dom.js";

// ctx: { db, user, role, students, sessions, courseOf, evaluations (approved), teachers }
// opts.pkg: classes in the package (agency view shows how many are left)
export function renderReportPanel(el, ctx, sc, _initialTab, opts = {}) {
  const { sessions, evaluations } = ctx, r = buildReport({ sc, sessions, evaluations });
  const approved = evaluations.filter((e) => e.sc === sc && e.status === "Approved");
  const rate = r.counted ? Math.round((r.present / r.counted) * 100) : 100;
  const kpi = (label, val, sub) => h("div", { class: "kpi-card" }, h("div", { class: "kpi-label" }, label), h("div", { class: "kpi-value mono", "data-kpi": label }, val), h("div", { class: "kpi-sub" }, sub));
  const box = h("div", { class: "card", id: "reportsCard", "data-sc": sc });
  el.replaceChildren(
    h("div", { class: "kpi-strip", id: "reportKpis" },
      kpi("Classes taken", opts.pkg ? `${r.counted} / ${opts.pkg}` : `${r.counted}`, opts.pkg ? `${Math.max(0, opts.pkg - r.counted)} left in the package` : "Present and absent classes"),
      kpi("Attendance", `${rate}%`, `${r.present} present, ${r.absent} absent`),
      kpi("Current cycle", `RC${r.rcNo} · ${r.inRc}/10`, `${Math.floor(r.counted / 10)} cycles finished`),
      kpi("Tests approved", `${approved.length}`, "Scores appear after the centre approves them")),
    box);
  mountDossier(ctx, [sc], box, { head: false });
}
