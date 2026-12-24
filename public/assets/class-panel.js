// The report of one class in a panel beside the list (Classes and Overview), so the admin checks one class after another
// without leaving the page. Read-only: the button at the bottom goes to the form.
import { attendancePill } from "./sessions-filter.js";
import { rulesApply, missingParts, MISSING_LABEL, needsPhoto, hasPhoto } from "./report-rules.js";
import { rcOf } from "./dossier.js";
import { photoThumb } from "./proof.js";
import { h, dayName, dmy, endTime, pill } from "./dom.js";
import { icon } from "./icons.js";

// host: the page the panel belongs to (it goes away with the page). rows(): the classes in the order of the list.
export function classPanel(host, { user, rows, nameOf, teacherOf, from, onStudent, onPhoto }) {
  let current = null;
  const el = h("dialog", { class: "class-panel", id: "classPanel", "aria-label": "Class report", onkeydown: (e) => { if (e.key === "Escape") el.close(); }, onclose: () => { current = null; mark(); } });
  host.append(el);
  const mark = () => { for (const x of host.querySelectorAll("[data-session], [data-class]")) x.classList.toggle("is-open", !!current && (x.dataset.session || x.dataset.class) === current.id); };
  const field = (label, value, needed) => h("div", { class: "fv" }, h("span", { class: "k" }, label), value ? h("p", {}, value) : needed ? pill("Empty", "rose") : h("p", { class: "note" }, "—"));
  function paint() {
    const s = current, list = rows(), i = list.findIndex((x) => x.id === s.id), miss = rulesApply(s, from) ? missingParts(s) : [], needs = (k) => miss.includes(k);
    const step = (d, label, cls) => h("button", { type: "button", class: `btn ${cls}`, "data-step": d, disabled: i < 0 || !list[i + d], onclick: () => open(list[i + d]) }, label);
    el.replaceChildren(
      h("div", { class: "class-panel-head" }, h("h2", {}, (s.scs || []).map(nameOf).join(", ")), h("button", { type: "button", class: "icon-btn", "aria-label": "Close", onclick: () => el.close() }, icon("close"))),
      h("p", { class: "note" }, `${dayName(s.date)} ${dmy(s.date)}${s.time ? `, ${s.time}–${endTime(s.time, s.minutes || 25)}` : ""}. ${teacherOf(s)}`),
      ...(s.scs || []).map((sc) => { const r = rcOf(s, sc); return h("div", { class: "spread" }, h("span", {}, s.scs.length > 1 ? `${nameOf(sc)} ` : "", pill(...attendancePill(s.attendance?.[sc] || ""))), r ? h("span", { class: "note mono" }, `RC${r.no}, class ${r.seq}/10`) : null); }),
      h("div", { class: "class-panel-body" },
        hasPhoto(s) ? photoThumb(user, s, { size: "lg", onClick: () => onPhoto(s) }) : needsPhoto(s) ? pill(s.proof?.invalid ? "Photo not valid" : "No photo", "rose") : null,
        field("Progress", s.topic, needs("progress")), field("What we studied", s.lesson, needs("studied")), field("How the student did", s.feedback, needs("comment")),
        s.hw?.title ? field("Homework", s.hw.title) : null,
        miss.length ? h("p", { class: "note warn" }, `Still needed: ${miss.map((m) => MISSING_LABEL[m]).join(", ")}.`) : null),
      h("div", { class: "class-panel-foot" }, h("button", { type: "button", class: "btn btn-secondary", "data-panel-student": s.scs[0], onclick: () => onStudent(s.scs[0]) }, ["progress", "studied", "comment"].some(needs) ? "Write report" : "Open student report"), h("span", { class: "grow" }), step(-1, "Previous", "btn-secondary"), step(1, "Next", "btn-primary")));
    mark();
  }
  function open(s) {
    const back = document.activeElement?.dataset.step; current = s; paint();
    if (!el.open) el.show(); else if (back) el.querySelector(`[data-step="${back}"]`).focus();
    host.querySelector(".is-open")?.scrollIntoView({ block: "nearest" });
  }
  // after the list was drawn again
  return { open, refresh: () => { if (current) paint(); } };
}
