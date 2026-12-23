// Teacher "Today": the classes of the day first (join, then write the report), then reports that wait, then tests that are due.
import { classPhase, addMinutes } from "./time-core.js";
import { MISSING_LABEL } from "./report-rules.js";
import { monthPay } from "./teacher-pay.js";
import { h, dm, dayName, byTime, vnd, pill, kpi, plural, safeUrl, cycleStrip } from "./dom.js";

const PHASE = { now: ["On now", "blue"], next: ["Later today", "slate"], past: ["Report to do", "amber"] };
const SHOW = 6;

export function todayPage(t, el) {
  const { today, sessions, students, nameOf } = t, ym = today.slice(0, 7), pay = monthPay(t, ym), rc = t.cycles();
  const todays = sessions.filter((x) => x.date === today).sort(byTime), done = todays.filter(t.doneOf).length;
  const waiting = t.waiting(), older = waiting.filter((x) => x.date < today);
  const names = (x) => x.scs.map((sc, i) => [i ? ", " : "", h("button", { type: "button", class: "name-link", onclick: () => t.openProfile([sc]) }, nameOf(sc))]);
  const cycle = (sc, r) => (r ? [cycleStrip(r.seq, r.marks, { no: r.no }), h("span", { class: "note mono" }, `RC${r.no}, ${r.seq}/10`)] : h("span", { class: "note" }, "No cycle yet"));
  const reportBtn = (x, primary) => h("button", { class: "btn btn-xs " + (primary ? "btn-primary" : "btn-secondary"), type: "button", "data-open-report": x.id, onclick: () => t.openReport(x.id) }, t.doneOf(x) ? "View report" : "Write report");

  const classRow = (x) => {
    const phase = classPhase(x), sc = x.scs[0], ok = t.doneOf(x), meet = safeUrl(students[sc]?.meetLink), kind = x.kind === "demo" ? "Trial" : x.makeupOf ? "Make-up" : "";
    const cancelled = ok && x.scs.every((s) => x.attendance?.[s] === "Cancelled");
    return h("div", { class: `day-row is-${phase}`, "data-id": x.id },
      h("div", { class: "day-time" }, h("b", { class: "mono" }, x.time || "—"), x.time ? h("span", { class: "note mono" }, `PH ${addMinutes(x.time, t.phOffset * 60)}`) : null),
      h("div", { class: "day-who" }, h("div", {}, names(x), kind ? [" ", pill(kind, "amber")] : null), h("div", { class: "note" }, [x.scs.map((s) => t.courseOf[s]?.courseId).filter(Boolean).join(", "), `${x.minutes || 25} min`].filter(Boolean).join(", "))),
      h("div", { class: "day-cycle" }, cycle(sc, rc.now(sc))),
      h("div", { class: "day-state" }, cancelled ? pill("Cancelled", "rose") : ok ? pill("Report done", "emerald") : pill(...PHASE[phase])),
      h("div", { class: "day-act" }, meet && phase !== "past" ? h("a", { class: "btn btn-xs btn-primary", href: meet, target: "_blank", rel: "noopener noreferrer" }, "Join class") : null, phase === "next" ? null : reportBtn(x, phase === "past" && !ok)));
  };
  const lateRow = (x) => {
    const lk = t.lockFor(x);
    return h("div", { class: "action-item", "data-late": x.id }, h("div", {}, h("b", {}, t.namesOf(x)), h("span", { class: "note" }, `  ${dayName(x.date)} ${dm(x.date)}${x.time ? " " + x.time : ""}`),
      h("div", { class: "note" }, lk ? `Opens after the report of ${dayName(lk.prev.date)} ${dm(lk.prev.date)}` : `Missing: ${t.missOf(x).map((m) => MISSING_LABEL[m]).join(", ")}`)), lk ? null : reportBtn(x, false));
  };
  const testRow = (sc, no, last, r, ready) => h("div", { class: "action-item" + (ready ? " urgent" : ""), "data-due": `${sc}_${no}` },
    h("div", {}, h("b", {}, nameOf(sc)), h("div", { class: "cycle-line" }, cycle(sc, r || { no, seq: ready ? 10 : 9, marks: [] }))),
    h("button", { class: "btn btn-xs " + (ready ? "btn-primary" : "btn-secondary"), type: "button", onclick: () => t.openProfile([sc], last?.id) }, ready ? "Write test scores" : "Open report"));
  const tests = [...rc.due.map((d) => testRow(d.sc, d.no, d.last, null, true)), ...rc.near.map((x) => testRow(x.sc, x.r.no, rc.latest[x.sc], x.r, false))];
  const card = (title, sub, body, attrs = {}) => h("section", { class: "card", ...attrs }, h("div", { class: "card-header" }, h("div", {}, h("h3", { class: "card-title" }, title), sub ? h("p", { class: "card-subtitle" }, sub) : null)), body);

  el.replaceChildren(
    h("div", { class: "kpi-strip", id: "tStats" },
      kpi("Classes today", todays.length, todays.length ? `${done} of ${todays.length} reports done` : "Free day", { onclick: () => t.shell.show("schedule") }),
      kpi("Reports to write", waiting.length, waiting.length ? "Not paid until complete" : "All reports are done", { tone: waiting.length ? "warn" : "", onclick: () => (waiting.length ? t.openReport(waiting[0].id) : t.shell.show("report")) }),
      kpi(`Pay so far, ${ym.slice(5)}/${ym.slice(0, 4)}`, vnd(pay.sum), pay.incomplete ? `${plural(pay.incomplete, "class waits", "classes wait")} for a report` : pay.bonus ? `Includes bonus ${vnd(pay.bonus)}` : "Grows as you report classes", { onclick: () => t.shell.show("payroll") }),
      kpi("My students", Object.keys(students).length, rc.due.length ? `${plural(rc.due.length, "test")} due` : "No test due", { onclick: () => t.shell.show("students") })),
    card("Today's classes", todays.length ? "Vietnam time first, Philippine time below it" : null, todays.length ? h("div", { class: "day-list", id: "todayList" }, todays.map(classRow)) : h("div", { class: "card-body note" }, "No classes today.")),
    h("div", { class: "overview-split" },
      card("Reports from earlier days", older.length ? "Oldest first. Each student's next report opens after the previous one." : null,
        h("div", { class: "card-body action-list", id: "lateReports" }, older.length ? older.slice(0, SHOW).map(lateRow) : h("p", { class: "note" }, "Nothing left from earlier days."), older.length > SHOW ? h("p", { class: "note" }, `${older.length - SHOW} more on Class reports.`) : null)),
      card("End-of-cycle tests", "Students at class 9 or 10 of their cycle", h("div", { class: "card-body action-list", id: "dueEvals" }, tests.length ? tests : h("p", { class: "note" }, "No test to write now.")))));
}
