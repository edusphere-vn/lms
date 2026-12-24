// Changes to single classes by the admin: book a make-up, move one class (other day, time or teacher),
// and the "Cycles & make-ups" dialog that renumbers the cycles of every student.
import { collection, getDocs, doc, writeBatch, arrayUnion, query, where } from "./firebase.js";
import { docs, namesOf, rowsOf, writeInBatches } from "./data.js";
import { recomputeRc, pendingMakeups, makeupSession } from "./rc-core.js";
import { findClash } from "./sessions-filter.js";
import { MINUTE_OPTIONS } from "./demo-core.js";
import { freeTimesBox } from "./free-times.js";
import { h, dmy, dayName, plural, toast, formDialog } from "./dom.js";

// Firestore lets a teacher read a student only when the teacher's id is on the student, so every new teacher is added there.
export const linkTeacher = (batch, studentRef, id, name) => batch.update(studentRef, { teacherIds: arrayUnion(id), [`teacherNames.${id}`]: name || id });

// Checks a new time. A busy student stops it; a busy teacher is a warning, saved when the admin presses the button again.
function clashGuard(db) {
  let accepted = "";
  return async (c) => {
    const clash = findClash(await docs(query(collection(db, "sessions"), where("date", "==", c.date))), c), key = [c.date, c.time, c.minutes, c.teacherId].join("|");
    if (clash?.student) return "This student already has a class at that date and time.";
    if (clash?.teacher && accepted !== key) { accepted = key; return `This teacher already has a class at ${clash.teacher.time} that day. Press the button again to save anyway.`; }
    return "";
  };
}

// Creates the make-up class for one cancelled class (p comes from pendingMakeups). Returns "" or why it was not created.
async function bookMakeup(db, p, { date, time, teacher }, guard) {
  if (!date || !time) return "Choose the make-up date and time.";
  const mine = await docs(query(collection(db, "sessions"), where("scs", "array-contains", p.sc)));
  const done = mine.find((s) => s.makeupOf === p.id); if (done) return `The make-up is already booked for ${dayName(done.date)} ${dmy(done.date)} ${done.time || ""}.`;
  const problem = await guard({ date, time, minutes: p.minutes, scs: [p.sc], teacherId: teacher.id }); if (problem) return problem;
  const m = makeupSession(p, { date, time, teacherId: teacher.id }), b = writeBatch(db);
  b.set(doc(db, "sessions", m.id), { ...m.data, createdAt: Date.now() }); linkTeacher(b, doc(db, "students", p.sc), teacher.id, teacher.name);
  await b.commit();
  return "";
}
const teacherPick = (teachers, id, attrs = {}) => h("select", attrs, teachers.map((t) => h("option", { value: t.id, selected: t.id === id }, t.name)));
const picked = (teachers, select) => teachers.find((t) => t.id === select.value);

// One make-up, straight from the cancelled class.
export function openMakeup({ db, dlg, pending: p, name, teachers, onDone }) {
  const date = h("input", { type: "date", id: "mkDate", required: true }), time = h("input", { type: "time", id: "mkTime", step: 1800, value: p.time, required: true }), teacher = teacherPick(teachers, p.teacherId, { id: "mkTeacher" }), guard = clashGuard(db);
  const free = freeTimesBox({ db, date, time, teacher, minutes: () => p.minutes, scs: [p.sc], name });
  formDialog(dlg, {
    title: `Book make-up: ${name}`, submitText: "Book make-up",
    intro: `For the class cancelled on ${dayName(p.date)} ${dmy(p.date)} ${p.time} (${p.minutes} min).`,
    fields: [["Make-up date", date], ["Time (Vietnam time)", time], ["Teacher", teacher], ["Free times", free.box]],
    onSubmit: async () => { const problem = await bookMakeup(db, p, { date: date.value, time: time.value, teacher: picked(teachers, teacher) }, guard); if (!problem) { toast("Make-up booked"); onDone(); } return problem; },
  });
}

