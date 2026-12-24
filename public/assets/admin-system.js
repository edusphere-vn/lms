// Trang Hệ thống của admin: nhập báo cáo cũ, nhập học viên, sao lưu JSON, nạp cấu hình mặc định, cập nhật tên giáo viên cho học viên.
import { db, collection, getDocs, doc, setDoc, writeBatch, query, limit } from "./firebase.js";
import { commitOps } from "./admin-entities.js";
import { CONFIG, COURSES, RUBRICS } from "./defaults.js";
import { openImport } from "./import-students.js";
import { renderReports } from "./reports-import.js";
import { h } from "./dom.js";
import { holidayCard } from "./holidays.js";
import { rulesFrom } from "./report-rules.js";

// Đơn giá lương mặc định toàn hệ thống (config/<khóa>.value). Đơn giá riêng của từng giáo viên (trang Giáo viên) thắng mức này, trừ lớp demo.
const RATE_FIELDS = [["rate_25", "25-min class"], ["rate_50", "50-min class"], ["rate_100", "100-min class"], ["rate_absent_25", "Student absent, 25 min"], ["rate_absent_50", "Student absent, 50 min"], ["rate_absent_100", "Student absent, 100 min"],
  ["rate_demo", "Trial class (per class, all teachers)"]];
async function rateCard(sysCard, run) {
  const cfg = Object.fromEntries((await getDocs(collection(db, "config")).catch(() => ({ docs: [] }))).docs.map((d) => [d.id, d.data()]));
  const inputs = Object.fromEntries(RATE_FIELDS.map(([k]) => [k, h("input", { type: "number", min: "0", step: "any", "data-rate": k, "aria-label": RATE_FIELDS.find(([x]) => x === k)[1], class: "input-control", value: cfg[k]?.value ?? CONFIG[k]?.value ?? 0, style: "width:130px" })]));
  return sysCard("Default pay rates", "Teacher pay per class (VND). Trial classes default to 0; to add a bonus later, change one number here.",
    h("div", { class: "action-list" }, RATE_FIELDS.map(([k, label]) => h("div", { class: "action-item" }, h("span", {}, label), inputs[k]))),
    h("button", { class: "btn btn-primary", id: "saveRates", type: "button", onclick: run(async () => {
      for (const [k] of RATE_FIELDS) { const v = Number(inputs[k].value); if (!Number.isFinite(v) || v < 0) throw new Error("Rates must be numbers of 0 or more."); }
      await Promise.all(RATE_FIELDS.map(([k]) => setDoc(doc(db, "config", k), { value: Number(inputs[k].value), note: CONFIG[k]?.note || "" }, { merge: true })));
      return "Rates saved. They apply to payroll from now on."; }) }, "Save rates"));
}

// Class report rules: from this date, reports lock in order, need a class photo, and only complete reports are paid.
async function rulesCard(sysCard, run) {
  const cfg = Object.fromEntries((await getDocs(collection(db, "config")).catch(() => ({ docs: [] }))).docs.map((d) => [d.id, d.data()]));
  const input = h("input", { type: "date", id: "rulesFrom", "aria-label": "Rules apply to classes from", class: "input-control", value: rulesFrom(cfg), style: "width:170px" });
  return sysCard("Class report rules", "Photo required, reports in order, pay only for complete reports",
    h("ul", { class: "note", style: "margin:0 0 10px 18px;padding:0" },
      h("li", {}, "A report is complete when attendance is marked, a class photo is attached (Present or Absent) and the three report boxes are filled."),
      h("li", {}, "A teacher can only open the next report for a student after the previous one is complete, and never before the class starts."),
      h("li", {}, "Classes without a complete report are not paid. A report finished after payroll is closed is paid in the next month."),
      h("li", {}, "Class photos are kept for 12 months (storage rule in Cloudflare R2), then deleted.")),
    h("div", { class: "action-item" }, h("span", {}, "Rules apply to classes from"), input),
    h("button", { class: "btn btn-primary", id: "saveRules", type: "button", onclick: run(async () => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(input.value)) throw new Error("Choose a date.");
      await setDoc(doc(db, "config", "report_rules_from"), { value: input.value, note: "Class report rules start date" }, { merge: true });
      return `Rules apply to classes from ${input.value}. Older classes keep the old behaviour.`; }) }, "Save"));
}

// Every collection the LMS uses. The rules in Firebase are published by hand, so an old copy there blocks the newest ones.
const COLLECTIONS = ["teachers", "students", "agencies", "courses", "enrollments", "billing", "tuition", "allowances", "schedule", "sessions", "evaluations", "config", "materials", "notices", "rubrics", "hw_sets", "hw_public", "hw_subs", "leave_requests", "pay_questions"];
const RULES_URL = "https://raw.githubusercontent.com/edusphere-vn/lms/main/firestore.rules", RULES_CONSOLE = "https://console.firebase.google.com/project/esvn-lms/firestore/rules";
const denied = (e) => e.code === "permission-denied";
async function accessCheck(btn, out) {
  btn.disabled = true; out.replaceChildren(h("p", { class: "msg" }, "Checking..."));
  try { out.replaceChildren(await accessResult()); } catch (err) { out.replaceChildren(h("p", { class: "msg err" }, "Error: " + (err.code || err.message))); }
  btn.disabled = false;
}
async function accessResult() {
  const blocked = (await Promise.all(COLLECTIONS.map((c) => getDocs(query(collection(db, c), limit(1))).then(() => null, (e) => { if (denied(e)) return c; throw e; })))).filter(Boolean);
  const link = (href, text) => h("a", { href, target: "_blank", rel: "noopener noreferrer" }, text);
  if (!blocked.length) return h("p", { class: "msg ok" }, `Access is fine: all ${COLLECTIONS.length} data groups open.`);
  return h("div", { class: "strip-note access-steps" }, h("div", {}, h("p", {}, "Firebase still runs an old copy of the rules. It blocks: ", h("b", {}, blocked.join(", ")), "."),
    h("ol", {}, h("li", {}, "Open ", link(RULES_URL, "the current rules"), " and copy all of the text."), h("li", {}, "Open ", link(RULES_CONSOLE, "Firestore rules in Firebase"), ", replace everything there, then click Publish."), h("li", {}, "Wait one minute and click Check access again."))));
}

