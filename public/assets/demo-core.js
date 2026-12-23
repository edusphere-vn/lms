// Quy trình học viên mới: tạo lớp demo (học thử) rồi, khi học viên chốt đăng ký, chuyển thành học viên chính thức (Enrolled).
// Thuần hàm, không dùng DOM hay Firebase, kiểm thử bằng node.
export const MINUTE_OPTIONS = [25, 50, 100];   // thời lượng buổi học có thể chọn
export const STAGES = [["demo", "Trial"], ["enrolled", "Enrolled"]];
// Học viên cũ (nhập từ SL-Going) chưa có trường stage nên coi như đã chính thức.
export const stageOf = (student) => (student?.stage === "demo" ? "demo" : "enrolled");
export const isDemo = (student) => stageOf(student) === "demo";
const hhmm = (t) => String(t).replace(":", "");

// Buổi demo: không tính RC, lương giáo viên theo rate_demo (xem payroll-core). Id cố định theo học viên + ngày + giờ nên bấm lại không tạo trùng.
export function demoSession({ student, date, time, teacherId, minutes }) {
  const sc = student.sc, len = Number(minutes) || Number(student.minutes) || 25;
  return { id: `${sc}_${date}_${hhmm(time)}_demo`, data: { date, time, minutes: len, teacherId, scs: [sc], agencyIds: student.agencyId ? [student.agencyId] : [], attendance: {}, rcNo: null, rcSeq: null, rc: {}, flags: [], kind: "demo", source: "demo" } };
}

// Một gói học (enrollments). Id theo học viên + ngày bắt đầu.
const packageOf = ({ student, courseId, teacherId, teacherName, minutes, sessions, startDate, endDate, kind, source }) => {
  const n = Number(sessions) || 0;
  return { id: `${student.sc}_${startDate}`, data: { sc: student.sc, packageSc: student.sc, courseId, agencyId: student.agencyId || "", teacherId, teacherName: teacherName || teacherId, minutes, ...(n ? { sessions: n } : {}), startDate, ...(endDate ? { endDate } : {}), kind, status: "OnGoing", flags: [], source } };
};
const lengthOf = (student, minutes) => Number(minutes) || Number(student.minutes) || 25;
// Chốt đăng ký: học viên demo thành chính thức, tạo gói học đầu tiên (vào danh sách Enrolled).
export function enrollPlan({ student, now = Date.now(), ...pkg }) {
  const minutes = lengthOf(student, pkg.minutes);
  return {
    student: { stage: "enrolled", status: "Active", isNew: false, minutes, enrolledAt: now },
    enrollment: packageOf({ ...pkg, student, minutes, kind: "New", source: "demo-convert" }),
  };
}
// Gia hạn: học viên đã đăng ký thêm gói mới; gói cũ (closeId) chuyển sang End nếu admin chọn.
export function extendPlan({ student, closeId = "", now = Date.now(), ...pkg }) {
  const minutes = lengthOf(student, pkg.minutes);
  return {
    student: { status: "Active", minutes },
    enrollment: packageOf({ ...pkg, student, minutes, kind: "Extend", source: "extend" }),
    close: closeId ? { id: closeId, data: { status: "End", statusAt: now } } : null,
  };
}
// Ngày bắt đầu gợi ý của gói mới: hôm sau ngày kết thúc gói cũ, nhưng không sớm hơn hôm nay.
export function nextStart(current, today) {
  if (!current?.endDate || current.endDate < today) return today;
  const d = new Date(current.endDate + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10);
}
export function validateEnroll({ courseId, teacherId, startDate, endDate }) {
  if (!courseId) return "Choose a course.";
  if (!teacherId) return "Choose a teacher.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate || "")) return "Choose a start date.";
  if (endDate && endDate < startDate) return "The end date is before the start date.";
  return "";
}

// ---- Trạng thái lớp demo của học viên (students.demoStatus) ----
// (trống) chưa xếp lịch · scheduled đã xếp · rescheduled đã đổi lịch · cancelled đã hủy (học xong không chốt đăng ký, hoặc không học nữa).
export const DEMO_STATUS = { "": ["Trial not booked", "slate"], scheduled: ["Trial booked", "blue"], rescheduled: ["Trial moved", "indigo"], cancelled: ["Trial cancelled", "rose"] };
export const demoStatusOf = (student) => (DEMO_STATUS[student?.demoStatus] ? student.demoStatus : "");
const untouched = (s) => !s.locked && !s.reportedAt && !Object.values(s.attendance || {}).some(Boolean);
// Ghi lên học viên khi tạo / đổi lịch demo: lưu ngày giờ buổi demo để danh sách hiện được mà không phải đọc buổi học.
export const demoStudentPatch = (session, status = "scheduled") => ({ demoStatus: status, demoSessionId: session.id, demoAt: `${session.data.date} ${session.data.time}`, status: "Active" });
// Buổi demo sắp tới chưa điểm danh của học viên (sessions: các buổi có học viên này), sớm nhất trước.
export const upcomingDemos = (sessions, today) => sessions.filter((s) => s.kind === "demo" && s.date >= today && untouched(s)).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));

// Đổi lịch demo: tạo buổi demo mới; buổi cũ (nếu chưa điểm danh) giữ lại với trạng thái Cancelled và trỏ sang buổi mới, nên lịch sử vẫn còn và không tính lương.
export function reschedulePlan({ student, old, date, time, teacherId, minutes, reason = "" }) {
  const next = demoSession({ student, date, time, teacherId, minutes: minutes || old?.minutes });
  if (old && old.id === next.id) return { error: "The new time is the same as the old one." };
  const cancelOld = old && untouched(old) ? { id: old.id, data: { [`attendance.${student.sc}`]: "Cancelled", rescheduledTo: next.id, cancelReason: reason || "Trial moved" } } : null;
  return { create: next, cancelOld, student: demoStudentPatch(next, "rescheduled") };
}
// Hủy demo: các buổi demo sắp tới chưa điểm danh chuyển Cancelled; học viên ngừng (Inactive), giữ lý do để xem lại sau.
export function cancelDemoPlan({ student, sessions, today, reason = "", now = Date.now() }) {
  return {
    sessions: upcomingDemos(sessions, today).map((s) => ({ id: s.id, data: { [`attendance.${student.sc}`]: "Cancelled", cancelReason: reason || "Trial cancelled" } })),
    student: { demoStatus: "cancelled", status: "Inactive", demoCancelReason: reason, demoCancelledAt: now },
  };
}
