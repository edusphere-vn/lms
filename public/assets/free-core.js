// Which teachers are free on one day (no DOM, tested with node). Used when the admin books a make-up or moves a class.
// A time is free when the teacher's weekly grid is empty there ("Not available" and "Reserved" are not free), no class is booked over it,
// the teacher is not on approved leave, it lies inside the teacher's shift, and the student has no class then.
import { ROWS, START_MIN, STEP, cellKey, parseKey, rowTime, normName, splitNames } from "./grid-core.js";
import { MINUTES_PER_CELL } from "./session-gen-core.js";
import { sessionStatus, findClash } from "./sessions-filter.js";

const SHIFT = { morning: ["06:00", "12:00"], afternoon: ["12:00", "24:00"], evening: ["17:00", "24:00"] };
const cellsOf = (minutes) => Math.ceil((Number(minutes) || MINUTES_PER_CELL) / MINUTES_PER_CELL);
const rowOf = (t) => Math.floor((Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) - START_MIN) / STEP);
const endOf = (r) => { const m = START_MIN + r * STEP; return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; };

// day: classes on this date. schedules: { teacherId: cells }. names: names on the grid of the students in the class (scs).
// exceptId: the class that is being moved. leaves: approved teacher leave [{ teacherId, from, to }]. now: { date, time } in Vietnam.
// Returns { teacherId: ["18:00", ...] } for active teachers.
export function freeTimes({ date, minutes, scs = [], names = [], teachers, schedules, day, leaves = [], exceptId = "", now }) {
  const n = cellsOf(minutes), col = (new Date(date + "T00:00:00Z").getUTCDay() + 6) % 7, wanted = new Set(names.map(normName)), out = {};
  if (date < now.date) return out;
  // rows of the grid that are free after all this week: the class was cancelled, or it is the one being moved
  const freed = (match) => { const rows = new Set(); for (const s of day) if (s.time && match(s)) for (let i = 0; i < cellsOf(s.minutes); i++) rows.add(rowOf(s.time) + i); return rows; };
  const studentFreed = freed((s) => (s.scs || []).some((sc) => scs.includes(sc)) && (s.id === exceptId || (s.scs || []).every((sc) => !scs.includes(sc) || s.attendance?.[sc] === "Cancelled")));
  const studentBusy = new Set();
  for (const cells of Object.values(schedules)) for (const [k, cell] of Object.entries(cells || {})) {
    const { r, c } = parseKey(k);
    if (c === col && !cell.k && !studentFreed.has(r) && splitNames(cell.t).some((x) => wanted.has(normName(x)))) studentBusy.add(r);
  }
  for (const t of teachers) {
    if ((t.status || "Active") !== "Active" || leaves.some((l) => l.teacherId === t.id && date >= l.from && date <= l.to)) continue;
    const cells = schedules[t.id] || {}, open = freed((s) => s.teacherId === t.id && (s.id === exceptId || sessionStatus(s) === "Cancelled")), [a, b] = SHIFT[t.shift] || ["00:00", "24:00"], times = [];
    for (let r = 0; r + n <= ROWS; r++) {
      const time = rowTime(r);
      if (time < a || endOf(r + n) > b || (date === now.date && time <= now.time)) continue;
      const rows = Array.from({ length: n }, (_, i) => r + i);
      if (rows.some((x) => { const c = cells[cellKey(x, col)]; return studentBusy.has(x) || (c && (c.k || (c.t && !open.has(x)))); })) continue;
      if (!findClash(day, { id: exceptId, time, minutes: Number(minutes) || MINUTES_PER_CELL, scs, teacherId: t.id })) times.push(time);
    }
    out[t.id] = times;
  }
  return out;
}
