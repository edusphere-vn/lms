// The day board of the Overview (no DOM, tested with node): the state of a class right now and where its block goes.
import { classPhase } from "./time-core.js";
import { sessionStatus } from "./sessions-filter.js";
import { rulesApply, missingParts } from "./report-rules.js";

const startOf = (s) => Number(s.time.slice(0, 2)) * 60 + Number(s.time.slice(3));

// "off" cancelled, "done" complete, "now" on now, "next" later today, "todo" over but not marked or without a complete report
export function dayState(s, from, now = Date.now()) {
  const st = sessionStatus(s);
  if (st === "Cancelled") return "off";
  if (st && (!rulesApply(s, from) || !missingParts(s).length)) return "done";
  const phase = classPhase(s, now);
  return phase === "past" ? "todo" : phase;
}
// Places the classes that have a time: { from, to, rows: [{ teacherId, lanes, blocks: [{ s, start, end, lane }] }] }, minutes after midnight.
// Two classes of one teacher at the same time go to two lanes, so a clash is visible.
export function dayRows(classes) {
  const byTeacher = new Map(), timed = classes.filter((s) => s.time).sort((a, b) => a.time.localeCompare(b.time));
  if (!timed.length) return { from: 0, to: 0, rows: [] };
  for (const s of timed) {
    const row = byTeacher.get(s.teacherId) || { teacherId: s.teacherId, ends: [], blocks: [] }, start = startOf(s), end = start + (s.minutes || 25);
    let lane = row.ends.findIndex((e) => e <= start); if (lane < 0) lane = row.ends.length;
    row.ends[lane] = end; row.blocks.push({ s, start, end, lane }); byTeacher.set(s.teacherId, row);
  }
  const rows = [...byTeacher.values()].map(({ ends, ...r }) => ({ ...r, lanes: ends.length })), blocks = rows.flatMap((r) => r.blocks);
  return { from: Math.floor(Math.min(...blocks.map((b) => b.start)) / 30) * 30, to: Math.ceil(Math.max(...blocks.map((b) => b.end)) / 30) * 30, rows };
}
