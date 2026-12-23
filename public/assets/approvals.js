// Tests sent by teachers that wait for the admin: the same queue on Overview and on Student reports.
import { doc, updateDoc } from "./firebase.js";
import { evalId, kindOf } from "./eval-core.js";
import { h, dmy, pill } from "./dom.js";

// evals: evaluations with status Submitted. open(sc) shows the report. onCount(n) runs on every change (menu badge).
export function approvalQueue({ db, id, evals, studentName, teacherName, open, onCount = () => {} }) {
  let queue = [...evals].sort((a, b) => (a.date || "").localeCompare(b.date || ""));
  const badge = h("span", {}), list = h("div", { class: "card-body action-list" });
  const approve = (e) => async (ev) => {
    const b = ev.currentTarget; b.disabled = true;
    try { await updateDoc(doc(db, "evaluations", e.id || evalId(e.sc, e.rcNo)), { status: "Approved" }); queue = queue.filter((x) => x !== e); paint(); }
    catch (err) { b.disabled = false; b.textContent = "Error: " + (err.code || err.message); }
  };
  const row = (e) => h("div", { class: "action-item", "data-eval": e.id },
    h("div", {}, h("button", { type: "button", class: "name-link", onclick: () => open(e.sc) }, studentName(e.sc)), " ", pill([e.total, e.level].filter((x) => x != null && x !== "").join(" · ") || "No total", "amber"),
      h("div", { class: "note" }, [e.kind || kindOf(e.rcNo), dmy(e.date), teacherName(e.teacherId)].filter(Boolean).join(", "))),
    h("div", { class: "page-actions" }, h("button", { class: "btn btn-secondary btn-xs", type: "button", onclick: () => open(e.sc) }, "Open report"), h("button", { class: "btn btn-emerald btn-xs", type: "button", "data-approve": e.id, onclick: approve(e) }, "Approve & publish")));
  function paint() {
    onCount(queue.length);
    badge.replaceChildren(pill(`${queue.length} waiting`, queue.length ? "amber" : "slate"));
    list.replaceChildren(...(queue.length ? queue.map(row) : [h("p", { class: "note" }, "No tests waiting for approval.")]));
  }
  paint();
  return h("section", { class: "card", id }, h("div", { class: "card-header" }, h("div", {}, h("h3", { class: "card-title" }, "Tests waiting for approval"), h("p", { class: "card-subtitle" }, "Students and agencies see a test after you approve it")), badge), list);
}