// Move one class to another day, time or teacher (a substitute). Only for classes nobody has marked yet.
// source "moved" keeps the schedule grid from moving it back; the weekly grid itself does not change.
export function openMove({ db, dlg, session: s, name, teachers, onDone }) {
  const date = h("input", { type: "date", id: "mvDate", value: s.date, required: true }), time = h("input", { type: "time", id: "mvTime", step: 1800, value: s.time || "", required: true }), guard = clashGuard(db);
  const teacher = teacherPick(teachers, s.teacherId, { id: "mvTeacher" }), minutes = h("select", { id: "mvMinutes" }, MINUTE_OPTIONS.map((m) => h("option", { value: String(m), selected: m === Number(s.minutes || 25) }, `${m} min`)));
  const free = freeTimesBox({ db, date, time, teacher, minutes: () => Number(minutes.value), scs: s.scs || [], name, exceptId: s.id });
  minutes.onchange = free.paint;
  formDialog(dlg, {
    title: `Move class: ${name}`, submitText: "Move class",
    intro: `Now ${dayName(s.date)} ${dmy(s.date)} ${s.time || ""}. Only this class changes; the weekly schedule stays the same.`,
    fields: [["Date", date], ["Time (Vietnam time)", time], ["Teacher", teacher], ["Length", minutes], ["Free times", free.box]],
    onSubmit: async () => {
      const t = picked(teachers, teacher), to = { date: date.value, time: time.value, minutes: Number(minutes.value), teacherId: t?.id };
      if (!to.date || !to.time) return "Choose the date and time.";
      if (!t) return "Choose a teacher.";
      if (Object.keys(to).every((k) => to[k] === s[k])) return "Nothing changed yet.";
      const problem = await guard({ ...to, id: s.id, scs: s.scs || [] }); if (problem) return problem;
      const b = writeBatch(db);
      b.update(doc(db, "sessions", s.id), { ...to, movedFrom: s.movedFrom || { date: s.date, time: s.time || "", teacherId: s.teacherId }, ...(s.source === "schedule" ? { source: "moved" } : {}) });
      if (t.id !== s.teacherId) for (const sc of s.scs || []) linkTeacher(b, doc(db, "students", sc), t.id, t.name);
      await b.commit(); toast("Class moved"); onDone(); return "";
    },
  });
}

export function openRcTools({ db, dlg }) {
  const msg = h("div", { class: "msg", role: "status" }), body = h("div", {});
  const say = (t, cls = "") => { msg.className = "msg " + cls; msg.textContent = t; };
  dlg.className = "wide";
  dlg.replaceChildren(h("h3", {}, "Cycles & make-up classes"),
    h("p", { class: "note" }, "Every 10 Present/Absent classes of a student make one cycle (Cancelled does not count). Cycles are counted by date and time across all teachers."),
    msg, body, h("div", { class: "row" }, h("button", { type: "button", class: "s", onclick: () => dlg.close() }, "Close")));
  dlg.showModal();
  load();

  async function load() {
    say("Loading classes..."); body.replaceChildren();
    try {
      const [ss, ts, students] = await Promise.all([getDocs(collection(db, "sessions")), getDocs(collection(db, "teachers")), docs(collection(db, "students"))]);
      const sessions = rowsOf(ss), teachers = namesOf(ts), names = Object.fromEntries(students.map((x) => [x.id, x.fullName || x.id]));
      const rc = recomputeRc(sessions), pend = pendingMakeups(sessions);
      const apply = h("button", { type: "button", class: "p", id: "rcApply", disabled: !rc.updates.length }, `Update cycle numbers for ${plural(rc.updates.length, "class", "classes")}`);
      apply.onclick = async () => {
        apply.disabled = true; say("Saving...");
        try {
          await writeInBatches(db, rc.updates, (b, u) => b.update(doc(db, "sessions", u.id), u.data));
          await load(); say(`Done. Updated ${plural(rc.updates.length, "class", "classes")}.`, "ok");
        } catch (e) { say("Could not save: " + (e.code || e.message), "err"); apply.disabled = false; }
      };
      const rows = pend.map((p) => {
        const date = h("input", { type: "date", "aria-label": "Make-up date" }), time = h("input", { type: "time", step: 1800, value: p.time, "aria-label": "Make-up time" }), tsel = teacherPick(teachers, p.teacherId, { "aria-label": "Teacher" }), guard = clashGuard(db);
        const go = h("button", { type: "button", class: "s", onclick: async () => {
          go.disabled = true;
          try { const problem = await bookMakeup(db, p, { date: date.value, time: time.value, teacher: picked(teachers, tsel) }, guard); if (problem) { say(problem, "err"); go.disabled = false; return; } await load(); say("Make-up class created.", "ok"); }
          catch (e) { say("Could not create: " + (e.code || e.message), "err"); go.disabled = false; }
        } }, "Create make-up");
        return h("tr", { "data-makeup": p.id }, h("td", {}, h("div", { class: "cell-main" }, names[p.sc] || p.sc), h("div", { class: "cell-sub" }, p.sc)), h("td", {}, `${dayName(p.date)} ${dmy(p.date)} ${p.time}`), h("td", { class: "inline-fields" }, date, time), h("td", {}, tsel), h("td", {}, go));
      });
      body.replaceChildren(...[
        h("p", {}, rc.updates.length ? `${plural(rc.updates.length, "class needs", "classes need")} a new cycle number.` : "All cycle numbers are correct."),
        rc.skippedLocked ? h("p", { class: "note" }, `${plural(rc.skippedLocked, "class is", "classes are")} in a closed payroll and stayed as before.`) : null, apply,
        h("h4", {}, `Cancelled classes without make-up (${pend.length})`),
        pend.length ? h("div", { class: "wrap" }, h("table", {}, h("thead", {}, h("tr", {}, ["Student", "Cancelled class", "Make-up on", "Teacher", ""].map((t) => h("th", {}, t)))), h("tbody", {}, rows))) : h("p", { class: "note" }, "No cancelled classes waiting for a make-up.")].filter(Boolean));
      say("");
    } catch (e) { say("Could not load: " + (e.code || e.message), "err"); }
  }
}
