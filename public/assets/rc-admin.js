// Hộp thoại "RC & học bù": tính lại số RC cho mọi buổi, và tạo buổi học bù cho các buổi bị hủy.
import { collection, getDocs, doc, setDoc, query, where } from "./firebase.js";
import { docs, namesOf, rowsOf, writeInBatches } from "./data.js";
import { recomputeRc, pendingMakeups, makeupSession } from "./rc-core.js";
import { h, dmy, dayName, plural, toast, formDialog } from "./dom.js";

// Creates the make-up class for one cancelled class (p comes from pendingMakeups). Returns "" or why it was not created.
async function bookMakeup(db, p, { date, time, teacherId }) {
  if (!date || !time) return "Choose the make-up date and time.";
  const mine = await docs(query(collection(db, "sessions"), where("scs", "array-contains", p.sc)));
  const done = mine.find((s) => s.makeupOf === p.id); if (done) return `The make-up is already booked for ${dayName(done.date)} ${dmy(done.date)} ${done.time || ""}.`;
  if (mine.some((s) => s.date === date && s.time === time && s.attendance?.[p.sc] !== "Cancelled")) return "This student already has a class at that date and time.";
  const m = makeupSession(p, { date, time, teacherId });
  await setDoc(doc(db, "sessions", m.id), { ...m.data, createdAt: Date.now() });
  return "";
}
const teacherPick = (teachers, id, attrs = {}) => h("select", attrs, teachers.map((t) => h("option", { value: t.id, selected: t.id === id }, t.name)));

// One make-up, straight from the cancelled class.
export function openMakeup({ db, dlg, pending: p, name, teachers, onDone }) {
  const date = h("input", { type: "date", id: "mkDate", required: true }), time = h("input", { type: "time", id: "mkTime", step: 1800, value: p.time, required: true }), teacher = teacherPick(teachers, p.teacherId, { id: "mkTeacher" });
  formDialog(dlg, {
    title: `Book make-up: ${name}`, submitText: "Book make-up",
    intro: `For the class cancelled on ${dayName(p.date)} ${dmy(p.date)} ${p.time} (${p.minutes} min).`,
    fields: [["Make-up date", date], ["Time (Vietnam time)", time], ["Teacher", teacher]],
    onSubmit: async () => { const problem = await bookMakeup(db, p, { date: date.value, time: time.value, teacherId: teacher.value }); if (!problem) { toast("Make-up booked"); onDone(); } return problem; },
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
        const date = h("input", { type: "date", "aria-label": "Make-up date" }), time = h("input", { type: "time", step: 1800, value: p.time, "aria-label": "Make-up time" }), tsel = teacherPick(teachers, p.teacherId, { "aria-label": "Teacher" });
        const go = h("button", { type: "button", class: "s", onclick: async () => {
          go.disabled = true;
          try { const problem = await bookMakeup(db, p, { date: date.value, time: time.value, teacherId: tsel.value }); if (problem) { say(problem, "err"); go.disabled = false; return; } await load(); say("Make-up class created.", "ok"); }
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
