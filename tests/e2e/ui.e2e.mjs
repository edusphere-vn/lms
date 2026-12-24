// E2E for the day board, grouped to-do list, class panel, photo wall, undo, next class card and the student's progress.
// Runs after features.e2e.mjs in the same emulators (npm run test:e2e) and starts from empty data. SHOTS=/dir saves screenshots.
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

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"); let photos = 0;
const TODAY = day(0), full = { topic: "Book 1", lesson: "Unit 2", feedback: "Good work, practise past simple", proof: { key: "proof/x/1.jpg", at: Date.now(), size: 1000 }, reportedAt: Date.now() };
await fdb.doc("config/report_rules_from").set({ value: day(-40) }); await fdb.doc("config/session_sync").set({ lastDay: TODAY });
for (const [id, name] of [["T1", "Alden"], ["T2", "Bea"]]) await fdb.doc(`teachers/${id}`).set({ name, status: "Active" });
await fdb.doc("agencies/AG").set({ name: "Agency" }); await fdb.doc("courses/ESL_SP").set({ name: "ESL", scale: "CEFR100" });
for (const [id, n] of [["S1", "One"], ["S2", "Two"], ["S3", "Three"]]) { await fdb.doc(`students/${id}`).set({ fullName: `Student ${n}`, agencyId: "AG", teacherIds: ["T1"], teacherNames: { T1: "Alden" }, status: "Active", stage: "enrolled", minutes: 25, meetLink: "https://meet.google.com/abc" });
  await fdb.doc(`enrollments/${id}_a`).set({ sc: id, agencyId: "AG", teacherId: "T1", courseId: "ESL_SP", sessions: 60, startDate: day(-30), endDate: day(90), status: "OnGoing" }); }
const put = (id, n, time, sc, st, x = {}) => fdb.doc(`sessions/${id}`).set({ date: day(n), time, minutes: 25, teacherId: "T1", scs: [sc], agencyIds: ["AG"], attendance: st ? { [sc]: st } : {}, source: "test", ...x });
// today, whatever the hour of the test: 00:00 is over (or on), 23:59 is later (or on)
await put("t1", 0, "00:00", "S1", "Present", { ...full, lesson: "Unit 2. " + "Correct expressions, grammar and new words. ".repeat(40), rc: { S1: { no: 1, seq: 3 } } }); await put("t2", 0, "00:00", "S2", "Present", { ...full, feedback: "", teacherId: "T2" }); await put("t3", 0, "10:00", "S3", "Cancelled"); await put("t4", 0, "23:59", "S1", "");
await put("p1", -3, "09:00", "S1", "Absent", { ...full, rc: { S1: { no: 1, seq: 2 } } });
for (const s of ["S2", "S3"]) await put("ten" + s, -2, "11:00", s, "Present", { ...full, rc: { [s]: { no: 1, seq: 10 } } });
const scores = (n) => ({ Speaking: n, Listening: n, Pronunciation: n, Vocabulary: n, Grammar: n });
for (const [no, n] of [[0, 10], [1, 12]]) await fdb.doc(`evaluations/S1_${no}`).set({ sc: "S1", rcNo: no, kind: no ? "Exam 1" : "Entrance", date: day(-20 + no), scores: scores(n), status: "Approved", teacherId: "T1", agencyId: "AG" });

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}), errors = [];
const shot = async (p, name) => { if (process.env.SHOTS) { await p.waitForTimeout(400); await p.screenshot({ path: `${process.env.SHOTS}/${name}.png` }); } };
const login = async (name, viewport = { width: 1280, height: 900 }) => {
  const c = await browser.newContext({ viewport }); await c.route(/gstatic\.com\/firebasejs\/[\d.]+\/firebase-(app|auth|firestore)\.js/, (r) => r.fulfill({ contentType: "text/javascript", body: `export * from "${HOME}/__fb/all.js";` }));
  await c.route("https://edusphere-lms-api.eduspherevn.workers.dev/**", (r) => r.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
  await c.route("**/api/proof/get", (r) => { photos++; r.fulfill({ status: 200, contentType: "image/png", body: PNG }); });
  const p = await c.newPage(); p.setDefaultTimeout(8000); p.on("pageerror", (e) => errors.push(`${name}: ${e.message}`)); p.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && errors.push(`${name}: ${m.text()}`));
  await p.goto(HOME + "/index.html"); await p.fill("#username", name); await p.fill("#password", "mat-khau-123"); await p.click("#loginForm button[type=submit]"); await p.waitForSelector("[data-nav]", { state: "attached" }); return p;
};
const nav = (p, key) => p.click(`nav [data-nav=${key}]`), text = (p, sel) => p.textContent(sel), closed = (p) => p.waitForSelector("dialog[open]", { state: "hidden" });
const has = (p, sel, re) => p.waitForFunction(([s, r]) => new RegExp(r).test(document.querySelector(s)?.textContent || ""), [sel, re]);
process.on("uncaughtException", (e) => { console.log("UNCAUGHT", e.message.split("\n").slice(0, 3).join(" | "), (e.stack.match(/ui.e2e.mjs:\d+/) || [])[0], errors); process.exit(2); });

