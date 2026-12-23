// Quy trình học viên mới của admin: "Book trial class" (học thử, phí giáo viên theo rate_demo, không tính RC)
// và "Enroll" (chuyển học viên demo thành chính thức, tạo gói học đầu tiên, vào danh sách Enrolled).
import { doc, getDoc, getDocs, collection, query, where, writeBatch, arrayUnion } from "./firebase.js";
import { MINUTE_OPTIONS, demoSession, enrollPlan, validateEnroll, demoStudentPatch, extendPlan, nextStart, upcomingDemos, reschedulePlan, cancelDemoPlan } from "./demo-core.js";
import { isOngoing } from "./package-core.js";
import { rowsOf } from "./data.js";
import { h, todayIso, dmy, plural, toast, formDialog } from "./dom.js";

const teacherOptions = (teachers, selected) => teachers.map((t) => h("option", { value: t.teacherId, selected: t.teacherId === selected }, `${t.name || t.teacherId} (${t.teacherId})`));
const minuteSelect = (selected) => h("select", { id: "dmMinutes" }, MINUTE_OPTIONS.map((m) => h("option", { value: String(m), selected: m === Number(selected || 25) }, `${m} min`)));
// Giáo viên chỉ đọc được học viên có mã mình trong teacherIds (và học viên/agency thấy tên giáo viên qua teacherNames).
const linkTeacher = (b, ref, t) => b.update(ref, { teacherIds: arrayUnion(t.teacherId), [`teacherNames.${t.teacherId}`]: t.name || t.teacherId });

export function openDemoDialog({ db, dlg, student, teachers, reload }) {
  const date = h("input", { type: "date", id: "dmDate", value: todayIso(), required: true }), time = h("input", { type: "time", id: "dmTime", step: 1800, value: "19:00", required: true });
  const teacher = h("select", { id: "dmTeacher" }, teacherOptions(teachers, student.teacherIds?.[0])), minutes = minuteSelect(student.minutes);
  formDialog(dlg, {
    title: `Book trial class: ${student.fullName || student.sc}`, submitText: "Book trial class",
    intro: "Trial classes do not count toward a cycle. Teacher pay uses the \"Trial class\" rate in Settings (default 0).",
    fields: [["Trial date", date], ["Time (Vietnam time)", time], ["Teacher", teacher], ["Length", minutes]],
    onSubmit: async () => {
      if (!date.value || !time.value) return "Choose the trial date and time.";
      const t = teachers.find((x) => x.teacherId === teacher.value); if (!t) return "Choose a teacher.";
      const s = demoSession({ student, date: date.value, time: time.value, teacherId: t.teacherId, minutes: minutes.value }), ref = doc(db, "sessions", s.id);
      if ((await getDoc(ref)).exists()) return "This student already has a trial class at that date and time.";
      const b = writeBatch(db), sref = doc(db, "students", student.sc); b.set(ref, { ...s.data, createdAt: Date.now() }); b.update(sref, demoStudentPatch(s)); linkTeacher(b, sref, t); await b.commit();
      await reload();
    },
  });
}

