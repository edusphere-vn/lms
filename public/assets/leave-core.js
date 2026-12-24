// Leave requests (no DOM, tested with node). leave_requests/{id}:
//   a teacher asks for days  { teacherId, from, to, reason, status, createdAt }
//   a student asks for a class { sc, sessionId, from, to (the class date), time, reason, status, createdAt }
// status: pending -> approved | declined (with the admin's reply).
import { sessionStatus } from "./sessions-filter.js";
export const LEAVE_STATUS = { pending: ["Waiting", "amber"], approved: ["Approved", "emerald"], declined: ["Declined", "rose"] };
export const MAX_REASON = 500;
export function validateLeave({ from, to, reason }, mine, today) {
  if (!from || !to || from > to) return "Check the dates.";
  if (from < today) return "Choose today or a later day.";
  if (!String(reason || "").trim()) return "Write a short reason.";
  const clash = mine.find((x) => x.status !== "declined" && from <= x.to && to >= x.from);
  return clash ? "You already asked for leave on one of these days." : "";
}
// Classes of an absent teacher that still need a decision: a substitute, or cancel with a make-up.
export const classesToCover = (leave, sessions) => sessions.filter((s) => s.teacherId === leave.teacherId && s.date >= leave.from && s.date <= leave.to && !s.locked && !sessionStatus(s))
  .sort((a, b) => (a.date + (a.time || "")).localeCompare(b.date + (b.time || "")));