// 1. Overview: board by teacher, one line for many tests, a class opens beside it
const A = await login("boss"); await A.waitForSelector("#dayBoard [data-class=t1]");
ok((await A.locator("#dayBoard .board-row").count()) === 3 && (await A.locator("[data-class=t1].is-done").count()) === 1 && (await A.locator("[data-class=t3].is-off").count()) === 1, "board: a row per teacher, done and cancelled classes: " + await text(A, "#dayBoard"));
ok((await text(A, "[data-todo-group=test] summary")).includes("2 students") && !(await A.isVisible("[data-todo=test]")), "finished cycles are one line that opens"); await A.click("[data-todo-group=test] summary"); ok((await A.locator("[data-todo=test]").count()) === 2 && (await text(A, "[data-todo=test]")).includes("Alden has not sent"), "opened: one line per student");
await shot(A, "overview"); await A.click("[data-class=t2]"); await A.waitForSelector("#classPanel[open]"); ok((await text(A, "#classPanel")).includes("Student Two") && (await text(A, "#classPanel")).includes("how the student did") && (await text(A, "#classPanel")).includes("Present") && !(await text(A, "#classPanel")).includes("[object"), "the class opens beside the board, with what is missing"); await shot(A, "overview-panel");
await A.keyboard.press("Escape"); ok(!(await A.isVisible("#classPanel")), "Esc closes the panel");
// the second visit reads the classes from the live copy, and a change made elsewhere is in it
await fdb.doc("sessions/t2").update({ feedback: "Now complete" }); await nav(A, "homework"); await A.waitForTimeout(500); await nav(A, "dashboard"); await A.waitForSelector("[data-class=t2].is-done"); ok(true, "Overview shows a change made by someone else");

