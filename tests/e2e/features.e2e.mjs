// E2E for packages ending soon, holidays, free times, leave, pay questions, PDF report, students to watch and teacher quality.
// Runs after admin.e2e.mjs in the same emulators (npm run test:e2e) and starts from empty data. SHOTS=/dir saves screenshots.
process.env.TZ = "Asia/Ho_Chi_Minh";
import http from "http"; import fs from "fs"; import path from "path";
import { chromium } from "playwright";
import { initializeApp } from "firebase-admin/app"; import { getAuth } from "firebase-admin/auth"; import { getFirestore } from "firebase-admin/firestore";

const ROOT = new URL("../../public", import.meta.url).pathname, FB = new URL("./.cache/all.js", import.meta.url).pathname, HOME = "http://localhost:5173";
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };
const server = http.createServer((req, res) => { const p = new URL(req.url, HOME).pathname, f = p === "/__fb/all.js" ? FB : path.join(ROOT, p === "/" ? "index.html" : p);
  fs.readFile(f, (e, d) => { res.writeHead(e ? 404 : 200, { "content-type": types[path.extname(f)] || "text/plain", "access-control-allow-origin": "*" }); res.end(d); }); }).listen(5173);
let pass = 0; const ok = (c, m) => { if (c) pass++; else { console.log("FAIL:", m); process.exitCode = 1; } };

