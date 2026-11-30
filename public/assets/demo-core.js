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
    enrollment: { id: `${sc}_${startDate}`, data: { sc, packageSc: sc, courseId, agencyId: student.agencyId || "", teacherId, teacherName: teacherName || teacherId, minutes: len, ...(n ? { sessions: n } : {}), startDate, kind: "New", status: "Processing", flags: [], source: "demo-convert" } },
  };
}
export function validateEnroll({ courseId, teacherId, startDate }) {
  if (!courseId) return "Chọn khóa học.";
  if (!teacherId) return "Chọn giáo viên.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate || "")) return "Chọn ngày bắt đầu.";
  return "";
}
