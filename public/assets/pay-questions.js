// Pay questions: a teacher asks about one class or the whole month on My pay, the admin answers on Payroll before closing the month.
// pay_questions/{teacherId}_{ref}: { teacherId, ref (class id or "YYYY-MM"), ym, text, status open | answered, reply, createdAt }
import { collection, doc, query, setDoc, updateDoc, where } from "./firebase.js";
import { docs, soft } from "./data.js";
import { h, dmy, pill, toast, formDialog, dialogEl } from "./dom.js";

// who: { teacherId }, { ym } or { status }
export const loadPayQuestions = (db, who) => { const [k, v] = Object.entries(who)[0]; return soft(docs(query(collection(db, "pay_questions"), where(k, "==", v))), []); };

// The button beside a class (or the month) for the teacher: ask, or see the answer and ask again.
export function payQuestionButton({ db, teacherId, list, ref, ym, about, label = "Ask", canAsk = true, onDone }) {
  const id = `${teacherId}_${ref}`, q = list.find((x) => x.id === id);
  if (!q && !canAsk) return null;
  const open = () => {
    const text = h("textarea", { id: "pqText", rows: "3", maxlength: 500, required: true, placeholder: "What is wrong, and what should it be?" }, q?.status === "open" ? q.text : "");
    if (!canAsk) text.disabled = true;
    formDialog(dialogEl("payQuestionDialog"), { title: `Pay question: ${about}`, submitText: "Send to the centre", intro: q?.reply ? `You asked: ${q.text} The centre answered: ${q.reply}` : "The centre answers here before it closes the month.",
      errorText: (e) => "Could not send: " + (e.code || e.message), fields: [[q?.reply ? "Ask again" : "Your question", text]],
      onSubmit: async () => {
        if (!canAsk) return "This month is closed. Please contact the centre.";
        if (!text.value.trim()) return "Write your question.";
        const rec = { teacherId, ref, ym, text: text.value.trim(), status: "open", createdAt: Date.now() };
        await setDoc(doc(db, "pay_questions", id), rec);
        if (q) list.splice(list.indexOf(q), 1); list.push({ id, ...rec }); toast("Question sent"); onDone(); return "";
      } });
  };
  return h("button", { type: "button", class: "btn btn-xs " + (q?.status === "answered" ? "btn-emerald" : "btn-secondary"), "data-ask": ref, onclick: open }, !q ? label : q.status === "open" ? "Question sent" : "See answer");
}

// The admin's list for one month. lineOf(ref): the pay line of a class; onCount(open) after every change.
export function payQuestionsCard({ db, dlg, list, teacherName, lineText, onCount }) {
  const body = h("div", { class: "card-body action-list" }), badge = h("span", {});
  const answer = (q) => { const reply = h("textarea", { id: "pqReply", rows: "3", maxlength: 500, required: true }, q.reply || "");
    formDialog(dlg, { title: `Answer ${teacherName(q.teacherId)}`, submitText: "Send answer", intro: q.text, fields: [["Answer", reply]],
      onSubmit: async () => { const data = { status: "answered", reply: reply.value.trim(), answeredAt: Date.now() }; if (!data.reply) return "Write an answer."; await updateDoc(doc(db, "pay_questions", q.id), data); Object.assign(q, data); paint(); toast("Answer sent"); return ""; } }); };
  function paint() {
    const open = list.filter((q) => q.status === "open").length; onCount(open);
    badge.replaceChildren(pill(open ? `${open} open` : "All answered", open ? "amber" : "emerald"));
    body.replaceChildren(...[...list].sort((a, b) => (a.status === "open" ? 0 : 1) - (b.status === "open" ? 0 : 1) || a.createdAt - b.createdAt).map((q) => h("div", { class: "action-item" + (q.status === "open" ? " urgent" : ""), "data-question": q.id },
      h("div", {}, h("b", {}, teacherName(q.teacherId)), h("div", { class: "note" }, q.ref === q.ym ? "About the whole month" : lineText(q.ref)), h("div", {}, q.text), q.reply ? h("div", { class: "note" }, `Answer: ${q.reply}`) : null),
      h("button", { type: "button", class: "btn btn-xs " + (q.status === "open" ? "btn-primary" : "btn-secondary"), "data-answer": q.id, onclick: () => answer(q) }, q.status === "open" ? "Answer" : "Change"))));
  }
  paint();
  return list.length ? h("div", { class: "card", id: "payQuestions" }, h("div", { class: "card-header" }, h("h2", { class: "card-title" }, "Questions from teachers"), badge), body) : null;
}
export const lineLabel = (l, nameOf) => (l ? `${dmy(l.date)} ${l.time}, ${l.scs.map(nameOf).join(", ")}, ${l.minutes} min, paid ${l.amount.toLocaleString("en-US")}` : "This class is no longer in this month");
