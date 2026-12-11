// Hộp thoại "Import students from a file" (xlsx/csv, sheet kiểu SL-Going): đọc trong trình duyệt,
// xem trước, đánh dấu "cần kiểm", rồi mới ghi vào Firestore (chạy bằng quyền admin, không cần khóa bí mật).
import { collection, getDocs, doc, arrayUnion } from "./firebase.js";
import { namesOf, writeInBatches } from "./data.js";
import { parseStudentList, buildWrites } from "./import-core.js";

const loadXlsx = () => window.XLSX ? Promise.resolve(window.XLSX) : new Promise((res, rej) => {
  const s = document.createElement("script"); s.src = "vendor/xlsx.full.min.js";
  s.onload = () => res(window.XLSX); s.onerror = () => rej(new Error("Could not load the Excel reader.")); document.head.append(s);
});

export function openImport({ db, h, dlg, reload }) {
  const msg = h("div", { class: "msg", role: "status" }), body = h("div", {});
  const file = h("input", { type: "file", id: "impFile", accept: ".xlsx,.xls,.csv" });
  dlg.className = "wide";
  dlg.replaceChildren(h("h3", {}, "Import students from a file"),
    h("p", { class: "note" }, "Choose an Excel/CSV file with columns SC, Agency, Name, Course, Period, Class, Skd, Length, VTime, Start, End, Paid, Status, Type, Teacher (like the SL-Going sheet). The file is read in your browser only; nothing is saved until you click Import."),
    file, msg, body,
    h("div", { class: "row" }, h("button", { type: "button", class: "s", onclick: () => dlg.close() }, "Close")));
  dlg.showModal();

  let wb = null, existing = null;
  const say = (t, cls = "") => { msg.className = "msg " + cls; msg.textContent = t; };
  file.addEventListener("change", async () => {
    body.replaceChildren(); if (!file.files[0]) return;
    say("Reading file...");
    try {
      const X = await loadXlsx();
      wb = X.read(await file.files[0].arrayBuffer(), { type: "array" });
      const [t, a] = await Promise.all(["teachers", "agencies"].map((c) => getDocs(collection(db, c))));
      existing = { teachers: namesOf(t), agencies: namesOf(a) };
      const names = wb.SheetNames, guess = names.find((n) => /sl|going|student|học|hoc/i.test(n)) || names[0];
      const pick = h("select", { id: "impSheet" }, names.map((n) => h("option", { value: n, selected: n === guess }, n)));
      pick.addEventListener("change", () => showSheet(pick.value));
      body.append(h("label", {}, "Choose sheet"), pick, h("div", { id: "impPreview" }));
      showSheet(guess);
    } catch (e) { say("Could not read the file: " + e.message, "err"); }
  });

  function showSheet(name) {
    const box = body.querySelector("#impPreview"); box.replaceChildren();
    const rows = window.XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: "" });
    const parsed = parseStudentList(rows, existing);
    if (parsed.error) { say(parsed.error, "err"); return; }
    const recs = parsed.records, include = new Set(recs.filter((r) => !r.dup && r.sc).map((r) => r.rowNo));
    const teacherMap = {}; for (const t of parsed.teachers) teacherMap[t.key] = t.suggestId || "__new__";
    let mergeByName = false, onlyCheck = false;
    const counter = h("strong", {}), go = h("button", { type: "button", class: "p", id: "impGo" }, "Import");
    const table = h("div", { class: "wrap", style: "max-height:46vh;overflow:auto" });
    const update = () => {
      const plan = buildWrites(parsed, { include, teacherMap, existingTeacherIds: existing.teachers.map((t) => t.id), mergeByName });
      counter.textContent = `Will import ${plan.enrollments} packages for ${plan.students} students` + (plan.newTeachers ? `, and create ${plan.newTeachers} new teachers` : "") + ".";
      go.disabled = !plan.enrollments; return plan;
    };
    const paintRows = () => table.replaceChildren(h("table", {}, h("thead", {}, h("tr", {}, ["", "Row", "SC", "Student", "Course", "GV", "Start", "End", "Status", "Check / note"].map((t) => h("th", {}, t)))),
      h("tbody", {}, recs.filter((r) => !onlyCheck || r.flags.some((f) => f.level === "check")).map((r) => h("tr", { "data-row": r.rowNo, class: r.flags.some((f) => f.level === "check") ? "flagged" : "" },
        h("td", {}, h("input", { type: "checkbox", checked: include.has(r.rowNo), disabled: !r.sc, onchange: (e) => { e.target.checked ? include.add(r.rowNo) : include.delete(r.rowNo); update(); } })),
        h("td", {}, r.rowNo), h("td", {}, r.sc), h("td", {}, r.name), h("td", {}, r.courseId || r.courseRaw), h("td", {}, r.teacherName), h("td", {}, r.startDate), h("td", {}, r.endDate), h("td", {}, r.status),
        h("td", { style: "white-space:normal;min-width:220px" }, r.flags.map((f) => h("span", { class: "flag " + f.level, title: f.code }, f.msg))))))));
    const checkCount = recs.filter((r) => r.flags.some((f) => f.level === "check")).length;
    box.append(
      h("p", {}, `Read ${recs.length} rows and skipped ${parsed.skipped} empty or total rows. ${checkCount} rows are marked "check" (highlighted); they are still imported if left ticked, so review them first.`),
      h("label", { class: "inline" }, h("input", { type: "checkbox", onchange: (e) => { mergeByName = e.target.checked; update(); } }), " Merge SC codes with the same name into one student (student code = SC of the earliest package)"),
      h("label", { class: "inline" }, h("input", { type: "checkbox", id: "impOnlyCheck", onchange: (e) => { onlyCheck = e.target.checked; paintRows(); } }), " Show only rows to check"),
      h("h4", {}, "Teachers in the file"),
      h("div", { class: "wrap" }, h("table", {}, h("tbody", {}, parsed.teachers.map((t) => h("tr", { "data-teacher": t.key },
        h("td", {}, t.name), h("td", {}, `${t.count} rows`),
        h("td", {}, h("select", { onchange: (e) => { teacherMap[t.key] = e.target.value; update(); } },
          h("option", { value: "__new__", selected: !t.suggestId }, "Create new teacher"),
          parsed.teachers.filter((o) => o.key !== t.key).map((o) => h("option", { value: "~" + o.key }, `Same person as "${o.name}" in the file`)),
          existing.teachers.map((e) => h("option", { value: e.id, selected: e.id === t.suggestId }, `${e.name} (${e.id})`)))),
        h("td", { class: "note" }, t.similarTo ? `Similar to: ${t.similarTo.join(", ")} (if it is the same person, choose the same teacher)` : "")))))),
      h("h4", {}, "Rows"), table, h("div", { class: "row", style: "justify-content:space-between;align-items:center" }, counter, go));
    paintRows(); update();
    go.onclick = async () => {
      go.disabled = true; say("Saving...");
      try {
        const plan = update(), now = Date.now();
        const ops = plan.writes.map((w) => ({ ref: doc(db, w.path), data: { ...w.data, ...(w.path.startsWith("enrollments/") || w.path.startsWith("students/") ? { importedAt: now } : {}), ...(w.union?.teacherIds?.length ? { teacherIds: arrayUnion(...w.union.teacherIds) } : {}) } }));
        await writeInBatches(db, ops, (b, o) => b.set(o.ref, o.data, { merge: true }));
        say(`Done. Saved ${plan.enrollments} packages, ${plan.students} students${plan.newTeachers ? `, ${plan.newTeachers} new teachers` : ""}. Importing the same file again will not create duplicates.`, "ok");
        await reload();
      } catch (e) { say("Could not save: " + (e.code || e.message), "err"); go.disabled = false; }
    };
    say("");
  }
}
