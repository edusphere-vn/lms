// Hộp thoại "RC & học bù": tính lại số RC cho mọi buổi, và tạo buổi học bù cho các buổi bị hủy.
import { collection, getDocs, doc, writeBatch } from "./firebase.js";
import { namesOf, rowsOf, writeInBatches } from "./data.js";
import { recomputeRc, pendingMakeups, makeupSession } from "./rc-core.js";

export function openRcTools({ db, h, dlg }) {
  const msg = h("div", { class: "msg", role: "status" }), body = h("div", {});
  const say = (t, cls = "") => { msg.className = "msg " + cls; msg.textContent = t; };
  dlg.className = "wide";
  dlg.replaceChildren(h("h3", {}, "Cycles & make-up classes"),
    h("p", { class: "note" }, "Every 10 Present/Absent classes of a student make one cycle (Cancelled does not count). Cycles are counted by date and time across all teachers."),
    msg, body, h("div", { class: "row" }, h("button", { type: "button", class: "s", onclick: () => dlg.close() }, "Close")));
  dlg.showModal();
  load();

  async function load() {
    say("Loading classes..."); body.replaceChildren();
    try {
      const [ss, ts] = await Promise.all([getDocs(collection(db, "sessions")), getDocs(collection(db, "teachers"))]);
      const sessions = rowsOf(ss), teachers = namesOf(ts);
      const rc = recomputeRc(sessions), pend = pendingMakeups(sessions);
      const apply = h("button", { type: "button", class: "p", id: "rcApply", disabled: !rc.updates.length }, `Update cycle numbers for ${rc.updates.length} classes`);
      apply.onclick = async () => {
        apply.disabled = true; say("Saving...");
        try {
          await writeInBatches(db, rc.updates, (b, u) => b.update(doc(db, "sessions", u.id), u.data));
          await load(); say(`Done. Updated ${rc.updates.length} classes.`, "ok");
        } catch (e) { say("Could not save: " + (e.code || e.message), "err"); apply.disabled = false; }
      };
      const rows = pend.map((p) => {
        const date = h("input", { type: "date", style: "width:auto" }), time = h("input", { type: "time", step: 1800, value: p.time, style: "width:auto" });
        const tsel = h("select", { style: "width:auto" }, teachers.map((t) => h("option", { value: t.id, selected: t.id === p.teacherId }, t.name)));
        const go = h("button", { type: "button", class: "s", onclick: async () => {
          if (!date.value || !time.value) { say("Choose the make-up date and time.", "err"); return; }
          go.disabled = true;
          try { const m = makeupSession(p, { date: date.value, time: time.value, teacherId: tsel.value }); const b = writeBatch(db); b.set(doc(db, "sessions", m.id), { ...m.data, createdAt: Date.now() }); await b.commit(); await load(); say("Make-up class created.", "ok"); }
          catch (e) { say("Could not create: " + (e.code || e.message), "err"); go.disabled = false; }
        } }, "Create make-up");
        return h("tr", { "data-makeup": p.id }, h("td", {}, p.sc), h("td", {}, `${p.date} ${p.time}`), h("td", {}, date, " ", time), h("td", {}, tsel), h("td", {}, go));
      });
      body.replaceChildren(...[
        h("p", {}, rc.updates.length ? `${rc.updates.length} classes need a new cycle number.` : "All cycle numbers are correct." + (rc.skippedLocked ? "" : "")),
        rc.skippedLocked ? h("p", { class: "note" }, `${rc.skippedLocked} classes are in a closed payroll and were left as they are.`) : null, apply,
        h("h4", {}, `Cancelled classes without make-up (${pend.length})`),
        pend.length ? h("div", { class: "wrap" }, h("table", {}, h("thead", {}, h("tr", {}, ["Student", "Cancelled class", "Make-up on", "Teacher", ""].map((t) => h("th", {}, t)))), h("tbody", {}, rows))) : h("p", { class: "note" }, "No cancelled classes waiting for a make-up.")].filter(Boolean));
      say("");
    } catch (e) { say("Could not load: " + (e.code || e.message), "err"); }
  }
}
