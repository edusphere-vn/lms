// Holidays: the admin's card on Settings (add, remove, tell everyone) and the strip teachers and students see.
import { collection, doc, getDoc, getDocs, query, where, writeBatch, arrayUnion, arrayRemove } from "./firebase.js";
import { rowsOf, soft } from "./data.js";
import { holidaysOf, nextHoliday, validateHoliday } from "./holiday-core.js";
import { planSync, applySync, syncWindow } from "./session-sync.js";
import { sessionStatus } from "./sessions-filter.js";
import { h, dmy, addDays, plural, todayIso } from "./dom.js";

const span = (x) => (x.from === x.to ? dmy(x.from) : `${dmy(x.from)} to ${dmy(x.to)}`);
export const loadHolidays = async (db) => holidaysOf({ holidays: (await soft(getDoc(doc(db, "config", "holidays")), null))?.data() });

// "Tet holiday: 04/02/2027 to 12/02/2027. No classes." from 30 days before until it ends
export function holidayStrip(list, today = todayIso()) {
  const x = nextHoliday(list, today, addDays(today, 30));
  return x ? h("div", { class: "strip-note", "data-holiday": x.from }, h("span", {}, h("b", {}, x.name), `: ${span(x)}. No classes on these days.`)) : null;
}

// The grid's classes on the days from..to, made or removed to match the holidays (never past days)
async function syncDays(db, from, to) {
  const today = todayIso(), start = from > today ? from : today;
  if (start > to) return null;
  const plan = await planSync(db, { from: start, to, today });
  await applySync(db, plan);
  return plan;
}

export async function holidayCard(sysCard, run, { db }) {
  const ref = doc(db, "config", "holidays"), listBox = h("div", { class: "action-list", id: "holidayList" });
  let list = await loadHolidays(db);
  const name = h("input", { id: "holName", class: "input-control", placeholder: "E.g. Tet holiday", "aria-label": "Holiday name" });
  const from = h("input", { type: "date", id: "holFrom", class: "input-control", "aria-label": "First day" }), to = h("input", { type: "date", id: "holTo", class: "input-control", "aria-label": "Last day" });
  const tell = h("input", { type: "checkbox", id: "holTell", checked: true });
  from.onchange = () => { if (!to.value || to.value < from.value) to.value = from.value; };
  const add = run(async () => {
    const x = { from: from.value, to: to.value, name: name.value.trim() }, bad = validateHoliday(x, list, todayIso()); if (bad) throw new Error(bad);
    const b = writeBatch(db);
    if (tell.checked) {
      const n = doc(collection(db, "notices")); x.noticeId = n.id;
      b.set(n, { title: `${x.name}: no classes ${span(x)}`, content: `The centre is closed for ${x.name} (${span(x)}). There are no classes on these days. Your weekly times start again after the holiday.`, target: "all", active: true, createdAt: Date.now() });
    }
    b.set(ref, { list: arrayUnion(x) }, { merge: true }); await b.commit();
    list = await loadHolidays(db); paint(); name.value = from.value = to.value = "";
    const plan = await syncDays(db, x.from, x.to);
    // booked by hand (make-up, trial, moved): the grid does not own them, so the admin decides
    const left = rowsOf(await getDocs(query(collection(db, "sessions"), where("date", ">=", x.from), where("date", "<=", x.to)))).filter((s) => !sessionStatus(s)).length;
    return `Holiday saved. ${plural(plan?.remove.length || 0, "class", "classes")} removed.` + (left ? ` ${plural(left, "class", "classes")} booked by hand ${left === 1 ? "is" : "are"} still on these days: open Classes to move them.` : "");
  });
  const remove = (x) => run(async () => {
    const b = writeBatch(db); b.set(ref, { list: arrayRemove(x) }, { merge: true });
    if (x.noticeId) b.delete(doc(db, "notices", x.noticeId));
    await b.commit(); list = await loadHolidays(db); paint();
    const end = syncWindow().to, plan = await syncDays(db, x.from, x.to < end ? x.to : end);   // later days are made by the daily sync
    return `Holiday removed. ${plural(plan?.create.length || 0, "class", "classes")} made again from the grid.`;
  });
  const paint = () => { const shown = list.filter((x) => x.to >= todayIso());
    listBox.replaceChildren(...(shown.length ? shown.map((x) => h("div", { class: "action-item", "data-hol": x.from }, h("div", {}, h("b", {}, x.name), h("div", { class: "note" }, span(x))), h("button", { type: "button", class: "btn btn-secondary btn-xs", onclick: remove(x) }, "Remove"))) : [h("p", { class: "note" }, "No holidays coming up.")])); };
  paint();
  return sysCard("Holidays", "No classes are made on these days, and classes already made from the schedule are removed",
    listBox, h("div", { class: "holiday-form" }, name, h("label", {}, "From ", from), h("label", {}, "to ", to)),
    h("label", { class: "inline" }, tell, " Tell everyone in News"), h("button", { class: "btn btn-primary", id: "holAdd", type: "button", onclick: add }, "Add holiday"));
}
