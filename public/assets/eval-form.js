// The end-of-cycle test form (teacher and admin): skill scores, band or total, comments, then draft / send / approve.
import { doc, setDoc } from "./firebase.js";
import { RUBRICS } from "./defaults.js";
import { CEFR_CRITERION_RANGES, EVAL_STATUS, computeResult, validateScores, makeEvaluation, evalId, kindOf, totalOf, levelOf } from "./eval-core.js";
import { readDraft, keepDraft, dropDraft } from "./local-draft.js";
import { h, todayIso } from "./dom.js";

// short = the narrow Student's Level table ("Pending" in place of "Waiting for approval", full text on hover)
export const badge = (st, short) => { const [l, c] = EVAL_STATUS[st] || [st || "—", "info"]; return h("span", { class: "badge " + c, "data-evstatus": st, title: l }, short && st === "Submitted" ? "Pending" : l); };

function rubricHint(sp) {
  if (sp.ielts) return h("details", { class: "rubric" }, h("summary", {}, "Band to CEFR table"), h("div", { class: "wrap" }, h("table", {}, h("tbody", {}, [["CEFR", ...Object.values(RUBRICS).filter((r) => r.scale === "IELTS_BAND").map((r) => r.level)], ["Band", ...Object.values(RUBRICS).filter((r) => r.scale === "IELTS_BAND").map((r) => r.ielts)]].map((row) => h("tr", {}, row.map((c) => h("td", {}, c))))))));
  return h("details", { class: "rubric" }, h("summary", {}, "Skill score (/20) to CEFR table"), h("div", { class: "wrap" }, h("table", {}, h("thead", {}, h("tr", {}, ["CEFR", "Each skill", "Total /100"].map((t) => h("th", {}, t)))),
    h("tbody", {}, CEFR_CRITERION_RANGES.map(([lv, a, b]) => h("tr", {}, h("td", {}, lv), h("td", {}, `${a} – ${b}`), h("td", {}, `${RUBRICS["CEFR100_" + lv].min} – ${RUBRICS["CEFR100_" + lv].max}`)))))));
}

// saved: the stored evaluation or undefined. lastTeacher(): who taught the student last (the admin writes in their name).
// onSaved(record) runs after the save. What is typed stays on this device until then.
export function evaluationForm({ db, role, no, saved, spec: sp, sc, teacherId, agencyId, lastTeacher, onSaved }) {
  const cols = sp.criteria, key = `eval-${teacherId || role}-${sc}-${no}`;
  const kept = readDraft(key), draft = kept && !(saved?.updatedAt > kept.at) ? kept : null, ev = draft ? { ...saved, ...draft } : saved;   // text typed earlier and never sent comes back
  const inp = (k) => h("input", { type: "number", "data-score": k, min: 0, max: sp.max, step: sp.step, inputmode: "decimal", value: ev?.scores?.[k] ?? "" });
  const date = h("input", { type: "date", "data-f": "evDate", value: ev?.date || todayIso() });
  const band = sp.ielts ? h("input", { type: "number", "data-f": "band", min: 0, max: 9, step: 0.5, value: ev ? totalOf(ev, sp) ?? "" : "" }) : null;
  let bandTouched = !!ev && sp.ielts && ev.total != null && computeResult(sp, ev.scores || {}).total !== ev.total;
  const result = h("div", { class: "evresult" }), msg = h("span", { class: "msg", role: "status" }, draft ? "What you typed earlier is back. Save to send it." : "");
  const read = () => Object.fromEntries(cols.map((k) => [k, form.querySelector(`[data-score="${CSS.escape(k)}"]`)?.value ?? ""]));
  const update = () => {
    const r = computeResult(sp, read());
    if (band && !bandTouched && r.total != null) band.value = r.total;
    const tot = band ? (band.value === "" ? null : Number(band.value)) : r.total;
    result.replaceChildren(h("span", {}, sp.ielts ? "Band Score: " : "Total: "), h("strong", {}, tot == null ? "—" : sp.ielts ? tot : `${tot}/${sp.totalMax}`), h("span", {}, " · Level: "), h("strong", {}, tot == null ? "—" : levelOf(sp.scale, tot) || "—"));
  };
  const cmt = (k, label) => h("div", { class: "fld" }, h("label", {}, label || k), h("textarea", { "data-comment": k, rows: "3", placeholder: k === "General Review" ? "Overall comment and what to practise next" : `Comment on ${k}` }, ev?.comments?.[k] || ""));
  const form = h("section", { class: "evaluation edit", "data-eval-form": no },
    h("div", { class: "evhead" }, h("h4", {}, `EVALUATION · ${kindOf(no)}`), saved ? badge(saved.status) : h("span", { class: "badge info" }, "Not entered")),
    h("div", { class: "evgrid" }, h("div", { class: "fld" }, h("label", {}, "Date"), date),
      cols.map((k) => h("div", { class: "fld" }, h("label", {}, `${k} (${sp.max})`), inp(k))),
      band ? h("div", { class: "fld" }, h("label", {}, "Band Score"), band) : null),
    result, rubricHint(sp),
    cols.map((k) => cmt(k)), cmt("General Review", "General Review"),
    h("div", { class: "row" }, msg, ...buttons()));
  const comments = () => Object.fromEntries([...form.querySelectorAll("[data-comment]")].map((t) => [t.dataset.comment, t.value]));
  form.addEventListener("input", () => { form.classList.add("dirty"); keepDraft(key, { date: date.value, scores: read(), comments: comments(), total: bandTouched && band.value !== "" ? Number(band.value) : null, at: Date.now() }); });
  for (const el of form.querySelectorAll("[data-score]")) el.addEventListener("input", update);
  band?.addEventListener("input", () => { bandTouched = true; update(); });
  queueMicrotask(update);
  function buttons() {
    const go = (status, label, cls = "s") => h("button", { type: "button", class: cls, "data-evsave": status, onclick: (e) => save(status, e.target) }, label);
    if (role === "admin") return [go(ev?.status === "Approved" ? "Approved" : "Draft", ev?.status === "Approved" ? "Save changes" : "Save draft"), ev?.status === "Approved" ? go("Submitted", "Take back approval") : go("Approved", "Approve & publish", "p")];
    return [go("Draft", "Save draft"), go("Submitted", "Send for approval", "p")];
  }
  async function save(status, btn) {
    const scores = read(), errs = validateScores(sp, scores);
    msg.className = "msg err";
    if (!date.value) { msg.textContent = "Choose the test date."; return; }
    if (errs.length) { msg.textContent = errs[0]; return; }
    if (status !== "Draft" && (sp.criteria.length ? sp.criteria.some((k) => scores[k] === "") : !band?.value)) { msg.textContent = "Enter every skill score first."; return; }
    const data = makeEvaluation({ sc, no, spec: sp, date: date.value, scores, band: band?.value, comments: comments(), teacherId: ev?.teacherId || (role === "teacher" ? teacherId : lastTeacher()) || "", agencyId: agencyId || ev?.agencyId || "", status });
    for (const b of form.querySelectorAll("button")) b.disabled = true; msg.className = "msg"; msg.textContent = "Saving...";
    try {
      await setDoc(doc(db, "evaluations", evalId(sc, no)), data);
      dropDraft(key); onSaved({ id: evalId(sc, no), ...data });
    } catch (err) { msg.className = "msg err"; msg.textContent = "Not saved: " + (err.code || err.message); for (const b of form.querySelectorAll("button")) b.disabled = false; }
  }
  return form;
}