await fetch("http://127.0.0.1:8080/emulator/v1/projects/esvn-lms/databases/(default)/documents", { method: "DELETE" });
await fetch("http://127.0.0.1:9099/emulator/v1/projects/esvn-lms/accounts", { method: "DELETE", headers: { authorization: "Bearer owner" } });
initializeApp({ projectId: "esvn-lms" }); const fdb = getFirestore(), get = async (p) => (await fdb.doc(p).get()).data();
const day = (n) => { const d = new Date(Date.now() + n * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const account = async (name, claims) => { const u = await getAuth().createUser({ email: `${name}@lms.edusphere.vn`, password: "mat-khau-123", displayName: name }); await getAuth().setCustomUserClaims(u.uid, claims); await fdb.doc(`users/${u.uid}`).set({ username: name, displayName: name, ...claims, mustChangePassword: false }); };
await account("boss", { role: "admin" }); await account("tea", { role: "teacher", teacherId: "T1" }); await account("stu", { role: "student", sc: "S1" }); await account("age", { role: "agency", agencyId: "AG" });

const TODAY = day(0), YM = TODAY.slice(0, 7), full = { topic: "Book 1", lesson: "Unit 2", feedback: "Good work", proof: { key: "proof/x/1.jpg" } };
await fdb.doc("config/report_rules_from").set({ value: day(-40) }); await fdb.doc("config/session_sync").set({ lastDay: TODAY });
await fdb.doc("teachers/T1").set({ name: "Alden", status: "Active" }); await fdb.doc("teachers/T2").set({ name: "Bea", status: "Active" }); await fdb.doc("agencies/AG").set({ name: "Agency" }); await fdb.doc("courses/ESL_SP").set({ name: "ESL", scale: "CEFR100" });
await fdb.doc("students/S1").set({ fullName: "Student One", agencyId: "AG", teacherIds: ["T1"], teacherNames: { T1: "Alden" }, status: "Active", stage: "enrolled", minutes: 25 });
await fdb.doc("students/S2").set({ fullName: "Student Two", agencyId: "", teacherIds: ["T1"], status: "Active", stage: "enrolled" });
// S1: an old package used up, and a running one of 12 with 10 classes taken (4 before the Overview window would be too old to matter)
await fdb.doc("enrollments/S1_old").set({ sc: "S1", agencyId: "AG", teacherId: "T1", courseId: "ESL_SP", sessions: 20, startDate: day(-200), endDate: day(-101), status: "End" });
await fdb.doc("enrollments/S1_new").set({ sc: "S1", agencyId: "AG", teacherId: "T1", courseId: "ESL_SP", sessions: 12, startDate: day(-100), endDate: day(10), status: "OnGoing" });
await fdb.doc("enrollments/S2_a").set({ sc: "S2", agencyId: "", teacherId: "T1", courseId: "ESL_SP", sessions: 40, startDate: day(-20), endDate: day(90), status: "OnGoing" });
const put = (id, n, st, x = {}) => fdb.doc(`sessions/${id}`).set({ date: day(n), time: "08:00", minutes: 25, teacherId: "T1", scs: ["S1"], agencyIds: ["AG"], attendance: st ? { S1: st } : {}, source: "test", ...x });
for (let i = 0; i < 5; i++) await put("old" + i, -150 + i, "Present", { rc: { S1: { no: 1, seq: i + 1 } } });
for (let i = 0; i < 4; i++) await put("a" + i, -95 + i, "Present", { rc: { S1: { no: 1, seq: i + 6 } } });
for (let i = 0; i < 6; i++) await put("b" + i, -20 + i, i < 3 ? "Absent" : "Present", { ...full, reportedAt: Date.now() - (20 - i) * 864e5 + 3600e3, rc: { S1: { no: 2, seq: i + 1 } } });
await put("c1", 3, "", { source: "schedule", time: "19:00" }); await put("c2", 5, "", { source: "makeup", time: "19:00" }); await put("c3", 6, "", { time: "20:00" });
await fdb.doc("sessions/d1").set({ date: day(6), time: "09:00", minutes: 25, teacherId: "T1", scs: ["S2"], agencyIds: [], attendance: {}, source: "test" });
await fdb.doc("evaluations/S1_1").set({ sc: "S1", rcNo: 1, kind: "Exam 1", date: day(-90), total: 70, scores: {}, status: "Approved", teacherId: "T1", agencyId: "AG" });
await fdb.doc("evaluations/S1_2").set({ sc: "S1", rcNo: 2, kind: "Exam 2", date: day(-5), total: 60, scores: { Fluency: 12 }, comments: { "General Review": "Keep going" }, status: "Approved", teacherId: "T1", agencyId: "AG" });

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}), errors = [];
const shot = async (p, name) => { if (process.env.SHOTS) { await p.waitForTimeout(400); await p.screenshot({ path: `${process.env.SHOTS}/${name}.png` }); } };
const login = async (name, viewport = { width: 1280, height: 900 }) => {
  const c = await browser.newContext({ viewport }); await c.route(/gstatic\.com\/firebasejs\/[\d.]+\/firebase-(app|auth|firestore)\.js/, (r) => r.fulfill({ contentType: "text/javascript", body: `export * from "${HOME}/__fb/all.js";` }));
  await c.route("https://edusphere-lms-api.eduspherevn.workers.dev/**", (r) => r.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
  const p = await c.newPage(); p.setDefaultTimeout(8000); p.on("pageerror", (e) => errors.push(`${name}: ${e.message}`)); p.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && errors.push(`${name}: ${m.text()}`));
  await p.goto(HOME + "/index.html"); await p.fill("#username", name); await p.fill("#password", "mat-khau-123"); await p.click("#loginForm button[type=submit]"); await p.waitForSelector("[data-nav]", { state: "attached" }); return p;
};
const nav = (p, key) => p.click(`nav [data-nav=${key}]`), text = (p, sel) => p.textContent(sel), closed = (p) => p.waitForSelector("dialog[open]", { state: "hidden" });
const has = (p, sel, re) => p.waitForFunction(([s, r]) => new RegExp(r).test(document.querySelector(s)?.textContent || ""), [sel, re]);
process.on("uncaughtException", (e) => { console.log("UNCAUGHT", e.message.split("\n").slice(0, 3).join(" | "), (e.stack.match(/features.e2e.mjs:\d+/) || [])[0], errors); process.exit(2); });

// 1. Packages ending soon, students to watch
const A = await login("boss"); await A.waitForSelector("[data-low=S1]");
ok((await text(A, "[data-low=S1]")).includes("2 left") && (await A.locator("[data-low]").count()) === 1, "low package: 12 - 10 = 2 left, S2 not listed: " + await text(A, "#lowPackages"));
await A.waitForSelector("[data-watch=S1]"); { const w = await text(A, "[data-watch=S1]"); ok(w.includes("Absent 3 of the last 6") && w.includes("60, down from 70"), "watch: " + w); }
await shot(A, "overview"); await A.click("[data-low=S1] .btn"); await A.waitForSelector("#exSessions"); ok((await A.inputValue("#exCourse")) === "ESL_SP", "New package opens filled in"); await A.click("dialog button.s");
const G = await login("age"); await G.waitForSelector("[data-sc=S1]"); ok((await text(G, ".agency-stu-card")).includes("2 of 12 left") && (await text(G, "#reportKpis")).includes("2 of 12 left"), "agency sees the right number left: " + await text(G, "#reportKpis"));

