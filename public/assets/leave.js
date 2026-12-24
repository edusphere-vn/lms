// Leave, the asking side: a teacher asks for days off, a student says they cannot come to one class. The admin decides on Overview (leave-admin.js).
import { collection, doc, deleteDoc, query, setDoc, where } from "./firebase.js";
import { docs, soft } from "./data.js";
import { LEAVE_STATUS, MAX_REASON, validateLeave } from "./leave-core.js";
import { h, dmy, dayName, pill, toast, todayIso, formDialog, dialogEl } from "./dom.js";

// who: { teacherId } or { sc }
export const loadLeaves = (db, who) => { const [k, v] = Object.entries(who)[0]; return soft(docs(query(collection(db, "leave_requests"), where(k, "==", v))), []); };
const reasonBox = () => h("textarea", { id: "lvReason", rows: "3", maxlength: MAX_REASON, required: true });
async function send(db, list, data) {
  const ref = doc(collection(db, "leave_requests")), rec = { ...data, status: "pending", createdAt: Date.now() };
  await setDoc(ref, rec); list.push({ id: ref.id, ...rec }); toast("Sent to the centre");
}
export function askTeacherLeave({ db, teacherId, list, onDone }) {
  const today = todayIso(), from = h("input", { type: "date", id: "lvFrom", min: today, required: true }), to = h("input", { type: "date", id: "lvTo", min: today, required: true }), reason = reasonBox();
  from.onchange = () => { if (!to.value || to.value < from.value) to.value = from.value; };
  formDialog(dialogEl("leaveDialog"), { title: "Ask for leave", submitText: "Send request", intro: "The centre finds a substitute or moves your classes after it approves. Until then, please keep teaching.",
    errorText: (e) => "Could not send: " + (e.code || e.message), fields: [["First day", from], ["Last day", to], ["Reason", reason]],
    onSubmit: async () => { const x = { teacherId, from: from.value, to: to.value, reason: reason.value.trim() }, bad = validateLeave(x, list, today); if (bad) return bad; await send(db, list, x); onDone(); return ""; } });
}
export function askStudentLeave({ db, sc, session: s, list, onDone }) {
  const reason = reasonBox();
  formDialog(dialogEl("leaveDialog"), { title: "Can't come to this class?", submitText: "Send request", intro: `${dayName(s.date)} ${dmy(s.date)} ${s.time || ""}. If the centre agrees, the class is cancelled and you get a make-up class.`,
    errorText: (e) => "Could not send: " + (e.code || e.message), fields: [["Reason", reason]],
    onSubmit: async () => { if (!reason.value.trim()) return "Write a short reason."; await send(db, list, { sc, sessionId: s.id, from: s.date, to: s.date, time: s.time || "", reason: reason.value.trim() }); onDone(); return ""; } });
}
// Requests that are not over yet, newest first. A request nobody has answered can be taken back.
export function leaveList({ db, list, onDone }) {
  const shown = list.filter((x) => x.to >= todayIso()).sort((a, b) => b.createdAt - a.createdAt);
  const back = (x) => async (e) => { e.currentTarget.disabled = true; try { await deleteDoc(doc(db, "leave_requests", x.id)); list.splice(list.indexOf(x), 1); toast("Request taken back"); onDone(); } catch (err) { toast("Not saved: " + (err.code || err.message)); onDone(); } };
  return shown.map((x) => h("div", { class: "action-item", "data-leave": x.id }, h("div", {}, h("b", {}, x.from === x.to ? `${dayName(x.from)} ${dmy(x.from)}${x.time ? " " + x.time : ""}` : `${dmy(x.from)} to ${dmy(x.to)}`), " ", pill(...LEAVE_STATUS[x.status]),
    h("div", { class: "note" }, x.reason), x.reply ? h("div", { class: "note" }, `Centre: ${x.reply}`) : null), x.status === "pending" ? h("button", { type: "button", class: "btn btn-secondary btn-xs", onclick: back(x) }, "Take back") : null));
}
