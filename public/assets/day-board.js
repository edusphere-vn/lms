// Overview "Classes today": one row per teacher, one block per class, a line at the time it is now. A block opens the class.
// dayLine is the same day for one teacher, on one line that fits the page.
import { dayRows, dayState } from "./day-core.js";
import { vnNow } from "./time-core.js";
import { h, pill, plural, endTime } from "./dom.js";

const STATE = { now: ["On now", "blue"], todo: ["No report", "rose"], next: ["Later", "slate"], done: ["Done", "emerald"], off: ["Cancelled", "slate"] };
const HALF = 120, LANE = 46;   // pixels per half hour (a 25-minute class still fits a name) and per lane
const clock = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const minutesNow = () => { const { time } = vnNow(); return Number(time.slice(0, 2)) * 60 + Number(time.slice(3)); };

// The red line at the time it is now; it moves by itself while the page is open. place: minutes -> CSS left. head: the row of hours, when it stays on top while the classes scroll.
// labels: [[minutes, element]], hidden while the time tag is closer than `near` minutes and would cover them
function nowLine(day, place, { head, labels, near }) {
  const tag = h("b", { class: "now-tag", "aria-hidden": "true" }), line = h("i", { class: "board-now", "aria-hidden": "true" });
  const paint = () => { const at = minutesNow(); tag.textContent = clock(at); for (const el of [line, tag]) { el.hidden = at < day.from || at > day.to; el.style.setProperty("--at", place(at)); } for (const [m, el] of labels) el.style.visibility = !line.hidden && Math.abs(at - m) < near ? "hidden" : ""; };
  (head || line).append(tag);
  paint(); const timer = setInterval(() => { if (line.isConnected) paint(); else clearInterval(timer); }, 30000);
  return line;
}

export function dayLine(classes, { stateOf, namesOf, onOpen }) {
  const day = dayRows(classes), row = day.rows[0];
  if (!row || classes.length < 2) return null;   // one class is already the card below
  day.to = Math.min(1440, Math.max(day.to, day.from + 480)); day.from = Math.min(day.from, day.to - 480);   // at least 8 hours, so two classes do not fill the whole line
  const span = day.to - day.from, pct = (min) => `${(min - day.from) / span * 100}%`, step = span > 480 ? 120 : 60, hours = [], labels = [];
  for (let m = Math.ceil(day.from / step) * step; m <= day.to; m += step) { const label = h("span", {}, clock(m)); labels.push([m, label]); hours.push(h("span", { class: "hour", style: `left:${pct(m)}`, "aria-hidden": "true" }, label)); }
  const block = ({ s, start, end, lane }) => { const label = STATE[stateOf(s)][0];
    return h("button", { type: "button", class: `board-class is-${stateOf(s)}${end - start < 40 ? " is-short" : ""}`, "data-line": s.id, style: `left:${pct(start)};width:calc(${(end - start) / span * 100}% - 3px);top:${34 + lane * LANE}px`,
      title: `${namesOf(s)}, ${s.time}–${endTime(s.time, s.minutes || 25)}, ${label}`, onclick: () => onOpen(s) }, h("b", {}, namesOf(s)), h("span", {}, label)); };
  const scroll = h("div", { class: "day-line-scroll" });
  requestAnimationFrame(() => { scroll.scrollLeft = (minutesNow() - day.from) / span * scroll.scrollWidth - scroll.clientWidth / 2; });   // a long day scrolls: start at the time it is now
  scroll.append(h("div", { class: "day-line-in", style: `min-width:${span / 30 * 40}px;height:${34 + row.lanes * LANE + 8}px` }, hours, row.blocks.map(block), nowLine(day, pct, { labels, near: span / 25 })));
  return h("section", { class: "card day-line", id: "dayLine", "aria-label": "Your day, Vietnam time" }, scroll);
}

export function dayBoard(classes, { from, studentsOf, teacherOf, onOpen }) {
  const states = new Map(classes.map((s) => [s, dayState(s, from)])), day = dayRows(classes), x = (min) => (min - day.from) / 30 * HALF;
  const n = (k) => [...states.values()].filter((v) => v === k).length, width = `width:${x(day.to)}px`;
  const block = ({ s, start, end, lane }) => h("button", { type: "button", class: `board-class is-${states.get(s)}`, "data-class": s.id, style: `left:${x(start)}px;width:${x(end) - x(start) - 3}px;top:${lane * LANE + 3}px`,
    title: `${studentsOf(s)}, ${s.time}–${endTime(s.time, s.minutes || 25)}`, onclick: () => onOpen(s) }, h("b", {}, studentsOf(s)), h("span", {}, STATE[states.get(s)][0]));
  const rows = day.rows.sort((a, b) => teacherOf(a).localeCompare(teacherOf(b))).map((r) => h("div", { class: "board-row" }, h("b", { class: "board-name" }, teacherOf(r)), h("div", { class: "board-track", style: `${width};height:${r.lanes * LANE + 3}px` }, r.blocks.map(block))));
  const hours = Array.from({ length: (day.to - day.from) / 30 }, (_, i) => h("span", { style: `width:${HALF}px` }, clock(day.from + i * 30)));
  const at = minutesNow(), head = h("div", { class: "board-row board-head" }, h("span", { class: "board-name" }, "Vietnam time"), hours), line = nowLine(day, (min) => `${x(min)}px`, { head, labels: hours.map((el, i) => [day.from + i * 30, el]), near: 12 });
  const scroll = h("div", { class: "board-scroll", tabindex: "0", role: "region", "aria-label": "Classes today by teacher" }, h("div", { class: "board" }, head, rows, line));
  requestAnimationFrame(() => { scroll.scrollLeft = Math.max(0, x(Math.min(at, day.to)) - 2 * HALF); });   // start at what is on now
  const untimed = classes.filter((s) => !s.time);
  return h("section", { class: "card", id: "dayBoard" }, h("div", { class: "card-header" }, h("h2", { class: "card-title" }, "Classes today"),
    classes.length ? h("div", { class: "pills" }, pill(plural(classes.length, "class", "classes")), Object.entries(STATE).filter(([k]) => n(k)).map(([k, [label, kind]]) => pill(`${label} ${n(k)}`, kind))) : null),
    !classes.length ? h("div", { class: "card-body note" }, "No classes today.") : rows.length ? scroll : null,
    untimed.length ? h("p", { class: "note board-untimed" }, "No time set: ", untimed.map((s, i) => [i ? ", " : "", h("button", { type: "button", class: "name-link", onclick: () => onOpen(s) }, studentsOf(s))])) : null);
}