// 2. Teacher asks for leave, student cannot come
const T = await login("tea"); await nav(T, "students"); ok((await text(T, "[data-watch=S1]")).includes("Absent 3"), "teacher sees the sign on the card");
await nav(T, "schedule"); await T.click("#askLeave"); await T.fill("#lvFrom", day(6)); await T.fill("#lvReason", "Family event"); await shot(T, "teacher-leave"); await T.click("dialog[open] button[type=submit]"); await closed(T); await has(T, "#myLeave", "Waiting");
const S = await login("stu"); await S.click("[data-cant=c1]"); await S.fill("#lvReason", "School trip"); await S.click("dialog[open] button[type=submit]"); await closed(S); await has(S, "#myLeave", "School trip"); await shot(S, "student");
await nav(A, "homework"); await nav(A, "dashboard"); await A.waitForSelector("[data-approve-leave]"); ok((await A.locator("[data-approve-leave]").count()) === 2 && (await text(A, "[data-badge=dashboard]")) === "2", "admin sees two requests and the menu number");
await shot(A, "leave-admin");
await A.click(".leave-item:has-text('Student One') [data-approve-leave]"); await A.waitForSelector("#mkDate");
ok((await get("sessions/c1")).attendance.S1 === "Cancelled", "approving cancels the student's class and opens the make-up form");
// 3. Free times: T1 is free, T2 too; a click fills the boxes
await A.fill("#mkDate", day(4)); await A.waitForSelector("[data-free-time='20:00']"); await A.click("[data-free-time='20:00']"); await A.click("[data-free-teacher=T2]"); ok((await A.inputValue("#mkTime")) === "20:00" && (await A.inputValue("#mkTeacher")) === "T2", "one click fills time and teacher"); await shot(A, "free-times");
await A.click("dialog button[type=submit]"); await closed(A); ok((await get(`sessions/S1_${day(4)}_2000_mk`))?.teacherId === "T2", "make-up booked at the free time");
await A.click(".leave-item:has-text('Alden') [data-approve-leave]"); await A.waitForSelector("[data-substitute=c3]"); ok((await A.locator("[data-cover]").count()) === 2, "teacher leave lists the classes to cover");
await A.click("[data-substitute=c3]"); await A.waitForSelector("[data-free-teacher=T2]"); ok((await A.locator("[data-free-teacher=T1]").count()) === 0 && (await A.locator("[data-free-time]").count()) === 0, "a teacher on leave is not offered");
await A.click("[data-free-teacher=T2]"); await A.click("dialog button[type=submit]"); await closed(A); await A.waitForSelector("[data-cover=c3]", { state: "detached" }); ok((await get("sessions/c3")).teacherId === "T2", "substitute takes the class");
await A.click("[data-cancel-class=d1]"); await A.waitForSelector("#leaveCard", { state: "hidden" }); ok((await get("sessions/d1")).cancelReason === "Teacher on leave", "cancelled class, the card goes away when all is covered");

