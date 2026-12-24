// Teacher "Today": the day on one line, the next class with what was done last time, the classes of the day (join, then write the report), then reports that wait, then tests that are due.
import { classPhase, addMinutes, minutesTo } from "./time-core.js";
import { MISSING_LABEL } from "./report-rules.js";
import { holidayStrip } from "./holidays.js";
import { dayLine } from "./day-board.js";
import { h, dm, dmy, dayName, byTime, pill, kpi, plural, safeUrl, cycleStrip, absentNote } from "./dom.js";

const PHASE = { now: ["On now", "blue"], next: ["Later today", "slate"], past: ["Report to do", "amber"] };
const SHOW = 6;

export function todayPage(t, el) {
  const { today, sessions, students, nameOf } = t, rc = t.cycles();
  const todays = sessions.filter((x) => x.date === today).sort(byTime), done = todays.filter(t.doneOf).length;
  const waiting = t.waiting(), older = waiting.filter((x) => x.date < today);
  const names = (x) => x.scs.map((sc, i) => [i ? ", " : "", h("button", { type: "button", class: "name-link", onclick: () => t.openProfile([sc]) }, nameOf(sc))]);
  const cycle = (sc, r) => (r ? [cycleStrip(r.seq, r.marks, { no: r.no }), h("span", { class: "note mono" }, `RC${r.no}, ${r.seq}/10`, absentNote(r.marks))] : h("span", { class: "note" }, "No cycle yet"));
  const reportBtn = (x, primary) => h("button", { class: "btn btn-xs " + (primary ? "btn-primary" : "btn-secondary"), type: "button", "data-open-report": x.id, onclick: () => t.openReport(x.id) }, t.doneOf(x) ? "View report" : "Write report");

  // Real reports can fill a page: two lines of each part, the rest behind "Show all".
  function lastClass({ date, topic, lesson, feedback }) {
    const parts = [topic && h("b", { class: "clamp" }, topic), lesson && h("div", { class: "clamp" }, lesson), feedback && h("div", { class: "note clamp" }, feedback)].filter(Boolean);
    const box = h("div", { class: "last-class" }, h("span", { class: "note" }, `Last class, ${dmy(date)}`), parts);
    if ([topic, lesson, feedback].some((x) => x && (x.length > 120 || x.split("\n").length > 2))) {
      const btn = h("button", { type: "button", class: "linkbtn", id: "lastClassMore", "aria-expanded": "false", onclick: () => { const open = box.classList.toggle("open"); btn.textContent = open ? "Show less" : "Show all"; btn.setAttribute("aria-expanded", String(open)); } }, "Show all");
      box.append(btn);
    }
    return box;
  }
  // The class that is on or comes next, with what the student did last time, so the teacher knows where to go on.
  function nextCard() {
    const x = sessions.filter((s) => classPhase(s) !== "past" && !s.scs.every((sc) => s.attendance?.[sc] === "Cancelled")).sort(byTime)[0];
    if (!x) return null;
    const sc = x.scs[0], meet = safeUrl(students[sc]?.meetLink), on = classPhase(x) === "now";
    const last = sessions.filter((s) => s.scs.includes(sc) && (s.topic || s.lesson || s.feedback) && byTime(s, x) < 0).sort(byTime).pop();
    const when = h("span", {}), paint = () => { const min = minutesTo(x); when.textContent = classPhase(x) === "now" ? "On now" : min > 0 && min <= 60 ? `Starts in ${min} min` : x.date === today ? "Today" : `${dayName(x.date)} ${dm(x.date)}`; };
    paint(); const timer = setInterval(() => { if (when.isConnected) paint(); else clearInterval(timer); }, 20000);
    return h("section", { class: `card next-class is-${on ? "now" : "next"}`, id: "nextClass", "data-id": x.id },
      h("div", { class: "next-when" }, when, h("b", { class: "mono" }, x.time || "—"), x.time ? h("span", { class: "note mono" }, `PH ${addMinutes(x.time, t.phOffset * 60)}`) : null),
      h("div", { class: "grow" }, h("h2", {}, names(x)), h("p", { class: "note" }, [x.scs.map((s) => t.courseOf[s]?.courseId).filter(Boolean).join(", "), `${x.minutes || 25} min`].filter(Boolean).join(", ")),
        last ? lastClass(last)
          : h("p", { class: "note" }, "No report from an earlier class yet.")),
      meet ? h("div", { class: "page-actions" }, h("a", { class: "btn btn-primary btn-lg", href: meet, target: "_blank", rel: "noopener noreferrer" }, "Join class")) : h("span", { class: "note" }, "No class link yet"));
  }
  const isCancelled = (x) => x.scs.every((s) => x.attendance?.[s] === "Cancelled");
  const classRow = (x) => {
    const phase = classPhase(x), sc = x.scs[0], ok = t.doneOf(x), meet = safeUrl(students[sc]?.meetLink), kind = x.kind === "demo" ? "Trial" : x.makeupOf ? "Make-up" : "";
    return h("div", { class: `day-row is-${phase}`, "data-id": x.id },
      h("div", { class: "day-time" }, h("b", { class: "mono" }, x.time || "—"), x.time ? h("span", { class: "note mono" }, `PH ${addMinutes(x.time, t.phOffset * 60)}`) : null),
      h("div", { class: "day-who" }, h("div", {}, names(x), kind ? [" ", pill(kind, "amber")] : null), h("div", { class: "note" }, [x.scs.map((s) => t.courseOf[s]?.courseId).filter(Boolean).join(", "), `${x.minutes || 25} min`].filter(Boolean).join(", "))),
      h("div", { class: "day-cycle" }, cycle(sc, rc.now(sc))),
      h("div", { class: "day-state" }, ok && isCancelled(x) ? pill("Cancelled", "rose") : ok ? pill("Report done", "emerald") : pill(...PHASE[phase])),
      h("div", { class: "day-act" }, meet && phase !== "past" ? h("a", { class: "btn btn-xs btn-primary", href: meet, target: "_blank", rel: "noopener noreferrer" }, "Join class") : null, phase === "next" ? null : reportBtn(x, phase === "past" && !ok)));
  };
  const stateOf = (x) => { const phase = classPhase(x); return isCancelled(x) ? "off" : t.doneOf(x) ? "done" : phase === "past" ? "todo" : phase; };
  const line = dayLine(todays, { stateOf, namesOf: t.namesOf, onOpen: (x) => { const row = el.querySelector(`.day-row[data-id="${x.id}"]`); row?.scrollIntoView({ block: "center" }); row?.querySelector("button, a")?.focus(); } });
  const lateRow = (x) => {
    const lk = t.lockFor(x);
    return h("div", { class: "action-item", "data-late": x.id }, h("div", {}, h("b", {}, t.namesOf(x)), h("span", { class: "note" }, `  ${dayName(x.date)} ${dm(x.date)}${x.time ? " " + x.time : ""}`),
      h("div", { class: "note" }, lk ? `Opens after the report of ${dayName(lk.prev.date)} ${dm(lk.prev.date)}` : `Missing: ${t.missOf(x).map((m) => MISSING_LABEL[m]).join(", ")}`)), lk ? null : reportBtn(x, false));
  };
  const testRow = (sc, no, last, r, ready) => h("div", { class: "action-item" + (ready ? " urgent" : ""), "data-due": `${sc}_${no}` },
    h("div", {}, h("b", {}, nameOf(sc)), h("div", { class: "cycle-line" }, cycle(sc, r || { no, seq: ready ? 10 : 9, marks: [] }))),
    h("button", { class: "btn btn-xs " + (ready ? "btn-primary" : "btn-secondary"), type: "button", onclick: () => t.openProfile([sc], last?.id) }, ready ? "Write test scores" : "Open report"));
  const tests = [...rc.due.map((d) => testRow(d.sc, d.no, d.last, null, true)), ...rc.near.map((x) => testRow(x.sc, x.r.no, rc.latest[x.sc], x.r, false))];
  const card = (title, sub, body, attrs = {}) => h("section", { class: "card", ...attrs }, h("div", { class: "card-header" }, h("div", {}, h("h2", { class: "card-title" }, title), sub ? h("p", { class: "card-subtitle" }, sub) : null)), body);

  el.replaceChildren(
    holidayStrip(t.holidays, today) || "", line || "", nextCard() || "",
    h("div", { class: "kpi-strip", id: "tStats" },
      kpi("Classes today", todays.length, todays.length ? `${done} of ${todays.length} reports done` : "Free day", { onclick: () => t.shell.show("schedule") }),
      kpi("Reports to write", waiting.length, waiting.length ? older.length ? `${older.length} from earlier days` : "All from today" : "All reports are done", { tone: waiting.length ? "warn" : "", onclick: () => (waiting.length ? t.openReport(waiting[0].id) : t.shell.show("report")) }),
      kpi("Tests to write", rc.due.length, rc.near.length ? `${plural(rc.near.length, "student")} at class 9 of 10` : "Nobody at class 9 of 10", { tone: rc.due.length ? "warn" : "", onclick: rc.due.length ? () => t.openProfile([rc.due[0].sc], rc.due[0].last.id) : null }),
      kpi("My students", Object.keys(students).length, "Reports, materials and class links", { onclick: () => t.shell.show("students") })),
    card("Today's classes", todays.length ? "Vietnam time first, Philippine time below it" : null, todays.length ? h("div", { class: "day-list", id: "todayList" }, todays.map(classRow)) : h("div", { class: "card-body note" }, "No classes today.")),
    h("div", { class: "overview-split" },
      card("Reports from earlier days", older.length ? "Oldest first. Each student's next report opens after the previous one." : null,
        h("div", { class: "card-body action-list", id: "lateReports" }, older.length ? older.slice(0, SHOW).map(lateRow) : h("p", { class: "note" }, "Nothing left from earlier days."), older.length > SHOW ? h("p", { class: "note" }, `${older.length - SHOW} more on Class reports.`) : null)),
      card("End-of-cycle tests", "Students at class 9 or 10 of their cycle", h("div", { class: "card-body action-list", id: "dueEvals" }, tests.length ? tests : h("p", { class: "note" }, "No test to write now.")))));
}
