// Hộp thoại "Đồng bộ buổi học từ lịch": biến lưới lịch tuần lặp lại thành các buổi có ngày cụ thể để giáo viên điểm danh và nhập báo cáo.
// Chỉ ghi phần thay đổi (xem session-sync.js). Thường không cần bấm: lưới được lưu là tự đồng bộ giáo viên đó, và mỗi ngày tự nối thêm ngày mới.
import { collection, getDocs } from "./firebase.js";
import { planSync, applySync, changeCount, syncWindow, SYNC_DAYS } from "./session-sync.js";

export function openGenerate({ db, h, dlg }) {
  const win = syncWindow();
  const from = h("input", { type: "date", id: "genFrom", value: win.from, style: "width:auto" }), to = h("input", { type: "date", id: "genTo", value: win.to, style: "width:auto" });
  const msg = h("div", { class: "msg", role: "status" }), out = h("div", {});
  const preview = h("button", { type: "button", class: "s", id: "genPreview" }, "Preview");
  dlg.className = "wide";
  dlg.replaceChildren(h("h3", {}, "Create classes from teacher schedules"),
    h("p", { class: "note" }, `Each run of cells for one student on the grid (1 cell = 25 min) becomes one class. Only changes are saved: new classes, moved classes, and classes no longer on the grid. `
      + `Past, marked or reported classes, make-ups and trials are never changed. The next ${SYNC_DAYS} days sync by themselves whenever the grid is saved, so use this only to review or to go further ahead.`),
    h("label", { class: "inline" }, "From ", from, " to ", to, preview), msg, out,
    h("div", { class: "row" }, h("button", { type: "button", class: "s", onclick: () => dlg.close() }, "Close")));
  dlg.showModal();
  const say = (t, cls = "") => { msg.className = "msg " + cls; msg.textContent = t; };
  preview.onclick = async () => {
    out.replaceChildren(); say("Working...");
    if (!from.value || !to.value || from.value > to.value) { say("The date range is not valid.", "err"); return; }
    if ((new Date(to.value) - new Date(from.value)) / 86400000 > 62) { say("Sync at most about 2 months at a time.", "err"); return; }
    try {
      const [plan, tc] = await Promise.all([planSync(db, { from: from.value, to: to.value }), getDocs(collection(db, "teachers"))]);
      const names = Object.fromEntries(tc.docs.map((d) => [d.id, d.data().name || d.id])), n = changeCount(plan);
      const perTeacher = {}; for (const p of [...plan.create, ...plan.update]) perTeacher[p.data.teacherId] = (perTeacher[p.data.teacherId] || 0) + 1;
      const go = h("button", { type: "button", class: "p", id: "genGo", disabled: !n }, n ? `Save ${n} changes` : "Nothing to change");
      out.replaceChildren(...[
        h("p", { id: "genSummary" }, `Will create ${plan.create.length} classes, change ${plan.update.length}, remove ${plan.remove.length}. ${plan.unchanged} existing classes are unchanged`
          + (plan.kept ? `, ${plan.kept} used classes are kept.` : ".")),
        Object.keys(perTeacher).length ? h("div", { class: "wrap" }, h("table", {}, h("tbody", {}, Object.entries(perTeacher).map(([t, k]) => h("tr", {}, h("td", {}, names[t] || t), h("td", {}, `${k} classes created/changed`)))))) : null,
        plan.unresolved.length ? [h("h4", {}, "Names on the grid that match no student (these classes were not created)"),
          h("ul", {}, plan.unresolved.map((u) => h("li", {}, `${names[u.teacherId] || u.teacherId}: "${u.name}" (${u.reason === "ambiguous" ? "matches several students" : "no such student"})`)))] : null,
        h("div", { class: "row" }, go)].flat().filter(Boolean));
      go.onclick = async () => {
        go.disabled = true; say("Saving...");
        try { await applySync(db, plan); say(`Done. Created ${plan.create.length}, changed ${plan.update.length}, removed ${plan.remove.length} classes.`, "ok"); }
        catch (e) { say("Could not save: " + (e.code || e.message), "err"); go.disabled = false; }
      };
      say("");
    } catch (e) { say("Could not work it out: " + (e.code || e.message), "err"); }
  };
}
