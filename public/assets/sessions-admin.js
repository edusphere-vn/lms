// Admin "Classes": classes and their reports, with the class photo. Filter by teacher, student, dates, status,
// and quick chips such as "No photo" or "Report missing".
import { normName } from "./grid-core.js";
import { filterSessions, sessionStatus, attendancePill } from "./sessions-filter.js";
import { isTouched } from "./session-gen-core.js";
import { h, dm, dmy, iso, toast, pill, plural, endTime, dayName, todayIso, dateOf, addDays, mondayOf, thisMonday, cycleStrip, dialogEl } from "./dom.js";
import { auth, collection, getDocs, query, where, updateDoc, doc } from "./firebase.js";
import { namesOf, rowsOf, loadConfig } from "./data.js";
import { pendingMakeups } from "./rc-core.js";
import { openMakeup, openMove } from "./rc-admin.js";
import { refreshRc, STATUSES } from "./dossier.js";
import { requestOpen } from "./dossiers-admin.js";
import { rulesFrom, rulesApply, missingParts, MISSING_LABEL, needsPhoto, hasPhoto } from "./report-rules.js";
import { photoThumb, openPhoto, photoField } from "./proof.js";
import { snapshotOnSave } from "./class-materials-core.js";
import { classPanel } from "./class-panel.js";
import { photoWall } from "./photo-wall.js";
import { icon } from "./icons.js";

// Another page asks for a view before it opens this one: { from, to, chip }
let wanted = null;
export const requestClasses = (view) => { wanted = view; };

const weekFrom = (monday) => [monday, addDays(monday, 6)];
const monthOf = (day) => { const d = dateOf(day); return [`${day.slice(0, 7)}-01`, iso(new Date(d.getFullYear(), d.getMonth() + 1, 0))]; };

