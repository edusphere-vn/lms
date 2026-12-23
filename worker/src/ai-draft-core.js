// Xây dựng nội dung gửi cho AI để viết NHÁP nhận xét buổi học (không tự lưu, không gửi cho ai).
// Thuần hàm, không gọi mạng, để kiểm thử được.

const STATUS = { Present: "Present", Absent: "Absent", Cancelled: "Cancelled", makeup: "Make-up" };

// s: buổi học (sessions doc); student: students doc; course: enrollments doc hoặc null
export function buildDraftInput({ session, student, course, rc }) {
  const status = session.makeupOf ? STATUS.makeup : STATUS[session.attendance?.[session.scs?.[0]]] || "Not marked";
  return {
    system:
      "You assist a teacher at Edusphere, a 1-on-1 English centre. Write a short, factual comment in plain English, " +
      "2 to 4 sentences, naming one specific strength or progress and one thing to practise. Use only the information given; " +
      "do not invent scores or events. No HTML. Return only the comment, with no title.",
    user: [
      `Student: ${student?.fullName || session.scs?.[0] || ""}`,
      course?.courseId ? `Course: ${course.courseId}` : null,
      student?.targetScore ? `Target: ${student.targetScore}` : null,
      student?.objectives ? `Objectives: ${student.objectives}` : null,
      rc ? `Cycle RC${rc.no}, class ${rc.seq}/10` : null,
      `Date ${session.date || ""} ${session.time || ""}, ${session.minutes || 25} minutes`,
      `Attendance: ${status}`,
      session.topic ? `Book / topic: ${session.topic}` : null,
      session.lesson ? `Lesson: ${session.lesson}` : null,
      session.feedback ? `Teacher's notes: ${session.feedback}` : "Teacher's notes: (none)",
    ].filter(Boolean).join("\n"),
  };
}

// Trích phần văn bản từ phản hồi Messages API
export function textOf(resp) {
  const parts = (resp?.content || []).filter((p) => p.type === "text").map((p) => p.text);
  return parts.join("\n").trim();
}
