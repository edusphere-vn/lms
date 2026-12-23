// Trạng thái điểm danh và lọc danh sách buổi học (không dùng DOM, kiểm thử bằng node).
// Nhãn và màu pill của trạng thái điểm danh một buổi (khóa là kết quả sessionStatus).
export const ATTENDANCE_PILL = { Present: ["Present", "emerald"], Absent: ["Absent", "amber"], Cancelled: ["Cancelled", "rose"], mixed: ["Mixed", "indigo"], "": ["Not marked", "slate"] };
export const attendancePill = (status) => ATTENDANCE_PILL[status] || ATTENDANCE_PILL[""];
export function sessionStatus(s) {
  const st = (s.scs || []).map((sc) => s.attendance?.[sc] || ""), set = new Set(st);
  return set.size === 1 ? st[0] : st.includes("Present") ? "Present" : st.includes("Absent") ? "Absent" : set.size ? "mixed" : "";
}
export function filterSessions(list, { teacherId = "", student = "", status = "" }, { names = {}, normName = (x) => String(x).toLowerCase() } = {}) {
  const q = normName(student);
  return list.filter((s) => (!teacherId || s.teacherId === teacherId)
    && (!q || (s.scs || []).some((sc) => normName(sc).includes(q) || normName(names[sc] || "").includes(q)))
    && (!status || (status === "none" ? !(s.scs || []).some((sc) => s.attendance?.[sc]) : (s.scs || []).some((sc) => s.attendance?.[sc] === status))))
    .sort((a, b) => (a.date + (a.time || "")).localeCompare(b.date + (b.time || "")));
}

// Another class at the same time on the same day (dayClasses: every class of that day). Cancelled seats are free.
// Returns { student: class } when one of the students is busy, { teacher: class } when the teacher is, or null.
export function findClash(dayClasses, { id = "", time, minutes, scs, teacherId }) {
  const at = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3)), start = at(time), end = start + (minutes || 25);
  const busy = dayClasses.filter((s) => s.id !== id && s.time && at(s.time) < end && start < at(s.time) + (s.minutes || 25) && sessionStatus(s) !== "Cancelled");
  const student = busy.find((s) => (s.scs || []).some((sc) => scs.includes(sc) && s.attendance?.[sc] !== "Cancelled")), teacher = busy.find((s) => s.teacherId === teacherId);
  return student ? { student } : teacher ? { teacher } : null;
}
