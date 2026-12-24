// Teacher "My pay": what the month pays so far, class by class. The admin closes the month.
import { computePayroll, monthRange } from "./payroll-core.js";
import { attendancePill } from "./sessions-filter.js";
import { rulesApply, isComplete, MISSING_LABEL } from "./report-rules.js";
import { payQuestionButton } from "./pay-questions.js";
import { h, dmy, vnd, pill, kpi, plural, downloadText, csvCell } from "./dom.js";

// Pay for one month: classes in the month, plus earlier classes whose late report was finished after payroll closed.
export function monthPay(t, ym) {
  const { from: a, to: b } = monthRange(ym);
  const sessions = t.sessions.filter((x) => (x.date >= a && x.date <= b) || (x.date < a && !x.locked && rulesApply(x, t.from) && isComplete(x)));
  const p = computePayroll({ sessions, teachers: [t.me], config: t.config, rulesFrom: t.from, monthFrom: a })[0] || { total: 0, present: 0, absent: 0, incomplete: 0, demo: 0, lines: [] };
  const bonus = t.allowances.find((x) => x.ym === ym)?.amount || 0;
  return { ...p, bonus, sum: p.total + bonus };
}

const statusText = (l) => (l.missing?.length ? `Report missing (${l.missing.map((m) => MISSING_LABEL[m]).join(", ")})` : (l.demo ? "Trial, " : "") + attendancePill(l.status)[0]);

export function payPage(t, el) {
  const { rates, nameOf } = t, mon = h("input", { type: "month", id: "payMonth", "aria-label": "Month", class: "input-control", value: t.today.slice(0, 7), onchange: paint }), out = h("div", {}), status = h("span", {}), whole = h("span", {});
  const ymOf = () => mon.value || t.today.slice(0, 7);
  const ask = (ym, ref, about, label, canAsk) => payQuestionButton({ db: t.db, teacherId: t.tid, list: t.payQuestions, ref, ym, about, label, canAsk, onDone: paint });
  function paint() {
    const ym = ymOf(), p = monthPay(t, ym), locked = p.lines.length > 0 && p.lines.every((l) => l.locked);
    status.replaceChildren(pill(locked ? "Closed by admin" : "Estimate until the admin closes the month", locked ? "emerald" : "amber"));
    whole.replaceChildren(ask(ym, ym, `${ym.slice(5)}/${ym.slice(0, 4)}`, "Ask about this month", !locked) || "");
    const row = (l) => h("tr", { "data-id": l.id, class: l.missing?.length ? "row-warn" : "" },
      h("td", {}, dmy(l.date), l.late ? [" ", pill("Late report", "amber")] : null), h("td", {}, l.time), h("td", {}, l.scs.map(nameOf).join(", ")), h("td", {}, l.minutes),
      h("td", {}, l.missing?.length ? h("button", { type: "button", class: "linkbtn bad", onclick: () => t.openReport(l.id) }, statusText(l)) : statusText(l), l.locked ? [" ", h("span", { class: "tag" }, "Closed")] : null),
      h("td", { class: "right mono" }, l.amount.toLocaleString("en-US")), h("td", {}, ask(ym, l.id, `${dmy(l.date)} ${l.time}, ${l.scs.map(nameOf).join(", ")}`, "Ask", !l.locked && l.date <= t.today)));
    out.replaceChildren(
      h("div", { class: "kpi-strip", id: "payStats" }, kpi("Total so far", vnd(p.sum), p.bonus ? `Includes bonus ${vnd(p.bonus)}` : "Before tax"),
        kpi("Paid classes", p.present + p.absent - p.incomplete, `${p.present} present, ${p.absent} absent${p.demo ? `, ${p.demo} trial` : ""}`),
        kpi("Waiting for a report", p.incomplete, p.incomplete ? "Finish these reports to get paid" : "Nothing waiting", { tone: p.incomplete ? "warn" : "", onclick: p.incomplete ? () => t.openReport(p.lines.find((l) => l.missing?.length).id) : null }),
        kpi("Rate per class", `${rates.r25} / ${rates.r50} / ${rates.r100}`, `25 / 50 / 100 min (absent ${rates.a25} / ${rates.a50} / ${rates.a100})`)),
      h("div", { class: "card" }, h("div", { class: "card-header" }, h("div", {}, h("h2", { class: "card-title" }, `${plural(p.lines.length, "class", "classes")} in ${ym.slice(5)}/${ym.slice(0, 4)}`), h("p", { class: "card-subtitle", id: "payHint" }, "Pay period: day 1 to the last day of the month. A late report finished after payroll closes is paid next month."))),
        p.lines.length ? h("div", { class: "table-wrap" }, h("table", { class: "data-table" }, h("thead", {}, h("tr", {}, ["Date", "Time", "Student", "Min", "Status", "Pay", "Question"].map((x, i) => h("th", { class: i === 5 ? "right" : "" }, x)))),
          h("tbody", {}, p.lines.map(row)),
          h("tfoot", {}, p.bonus ? h("tr", {}, h("td", { colspan: "5" }, "Bonus"), h("td", { class: "right mono" }, p.bonus.toLocaleString("en-US")), h("td")) : null, h("tr", { class: "strong" }, h("td", { colspan: "5" }, "Total"), h("td", { class: "right mono" }, p.sum.toLocaleString("en-US")), h("td"))))) : h("div", { class: "card-body note" }, "No classes this month.")));
  }
  function csv() {
    const ym = ymOf(), p = monthPay(t, ym);
    const rows = [["Date", "Time", "Student", "Minutes", "Status", "Pay"], ...p.lines.map((l) => [l.date, l.time, l.scs.map(nameOf).join("+"), l.minutes, statusText(l), l.amount]), ["", "", "", "", "Bonus", p.bonus], ["", "", "", "", "Total", p.sum]];
    downloadText(`pay-${ym}.csv`, rows.map((r) => r.map(csvCell).join(",")).join("\n"));
  }
  el.replaceChildren(h("div", { class: "page-toolbar" }, h("div", { class: "filter-group" }, mon, status), whole, h("button", { class: "btn btn-secondary", id: "payCsv", type: "button", onclick: csv }, "Download CSV")), out);
  paint();
}
