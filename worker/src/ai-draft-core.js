// Xây dựng nội dung gửi cho AI để viết NHÁP nhận xét buổi học (không tự lưu, không gửi cho ai).
// Thuần hàm, không gọi mạng, để kiểm thử được.

const STATUS = { Present: "Có mặt", Absent: "Vắng", Cancelled: "Hủy", makeup: "Học bù" };

// s: buổi học (sessions doc); student: students doc; course: enrollments doc hoặc null
export function buildDraftInput({ session, student, course, rc }) {
  const status = session.makeupOf ? STATUS.makeup : STATUS[session.attendance?.[session.scs?.[0]]] || "Chưa điểm danh";
  return {
    system:
      "Bạn là trợ lý của trung tâm tiếng Anh 1-1 Edusphere. Viết nhận xét ngắn gọn, khách quan, bằng tiếng Việt, " +
      "2 đến 4 câu, nêu một điểm tiến bộ cụ thể và một điểm cần luyện thêm. Chỉ dựa trên thông tin được cung cấp, " +
      "không bịa thêm điểm số hay sự kiện. Không dùng HTML. Chỉ trả về nội dung nhận xét, không kèm tiêu đề.",
    user: [
      `Học viên: ${student?.fullName || session.scs?.[0] || ""}`,
      course?.courseId ? `Khóa học: ${course.courseId}` : null,
      student?.targetScore ? `Mục tiêu: ${student.targetScore}` : null,
      student?.objectives ? `Mục tiêu chi tiết: ${student.objectives}` : null,
      rc ? `Chu kỳ RC #${rc.no}, buổi thứ ${rc.seq}/10` : null,
      `Ngày ${session.date || ""} ${session.time || ""}, ${session.minutes || 25} phút`,
      `Điểm danh: ${status}`,
      session.topic ? `Giáo trình / chủ đề: ${session.topic}` : null,
      session.lesson ? `Nội dung bài học: ${session.lesson}` : null,
      session.feedback ? `Ghi chú của giáo viên: ${session.feedback}` : "Ghi chú của giáo viên: (chưa có)",
    ].filter(Boolean).join("\n"),
  };
}

// Trích phần văn bản từ phản hồi Messages API
export function textOf(resp) {
  const parts = (resp?.content || []).filter((p) => p.type === "text").map((p) => p.text);
  return parts.join("\n").trim();
}