export function openEnrollDialog({ db, dlg, student, teachers, courses, reload }) {
  const course = h("select", { id: "enCourse" }, h("option", { value: "" }, "— choose a course —"), courses.map((c) => h("option", { value: c.courseId }, c.name || c.courseId)));
  const teacher = h("select", { id: "enTeacher" }, teacherOptions(teachers, student.teacherIds?.[0])), minutes = minuteSelect(student.minutes);
  const sessions = h("input", { type: "number", id: "enSessions", min: "1", step: "1", placeholder: "Optional" }), start = h("input", { type: "date", id: "enStart", value: todayIso(), required: true }), end = h("input", { type: "date", id: "enEnd" });
  formDialog(dlg, {
    title: `Enroll: ${student.fullName || student.sc}`, submitText: "Make enrolled student",
    intro: "The student moves from Trial to Enrolled and gets a first package. Past trial classes stay as they are and do not count toward a cycle.",
    fields: [["Course", course], ["Main teacher", teacher], ["Class length", minutes], ["Classes in package", sessions], ["Start date", start], ["End date (optional)", end]],
    onSubmit: async () => {
      const bad = validateEnroll({ courseId: course.value, teacherId: teacher.value, startDate: start.value, endDate: end.value }); if (bad) return bad;
      const t = teachers.find((x) => x.teacherId === teacher.value); if (!t) return "Choose a teacher.";
      const plan = enrollPlan({ student, courseId: course.value, teacherId: t.teacherId, teacherName: t.name, minutes: minutes.value, sessions: sessions.value, startDate: start.value, endDate: end.value });
      const b = writeBatch(db), ref = doc(db, "students", student.sc);
      b.set(doc(db, "enrollments", plan.enrollment.id), plan.enrollment.data, { merge: true }); b.update(ref, plan.student); linkTeacher(b, ref, t); await b.commit();
      await reload();
    },
  });
}

// Gói mới cho học viên đã đăng ký (gia hạn): điền sẵn theo gói hiện tại, có thể kết thúc gói cũ cùng lúc.
export function openExtendDialog({ db, dlg, student, current, teachers, courses, reload }) {
  const course = h("select", { id: "exCourse" }, h("option", { value: "" }, "— choose a course —"), courses.map((c) => h("option", { value: c.courseId, selected: c.courseId === current?.courseId }, c.name || c.courseId)));
  const teacher = h("select", { id: "exTeacher" }, teacherOptions(teachers, current?.teacherId || student.teacherIds?.[0])), minutes = minuteSelect(student.minutes || current?.minutes);
  const sessions = h("input", { type: "number", id: "exSessions", min: "1", step: "1", value: current?.sessions || "", placeholder: "Optional" });
  const start = h("input", { type: "date", id: "exStart", value: nextStart(current, todayIso()), required: true }), end = h("input", { type: "date", id: "exEnd" });
  const canClose = current && isOngoing(current), over = canClose && (!current.endDate || current.endDate < todayIso());
  const close = h("select", { id: "exClose" }, h("option", { value: "yes", selected: over }, "End it now"), h("option", { value: "", selected: !over }, "Keep it on going until it is used up"));
  formDialog(dlg, {
    title: `New package: ${student.fullName || student.sc}`, submitText: "Add package",
    intro: current ? `Current package: ${current.courseId || "no course"}, ${dmy(current.startDate) || "?"} to ${dmy(current.endDate) || "no end date"}. Cycles keep counting.` : "This student has no package yet.",
    fields: [["Course", course], ["Main teacher", teacher], ["Class length", minutes], ["Classes in package", sessions], ["Start date", start], ["End date (optional)", end], ...(canClose ? [["Current package", close]] : [])],
    onSubmit: async () => {
      const bad = validateEnroll({ courseId: course.value, teacherId: teacher.value, startDate: start.value, endDate: end.value }); if (bad) return bad;
      const t = teachers.find((x) => x.teacherId === teacher.value); if (!t) return "Choose a teacher.";
      const plan = extendPlan({ student, closeId: canClose && close.value ? current.id : "", courseId: course.value, teacherId: t.teacherId, teacherName: t.name, minutes: minutes.value, sessions: sessions.value, startDate: start.value, endDate: end.value });
      const eref = doc(db, "enrollments", plan.enrollment.id); if ((await getDoc(eref)).exists()) return "This student already has a package that starts on this date.";
      const b = writeBatch(db), sref = doc(db, "students", student.sc);
      b.set(eref, plan.enrollment.data); b.update(sref, plan.student); linkTeacher(b, sref, t);
      if (plan.close) b.update(doc(db, "enrollments", plan.close.id), plan.close.data);
      await b.commit(); toast("Package added"); await reload();
    },
  });
}