// 2. Classes: panel with Next, filters stay, undo, photo wall
await nav(A, "sessions"); await A.click("[data-range=today]"); await A.waitForSelector("tr[data-session=t1]"); await A.fill("#seStudent", "one"); ok((await A.locator("tr[data-session]").count()) === 2, "two classes of Student One");
await A.click("[data-open-class=t1]"); await A.waitForSelector("#classPanel[open]"); ok((await text(A, "#classPanel")).includes("Unit 2") && (await A.locator("tr[data-session=t1].is-open").count()) === 1, "panel shows the report and marks the row"); await shot(A, "classes-panel");
await A.click("#classPanel [data-step='1']"); await A.waitForSelector("tr[data-session=t4].is-open"); ok(await A.isDisabled("#classPanel [data-step='1']") && (await A.inputValue("#seStudent")) === "one", "Next goes down the list, the filter stays"); await A.click("#classPanel [aria-label=Close]");
await A.selectOption("select[data-att=t4]", "Absent"); await A.waitForSelector(".toast-undo"); ok((await get("sessions/t4")).attendance.S1 === "Absent", "attendance saved"); await A.click(".toast-undo"); await has(A, "#toastContainer", "back to what it was");
{ const s = await get("sessions/t4"); ok(!s.attendance.S1 && s.reportedAt === null && s.materials === null && (await A.inputValue("select[data-att=t4]")) === "", "Undo puts attendance back: " + JSON.stringify(s)); }
await A.fill("#seStudent", ""); await A.click("[data-view=photos]"); await A.waitForSelector("[data-wall=t1] img[src^=blob]"); ok((await A.locator("[data-wall]").count()) === 2 && !(await A.isVisible("#classList")) && photos > 0, "photo wall shows the classes that have a photo"); await shot(A, "photo-wall");
await A.click("[data-wall-invalid=t2]"); await has(A, "[data-wall=t2] .pill", "Not valid"); ok((await get("sessions/t2")).proof.invalid === true, "photo refused from the wall"); await A.click(".toast-undo >> nth=-1"); await A.waitForSelector("[data-wall-invalid=t2]"); ok((await get("sessions/t2")).proof.invalid === false, "Undo accepts it again");
await A.click("[data-view=list]"); ok(await A.isVisible("tr[data-session=t1]"), "back to the list");

// 3. Teacher: next class with the last report. Student: progress first, only tests with scores
const T = await login("tea"); await T.waitForSelector("#nextClass[data-id=t4]"); { const x = await text(T, "#nextClass"); ok(x.includes("Student One") && x.includes("Last class") && x.includes("Unit 2") && x.includes("Join class"), "next class card: " + x); } await shot(T, "teacher-today");
{ const tall = () => T.evaluate(() => document.querySelector("#nextClass").offsetHeight), short = await tall(); await T.click("#lastClassMore"); const open = await tall(); await T.click("#lastClassMore"); ok(short < 280 && open > short + 100 && (await tall()) === short, `a long report from last time stays short until it is opened: ${short}, ${open}`); }
ok((await T.locator("#dayLine [data-line]").count()) === 3 && (await T.locator("#dayLine [data-line=t3].is-off").count()) === 1 && await T.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "the day on one line: every class of today, scrolling inside its card"); await T.click("#dayLine [data-line=t1]"); ok(await T.evaluate(() => !!document.activeElement.closest(".day-row[data-id=t1]")), "a class on the line leads to its row");
ok((await text(T, "[data-id=t4] .day-cycle")).includes("1 absent"), "the cycle says how many absences");
const S = await login("stu", { width: 390, height: 844 }); await S.evaluate(() => document.querySelector("[data-nav=reports]").click()); await S.waitForSelector("#progressCard"); ok((await text(S, "#progressCard")).includes("Up 10 points since the entrance test") && (await text(S, "#progressCard")).includes("10 to 12"), "progress on top: " + await text(S, "#progressCard"));
ok((await S.locator("#levelTable tbody tr").count()) === 2 && await S.evaluate(() => { const w = document.querySelector("#levelTable").parentElement; return w.scrollWidth <= w.clientWidth && document.documentElement.scrollWidth <= innerWidth; }), "level table fits a phone, no empty tests"); if (process.env.SHOTS) await S.screenshot({ path: `${process.env.SHOTS}/student-phone.png`, fullPage: true });
await A.setViewportSize({ width: 390, height: 844 }); await A.evaluate(() => document.querySelector("[data-nav=dashboard]").click()); await A.waitForSelector("[data-class=t1]"); ok(await A.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "phone: the board scrolls inside its card"); await shot(A, "overview-phone");
{ const m = await (await fetch(HOME + "/manifest.json")).json(); ok(m.icons.every((i) => fs.existsSync(path.join(ROOT, i.src))), "app icons exist"); }

ok(errors.length === 0, "no JS errors: " + errors.join(" | "));
console.log("ui pass", pass); await browser.close(); server.close(); process.exit();
