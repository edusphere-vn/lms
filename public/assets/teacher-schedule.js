// Teacher "My schedule": the week from the created classes, or the fixed 30-minute grid the admin keeps (view only).
import { normName, splitNames } from "./grid-core.js";
import { renderGridView } from "./grid-view.js";
import { sessionStatus, attendancePill } from "./sessions-filter.js";
import { rcOf } from "./dossier.js";
import { classPhase, addMinutes } from "./time-core.js";
import { askTeacherLeave, leaveList } from "./leave.js";
import { h, dm, iso, dateOf, addDays, dayName, thisMonday, weekLabel } from "./dom.js";
import { icon } from "./icons.js";

const LEGEND = [["done", "Report done"], ["missing", "Report or photo missing"], ["next", "Coming up"], ["makeup", "Make-up or trial (not counted)"]];

export function schedulePage(t) {
  let week = iso(thisMonday()), mode = "week";
  const { nameOf, sessions } = t;
  const state = (x) => (x.kind === "demo" || x.makeupOf ? "makeup" : t.doneOf(x) ? "done" : classPhase(x) === "next" ? "next" : "missing");

  function fixedGrid() {
    const hint = h("p", { class: "note", id: "gridHint" }, "Vietnam time. Click a student's name to open their report. The admin keeps this grid; you can only view it.");
    const pick = (text) => {
      const byName = new Map(Object.keys(t.students).map((sc) => [normName(nameOf(sc)), sc])), scs = splitNames(text).map((n) => byName.get(normName(n))).filter(Boolean);
      if (scs.length) { t.openProfile([...new Set(scs)]); return; }
      hint.textContent = `"${text}" is not in your student list. Ask the admin to check the name on the grid.`; hint.className = "msg err";
    };
    return [h("div", { class: "card" }, h("div", { class: "grid-caption" }, hint), h("div", { class: "card-body" }, renderGridView(t.cells, { h, onPick: pick })))];
  }
  function weekView(days, setMode) {
    const inWeek = sessions.filter((x) => x.date >= days[0] && x.date <= days[6]), times = [...new Set(inWeek.map((x) => x.time || "—"))].sort();
    const card = (x) => { const r = rcOf(x, x.scs[0]);
      return h("button", { type: "button", class: "slot-card st-" + state(x), "data-slot": x.id, title: t.namesOf(x), onclick: () => t.openReport(x.id) },
        h("div", { class: "sc-name" }, h("i", { class: "dot" }), t.namesOf(x)),
        h("div", { class: "sc-sub" }, `${x.kind === "demo" ? "Trial" : x.makeupOf ? "Make-up" : r ? `RC${r.no} ${r.seq}/10` : attendancePill(sessionStatus(x))[0]} · ${x.minutes || 25} min`)); };
    // a phone is too narrow for seven columns: it gets the same classes as a list, day by day (theme.css shows one or the other)
    const agenda = () => h("div", { class: "card agenda", id: "weekAgenda" }, days.map((d) => [d, inWeek.filter((x) => x.date === d).sort((a, b) => (a.time || "").localeCompare(b.time || ""))]).filter(([, list]) => list.length).map(([d, list]) =>
      h("section", { class: d === t.today ? "today" : "" }, h("h2", {}, `${dayName(d)} ${dm(d)}${d === t.today ? " · Today" : ""}`), list.map((x) =>
        h("div", { class: "agenda-row" }, h("div", { class: "agenda-time mono" }, h("b", {}, x.time || "—"), x.time ? h("span", { class: "note ph-time" }, `PH ${addMinutes(x.time, t.phOffset * 60)}`) : null), card(x))))));
    if (!inWeek.length) return [h("div", { class: "card note" }, "No classes this week yet. See the ", h("button", { type: "button", class: "linkbtn", onclick: () => setMode("fixed") }, "fixed grid"), " the admin keeps.")];
    return [agenda(), h("div", { class: "card week-card" }, h("div", { class: "week-grid-wrap" }, h("table", { class: "week-grid", id: "weekGrid" },
      h("thead", {}, h("tr", {}, h("th", { class: "time" }, "Vietnam", h("span", { class: "note ph-time" }, "Phil.")), days.map((d) => h("th", { class: d === t.today ? "today" : "" }, `${dayName(d)} `, h("span", { class: "mono" }, dm(d)))))),
      h("tbody", {}, times.map((time) => h("tr", {}, h("td", { class: "time" }, time, time === "—" ? null : h("span", { class: "note ph-time" }, addMinutes(time, t.phOffset * 60))),
        days.map((d) => h("td", { class: "slot" + (d === t.today ? " today" : "") }, inWeek.filter((x) => x.date === d && (x.time || "—") === time).map(card))))))))),
      h("p", { class: "note" }, "Only times with classes are shown. Click a class to open its report.")];
  }
  return function render(el) {
    const again = () => render(el), go = (w) => { week = w; again(); }, setMode = (m) => { mode = m; again(); };
    const asked = leaveList({ db: t.db, list: t.leaves, onDone: again });
    const days = Array.from({ length: 7 }, (_, i) => addDays(week, i)), current = iso(thisMonday());
    const seg = (m, text, id) => h("button", { type: "button", id, class: "seg-btn" + (mode === m ? " on" : ""), "aria-pressed": String(mode === m), onclick: () => setMode(m) }, text);
    el.replaceChildren(h("div", { class: "page-toolbar" }, h("div", { class: "filter-group" },
      mode === "week" ? [h("div", { class: "week-nav" }, h("button", { type: "button", "aria-label": "Previous week", onclick: () => go(addDays(week, -7)) }, icon("left")), h("strong", { class: "mono", id: "schedLabel" }, weekLabel(dateOf(week))), h("button", { type: "button", "aria-label": "Next week", onclick: () => go(addDays(week, 7)) }, icon("right"))),
        h("button", { type: "button", class: "btn btn-secondary btn-xs", disabled: week === current, onclick: () => go(current) }, "This week")] : null,
      h("div", { class: "seg", role: "group", "aria-label": "View" }, seg("week", "Week", "viewWeek"), seg("fixed", "30-min grid", "viewFixed"))),
      mode === "week" ? h("div", { class: "legend-row" }, LEGEND.map(([k, l]) => h("span", { class: "st-" + k }, h("i", { class: "dot" }), l))) : null,
      h("button", { type: "button", class: "btn btn-secondary", id: "askLeave", onclick: () => askTeacherLeave({ db: t.db, teacherId: t.tid, list: t.leaves, onDone: again }) }, "Ask for leave")),
      asked.length ? h("section", { class: "card", id: "myLeave" }, h("div", { class: "card-header" }, h("h2", { class: "card-title" }, "My leave requests")), h("div", { class: "card-body action-list" }, asked)) : "",
      ...(mode === "fixed" ? fixedGrid() : weekView(days, setMode)));
  };
}