export async function renderSystem(main, c) {
  const { dlg, reload: render } = c;
  const msg = h("div", { class: "msg", role: "status" }), out = h("div", { style: "margin-top:18px" });
  const sysCard = (title, desc, ...body) => h("div", { class: "card" }, h("div", { class: "card-header" }, h("div", { class: "card-text" }, h("h2", { class: "card-title" }, title), h("div", { class: "card-desc" }, desc))), h("div", { class: "card-body" }, ...body.filter(Boolean)));
  const run = (fn) => async (e) => { const b = e.currentTarget; b.disabled = true; msg.className = "msg"; msg.textContent = "Working..."; try { msg.className = "msg ok"; msg.textContent = await fn(); } catch (err) { msg.className = "msg err"; msg.textContent = "Error: " + (err.code || err.message); } b.disabled = false; };
  const repBody = h("div", {}), access = h("div", { id: "accessResult", role: "status" });
  const grid = h("div", { class: "system-cards" },
    sysCard("Import old reports from Google Drive", "Bring in class reports stored before the LMS", repBody),
    sysCard("Import students from Excel / CSV", "Create many students at once and assign teachers",
      h("div", { class: "dropzone" }, h("div", { style: "font-weight:700;margin-bottom:4px" }, "Choose a .xlsx or .csv file"), h("div", { class: "note", style: "margin-bottom:10px" }, "Same columns as SL-Going: SC code, name, teacher, agency, package"),
        h("button", { class: "btn btn-secondary", id: "sysImportBtn", type: "button", onclick: () => openImport({ db, h, dlg, reload: render }) }, "Open student import"))),
    sysCard("Back up all data (JSON)", "Download a full copy of schedules, classes, cycles, pay and lists",
      h("div", { class: "info-box" }, "Includes: ", h("b", {}, "Teachers, Students, Agencies, Packages, Fees, Schedule grids, All classes, Tests, Bonuses, Materials, Homework, Leave requests, Pay questions, News and Settings"), ". No passwords."),
      h("button", { class: "btn btn-primary", id: "backupBtn", type: "button", style: "width:100%", onclick: run(async () => {
        const out = {}, skipped = [];
        for (const c of COLLECTIONS) try { out[c] = Object.fromEntries((await getDocs(collection(db, c))).docs.map((d) => [d.id, d.data()])); } catch (e) { if (!denied(e)) throw e; skipped.push(c); }
        const a = h("a", { href: URL.createObjectURL(new Blob([JSON.stringify(out)], { type: "application/json" })), download: `lms-backup-${new Date().toISOString().slice(0, 10)}.json` }); document.body.append(a); a.click(); a.remove();
        return skipped.length ? `Backup downloaded without ${skipped.join(", ")}. See Database access.` : "Backup downloaded."; }) }, "Download JSON backup"),
      h("p", { class: "note" }, "Nightly backup to Google Sheets: see docs/HUONG_DAN_SAO_LUU.md.")),
    sysCard("Database access", "Checks that Firebase runs the current rules. Use it after an update, or when a page says permission-denied",
      h("button", { class: "btn btn-secondary", id: "accessCheck", type: "button", onclick: (e) => accessCheck(e.currentTarget, access) }, "Check access"), access),
    await holidayCard(sysCard, run, { db }),
    await rulesCard(sysCard, run),
    await rateCard(sysCard, run),
    sysCard("Default settings", "10 classes per cycle, starter pay rates, courses, CEFR/IELTS tables",
      h("p", { class: "note" }, "Only adds what is missing; never overwrites your changes."),
      h("button", { class: "btn btn-secondary", id: "seed", type: "button", onclick: run(async () => `Added ${await seedDefaults()} new items.`) }, "Load defaults")),
    sysCard("Teacher names for students", "Students and agencies see their teacher's name",
      h("p", { class: "note" }, "Click once to update all current students. After that it updates itself when you edit a student or rename a teacher."),
      h("button", { class: "btn btn-secondary", id: "backfillNames", type: "button", onclick: run(async () => {
        const [ts, ss] = await Promise.all([getDocs(collection(db, "teachers")), getDocs(collection(db, "students"))]), names = Object.fromEntries(ts.docs.map((d) => [d.id, d.data().name || d.id]));
        await commitOps(ss.docs.map((d) => (b) => b.update(d.ref, { teacherNames: Object.fromEntries((d.data().teacherIds || []).map((t) => [t, names[t] || t])) })));
        return `Updated teacher names for ${ss.size} students.`; }) }, "Update teacher names for students")));
  main.append(msg, grid, out);
  await renderReports(repBody, { ...c, outHost: out });
}
async function seedDefaults() {
  const plan = [["config", CONFIG], ["courses", COURSES], ["rubrics", RUBRICS]];
  let added = 0; const batch = writeBatch(db);
  for (const [coll, items] of plan) {
    const existing = new Set((await getDocs(collection(db, coll))).docs.map((d) => d.id));
    for (const [id, data] of Object.entries(items)) if (!existing.has(id)) { batch.set(doc(db, coll, id), data); added++; }
  }
  if (added) await batch.commit();
  return added;
}
