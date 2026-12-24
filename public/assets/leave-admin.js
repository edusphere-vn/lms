// Admin Overview card "Leave requests": approve or decline, then find a substitute or cancel each class of an absent teacher.
import { collection, doc, getDoc, query, updateDoc, where, writeBatch } from "./firebase.js";
import { docs } from "./data.js";
import { classesToCover, LEAVE_STATUS } from "./leave-core.js";
import { pendingMakeups } from "./rc-core.js";
import { openMakeup, openMove } from "./rc-admin.js";
import { h, dmy, dm, dayName, pill, plural, toast, formDialog } from "./dom.js";

export function leaveCard({ db, dlg, alive, teachers, names, today, onCount }) {
  const badge = h("span", {}), body = h("div", { class: "card-body action-list" }), pickList = teachers.map((t) => ({ id: t.id, name: t.name || t.id }));
  const card = h("section", { class: "card", id: "leaveCard", hidden: true }, h("div", { class: "card-header" }, h("div", {}, h("h2", { class: "card-title" }, "Leave requests"), h("p", { class: "card-subtitle" }, "Teachers and students who cannot come")), badge), body);
  const nameOf = (id) => pickList.find((t) => t.id === id)?.name || id, who = (s) => (s.scs || []).map((sc) => names[sc] || sc).join(", ");
  const act = (fn) => async (e) => { const b = e.currentTarget; b.disabled = true; try { await fn(); } catch (err) { toast("Not saved: " + (err.code || err.message)); } b.disabled = false; };
  const decide = (x, status, extra = {}) => updateDoc(doc(db, "leave_requests", x.id), { status, decidedAt: Date.now(), ...extra });

  // A student's class: cancelling the seat is what puts it on the make-up list, so the make-up dialog opens right away.
  async function approveStudent(x) {
    const ref = doc(db, "sessions", x.sessionId), s = (await getDoc(ref)).data();
    if (!s || !(s.scs || []).includes(x.sc) || s.attendance?.[x.sc]) { await decide(x, "declined", { reply: "This class was already changed or marked." }); toast("This class was already changed or marked, so nothing was cancelled"); return load(); }
    const attendance = { ...(s.attendance || {}), [x.sc]: "Cancelled" }, b = writeBatch(db);
    b.update(ref, { attendance, cancelReason: "Student asked for leave" }); b.update(doc(db, "leave_requests", x.id), { status: "approved", decidedAt: Date.now() });
    await b.commit(); toast("Class cancelled"); load();
    const p = pendingMakeups([{ ...s, id: x.sessionId, attendance }]).find((m) => m.sc === x.sc);
    if (p) openMakeup({ db, dlg, pending: p, name: names[x.sc] || x.sc, teachers: pickList, onDone: () => {} });
  }
  const cancelClass = async (s) => { await updateDoc(doc(db, "sessions", s.id), { attendance: Object.fromEntries((s.scs || []).map((sc) => [sc, "Cancelled"])), cancelReason: "Teacher on leave" }); toast("Class cancelled. Book the make-up from To do first."); load(); };
  const decline = (x) => { const reply = h("textarea", { id: "lvReply", rows: "2", maxlength: 300, placeholder: "Optional" });
    formDialog(dlg, { title: "Decline this request?", submitText: "Decline", fields: [["Reply", reply]], onSubmit: async () => { await decide(x, "declined", reply.value.trim() ? { reply: reply.value.trim() } : {}); load(); return ""; } }); };

  function row({ x, classes }) {
    const title = x.sc ? names[x.sc] || x.sc : nameOf(x.teacherId), when = x.from === x.to ? `${dayName(x.from)} ${dmy(x.from)}${x.time ? " " + x.time : ""}` : `${dmy(x.from)} to ${dmy(x.to)}`, pending = x.status === "pending";
    return h("div", { class: "leave-item", "data-leave": x.id }, h("div", { class: "action-item" + (pending ? " urgent" : "") },
      h("div", {}, h("b", {}, title), ` ${x.sc ? "(student)" : "(teacher)"} `, pill(...LEAVE_STATUS[x.status]), h("div", { class: "note" }, when, x.teacherId ? `, ${plural(classes.length, "class", "classes")} to cover` : ""), h("div", { class: "note" }, x.reason)),
      pending ? h("div", { class: "page-actions" }, h("button", { type: "button", class: "btn btn-secondary btn-xs", "data-decline": x.id, onclick: () => decline(x) }, "Decline"),
        h("button", { type: "button", class: "btn btn-emerald btn-xs", "data-approve-leave": x.id, onclick: act(() => (x.sc ? approveStudent(x) : decide(x, "approved").then(load))) }, "Approve")) : null),
      pending ? null : classes.map((s) => h("div", { class: "action-item", "data-cover": s.id }, h("div", {}, `${dayName(s.date)} ${dm(s.date)} ${s.time || ""} `, h("b", {}, who(s))),
        h("div", { class: "page-actions" }, h("button", { type: "button", class: "btn btn-secondary btn-xs", "data-cancel-class": s.id, onclick: act(() => cancelClass(s)) }, "Cancel class"),
          h("button", { type: "button", class: "btn btn-primary btn-xs", "data-substitute": s.id, onclick: () => openMove({ db, dlg, session: s, name: who(s), teachers: pickList, onDone: load }) }, "Find substitute")))));
  }
  async function load() {
    try {
      const open = (await docs(query(collection(db, "leave_requests"), where("status", "in", ["pending", "approved"])))).filter((x) => x.to >= today && (x.status === "pending" || x.teacherId));
      const rows = await Promise.all(open.map(async (x) => ({ x, classes: x.teacherId ? classesToCover(x, await docs(query(collection(db, "sessions"), where("teacherId", "==", x.teacherId), where("date", ">=", x.from < today ? today : x.from), where("date", "<=", x.to)))) : [] })));
      if (!alive()) return;
      // approved leave stays until every class is covered; later classes appear when the schedule makes them
      const shown = rows.filter((r) => r.x.status === "pending" || r.classes.length).sort((a, b) => (a.x.status === "pending" ? 0 : 1) - (b.x.status === "pending" ? 0 : 1) || a.x.from.localeCompare(b.x.from));
      const waiting = shown.filter((r) => r.x.status === "pending").length;
      onCount(waiting); badge.replaceChildren(pill(waiting ? `${waiting} waiting` : "To cover", "amber")); body.replaceChildren(...shown.map(row)); card.hidden = !shown.length;
    } catch (e) { card.hidden = false; body.replaceChildren(h("p", { class: "msg err" }, e.code === "permission-denied" ? "Leave requests are not open yet. Open Settings > Database access to see what to publish." : "Could not load leave requests: " + (e.code || e.message))); }
  }
  load();
  return card;
}