// Buổi của học viên (để tìm buổi demo sắp tới). Chỉ admin gọi nên đọc được mọi buổi.
const sessionsOf = async (db, sc) => rowsOf(await getDocs(query(collection(db, "sessions"), where("scs", "array-contains", sc))));
const whenOf = (s) => `${dmy(s.date)} ${s.time}`;

// Đổi lịch demo: chọn ngày giờ mới; buổi cũ chưa học thành Cancelled (giữ lịch sử, không tính lương), buổi mới được tạo.
export async function openRescheduleDialog({ db, dlg, student, teachers, reload }) {
  const old = upcomingDemos(await sessionsOf(db, student.sc), todayIso())[0] || null;
  const date = h("input", { type: "date", id: "rsDate", value: old?.date || todayIso(), required: true }), time = h("input", { type: "time", id: "rsTime", step: 1800, value: old?.time || "19:00", required: true });
  const teacher = h("select", { id: "rsTeacher" }, teacherOptions(teachers, old?.teacherId || student.teacherIds?.[0])), minutes = minuteSelect(old?.minutes || student.minutes);
  const reason = h("input", { type: "text", id: "rsReason", placeholder: "Optional, e.g. student is suddenly busy" });
  formDialog(dlg, {
    title: `Move trial class: ${student.fullName || student.sc}`, submitText: "Move",
    intro: old ? `Current trial class: ${whenOf(old)}. It will be set to Cancelled (not paid) and point to the new class.` : "The student has no upcoming trial class; a new one will be created.",
    fields: [["New date", date], ["New time (Vietnam time)", time], ["Teacher", teacher], ["Length", minutes], ["Reason", reason]],
    onSubmit: async () => {
      if (!date.value || !time.value) return "Choose the new date and time.";
      const t = teachers.find((x) => x.teacherId === teacher.value); if (!t) return "Choose a teacher.";
      const plan = reschedulePlan({ student, old, date: date.value, time: time.value, teacherId: t.teacherId, minutes: minutes.value, reason: reason.value.trim() });
      if (plan.error) return plan.error;
      const ref = doc(db, "sessions", plan.create.id);
      if ((await getDoc(ref)).exists()) return "This student already has a trial class at that date and time.";
      const b = writeBatch(db), sref = doc(db, "students", student.sc);
      b.set(ref, { ...plan.create.data, rescheduledFrom: old?.id || null, createdAt: Date.now() });
      if (plan.cancelOld) b.update(doc(db, "sessions", plan.cancelOld.id), plan.cancelOld.data);
      b.update(sref, plan.student); linkTeacher(b, sref, t); await b.commit();
      await reload();
    },
  });
}

// Hủy demo: học viên học thử xong không chốt đăng ký (hoặc không học nữa). Buổi demo sắp tới chuyển Hủy, học viên chuyển Ngưng.
export async function openCancelDemoDialog({ db, dlg, student, reload }) {
  const upcoming = upcomingDemos(await sessionsOf(db, student.sc), todayIso());
  const reason = h("textarea", { id: "cdReason", rows: 3, placeholder: "Optional, e.g. did not enroll after the trial" });
  formDialog(dlg, {
    title: `Cancel trial: ${student.fullName || student.sc}`, submitText: "Cancel trial",
    intro: (upcoming.length ? `${plural(upcoming.length, "upcoming trial class", "upcoming trial classes")} (${upcoming.map(whenOf).join(", ")}) will be set to Cancelled. ` : "") + "The student becomes Inactive and stays in the Trial list; click \"Book trial class\" to reopen. If the name is still on the schedule grid, no classes will be created for it.",
    fields: [["Reason", reason]],
    onSubmit: async () => {
      const plan = cancelDemoPlan({ student, sessions: upcoming, today: todayIso(), reason: reason.value.trim() });
      const b = writeBatch(db);
      for (const x of plan.sessions) b.update(doc(db, "sessions", x.id), x.data);
      b.update(doc(db, "students", student.sc), plan.student); await b.commit();
      await reload();
    },
  });
}