export async function renderSessions(main, { db, dlg, alive = () => true, go = () => {} }) {
  const view = wanted || {}; wanted = null;
  const [ts, ss, config] = await Promise.all([getDocs(collection(db, "teachers")), getDocs(collection(db, "students")), loadConfig(db)]);
  if (!alive()) return;
  const studentDocs = Object.fromEntries(ss.docs.map((d) => [d.id, d.data()]));
  const teachers = namesOf(ts), names = Object.fromEntries(ss.docs.map((d) => [d.id, d.data().fullName || d.id])), from0Rules = rulesFrom(config);
  const today = todayIso(), [from0, to0] = view.from ? [view.from, view.to] : weekFrom(iso(thisMonday()));
  const inp = (id, type, v, extra = {}) => h("input", { id, type, value: v, class: "input-control", ...extra });
  const from = inp("seFrom", "date", from0, { title: "From", "aria-label": "From date" }), to = inp("seTo", "date", to0, { title: "To", "aria-label": "To date" }), stu = inp("seStudent", "search", "", { placeholder: "Student name or code" });
  const tsel = h("select", { id: "seTeacher", "aria-label": "Teacher", class: "input-control" }, h("option", { value: "" }, "All teachers"), teachers.map((t) => h("option", { value: t.id }, t.name)));
  const ssel = h("select", { id: "seStatus", "aria-label": "Attendance", class: "input-control" }, [["", "Any attendance"], ["none", "Not marked"], ["Present", "Present"], ["Absent", "Absent"], ["Cancelled", "Cancelled"]].map(([v, l]) => h("option", { value: v }, l)));
  const msg = h("div", { class: "msg", role: "status" }), load = h("button", { class: "btn btn-secondary", id: "seLoad", type: "button" }, "Reload");
  const chips = h("div", { class: "chips", id: "seChips" }), count = h("span", { class: "note" }), tbody = h("tbody", {});
  let wall = false, chip = view.chip || "", data = [], loads = 0, noMakeup = new Map();   // noMakeup: class id -> the cancelled seats that still need a make-up
  // quick ranges: one week back or forward, today, this week, this month
  const ranges = { today: () => [today, today], week: () => weekFrom(iso(thisMonday())), month: () => monthOf(today) };
  const setRange = ([a, b]) => { from.value = a; to.value = b; load.click(); };
  const step = (days) => setRange(weekFrom(addDays(iso(mondayOf(dateOf(from.value || today))), days)));
  const rangeBtn = (key, label) => h("button", { type: "button", class: "seg-btn", "data-range": key, onclick: () => setRange(ranges[key]()) }, label);
  const seg = h("div", { class: "seg", role: "group", "aria-label": "Dates" }, h("button", { type: "button", class: "seg-btn", id: "sePrev", "aria-label": "Previous week", title: "Previous week", onclick: () => step(-7) }, icon("left")), rangeBtn("today", "Today"), rangeBtn("week", "This week"), rangeBtn("month", "This month"), h("button", { type: "button", class: "seg-btn", id: "seNext", "aria-label": "Next week", title: "Next week", onclick: () => step(7) }, icon("right")));
  // the same classes as a list or as a wall of photos
  const viewBtn = (on, label) => h("button", { type: "button", class: "seg-btn", "data-view": on ? "photos" : "list", onclick: () => { wall = on; paint(); } }, label);
  const views = h("div", { class: "seg", role: "group", "aria-label": "View" }, viewBtn(false, "List"), viewBtn(true, "Photos")), wallBox = h("div", { id: "photoWall", hidden: true });
  main.append(h("div", { class: "page-toolbar" }, h("div", { class: "filter-group" }, seg, from, h("span", { class: "note range-to" }, "to"), to, tsel, stu, ssel), h("div", { class: "actions" }, views, load)), h("div", { class: "toolbar-row" }, chips, count), msg, wallBox,
    h("div", { class: "card", id: "classList" }, h("div", { class: "table-wrap" }, h("table", { class: "data-table compact" }, h("thead", {}, h("tr", {}, ["Date", "Student", "Teacher", "Type", "Attendance", "Cycle", "Photo", "Report"].map((t, i) => h("th", { class: i === 7 ? "right" : "" }, t)))), tbody))),
    h("p", { class: "note" }, `From ${dmy(from0Rules)} a class needs a photo (Present or Absent) and a complete report before it is paid. Present and Absent count toward the 10-class cycle; Cancelled and make-up classes do not.`));
  let listed = [];   // the classes on screen, in order
  const teacherOf = (s) => teachers.find((t) => t.id === s.teacherId)?.name || s.teacherId || "", openStudent = (sc) => { requestOpen(sc); go("dossiers"); };
  const panel = classPanel(main, { user: auth.currentUser, rows: () => listed, nameOf: (sc) => names[sc] || sc, teacherOf, from: from0Rules, onStudent: openStudent, onPhoto: (s) => showPhoto(s) });
  const kinds = (s) => { const r = rulesApply(s, from0Rules), miss = missingParts(s); return { none: !s.locked && !sessionStatus(s), photo: r && needsPhoto(s) && !hasPhoto(s), report: r && !s.locked && miss.length > 0 && !miss.includes("attendance"), makeup: noMakeup.has(s.id) }; };
  // quick attendance on the row (one-student classes, payroll not closed); then the Worker renumbers the cycle
  const statusCell = (s) => {
    if ((s.scs || []).length !== 1 || s.locked) return pill(...attendancePill(sessionStatus(s)));
    const sc = s.scs[0], sel = h("select", { class: "att-select", "data-att": s.id, "aria-label": `Attendance for ${names[sc] || sc}, ${dmy(s.date)}` }, STATUSES.map(([v, l]) => h("option", { value: v, selected: v === (s.attendance?.[sc] || "") }, l.replace(/ \(.*\)$/, ""))));
    const put = async (data) => { await updateDoc(doc(db, "sessions", s.id), data); Object.assign(s, data); };
    const undo = async (before) => { try { await put(before); toast("Attendance is back to what it was"); if (alive()) paint(); if (await refreshRc(auth.currentUser, s) && alive()) paint(); } catch (e) { toast("Not saved: " + (e.code || e.message)); } };
    sel.onchange = async () => {
      sel.disabled = true;
      const before = { attendance: s.attendance || {}, reportedAt: s.reportedAt ?? null, materials: s.materials ?? null };
      try { await put({ attendance: { ...before.attendance, [sc]: sel.value }, reportedAt: Date.now(), materials: snapshotOnSave(s, studentDocs) }); toast("Attendance saved", { undo: () => undo(before) }); if (await refreshRc(auth.currentUser, s) && alive()) paint(); }
      catch (e) { toast("Not saved: " + (e.code || e.message)); sel.value = s.attendance?.[sc] || ""; }
      sel.disabled = false;
    };
    return sel;
  };
  const setInvalid = async (s, invalid) => {
    try { const proof = { ...s.proof, invalid }; await updateDoc(doc(db, "sessions", s.id), { proof }); s.proof = proof; if (alive()) paint(); toast(invalid ? "Marked as not valid. The teacher must add a new photo." : "The photo counts again", { undo: invalid ? () => setInvalid(s, false) : null }); }
    catch (e) { toast("Not saved: " + (e.code || e.message)); }
  };
  const showPhoto = (s) => {
    const invalid = h("button", { type: "button", class: "btn btn-danger-soft btn-xs", "data-invalid": s.id, onclick: async () => { await setInvalid(s, true); dlg.close(); } }, "Photo not valid");
    const dlg = openPhoto(auth.currentUser, s, { names, extra: [invalid] });
  };
  const addPhoto = (s) => {
    const dlg = dialogEl("proofAddDialog", "proof-dialog");
    dlg.replaceChildren(h("div", { class: "proof-dialog-head" }, h("strong", {}, `Add the photo for ${namesOfClass(s)}, ${dmy(s.date)} ${s.time || ""}`), h("button", { type: "button", class: "btn btn-secondary btn-xs", onclick: () => dlg.close() }, "Close")),
      photoField({ user: auth.currentUser, session: s, onSaved: () => { toast("Photo saved"); dlg.close(); paint(); } }));
    dlg.showModal();
  };
  const photoCell = (s) => {
    if (hasPhoto(s)) return photoThumb(auth.currentUser, s, { onClick: () => showPhoto(s) });
    if (!needsPhoto(s)) return h("span", { class: "note" }, "—");
    return h("button", { type: "button", class: "pill pill-rose pill-btn", "data-nophoto": s.id, title: "Add the photo yourself", onclick: () => addPhoto(s) }, s.proof?.invalid ? "Not valid" : rulesApply(s, from0Rules) ? "No photo" : "No photo (old)");
  };
  const makeupBtn = (s) => (noMakeup.get(s.id) || []).map((p) => h("button", { type: "button", class: "btn btn-secondary btn-xs", "data-book-makeup": s.id, onclick: () => openMakeup({ db, dlg, pending: p, name: names[p.sc] || p.sc, teachers, onDone: () => load.click() }) }, (s.scs || []).length > 1 ? `Book make-up: ${names[p.sc] || p.sc}` : "Book make-up"));
  const namesOfClass = (s) => (s.scs || []).map((sc) => names[sc] || sc).join(", ");
  // a class nobody has marked yet can go to another day, time or teacher; trial classes are moved from the Students page
  const moveBtn = (s) => (s.locked || isTouched(s) || s.kind === "demo" ? null : h("button", { type: "button", class: "btn btn-secondary btn-xs", "data-move": s.id, title: "Other day, time or teacher", onclick: () => openMove({ db, dlg, session: s, name: namesOfClass(s), teachers, onDone: () => load.click() }) }, "Move"));
  const movedNote = (s) => (s.movedFrom ? h("div", { class: "cell-sub" }, `Moved from ${dayName(s.movedFrom.date)} ${dm(s.movedFrom.date)} ${s.movedFrom.time}${s.movedFrom.teacherId !== s.teacherId ? `, ${teachers.find((t) => t.id === s.movedFrom.teacherId)?.name || s.movedFrom.teacherId}` : ""}`) : null);
  const paint = () => {
    for (const b of seg.querySelectorAll("[data-range]")) { const [a, z] = ranges[b.dataset.range](); b.classList.toggle("on", from.value === a && to.value === z); }
    let rows = filterSessions(data, { teacherId: tsel.value, student: stu.value, status: ssel.value }, { names, normName });
    const n = (k) => rows.filter((s) => kinds(s)[k]).length;
    chips.replaceChildren(...[["", "All", rows.length], ["none", "Not marked", n("none")], ["photo", "No photo", n("photo")], ["report", "Not complete", n("report")], ["makeup", "No make-up yet", n("makeup")]].map(([k, l, c]) => h("button", { type: "button", class: "chip" + (chip === k ? " on" : "") + ((k === "photo" || k === "makeup") && c ? " warn" : ""), "data-chip": k, onclick: () => { chip = k; paint(); } }, l, " ", h("span", { class: "count" }, String(c)))));
    if (chip) rows = rows.filter((s) => kinds(s)[chip]);
    count.textContent = plural(rows.length, "class", "classes") + (rows.length > 400 ? " (showing 400)" : "");
    listed = rows;
    for (const b of views.children) { const on = (b.dataset.view === "photos") === wall; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); }
    wallBox.hidden = !wall; main.querySelector("#classList").hidden = wall;
    if (wall) { wallBox.replaceChildren(photoWall(auth.currentUser, rows, { studentsOf: namesOfClass, teacherOf, onOpen: showPhoto, onInvalid: (s) => setInvalid(s, true) })); panel.refresh(); return; }
    tbody.replaceChildren(...(rows.length ? rows.slice(0, 400).map((s) => { const miss = rulesApply(s, from0Rules) ? missingParts(s).filter((m) => m !== "attendance" && m !== "photo") : [];
      return h("tr", { "data-session": s.id },
      h("td", {}, h("div", { class: "cell-main" }, `${dayName(s.date)} ${dmy(s.date)}`), h("div", { class: "cell-sub mono" }, s.time ? `${s.time}–${endTime(s.time, s.minutes || 25)}` : "No time")),
      h("td", {}, (s.scs || []).map((sc, i) => [i ? ", " : "", h("button", { type: "button", class: "name-link", onclick: () => openStudent(sc) }, names[sc] || sc)]), h("div", { class: "cell-sub" }, `${s.minutes || 25} min` + ((s.scs || []).length > 1 ? " · group" : ""))),
      h("td", {}, teacherOf(s)),
      h("td", {}, s.kind === "demo" ? pill("Trial", "amber") : s.makeupOf ? pill("Make-up", "amber") : pill("Regular", "blue"), movedNote(s)),
      h("td", {}, statusCell(s)),
      h("td", {}, s.rcNo ? [cycleStrip(s.rcSeq, [], { no: s.rcNo }), h("div", { class: "cell-sub" }, `RC${s.rcNo}, class ${s.rcSeq}/10`)] : h("span", { class: "note" }, "—")),
      h("td", {}, photoCell(s)),
      h("td", { class: "actions-cell" }, makeupBtn(s), moveBtn(s), miss.length ? h("span", { class: "note bad", title: miss.map((m) => MISSING_LABEL[m]).join(", ") }, `${miss.length} of 3 boxes empty`) : null, h("button", { class: "btn btn-secondary btn-xs", type: "button", title: s.topic || "", "data-open-class": s.id, onclick: () => panel.open(s) }, "Open report"),
        s.rcSeq >= 10 && (s.scs || []).length === 1 ? h("button", { class: "btn btn-xs btn-success", type: "button", onclick: () => openStudent(s.scs[0]) }, `Test RC${s.rcNo}`) : null)); })
      : [h("tr", {}, h("td", { colspan: 8, class: "table-empty" }, data.length ? "No class matches these filters." : "No classes in these dates."))]));
    panel.refresh();
  };
  load.onclick = async () => {
    if (!from.value || !to.value || from.value > to.value) { msg.className = "msg err"; msg.textContent = "Check the dates."; return; }
    msg.className = "msg"; msg.textContent = "Loading..."; const my = ++loads;   // only the newest request may paint
    try { const snap = await getDocs(query(collection(db, "sessions"), where("date", ">=", from.value), where("date", "<=", to.value))); if (!alive() || my !== loads) return; data = rowsOf(snap); noMakeup = new Map(); for (const p of pendingMakeups(data)) noMakeup.set(p.id, [...(noMakeup.get(p.id) || []), p]); msg.textContent = ""; paint(); }
    catch (e) { msg.className = "msg err"; msg.textContent = "Could not load: " + (e.code || e.message); }
  };
  for (const el of [tsel, ssel]) el.onchange = paint; stu.oninput = paint; for (const el of [from, to]) el.onchange = () => load.click();
  load.click();
}
