// Teacher "Class reports": one row per class of the week; opening a row shows the editor
// (attendance, class photo, three report boxes, materials, homework).
import { normName } from "./grid-core.js";
import { sessionPay } from "./payroll-core.js";
import { sessionStatus, attendancePill } from "./sessions-filter.js";
import { rcOf, refreshRc } from "./dossier.js";
import { cycleMarks } from "./report-core.js";
import { rulesApply, missingParts, MISSING_LABEL, needsPhoto, hasPhoto } from "./report-rules.js";
import { photoField, photoThumb, openPhoto } from "./proof.js";
import { materialsOfSession, snapshotOnSave, isFinished } from "./class-materials-core.js";
import { materialLinks } from "./class-materials.js";
import { hwLine, openAssign } from "./homework.js";
import { readDraft, keepDraft, dropDraft } from "./local-draft.js";
import { doc, updateDoc } from "./firebase.js";
import { callApi } from "./data.js";
import { h, dm, dmy, iso, mondayOf, dateOf, addDays, thisMonday, weekLabel, endTime, vnd, pill, toast, dayName, byTime, cycleStrip, plural } from "./dom.js";

const TEXT = ["topic", "lesson", "feedback"];

export function reportsPage(t) {
  const { db, user, tid, sessions, students, nameOf, namesOf, from } = t;
  const linkWeek = new URLSearchParams(location.search).get("week"), linked = /^\d{4}-\d{2}-\d{2}$/.test(linkWeek || "");
  let week = iso(linked ? mondayOf(dateOf(linkWeek)) : thisMonday()), openId = null, chip = "all", repaint = () => {};

  const focus = (id) => { const s = sessions.find((x) => x.id === id); if (s) { week = iso(mondayOf(dateOf(s.date))); openId = id; chip = "all"; } };
  const kindOf = (s) => { const lk = t.lockFor(s), miss = t.missOf(s); return { all: true, todo: !lk && miss.length > 0 && !s.locked, photo: needsPhoto(s) && !hasPhoto(s) && rulesApply(s, from), done: !miss.length }; };

  // ---------- one row ----------
  function payOf(s, lk) {
    const p = sessionPay(s, t.rates, from);
    if (p.status === "Cancelled") return ["No pay", "muted"];
    if (lk?.kind === "future") return ["—", "muted"];
    if (p.missing || (!p.status && rulesApply(s, from))) return ["Not paid", "bad"];
    return p.status ? [p.amount.toLocaleString("en-US"), "good"] : ["—", "muted"];
  }
  function photoCell(s, lk) {
    if (lk) return h("span", { class: "note" }, lk.kind === "future" ? "After class" : "Locked");
    if (!needsPhoto(s)) return h("span", { class: "note" }, sessionStatus(s) === "Cancelled" ? "Not needed" : "—");
    if (!hasPhoto(s)) return pill("No photo", "rose");
    return photoThumb(user, s, { onClick: (e) => { e.stopPropagation(); openPhoto(user, s, { names: Object.fromEntries(s.scs.map((x) => [x, nameOf(x)])) }); } });
  }
  function row(s) {
    const sc = s.scs[0], r = rcOf(s, sc), open = openId === s.id, lk = t.lockFor(s), miss = t.missOf(s), [pay, payKind] = payOf(s, lk);
    const about = [s.scs.length > 1 ? `Group (${s.scs.length})` : t.courseOf[sc]?.courseId, `${s.minutes || 25} min`, s.kind === "demo" ? "Trial" : s.makeupOf ? "Make-up" : null].filter(Boolean).join(" · ");
    const head = h("button", { type: "button", class: "rep-head", "aria-expanded": String(open), onclick: () => { openId = open ? null : s.id; repaint(); } },
      h("span", { class: "rep-date" }, h("b", {}, `${dayName(s.date)} ${s.date.slice(8)}`), h("span", { class: "mono note" }, s.time ? `${s.time}–${endTime(s.time, s.minutes || 25)}` : "—")),
      h("span", { class: "rep-who" }, h("b", {}, namesOf(s)), h("span", { class: "note" }, about)),
      h("span", { class: "rep-rc" }, r ? [cycleStrip(r.seq, cycleMarks(sessions, sc, r.no), { no: r.no }), h("span", { class: "note mono" }, `RC${r.no} · ${r.seq}/10`)] : h("span", { class: "note" }, "—")),
      h("span", { class: "rep-att" }, lk ? pill("Locked", "slate") : pill(...attendancePill(sessionStatus(s)))), h("span", { class: "rep-photo" }, photoCell(s, lk)), h("span", { class: "rep-pay pay-" + payKind }, pay), h("span", { class: "chev", "aria-hidden": "true" }, open ? "▴" : "▾"));
    return h("div", { class: "rep-row" + (open ? " open" : "") + (lk ? " locked" : "") + (!miss.length ? " done" : ""), "data-id": s.id, "data-state": lk ? "locked" : miss.length ? "todo" : "done" }, head, open ? (lk ? lockedPanel(s, lk) : editor(s)) : null);
  }
  const lockedPanel = (s, lk) => h("div", { class: "rep-body rep-locked", "data-locked": s.id },
    h("span", {}, lk.kind === "future" ? `This report opens when the class starts (${dmy(s.date)} ${s.time || ""}, Vietnam time).` : `This report opens after you finish ${namesOf(lk.prev)}, ${dayName(lk.prev.date)} ${dm(lk.prev.date)}.`),
    lk.kind === "previous" ? h("button", { type: "button", class: "btn btn-secondary btn-xs", "data-go-prev": lk.prev.id, onclick: () => t.openReport(lk.prev.id) }, "Open that report") : null);

  // ---------- the editor ----------
  function editor(s) {
    const readOnly = !!s.locked, key = `report-${s.id}`, draft = readOnly ? null : readDraft(key), start = { ...s, ...draft }, att = { ...(start.attendance || {}) };
    const msg = h("span", { class: "note", role: "status" }), kept = h("span", { class: "note", "data-kept": s.id }, draft ? "Text you typed earlier is back. Save to send it." : "");
    let aiText = false;   // while an AI draft waits to be read, its reminder stays in place of "Ready to save"
    const edited = () => { check(); if (keepDraft(key, read())) kept.textContent = "Kept on this device until you save."; };
    const segFor = (sc) => h("div", { class: "seg att-seg", role: "group", "aria-label": `Attendance ${nameOf(sc)}`, "data-att-sc": sc }, ["Present", "Absent", "Cancelled"].map((v) =>
      h("button", { type: "button", class: "seg-btn" + (att[sc] === v ? " on" : ""), "data-att": v, disabled: readOnly, onclick: (e) => { att[sc] = v; for (const b of e.currentTarget.parentNode.children) b.classList.toggle("on", b === e.currentTarget); edited(); } }, v)));
    const inp = (key, ph) => h("input", { type: "text", class: "input-control", "data-f": key, value: start[key] || "", placeholder: ph, disabled: readOnly, oninput: edited });
    const box = { topic: inp("topic", "e.g. Oxford Discovery 1"), lesson: inp("lesson", "Lesson, new words, grammar"),
      feedback: h("textarea", { class: "input-control", "data-f": "feedback", rows: "4", placeholder: "What went well, what to practise next", disabled: readOnly, oninput: edited }, start.feedback || "") };
    const read = () => ({ attendance: { ...att }, ...Object.fromEntries(TEXT.map((k) => [k, box[k].value.trim()])) });
    // the book rarely changes between two classes: copy it from the previous class of the same student
    const before = sessions.filter((x) => x.id !== s.id && x.topic && x.scs.includes(s.scs[0]) && x.date + (x.time || "") < s.date + (s.time || "")).sort(byTime).pop();
    const same = before && !readOnly ? h("button", { type: "button", class: "linkbtn", "data-same": s.id, title: before.topic, onclick: () => { box.topic.value = before.topic; edited(); } }, "Same as last class") : null;
    const ai = s.scs.length === 1 && !readOnly ? h("button", { type: "button", class: "linkbtn", "data-ai-draft": s.id, onclick: async (e) => {
      const b = e.currentTarget; b.disabled = true; msg.className = "note"; msg.textContent = "Writing a draft...";
      try { box.feedback.value = (await callApi(user, "/api/reports/draft-comment", { sessionId: s.id })).draft; aiText = true; edited(); msg.className = "note"; msg.textContent = "This is a draft. Read it, change it, then save."; }
      catch (err) { msg.className = "msg err"; msg.textContent = "No draft: " + err.message; }
      b.disabled = false; } }, "Write a draft for me") : null;

    const rule = h("span", { class: "note" }), photo = photoField({ user, session: s, disabled: readOnly, onSaved: () => { check(); t.refreshBadges(); } });
    // after a change only these two boxes are redrawn, so typed text stays
    const matBox = h("div", { "data-class-mats": s.id }), paintMats = () => matBox.replaceChildren(materialLinks(materialsOfSession(s, students), { empty: "No materials yet." }) || "");
    const hwBox = h("div", {}), paintHw = () => hwBox.replaceChildren(hwLine(s, { onAssign: readOnly ? null : () => openAssign({ db, session: s, sets: t.hwSets, teacherId: tid, courses: t.courses, names: namesOf(s), onSaved: (hw) => { s.hw = hw; paintHw(); } }) }));
    paintMats(); paintHw();
    const save = h("button", { type: "button", class: "btn btn-primary", "data-save": s.id, disabled: readOnly, onclick: () => send() }, "Save & next class");

    function check() {
      const probe = { ...s, ...read() }, ruled = rulesApply(s, from), miss = ruled ? missingParts(probe) : s.scs.some((sc) => !att[sc]) ? ["attendance"] : [];
      rule.textContent = needsPhoto(probe) ? (ruled ? "(required)" : "(recommended)") : s.scs.every((sc) => att[sc] === "Cancelled") ? "(not needed)" : "(required for Present or Absent)";
      if (readOnly) { msg.textContent = "Payroll for this class is closed."; return miss; }
      save.disabled = miss.length > 0;
      if (miss.length || !aiText) { msg.className = miss.length ? "note warn" : "note good"; msg.textContent = miss.length ? `Still needed: ${miss.map((m) => MISSING_LABEL[m]).join(", ")}.` : "Ready to save."; }
      return miss;
    }
    async function send() {
      if (check().length) return;
      save.disabled = true; msg.className = "note"; msg.textContent = "Saving...";
      const data = { ...read(), reportedAt: Date.now(), materials: snapshotOnSave(s, students) };
      try { await updateDoc(doc(db, "sessions", s.id), data); }
      catch (err) { msg.className = "msg err"; msg.textContent = "Not saved: " + (err.code || err.message); save.disabled = false; return; }
      Object.assign(s, data); dropDraft(key); toast(`Saved: ${namesOf(s)}, ${dm(s.date)}`);
      refreshRc(user, s).then(() => t.refreshBadges());
      // open the next report that can be written: later classes first, then any older one still waiting
      const open = t.waiting().filter((x) => x.id !== s.id && !t.lockFor(x)), next = open.find((x) => byTime(x, s) > 0) || open[0];
      openId = null; if (next) focus(next.id);
      t.refreshBadges(); repaint();
    }
    queueMicrotask(check);
    const label = (text, extra) => h("span", { class: "spread" }, h("span", {}, text), extra);
    return h("div", { class: "rep-body" },
      h("div", { class: "rep-left" }, h("div", { class: "fld-label" }, "Attendance"), s.scs.map((sc) => (s.scs.length > 1 ? h("div", { class: "att-line" }, h("span", { class: "note" }, nameOf(sc)), segFor(sc)) : segFor(sc))),
        h("div", { class: "fld-label" }, "Class photo ", rule), photo),
      h("div", { class: "rep-right" }, h("div", { class: "fld-row" }, h("label", { class: "fld" }, label("Progress (book / topic)", same), box.topic), h("label", { class: "fld" }, label("What we studied"), box.lesson)),
        h("label", { class: "fld" }, label("How the student did", ai), box.feedback),
        h("div", { class: "rep-extra" },
          h("div", {}, h("div", { class: "fld-label" }, "Class materials"), matBox, s.scs.map((sc) => h("button", { type: "button", class: "linkbtn", "data-edit-mats": sc, onclick: () => t.editMaterials(sc, paintMats) }, `${isFinished(s) ? "Change for next classes" : "Change materials"}${s.scs.length > 1 ? ` (${nameOf(sc)})` : ""}`))),
          h("div", {}, h("div", { class: "fld-label" }, "Homework"), hwBox)),
        h("div", { class: "rep-actions" }, h("div", { class: "rep-msg" }, msg, kept), h("button", { type: "button", class: "btn btn-secondary", onclick: () => t.openProfile(s.scs, s.id) }, "Open student report"), save)));
  }

  // ---------- the page ----------
  function render(el) {
    const box = h("div", { class: "rep-list", id: "weeklyReports" }), search = h("input", { type: "search", id: "tSearch", class: "input-control", placeholder: "Search students", oninput: () => paint() });
    const label = h("strong", { id: "weekLabel" }), chips = h("div", { class: "chips", id: "repChips" }), summary = h("span", { class: "note", id: "paySummary" }), older = h("div", { id: "olderReports" });
    const go = (w) => { week = w; openId = null; paint(); };
    const nowBtn = h("button", { class: "btn btn-secondary btn-xs", type: "button", onclick: () => go(iso(thisMonday())) }, "This week");
    function paint() {
      const end = addDays(week, 6), q = normName(search.value), inWeek = sessions.filter((s) => s.date >= week && s.date <= end).sort(byTime), kinds = new Map(inWeek.map((s) => [s, kindOf(s)]));
      label.textContent = weekLabel(dateOf(week)); nowBtn.disabled = week === iso(thisMonday());
      chips.replaceChildren(...[["all", "All"], ["todo", "To do"], ["photo", "No photo"], ["done", "Done"]].map(([k, l]) => h("button", { type: "button", class: "chip" + (chip === k ? " on" : ""), "aria-pressed": String(chip === k), "data-chip": k, onclick: () => { chip = k; paint(); } }, l, " ", h("span", { class: "count" }, String(inWeek.filter((s) => kinds.get(s)[k]).length)))));
      const pays = inWeek.map((s) => sessionPay(s, t.rates, from)), wait = pays.filter((p) => p.missing).length;
      summary.replaceChildren("Paid this week: ", h("b", {}, vnd(pays.reduce((a, p) => a + p.amount, 0))), wait ? h("span", { class: "bad" }, `, ${plural(wait, "class waits", "classes wait")} for a report`) : "");
      const past = t.waiting().filter((s) => s.date < week);
      older.replaceChildren(...(past.length ? [h("div", { class: "strip-note" }, h("span", {}, `${plural(past.length, "report")} from earlier weeks still to write.`), h("button", { type: "button", class: "btn btn-secondary btn-xs", id: "olderOpen", onclick: () => t.openReport(past[0].id) }, `Open the oldest (${dm(past[0].date)})`))] : []));
      const shown = inWeek.filter((s) => kinds.get(s)[chip] && (!q || normName(`${namesOf(s)} ${s.scs.join(" ")}`).includes(q)));
      box.replaceChildren(...(shown.length ? [h("div", { class: "rep-cols", "aria-hidden": "true" }, ["Date", "Student", "Cycle", "Attendance", "Photo", "Pay", ""].map((x) => h("span", {}, x))), ...shown.map(row)]
        : [h("p", { class: "note table-empty" }, inWeek.length ? "No classes match this filter." : "No classes this week.")]));
      if (openId) box.querySelector(`[data-id="${CSS.escape(openId)}"]`)?.scrollIntoView({ block: "nearest" });
    }
    repaint = paint;
    el.replaceChildren(h("div", { class: "page-toolbar" }, h("div", { class: "filter-group" }, h("div", { class: "week-nav" }, h("button", { id: "prevWeek", type: "button", "aria-label": "Previous week", onclick: () => go(addDays(week, -7)) }, "‹"), label,
        h("button", { id: "nextWeek", type: "button", "aria-label": "Next week", onclick: () => go(addDays(week, 7)) }, "›")), nowBtn, search)),
      h("div", { class: "toolbar-row" }, chips, summary), older, box,
      h("p", { class: "note" }, `A class is paid only when its report is complete: attendance, a class photo (Present or Absent) and the three report boxes. Each student's next report opens after the previous one is done. Rules apply to classes from ${dmy(from)}.`));
    paint();
  }
  return { render, focus, linked };
}
