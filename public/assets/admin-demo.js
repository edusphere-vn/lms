// Quy trình học viên mới của admin: "Tạo lớp demo" (học thử, phí giáo viên theo rate_demo, không tính RC)
// và "Chốt đăng ký" (chuyển học viên demo thành chính thức, tạo gói học đầu tiên, vào danh sách Enrolled).
import { doc, getDoc, writeBatch, arrayUnion } from "./firebase.js";
import { MINUTE_OPTIONS, demoSession, enrollPlan, validateEnroll } from "./demo-core.js";
import { h, todayIso } from "./dom.js";

const teacherOptions = (teachers, selected) => teachers.map((t) => h("option", { value: t.teacherId, selected: t.teacherId === selected }, `${t.name || t.teacherId} (${t.teacherId})`));
const minuteSelect = (selected) => h("select", { id: "dmMinutes" }, MINUTE_OPTIONS.map((m) => h("option", { value: String(m), selected: m === Number(selected || 25) }, `${m} phút`)));
// Giáo viên chỉ đọc được học viên có mã mình trong teacherIds (và học viên/agency thấy tên giáo viên qua teacherNames).
const linkTeacher = (b, ref, t) => b.update(ref, { teacherIds: arrayUnion(t.teacherId), [`teacherNames.${t.teacherId}`]: t.name || t.teacherId });

function shell(dlg, { title, intro, fields, submitText, onSubmit }) {
  const msg = h("div", { class: "msg err", role: "alert" }), submit = h("button", { type: "submit", class: "p" }, submitText);
  const form = h("form", { method: "dialog" }, h("h3", {}, title), intro ? h("p", { class: "note" }, intro) : null, fields.map(([label, input]) => [h("label", {}, label), input]), msg,
    h("div", { class: "row" }, h("button", { type: "button", class: "s", onclick: () => dlg.close() }, "Hủy"), submit));
  form.addEventListener("submit", async (e) => {
    e.preventDefault(); msg.textContent = ""; submit.disabled = true;
    try { const err = await onSubmit(); if (err) { msg.textContent = err; submit.disabled = false; } else dlg.close(); }
    catch (err) { msg.textContent = "Không lưu được: " + (err.code || err.message); submit.disabled = false; }
  });
  dlg.replaceChildren(form); dlg.showModal();
}

export function openDemoDialog({ db, dlg, student, teachers, reload }) {
  const date = h("input", { type: "date", id: "dmDate", value: todayIso(), required: true }), time = h("input", { type: "time", id: "dmTime", step: 1800, value: "19:00", required: true });
  const teacher = h("select", { id: "dmTeacher" }, teacherOptions(teachers, student.teacherIds?.[0])), minutes = minuteSelect(student.minutes);
  shell(dlg, {
    title: `Tạo lớp demo: ${student.fullName || student.sc}`, submitText: "Tạo lớp demo",
    intro: "Buổi demo không tính vào RC. Phí giáo viên theo mức \"Phí lớp demo\" ở trang Hệ thống (mặc định 0).",
    fields: [["Ngày demo", date], ["Giờ (giờ Việt Nam)", time], ["Giáo viên", teacher], ["Thời lượng", minutes]],
    onSubmit: async () => {
      if (!date.value || !time.value) return "Chọn ngày và giờ demo.";
      const t = teachers.find((x) => x.teacherId === teacher.value); if (!t) return "Chọn giáo viên.";
      const s = demoSession({ student, date: date.value, time: time.value, teacherId: t.teacherId, minutes: minutes.value }), ref = doc(db, "sessions", s.id);
      if ((await getDoc(ref)).exists()) return "Đã có buổi demo của học viên này vào đúng ngày giờ đó.";
      const b = writeBatch(db); b.set(ref, { ...s.data, createdAt: Date.now() }); linkTeacher(b, doc(db, "students", student.sc), t); await b.commit();
      await reload();
    },
  });
}

export function openEnrollDialog({ db, dlg, student, teachers, courses, reload }) {
  const course = h("select", { id: "enCourse" }, h("option", { value: "" }, "— chọn khóa học —"), courses.map((c) => h("option", { value: c.courseId }, c.name || c.courseId)));
  const teacher = h("select", { id: "enTeacher" }, teacherOptions(teachers, student.teacherIds?.[0])), minutes = minuteSelect(student.minutes);
  const sessions = h("input", { type: "number", id: "enSessions", min: "1", step: "1", placeholder: "Không bắt buộc" }), start = h("input", { type: "date", id: "enStart", value: todayIso(), required: true });
  shell(dlg, {
    title: `Chốt đăng ký: ${student.fullName || student.sc}`, submitText: "Chuyển thành học viên chính thức",
    intro: "Học viên chuyển từ Demo sang Enrolled và có gói học đầu tiên. Các buổi demo đã học được giữ nguyên, không tính RC.",
    fields: [["Khóa học", course], ["Giáo viên phụ trách", teacher], ["Thời lượng buổi học", minutes], ["Số buổi của gói", sessions], ["Ngày bắt đầu", start]],
    onSubmit: async () => {
      const bad = validateEnroll({ courseId: course.value, teacherId: teacher.value, startDate: start.value }); if (bad) return bad;
      const t = teachers.find((x) => x.teacherId === teacher.value); if (!t) return "Chọn giáo viên.";
      const plan = enrollPlan({ student, courseId: course.value, teacherId: t.teacherId, teacherName: t.name, minutes: minutes.value, sessions: sessions.value, startDate: start.value });
      const b = writeBatch(db), ref = doc(db, "students", student.sc);
      b.set(doc(db, "enrollments", plan.enrollment.id), plan.enrollment.data, { merge: true }); b.update(ref, plan.student); linkTeacher(b, ref, t); await b.commit();
      await reload();
    },
  });
}
