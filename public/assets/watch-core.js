// Students who may need a call (no DOM, tested with node). Three signs, all from data the LMS already has:
// many absences, a clearly lower test score, homework not handed in.
import { isCounted } from "./rc-core.js";
import { progressSeries } from "./perf-chart.js";

export const WATCH = { lastClasses: 10, absences: 3, homework: 2, homeworkDays: 30, testDays: 60, dropPoints: 5, dropBand: 0.5 };
const daysBefore = (today, n) => new Date(Date.parse(today) - n * 864e5).toISOString().slice(0, 10);

// sessions: the student's classes of the last weeks; evaluations: the student's tests; handedIn: Set of hw_subs ids that were submitted.
export function watchReasons({ sc, sessions, evaluations, handedIn, spec, today }) {
  const mine = sessions.filter((s) => s.kind !== "demo" && s.date <= today && (s.scs || []).includes(sc)), out = [];
  const last = mine.filter((s) => isCounted(s.attendance?.[sc])).sort((a, b) => (b.date + (b.time || "")).localeCompare(a.date + (a.time || ""))).slice(0, WATCH.lastClasses);
  const absent = last.filter((s) => s.attendance[sc] === "Absent").length;
  if (absent >= WATCH.absences) out.push({ kind: "absent", text: `Absent ${absent} of the last ${last.length} classes` });
  const [prev, now] = progressSeries(evaluations.filter((e) => e.sc === sc && e.status === "Approved"), spec).slice(-2);
  if (now && now.date >= daysBefore(today, WATCH.testDays) && prev.total - now.total >= (spec.ielts ? WATCH.dropBand : WATCH.dropPoints)) out.push({ kind: "score", text: `${now.kind}: ${now.total}, down from ${prev.total}` });
  const since = daysBefore(today, WATCH.homeworkDays), missed = mine.filter((s) => s.hw?.due && s.hw.due < today && s.hw.due >= since && !handedIn.has(`${s.id}_${sc}`)).length;
  if (missed >= WATCH.homework) out.push({ kind: "homework", text: `${missed} homework not handed in` });
  return out;
}
