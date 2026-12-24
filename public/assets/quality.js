// Admin "Teacher quality": one month, one line per teacher: reports on time, cancelled classes, students who renewed.
import { collection, query, where } from "./firebase.js";
import { docs, loadConfig } from "./data.js";
import { teacherQuality, ON_TIME_HOURS } from "./quality-core.js";
import { monthRange } from "./payroll-core.js";
import { rulesFrom } from "./report-rules.js";
import { h, dmy, kpi, pill, plural, todayIso } from "./dom.js";

export async function renderQuality(main, { db, alive = () => true }) {
  const today = todayIso(), out = h("div", {}), month = h("input", { type: "month", id: "tqMonth", "aria-label": "Month", class: "input-control", value: today.slice(0, 7), max: today.slice(0, 7) });
  main.replaceChildren(h("div", { class: "page-toolbar" }, h("div", { class: "filter-group" }, month)), out);
  const [teachers, enrollments, config] = await Promise.all([docs(collection(db, "teachers")), docs(collection(db, "enrollments")), loadConfig(db)]), from0 = rulesFrom(config);
  let asked = 0;
  const share = (pct, text, good, fair) => (pct == null ? h("span", { class: "note" }, "—") : [pill(`${pct}%`, pct >= good ? "emerald" : pct >= fair ? "amber" : "rose"), h("div", { class: "cell-sub" }, text)]);
  async function load() {
    const ym = month.value || today.slice(0, 7), { from, to } = monthRange(ym), my = ++asked;
    out.replaceChildren(h("p", { class: "note" }, "Loading..."));
    try {
      const sessions = await docs(query(collection(db, "sessions"), where("date", ">=", from), where("date", "<=", to < today ? to : today)));
      if (!alive() || my !== asked) return;
      const rows = teacherQuality({ teachers, sessions, enrollments, ym, today, rulesFrom: from0, now: Date.now() }), sum = (k) => rows.reduce((a, r) => a + r[k], 0), due = sum("onTime") + sum("late") + sum("missing");
      out.replaceChildren(
        h("div", { class: "kpi-strip", id: "tqStats" }, kpi("Classes taught", sum("taught"), plural(rows.length, "teacher")), kpi("Reports on time", due ? `${Math.round((sum("onTime") / due) * 100)}%` : "—", `${sum("late")} late, ${sum("missing")} missing`),
          kpi("Cancelled classes", sum("cancelled"), `${sum("handedOver")} taught by a substitute`), kpi("Renewed", sum("ended") ? `${sum("renewed")} of ${sum("ended")}` : "—", "Packages that ended this month")),
        h("div", { class: "card" }, h("div", { class: "table-wrap" }, h("table", { class: "data-table", id: "tqTable" }, h("thead", {}, h("tr", {}, ["Teacher", "Classes taught", "Reports on time", "Cancelled", "To a substitute", "Students renewed"].map((x) => h("th", {}, x)))),
          h("tbody", {}, rows.length ? rows.map((r) => h("tr", { "data-teacher": r.id }, h("td", {}, h("div", { class: "cell-main" }, r.name)), h("td", { class: "mono" }, r.taught), h("td", {}, share(r.onTimePct, `${r.late} late, ${r.missing} missing`, 90, 70)), h("td", { class: "mono" }, r.cancelled), h("td", { class: "mono" }, r.handedOver), h("td", {}, share(r.renewPct, `${r.renewed} of ${r.ended}`, 70, 40))))
            : h("tr", {}, h("td", { colspan: 6, class: "table-empty" }, "No classes this month.")))))),
        h("p", { class: "note" }, `On time means the report was saved within ${ON_TIME_HOURS} hours after the class. Only classes from ${dmy(from0)} are checked. Renewed counts packages that ended this month and were followed by a new package; it belongs to the package's main teacher.`));
    } catch (e) { if (my === asked) out.replaceChildren(h("p", { class: "msg err" }, "Could not load: " + (e.code || e.message))); }
  }
  month.onchange = load; await load();
}
