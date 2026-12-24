// "Save as PDF": one cycle of a student on paper, for the parents. The browser's own print window makes the PDF, so nothing is sent anywhere.
// Only approved tests are printed (the button is shown only then).
import { evaluationView } from "./eval-view.js";
import { h, dmy } from "./dom.js";

// info: [[label, value]]. classes: [{ date, seq, status, topic, lesson, feedback }]
export function printCycle({ name, no, info, classes, evaluation, spec }) {
  document.getElementById("printSheet")?.remove();
  const present = classes.filter((c) => c.status === "Present").length;
  const sheet = h("section", { id: "printSheet", class: "print-sheet" },
    h("header", {}, h("div", { class: "brand-mark" }, "E"), h("div", {}, h("b", {}, "Edusphere"), h("div", { class: "note" }, "Student report")), h("div", { class: "print-title" }, h("h1", {}, name), h("div", {}, `Cycle RC${no}`))),
    h("div", { class: "print-info" }, info.map(([k, v]) => h("div", {}, h("span", { class: "k" }, k), h("span", {}, v))), h("div", {}, h("span", { class: "k" }, "Attendance"), h("span", {}, `${present} of ${classes.length} classes`))),
    evaluationView(evaluation, no, spec),
    h("h2", {}, "Classes in this cycle"),
    h("table", { class: "evtable" }, h("thead", {}, h("tr", {}, ["No.", "Date", "Attendance", "What we studied", "How the student did"].map((x) => h("th", {}, x)))),
      h("tbody", {}, classes.map((c) => h("tr", {}, h("td", {}, c.seq), h("td", {}, dmy(c.date)), h("td", {}, c.status), h("td", {}, [c.topic, c.lesson].filter(Boolean).join(". ")), h("td", {}, c.feedback || ""))))));
  document.body.append(sheet);
  const title = document.title;
  document.title = `${name} - RC${no} report`;   // becomes the file name
  addEventListener("afterprint", () => { document.title = title; sheet.remove(); }, { once: true });
  print();
}
