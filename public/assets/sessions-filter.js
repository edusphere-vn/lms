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
