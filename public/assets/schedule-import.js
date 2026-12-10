// Hộp thoại "Nhập lịch từ file Excel" (sheet ClassSKD): đọc cả màu ô để nhận ô "Không rảnh" (đỏ sẫm) và "Giữ chỗ" (vàng).
import { collection, getDocs, doc } from "./firebase.js";
import { namesOf, writeInBatches } from "./data.js";
import { parseClassSkd, buildScheduleWrites } from "./schedule-import-core.js";
import { matchTeacher } from "./import-core.js";

const loadXlsx = () => window.XLSX ? Promise.resolve(window.XLSX) : new Promise((res, rej) => {
  const s = document.createElement("script"); s.src = "vendor/xlsx.full.min.js";
  s.onload = () => res(window.XLSX); s.onerror = () => rej(new Error("Could not load the Excel reader.")); document.head.append(s);
});

export function openScheduleImport({ db, h, dlg, reload }) {
  const msg = h("div", { class: "msg", role: "status" }), body = h("div", {});
  const file = h("input", { type: "file", id: "skdFile", accept: ".xlsx,.xls" });
  dlg.className = "wide";
  dlg.replaceChildren(h("h3", {}, "Import teacher schedules from Excel"),
    h("p", { class: "note" }, "Choose a file with a ClassSKD-style sheet (one block per teacher, columns Monday..Sunday, 30-minute rows). Cell colours are read too. Nothing is saved until you click Import."),
    file, msg, body, h("div", { class: "row" }, h("button", { type: "button", class: "s", onclick: () => dlg.close() }, "Close")));
  dlg.showModal();
  const say = (t, cls = "") => { msg.className = "msg " + cls; msg.textContent = t; };
  let wb = null, teachers = [], current = {};
  file.addEventListener("change", async () => {
    body.replaceChildren(); if (!file.files[0]) return; say("Reading file...");
    try {
      const X = await loadXlsx();
      wb = X.read(await file.files[0].arrayBuffer(), { type: "array", cellStyles: true });
      const [t, s] = await Promise.all(["teachers", "schedule"].map((c) => getDocs(collection(db, c))));
      teachers = namesOf(t);
      current = Object.fromEntries(s.docs.map((d) => [d.id, d.data().cells || {}]));
      const guess = wb.SheetNames.find((n) => /skd|sched|lich|lịch/i.test(n)) || wb.SheetNames[0];
      const pick = h("select", { id: "skdSheet" }, wb.SheetNames.map((n) => h("option", { value: n, selected: n === guess }, n)));
      pick.addEventListener("change", () => show(pick.value));
      body.append(h("label", {}, "Choose sheet"), pick, h("div", { id: "skdPreview" })); show(guess);
    } catch (e) { say("Could not read the file: " + e.message, "err"); }
  });
  function show(name) {
    const box = body.querySelector("#skdPreview"); box.replaceChildren();
    const ws = wb.Sheets[name], X = window.XLSX;
    const rows = X.utils.sheet_to_json(ws, { header: 1, raw: true, defval: "" });
    const parsed = parseClassSkd(rows, (r, c) => ws[X.utils.encode_cell({ r, c })]?.s?.fgColor?.rgb || "");
    if (!parsed.blocks.length) { say("No teacher schedule blocks found in this sheet.", "err"); return; }
    const map = {}; for (const b of parsed.blocks) map[b.key] = matchTeacher(b.name, teachers)?.id || "__new__";
    let overwrite = true;
    const counter = h("strong", {}), go = h("button", { type: "button", class: "p", id: "skdGo" }, "Import schedules");
    const update = () => { const plan = buildScheduleWrites(parsed.blocks, { teacherMap: map, existingIds: teachers.map((t) => t.id), existingCells: current, overwrite });
      counter.textContent = `Will save schedules for ${parsed.blocks.length} teachers` + (plan.newTeachers ? `, and create ${plan.newTeachers} new teachers` : "") + "."; return plan; };
    box.append(
      h("p", {}, `Found ${parsed.blocks.length} teacher blocks.` + (parsed.dropped ? ` ${parsed.dropped} cells outside 06:00-23:30 were skipped.` : "")),
      h("label", { class: "inline" }, h("input", { type: "checkbox", checked: true, id: "skdOver", onchange: (e) => { overwrite = e.target.checked; update(); } }), " Overwrite these teachers' current schedules (untick: fill empty cells only)"),
      h("div", { class: "wrap" }, h("table", {}, h("thead", {}, h("tr", {}, ["In file", "Cells with students", "Coloured cells", "Import into teacher"].map((t) => h("th", {}, t)))),
        h("tbody", {}, parsed.blocks.map((b) => h("tr", { "data-block": b.key }, h("td", {}, b.rawName), h("td", {}, b.count), h("td", {}, b.marked),
          h("td", {}, h("select", { onchange: (e) => { map[b.key] = e.target.value; update(); } },
            h("option", { value: "__new__", selected: map[b.key] === "__new__" }, "Create new teacher"),
            teachers.map((t) => h("option", { value: t.id, selected: t.id === map[b.key] }, `${t.name} (${t.id})`))))))))),
      h("p", { class: "note" }, "Dark red / brown red / bright red mean \"Not available\", yellow means \"Reserved\". Blue/pink (ESL/IELTS) come from the student's course."),
      h("div", { class: "row", style: "justify-content:space-between;align-items:center" }, counter, go));
    update(); say("");
    go.onclick = async () => {
      go.disabled = true; say("Saving...");
      try {
        const plan = update(), ops = plan.writes.map((w) => ({ ref: doc(db, w.path), data: w.path.startsWith("schedule/") ? { ...w.data, updatedAt: Date.now() } : w.data }));
        await writeInBatches(db, ops, (b, o) => b.set(o.ref, o.data, { merge: !o.ref.path.startsWith("schedule/") }));
        say(`Done. Saved schedules for ${parsed.blocks.length} teachers${plan.newTeachers ? `, created ${plan.newTeachers} new teachers` : ""}.`, "ok");
        await reload();
      } catch (e) { say("Could not save: " + (e.code || e.message), "err"); go.disabled = false; }
    };
  }
}
