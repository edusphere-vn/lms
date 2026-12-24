// Numbers for one teacher and one month (no DOM, tested with node).
import { rulesApply, isComplete } from "./report-rules.js";
import { sessionStatus } from "./sessions-filter.js";
import { pkgStatus } from "./package-core.js";

export const ON_TIME_HOURS = 24;   // a report is on time when it is saved within a day after the class ends
const endsAt = (s) => Date.parse(`${s.date}T${s.time || "23:59"}:00+07:00`) + (s.minutes || 25) * 60e3;

// sessions: classes of the month (all teachers). enrollments: all packages. now: ms.
export function teacherQuality({ teachers, sessions, enrollments, ym, today, rulesFrom, now }) {
  const rows = new Map(teachers.map((t) => [t.id, { id: t.id, name: t.name || t.id, taught: 0, onTime: 0, late: 0, missing: 0, cancelled: 0, handedOver: 0, ended: 0, renewed: 0 }]));
  for (const s of sessions) {
    if (s.kind === "demo") continue;
    const from = s.movedFrom?.teacherId; if (from && from !== s.teacherId && rows.has(from)) rows.get(from).handedOver++;
    const r = rows.get(s.teacherId); if (!r) continue;
    const st = sessionStatus(s);
    if (st === "Cancelled") { r.cancelled++; continue; }
    if (st === "Present" || st === "Absent") r.taught++;
    if (!rulesApply(s, rulesFrom)) continue;
    const limit = endsAt(s) + ON_TIME_HOURS * 3600e3, saved = s.firstReportAt || s.reportedAt || 0;
    if (isComplete(s)) { if (saved && saved > limit) r.late++; else r.onTime++; } else if (now > limit) r.missing++;
  }
  // packages that ended this month: did the student take another one?
  const byStudent = {}; for (const e of enrollments) if (pkgStatus(e.status) !== "Cancelled") (byStudent[e.sc] ||= []).push(e);
  for (const list of Object.values(byStudent)) for (const e of list) {
    if (!e.endDate?.startsWith(ym) || !rows.has(e.teacherId)) continue;
    const renewed = list.some((x) => (x.startDate || "") > (e.startDate || "")), r = rows.get(e.teacherId);
    if (!renewed && e.endDate >= today) continue;   // still running, too early to say
    r.ended++; if (renewed) r.renewed++;
  }
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : null);
  return [...rows.values()].filter((r) => r.taught + r.cancelled + r.missing + r.handedOver + r.ended > 0)
    .map((r) => ({ ...r, onTimePct: pct(r.onTime, r.onTime + r.late + r.missing), renewPct: pct(r.renewed, r.ended) })).sort((a, b) => a.name.localeCompare(b.name));
}
