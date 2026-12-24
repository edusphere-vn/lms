// "Free times" under the date, time and teacher boxes of a make-up or a moved class: when the chosen teacher is free that day,
// and who else is free at the chosen time (a substitute). One click fills the box.
import { collection, query, where } from "./firebase.js";
import { docs, soft } from "./data.js";
import { freeTimes } from "./free-core.js";
import { holidayOn } from "./holiday-core.js";
import { loadHolidays } from "./holidays.js";
import { splitNames } from "./grid-core.js";
import { vnNow } from "./time-core.js";
import { h, dm, dayName } from "./dom.js";

// date, time, teacher: the inputs of the form. minutes(): the class length now.
export function freeTimesBox({ db, date, time, teacher, minutes, scs, name, exceptId = "" }) {
  const box = h("div", { class: "free-times", id: "freeTimes", role: "status" }), days = new Map();
  let fixed = null, asked = 0;
  const say = (text) => box.replaceChildren(h("p", { class: "note" }, text));
  const chip = (text, on, attrs, pick) => h("button", { type: "button", class: "chip" + (on ? " on" : ""), "aria-pressed": String(on), ...attrs, onclick: () => { pick(); paint(); } }, text);
  async function paint() {
    const my = ++asked, d = date.value;
    if (!d) { say("Choose a date to see free times."); return; }
    try {
      fixed ||= Promise.all([docs(collection(db, "teachers")), docs(collection(db, "schedule")), soft(docs(query(collection(db, "leave_requests"), where("status", "==", "approved"))), []), loadHolidays(db)]);
      if (!days.has(d)) days.set(d, docs(query(collection(db, "sessions"), where("date", "==", d))));
      const [[teachers, grids, leaves, holidays], day] = await Promise.all([fixed, days.get(d)]);
      if (my !== asked) return;
      const off = holidayOn(holidays, d); if (off) { say(`${dayName(d)} ${dm(d)} is a holiday (${off.name}).`); return; }
      const free = freeTimes({ date: d, minutes: minutes(), scs, names: splitNames(name), teachers, schedules: Object.fromEntries(grids.map((g) => [g.id, g.cells || {}])), day, leaves: leaves.filter((l) => l.teacherId), exceptId, now: vnNow() });
      const nameOf = (id) => teachers.find((t) => t.id === id)?.name || id, mine = free[teacher.value] || [], others = time.value ? teachers.filter((t) => free[t.id]?.includes(time.value)) : [];
      const line = (label, chips, none) => h("div", {}, h("p", { class: "note" }, label), chips.length ? h("div", { class: "chips" }, chips) : h("p", { class: "note" }, none));
      box.replaceChildren(line(`${nameOf(teacher.value)} is free on ${dayName(d)} ${dm(d)} at`, mine.map((t) => chip(t, t === time.value, { "data-free-time": t }, () => { time.value = t; })), "No free time on this day."),
        ...(time.value ? [line(`Teachers free at ${time.value}`, others.map((t) => chip(t.name || t.id, t.id === teacher.value, { "data-free-teacher": t.id }, () => { teacher.value = t.id; })), "Nobody is free at this time.")] : []));
    } catch (e) { fixed = null; days.delete(d); if (my === asked) say("Could not load free times: " + (e.code || e.message)); }
  }
  for (const el of [date, time, teacher]) el.addEventListener("change", paint);
  paint();
  return { box, paint };
}
