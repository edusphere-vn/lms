// Overview "Classes today": one row per teacher, one block per class, a line at the time it is now. A block opens the class.
import { dayRows, dayState } from "./day-core.js";
import { vnNow } from "./time-core.js";
import { h, pill, plural, endTime } from "./dom.js";

const STATE = { now: ["On now", "blue"], todo: ["No report", "rose"], next: ["Later", "slate"], done: ["Done", "emerald"], off: ["Cancelled", "slate"] };
const HALF = 120, LANE = 46;   // pixels per half hour (a 25-minute class still fits a name) and per lane
const clock = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

export function dayBoard(classes, { from, studentsOf, teacherOf, onOpen }) {
  const states = new Map(classes.map((s) => [s, dayState(s, from)])), day = dayRows(classes), x = (min) => (min - day.from) / 30 * HALF;
  const n = (k) => [...states.values()].filter((v) => v === k).length, width = `width:${x(day.to)}px`;
  const block = ({ s, start, end, lane }) => h("button", { type: "button", class: `board-class is-${states.get(s)}`, "data-class": s.id, style: `left:${x(start)}px;width:${x(end) - x(start) - 3}px;top:${lane * LANE + 3}px`,
    title: `${studentsOf(s)}, ${s.time}–${endTime(s.time, s.minutes || 25)}`, onclick: () => onOpen(s) }, h("b", {}, studentsOf(s)), h("span", {}, STATE[states.get(s)][0]));
  const rows = day.rows.sort((a, b) => teacherOf(a).localeCompare(teacherOf(b))).map((r) => h("div", { class: "board-row" }, h("b", { class: "board-name" }, teacherOf(r)), h("div", { class: "board-track", style: `${width};height:${r.lanes * LANE + 3}px` }, r.blocks.map(block))));
  const hours = Array.from({ length: (day.to - day.from) / 30 }, (_, i) => h("span", { style: `width:${HALF}px` }, clock(day.from + i * 30)));
  const now = vnNow().time, at = Number(now.slice(0, 2)) * 60 + Number(now.slice(3)), line = at >= day.from && at <= day.to ? h("i", { class: "board-now", style: `--at:${x(at)}px` }) : null;
  const scroll = h("div", { class: "board-scroll", tabindex: "0", role: "region", "aria-label": "Classes today by teacher" }, h("div", { class: "board" }, h("div", { class: "board-row board-head" }, h("span", { class: "board-name" }, "Vietnam time"), hours), rows, line));
  requestAnimationFrame(() => { scroll.scrollLeft = Math.max(0, x(Math.min(at, day.to)) - 2 * HALF); });   // start at what is on now
  const untimed = classes.filter((s) => !s.time);
  return h("section", { class: "card", id: "dayBoard" }, h("div", { class: "card-header" }, h("h2", { class: "card-title" }, "Classes today"),
    classes.length ? h("div", { class: "pills" }, pill(plural(classes.length, "class", "classes")), Object.entries(STATE).filter(([k]) => n(k)).map(([k, [label, kind]]) => pill(`${label} ${n(k)}`, kind))) : null),
    !classes.length ? h("div", { class: "card-body note" }, "No classes today.") : rows.length ? scroll : null,
    untimed.length ? h("p", { class: "note board-untimed" }, "No time set: ", untimed.map((s, i) => [i ? ", " : "", h("button", { type: "button", class: "name-link", onclick: () => onOpen(s) }, studentsOf(s))])) : null);
}