// 4. Holiday: grid classes go, the hand-booked one stays, everyone is told; removing it brings the classes back
await fdb.doc("schedule/T2").set({ teacherId: "T2", cells: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((c) => [`${c}_1000`, { t: "Student Two" }])) });
await fdb.doc(`sessions/S2_${day(5)}`).set({ date: day(5), time: "10:00", minutes: 25, teacherId: "T2", scs: ["S2"], agencyIds: [], attendance: {}, source: "schedule" });
await nav(A, "system"); await A.fill("#holName", "Tet holiday"); await A.fill("#holFrom", day(5)); await A.fill("#holTo", day(6)); await A.click("#holAdd"); await has(A, "#view-system .msg", "Holiday saved|Error");
{ const m = await text(A, "#view-system .msg"); ok(m.includes("1 class removed") && m.includes("2 classes booked by hand"), "holiday result: " + m); } ok(!(await get(`sessions/S2_${day(5)}`)) && !!(await get("sessions/c2")), "grid class removed, make-up kept"); await shot(A, "holiday");
await S.reload(); await S.waitForSelector("[data-holiday]"); ok((await text(S, "[data-holiday]")).includes("Tet holiday") && (await text(S, "[data-badge=notices]")) === "1", "student sees the strip and the news");
await T.goto(HOME + "/app.html"); await nav(T, "dashboard"); await T.waitForSelector("[data-holiday]"); ok(true, "teacher sees the strip");
await A.click("[data-hol] .btn"); await has(A, "#view-system .msg", "Holiday removed|Error"); ok(!!(await get(`sessions/S2_${day(5)}`)) && (await fdb.collection("notices").get()).size === 0, "removed holiday: class is back, news is gone: " + await text(A, "#view-system .msg"));

// 5. Pay question and answer
await nav(T, "payroll"); await T.click("#payMonth + * + span button, [data-ask]"); await T.fill("#pqText", "This month misses one class"); await T.click("dialog[open] button[type=submit]"); await closed(T); await has(T, "#view-payroll", "Question sent"); await shot(T, "teacher-pay");
await nav(A, "payroll"); await A.fill("#payMonth", YM); await A.dispatchEvent("#payMonth", "change"); await A.waitForSelector("[data-answer]"); await shot(A, "payroll"); await A.click("[data-answer]"); await A.fill("#pqReply", "Added to the bonus"); await A.click("dialog button[type=submit]"); await closed(A); await has(A, "#payQuestions", "All answered");
await T.reload(); await nav(T, "payroll"); await T.click("button:has-text('See answer')"); ok((await text(T, "dialog[open]")).includes("Added to the bonus"), "teacher reads the answer"); await T.click("dialog[open] button.s");

// 6. PDF: only a cycle with an approved test has the button; the sheet is alone on the printed page
await S.evaluate(() => { window.print = () => { window.printed = true; }; }); await nav(S, "reports"); await S.click("[data-dtab=rc2]"); await S.click("[data-pdf='2']");
ok(await S.evaluate(() => window.printed) && (await S.title()) === "Student One - RC2 report", "print opens, file name is set"); await S.emulateMedia({ media: "print" });
ok((await S.isVisible("#printSheet")) && !(await S.isVisible(".app-shell")) && (await text(S, "#printSheet")).includes("Keep going") && (await S.locator("#printSheet tbody tr").count()) === 7, "sheet: test and 6 classes: " + (await text(S, "#printSheet")).slice(0, 300));
if (process.env.SHOTS) await S.pdf({ path: `${process.env.SHOTS}/report.pdf`, preferCSSPageSize: true }); await S.emulateMedia({ media: null }); await S.evaluate(() => dispatchEvent(new Event("afterprint"))); ok((await S.locator("#printSheet").count()) === 0, "sheet is removed after printing");

// 7. Teacher quality
await nav(A, "quality"); await A.waitForSelector("#tqStats"); await A.fill("#tqMonth", day(-20).slice(0, 7)); await A.dispatchEvent("#tqMonth", "change"); await A.waitForSelector("[data-teacher=T1]"); ok((await text(A, "[data-teacher=T1]")).includes("100%"), "quality: reports on time: " + await text(A, "[data-teacher=T1]")); await shot(A, "quality");

// Phone: nothing is wider than the screen
for (const [name, keys] of [["boss", ["dashboard", "system", "quality"]], ["tea", ["schedule", "payroll"]], ["stu", ["schedule"]]]) { const p = await login(name, { width: 390, height: 844 }); for (const k of keys) { await p.evaluate((k) => document.querySelector(`nav [data-nav=${k}]`).click(), k); await p.waitForTimeout(900); ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `phone ${name} ${k}: no sideways scroll`); await shot(p, `m-${name}-${k}`); } await p.context().close(); }
ok(!errors.length, "no JS errors: " + errors.join(" | "));
console.log("features pass", pass); await browser.close(); server.close(); process.exit();
