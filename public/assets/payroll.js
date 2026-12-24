// Admin "Payroll": choose a month, see each teacher's pay (with the bonus the admin enters), download CSV, close payroll.
// Pay period: day 1 to the last day of the month. Present pays the full rate, an absent student pays the absent rate,
// Cancelled pays 0. Group classes are paid per class. From the report rules start date, a class is paid only when
// its report is complete; a report finished late (after its month was closed) is paid in a later month.
import { collection, getDocs, doc, setDoc, query, where } from "./firebase.js";
import { docs, rowsOf, soft, writeInBatches } from "./data.js";
import { computePayroll, monthRange, payrollCsv } from "./payroll-core.js";
import { rulesFrom, rulesApply, isComplete, MISSING_LABEL } from "./report-rules.js";
import { loadPayQuestions, payQuestionsCard, lineLabel } from "./pay-questions.js";
import { h, pill, toast, downloadText, plural, todayIso } from "./dom.js";

const money = (n) => Math.round(n || 0).toLocaleString("en-US");
const back = (ym, months) => { const [y, m] = ym.split("-").map(Number), d = new Date(y, m - 1 - months, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`; };

export async function renderPayroll(main, { db, dlg, setBadge = () => {}, alive = () => true }) {
  const today = todayIso(), start = Number(today.slice(8)) >= 25 ? today : back(today.slice(0, 7), 1);   // late in the month: this month; early: last month (the one to close)
  const ym = h("input", { type: "month", id: "payMonth", "aria-label": "Month", class: "input-control", value: start.slice(0, 7) });
  const go = h("button", { class: "btn btn-secondary", id: "payGo", type: "button" }, "Recalculate"), msg = h("div", { class: "msg", role: "status" }), out = h("div", {}), lockBadge = h("span", {}), acts = h("div", { class: "actions" }, go);
  main.replaceChildren(h("div", { class: "page-toolbar" }, h("div", { class: "filter-group" }, ym, lockBadge), acts), msg, out);
  const say = (t, cls = "") => { msg.className = "msg " + cls; msg.textContent = t; };
  let students = null;   // names for the class lines, read once
  go.onclick = async () => {
    out.replaceChildren(); acts.replaceChildren(go); if (!ym.value) { say("Choose a month.", "err"); return; }
    say("Calculating..."); const { from, to } = monthRange(ym.value), month = ym.value;
    try {
      // classes of the month, plus classes from the 3 months before (late reports that were not paid yet)
      const [ss, ts, cs, al, stu, questions] = await Promise.all([getDocs(query(collection(db, "sessions"), where("date", ">=", back(month, 3)), where("date", "<=", to))), getDocs(collection(db, "teachers")), getDocs(collection(db, "config")),
        getDocs(query(collection(db, "allowances"), where("ym", "==", month))).catch(() => ({ docs: [] })), students || soft(docs(collection(db, "students")), []), loadPayQuestions(db, { ym: month })]);
      if (!alive()) return;
      students = stu; const nameOf = (sc) => students.find((x) => x.id === sc)?.fullName || sc;
      const config = Object.fromEntries(cs.docs.map((d) => [d.id, d.data()])), rf = rulesFrom(config);
      const sessions = rowsOf(ss).filter((s) => s.date >= from || (!s.locked && rulesApply(s, rf) && isComplete(s)));
      const teachers = ts.docs.map((d) => ({ id: d.id, name: d.data().name || d.id, ...d.data() }));
      const allowances = Object.fromEntries(al.docs.map((d) => [d.data().teacherId, d.data()]));
      const compute = () => computePayroll({ sessions, teachers, config, allowances, rulesFrom: rf, monthFrom: from });
      let rows = compute();
      const closable = (l) => !l.locked && !(l.missing?.length) && !(rulesApply(l, rf) && !l.status);
      const open = () => rows.reduce((a, r) => a + r.lines.filter(closable).length, 0), waiting = () => rows.reduce((a, r) => a + r.incomplete, 0);
      lockBadge.replaceChildren(pill(sessions.length && !open() ? "Payroll closed" : "Not closed", sessions.length && !open() ? "emerald" : "amber"));
      const grand = h("div", { class: "tabular strong", id: "payTotal" }), tbody = h("tbody", {});
      const lineText = (l) => (l.missing?.length ? `Report missing: ${l.missing.map((m) => MISSING_LABEL[m]).join(", ")}` : (l.demo ? "Trial · " : "") + (l.status || "Not marked")) + (l.late ? " · late report" : "");
      const paint = () => {
        const sum = rows.reduce((a, r) => a + r.grand, 0), unrep = rows.reduce((a, r) => a + r.unreported, 0);
        grand.textContent = `Total: ${money(sum)} ₫ (bonus ${money(rows.reduce((a, r) => a + r.allowance, 0))} ₫)`;
        if (!rows.length) { tbody.replaceChildren(h("tr", {}, h("td", { colspan: 9, class: "table-empty" }, "No classes this month."))); note.textContent = ""; return; }
        tbody.replaceChildren(...rows.map((r) => h("tr", { "data-teacher": r.teacherId },
          h("td", {}, h("details", {}, h("summary", { class: "cell-main" }, r.name), h("table", { class: "mini" }, h("tbody", {}, r.lines.map((l) => h("tr", { class: l.missing?.length ? "row-warn" : "" }, h("td", {}, l.date), h("td", {}, l.time), h("td", {}, `${l.minutes}m`), h("td", {}, l.scs.map(nameOf).join(", ")), h("td", {}, lineText(l)), h("td", {}, money(l.amount), l.locked ? " (closed)" : "")))))), h("div", { class: "cell-sub" }, r.teacherId)),
          h("td", {}, `${r.present}`), h("td", {}, `${r.absent}`), h("td", {}, `${r.cancelled}`), h("td", {}, r.incomplete ? pill(`${r.incomplete}`, "rose") : r.unreported ? pill(`${r.unreported} not marked`, "amber") : "0"), h("td", { class: "mono" }, money(r.total)),
          h("td", {}, h("input", { type: "number", min: "0", step: "any", "data-allow": r.teacherId, "aria-label": `Bonus for ${r.name}`, value: r.allowance || "", placeholder: "0", class: "input-control w-120", onchange: async (e) => {
            const amount = Math.max(0, Number(e.target.value) || 0);
            try { await setDoc(doc(db, "allowances", `${r.teacherId}_${month}`), { teacherId: r.teacherId, ym: month, amount, updatedAt: Date.now() }); allowances[r.teacherId] = { ...(allowances[r.teacherId] || {}), teacherId: r.teacherId, amount }; rows = compute(); paint(); toast("Bonus saved"); }
            catch (err) { toast("Bonus not saved: " + (err.code || err.message)); } } })),
          h("td", { class: "right mono strong" }, money(r.grand)))));
        note.textContent = [waiting() ? `${waiting()} classes wait for a complete report (paid 0 for now; if finished later they are paid in a later month).` : "", unrep ? `${unrep} classes are not marked.` : ""].filter(Boolean).join(" ");
      };
      const note = h("p", { class: "note pad" });
      const csv = h("button", { class: "btn btn-secondary", id: "payCsv", type: "button", onclick: () => downloadText(`payroll-${month}.csv`, payrollCsv(rows, month)) }, "Download CSV");
      let armed = false, asking = 0;
      const asked = payQuestionsCard({ db, dlg, list: questions, teacherName: (id) => teachers.find((t) => t.id === id)?.name || id, lineText: (ref) => lineLabel(rows.flatMap((r) => r.lines).find((l) => l.id === ref), nameOf),
        onCount: (n) => { asking = n; loadPayQuestions(db, { status: "open" }).then((x) => setBadge("payroll", x.length)); } });
      const lock = h("button", { class: "btn btn-primary", id: "payLock", type: "button", disabled: !open() }, open() ? "Close payroll" : "Payroll closed");
      lock.onclick = async () => {
        if (!armed) { armed = true; lock.textContent = `Click again to close ${open()} classes${asking ? ` (${plural(asking, "question")} not answered)` : ""}`; setTimeout(() => { if (armed) { armed = false; lock.textContent = "Close payroll"; } }, 5000); return; }
        armed = false; lock.disabled = true; say("Closing...");
        try {
          // classes still waiting for a report stay open, so the teacher can finish them and be paid later
          const ids = rows.flatMap((r) => r.lines.filter(closable).map((l) => l.id));
          await writeInBatches(db, ids, (b, id) => b.update(doc(db, "sessions", id), { locked: true }));
          say(`Closed ${ids.length} classes. Teachers can no longer change them.`, "ok"); go.click();
        } catch (e) { say("Could not close: " + (e.code || e.message), "err"); lock.disabled = false; }
      };
      acts.replaceChildren(go, csv, lock);
      out.replaceChildren(asked || "",
        h("div", { class: "card" }, h("div", { class: "card-header" }, h("div", { class: "card-text" }, h("h2", { class: "card-title" }, "Teacher pay"), h("div", { class: "card-desc" }, `${plural(rows.length, "teacher")}, ${plural(sessions.length, "class", "classes")}. Click a teacher to see each class.`)), grand),
          h("div", { class: "table-wrap" }, h("table", { class: "data-table" }, h("thead", {}, h("tr", {}, ["Teacher", "Present", "Absent (paid)", "Cancelled", "Waiting for report", "Class pay", "Bonus", "Total"].map((t, i) => h("th", { class: i === 7 ? "right" : "" }, t)))), tbody)), note));
      paint(); say("");
    } catch (e) { say("Could not calculate: " + (e.code || e.message), "err"); }
  };
  ym.onchange = () => go.click(); go.click();
}
