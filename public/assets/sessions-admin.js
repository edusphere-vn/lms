// Admin "Classes": classes and their reports, with the class photo. Filter by teacher, student, dates, status,
// and quick chips such as "No photo" or "Report missing".
import { normName } from "./grid-core.js";
import { filterSessions, sessionStatus, attendancePill } from "./sessions-filter.js";
import { h, dmy, iso, toast, pill, endTime, dayName } from "./dom.js";
import { auth, collection, getDocs, query, where, updateDoc, doc } from "./firebase.js";
import { namesOf, rowsOf } from "./data.js";
import { refreshRc, STATUSES } from "./dossier.js";
import { requestOpen } from "./dossiers-admin.js";
import { rulesFrom, rulesApply, missingParts, MISSING_LABEL, needsPhoto, hasPhoto } from "./report-rules.js";
import { photoThumb, openPhoto, photoField } from "./proof.js";
import { snapshotOnSave } from "./class-materials-core.js";

export async function renderSessions(main, { db, alive = () => true, go = () => {} }) {
  const [ts, ss, cs] = await Promise.all([getDocs(collection(db, "teachers")), getDocs(collection(db, "students")), getDocs(collection(db, "config")).catch(() => ({ docs: [] }))]);
  if (!alive()) return;
  const studentDocs = Object.fromEntries(ss.docs.map((d) => [d.id, d.data()]));
  const teachers = namesOf(ts), names = Object.fromEntries(ss.docs.map((d) => [d.id, d.data().fullName || d.id])), config = Object.fromEntries(cs.docs.map((d) => [d.id, d.data()])), from0Rules = rulesFrom(config);
  const today = new Date(), from0 = new Date(today); from0.setDate(from0.getDate() - ((today.getDay() + 6) % 7)); const to0 = new Date(from0); to0.setDate(to0.getDate() + 6);
  const inp = (id, type, v, extra = {}) => h("input", { id, type, value: v, class: "input-control", ...extra });
  const from = inp("seFrom", "date", iso(from0), { title: "From" }), to = inp("seTo", "date", iso(to0), { title: "To" }), stu = inp("seStudent", "search", "", { placeholder: "Student name or code" });
  const tsel = h("select", { id: "seTeacher", class: "input-control" }, h("option", { value: "" }, "All teachers"), teachers.map((t) => h("option", { value: t.id }, t.name)));
  const ssel = h("select", { id: "seStatus", class: "input-control" }, [["", "Any attendance"], ["none", "Not marked"], ["Present", "Present"], ["Absent", "Absent"], ["Cancelled", "Cancelled"]].map(([v, l]) => h("option", { value: v }, l)));
  const msg = h("div", { class: "msg", role: "status" }), load = h("button", { class: "btn btn-secondary", id: "seLoad", type: "button" }, "Reload");
  const chips = h("div", { class: "chips", id: "seChips" }), count = h("span", { class: "note" }), tbody = h("tbody", {});
  let chip = "", data = [];
  main.append(h("div", { class: "page-toolbar" }, h("div", { class: "filter-group" }, from, h("span", { class: "note" }, "to"), to, tsel, stu, ssel), h("div", { class: "actions" }, load)), h("div", { class: "toolbar-row" }, chips, count), msg,
    h("div", { class: "card" }, h("div", { class: "table-wrap" }, h("table", { class: "data-table compact" }, h("thead", {}, h("tr", {}, ["Date", "Student", "Teacher", "Type", "Attendance", "Cycle", "Photo", "Report"].map((t, i) => h("th", { class: i === 7 ? "right" : "" }, t)))), tbody))),
    h("p", { class: "note" }, `From ${dmy(from0Rules)} a class needs a photo (Present or Absent) and a complete report before it is paid. Present and Absent count toward the 10-class cycle; Cancelled and make-up classes do not.`));
  const kinds = (s) => { const r = rulesApply(s, from0Rules), miss = missingParts(s); return { none: !sessionStatus(s), photo: r && needsPhoto(s) && !hasPhoto(s), report: r && miss.length > 0 && !miss.includes("attendance") }; };
  // quick attendance on the row (one-student classes, payroll not closed); then the Worker renumbers the cycle
  const statusCell = (s) => {
    if ((s.scs || []).length !== 1 || s.locked) return pill(...attendancePill(sessionStatus(s)));
    const sc = s.scs[0], sel = h("select", { class: "att-select", "data-att": s.id }, STATUSES.map(([v, l]) => h("option", { value: v, selected: v === (s.attendance?.[sc] || "") }, l.replace(/ \(.*\)$/, ""))));
    sel.onchange = async () => {
      sel.disabled = true;
      try { const attendance = { ...(s.attendance || {}), [sc]: sel.value }, materials = snapshotOnSave(s, studentDocs); await updateDoc(doc(db, "sessions", s.id), { attendance, reportedAt: Date.now(), materials }); s.attendance = attendance; s.materials = materials; toast("Attendance saved"); if (await refreshRc(auth.currentUser, s) && alive()) paint(); }
      catch (e) { toast("Not saved: " + (e.code || e.message)); sel.value = s.attendance?.[sc] || ""; }
      sel.disabled = false;
    };
    return sel;
  };
  const showPhoto = (s) => {
    const invalid = h("button", { type: "button", class: "btn btn-danger-soft btn-xs", "data-invalid": s.id, onclick: async () => {
      try { const proof = { ...s.proof, invalid: true }; await updateDoc(doc(db, "sessions", s.id), { proof }); s.proof = proof; toast("Marked as not valid. The teacher must add a new photo."); dlg.close(); paint(); }
      catch (e) { toast("Not saved: " + (e.code || e.message)); } } }, "Photo not valid");
    const dlg = openPhoto(auth.currentUser, s, { names, extra: [invalid] });
  };
  const addPhoto = (s) => {
    let dlg = document.getElementById("proofAddDialog");
    if (!dlg) { dlg = h("dialog", { id: "proofAddDialog", class: "proof-dialog" }); document.body.append(dlg); }
    dlg.replaceChildren(h("div", { class: "proof-dialog-head" }, h("strong", {}, `Add the photo for ${(s.scs || []).map((x) => names[x] || x).join(", ")}, ${dmy(s.date)} ${s.time || ""}`), h("button", { type: "button", class: "btn btn-secondary btn-xs", onclick: () => dlg.close() }, "Close")),
      photoField({ user: auth.currentUser, session: s, onSaved: () => { toast("Photo saved"); dlg.close(); paint(); } }));
    dlg.showModal();
  };
  const photoCell = (s) => {
    if (hasPhoto(s)) return photoThumb(auth.currentUser, s, { onClick: () => showPhoto(s) });
    if (!needsPhoto(s)) return h("span", { class: "note" }, "—");
    return h("button", { type: "button", class: "pill pill-rose pill-btn", "data-nophoto": s.id, title: "Add the photo yourself", onclick: () => addPhoto(s) }, s.proof?.invalid ? "Not valid" : rulesApply(s, from0Rules) ? "No photo" : "No photo (old)");
  };
  const paint = () => {
    let rows = filterSessions(data, { teacherId: tsel.value, student: stu.value, status: ssel.value }, { names, normName });
    const n = (k) => rows.filter((s) => kinds(s)[k]).length;
    chips.replaceChildren(...[["", "All", rows.length], ["none", "Not marked", n("none")], ["photo", "No photo", n("photo")], ["report", "Report missing", n("report")]].map(([k, l, c]) => h("button", { type: "button", class: "chip" + (chip === k ? " on" : "") + (k === "photo" && c ? " warn" : ""), "data-chip": k, onclick: () => { chip = k; paint(); } }, l, " ", h("span", { class: "count" }, String(c)))));
    if (chip) rows = rows.filter((s) => kinds(s)[chip]);
    count.textContent = `${rows.length} classes` + (rows.length > 400 ? " (showing 400)" : "");
    const open = (s) => { requestOpen(s.scs[0]); go("dossiers"); };
    tbody.replaceChildren(...(rows.length ? rows.slice(0, 400).map((s) => { const miss = rulesApply(s, from0Rules) ? missingParts(s).filter((m) => m !== "attendance" && m !== "photo") : [];
      return h("tr", { "data-session": s.id },
      h("td", {}, h("div", { class: "cell-main" }, `${dayName(s.date)} ${dmy(s.date)}`), h("div", { class: "cell-sub mono" }, s.time ? `${s.time}–${endTime(s.time, s.minutes || 25)}` : "No time")),
      h("td", {}, (s.scs || []).map((sc, i) => [i ? ", " : "", h("button", { type: "button", class: "name-link", onclick: () => { requestOpen(sc); go("dossiers"); } }, names[sc] || sc)]), h("div", { class: "cell-sub" }, `${s.minutes || 25} min` + ((s.scs || []).length > 1 ? " · group" : ""))),
      h("td", {}, teachers.find((t) => t.id === s.teacherId)?.name || s.teacherId || ""),
      h("td", {}, s.kind === "demo" ? pill("Trial", "amber") : s.makeupOf ? pill("Make-up", "amber") : pill("Regular", "blue")),
      h("td", {}, statusCell(s)),
      h("td", {}, s.rcNo ? pill(`RC${s.rcNo} · ${s.rcSeq}/10`, s.rcSeq >= 10 ? "emerald" : s.rcSeq >= 9 ? "amber" : "slate") : h("span", { class: "note" }, "—")),
      h("td", {}, photoCell(s)),
      h("td", { class: "actions-cell" }, miss.length ? h("span", { class: "note bad", title: miss.map((m) => MISSING_LABEL[m]).join(", ") }, "Missing ") : null, (s.scs || []).length === 1 ? h("button", { class: "btn btn-secondary btn-xs", type: "button", title: s.topic || "", onclick: () => open(s) }, s.topic || s.lesson || s.feedback ? "Open report" : "Write report") : null,
        s.rcSeq >= 10 && (s.scs || []).length === 1 ? h("button", { class: "btn btn-xs btn-success", type: "button", onclick: () => open(s) }, `Test RC${s.rcNo}`) : null)); })
      : [h("tr", {}, h("td", { colspan: 8, class: "table-empty" }, "No classes in these dates."))]));
  };
  load.onclick = async () => {
    if (!from.value || !to.value || from.value > to.value) { msg.className = "msg err"; msg.textContent = "Check the dates."; return; }
    msg.className = "msg"; msg.textContent = "Loading...";
    try { const snap = await getDocs(query(collection(db, "sessions"), where("date", ">=", from.value), where("date", "<=", to.value))); if (!alive()) return; data = rowsOf(snap); msg.textContent = ""; paint(); }
    catch (e) { msg.className = "msg err"; msg.textContent = "Could not load: " + (e.code || e.message); }
  };
  for (const el of [tsel, ssel]) el.onchange = paint; stu.oninput = paint; for (const el of [from, to]) el.onchange = () => load.click();
  load.click();
}
