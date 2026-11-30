// Quy trình học viên mới: tạo lớp demo (học thử) rồi, khi học viên chốt đăng ký, chuyển thành học viên chính thức (Enrolled).
// Thuần hàm, không dùng DOM hay Firebase, kiểm thử bằng node.
export const MINUTE_OPTIONS = [25, 50, 100];   // thời lượng buổi học có thể chọn
export const STAGES = [["demo", "Học thử (Demo)"], ["enrolled", "Chính thức (Enrolled)"]];
// Học viên cũ (nhập từ SL-Going) chưa có trường stage nên coi như đã chính thức.
export const stageOf = (student) => (student?.stage === "demo" ? "demo" : "enrolled");
export const isDemo = (student) => stageOf(student) === "demo";
const hhmm = (t) => String(t).replace(":", "");

// Buổi demo: không tính RC, lương giáo viên theo rate_demo (xem payroll-core). Id cố định theo học viên + ngày + giờ nên bấm lại không tạo trùng.
export function demoSession({ student, date, time, teacherId, minutes }) {
  const sc = student.sc, len = Number(minutes) || Number(student.minutes) || 25;
  return { id: `${sc}_${date}_${hhmm(time)}_demo`, data: { date, time, minutes: len, teacherId, scs: [sc], agencyIds: student.agencyId ? [student.agencyId] : [], attendance: {}, rcNo: null, rcSeq: null, rc: {}, flags: [], kind: "demo", source: "demo" } };
}
// Giáo viên chỉ đọc được học viên có tên trong teacherIds, nên tạo buổi demo phải gắn giáo viên vào học viên (kèm tên để học viên/agency thấy).
export const teacherLink = (teacherId, teacherName) => ({ teacherId, teacherName: teacherName || teacherId });

// Chốt đăng ký: học viên demo thành chính thức, tạo gói học đầu tiên (vào danh sách Enrolled).
export function enrollPlan({ student, courseId, teacherId, teacherName, minutes, sessions, startDate, now = Date.now() }) {
  const sc = student.sc, len = Number(minutes) || Number(student.minutes) || 25, n = Number(sessions) || 0;
  return {
    student: { stage: "enrolled", status: "Active", isNew: false, minutes: len, enrolledAt: now },
    enrollment: { id: `${sc}_${startDate}`, data: { sc, packageSc: sc, courseId, agencyId: student.agencyId || "", teacherId, teacherName: teacherName || teacherId, minutes: len, ...(n ? { sessions: n } : {}), startDate, kind: "New", status: "OnGoing", flags: [], source: "demo-convert" } },
  };
}
export function validateEnroll({ courseId, teacherId, startDate }) {
  if (!courseId) return "Chọn khóa học.";
  if (!teacherId) return "Chọn giáo viên.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate || "")) return "Chọn ngày bắt đầu.";
  return "";
}

// ---- Trạng thái lớp demo của học viên (students.demoStatus) ----
// (trống) chưa xếp lịch · scheduled đã xếp · rescheduled đã đổi lịch · cancelled đã hủy (học xong không chốt đăng ký, hoặc không học nữa).
export const DEMO_STATUS = { "": ["Chưa xếp lịch demo", "slate"], scheduled: ["Đã xếp lịch demo", "blue"], rescheduled: ["Đã đổi lịch demo", "indigo"], cancelled: ["Đã hủy demo", "rose"] };
export const demoStatusOf = (student) => (DEMO_STATUS[student?.demoStatus] ? student.demoStatus : "");
const untouched = (s) => !s.locked && !s.reportedAt && !Object.values(s.attendance || {}).some(Boolean);
// Ghi lên học viên khi tạo / đổi lịch demo: lưu ngày giờ buổi demo để danh sách hiện được mà không phải đọc buổi học.
export const demoStudentPatch = (session, status = "scheduled") => ({ demoStatus: status, demoSessionId: session.id, demoAt: `${session.data.date} ${session.data.time}`, status: "Active" });
// Buổi demo sắp tới chưa điểm danh của học viên (sessions: các buổi có học viên này), sớm nhất trước.
export const upcomingDemos = (sessions, today) => sessions.filter((s) => s.kind === "demo" && s.date >= today && untouched(s)).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));

// Đổi lịch demo: tạo buổi demo mới; buổi cũ (nếu chưa điểm danh) giữ lại với trạng thái Cancelled và trỏ sang buổi mới, nên lịch sử vẫn còn và không tính lương.
export function reschedulePlan({ student, old, date, time, teacherId, minutes, reason = "" }) {
  const next = demoSession({ student, date, time, teacherId, minutes: minutes || old?.minutes });
  if (old && old.id === next.id) return { error: "Buổi mới trùng đúng ngày giờ buổi cũ." };
  const cancelOld = old && untouched(old) ? { id: old.id, data: { [`attendance.${student.sc}`]: "Cancelled", rescheduledTo: next.id, cancelReason: reason || "Đổi lịch demo" } } : null;
  return { create: next, cancelOld, student: demoStudentPatch(next, "rescheduled") };
}
// Hủy demo: các buổi demo sắp tới chưa điểm danh chuyển Cancelled; học viên ngừng (Inactive), giữ lý do để xem lại sau.
export function cancelDemoPlan({ student, sessions, today, reason = "", now = Date.now() }) {
  return {
    sessions: upcomingDemos(sessions, today).map((s) => ({ id: s.id, data: { [`attendance.${student.sc}`]: "Cancelled", cancelReason: reason || "Hủy demo" } })),
    student: { demoStatus: "cancelled", status: "Inactive", demoCancelReason: reason, demoCancelledAt: now },
  };
}
