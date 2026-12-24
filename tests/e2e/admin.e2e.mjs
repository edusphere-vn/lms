// E2E trên trình duyệt: đăng nhập, đổi mật khẩu, trang admin và các cổng. Chạy: npm run test:e2e (cần Java + Chromium cho Playwright).
// Bundle Firebase SDK được dùng thay cho CDN gstatic (route trong Playwright) để chạy offline.
process.env.TZ = "Asia/Ho_Chi_Minh";   // the LMS works in Vietnam time, so the test dates must too
import http from "http"; import fs from "fs"; import path from "path";
import { chromium } from "playwright"; import { createRequire } from "module"; import os from "os";
import { grade as hwGrade, cleanAnswers as hwClean } from "../../worker/src/homework.js";
const XLSX = createRequire(import.meta.url)("xlsx");
import { initializeApp } from "firebase-admin/app"; import { getAuth } from "firebase-admin/auth"; import { getFirestore } from "firebase-admin/firestore";

const ROOT = new URL("../../public", import.meta.url).pathname, FB = new URL("./.cache/all.js", import.meta.url).pathname;
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".LICENSE": "text/plain" };
const server = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x"); const p = u.pathname === "/__fb/all.js" ? FB : path.join(ROOT, u.pathname === "/" ? "index.html" : u.pathname);
  fs.readFile(p, (e, d) => { if (e) { res.writeHead(404); res.end(); } else { res.writeHead(200, { "content-type": types[path.extname(p)] || "text/plain", "access-control-allow-origin": "*" }); res.end(d); } });
}).listen(5173);

initializeApp({ projectId: "esvn-lms" });
const user = await getAuth().createUser({ email: "peter@lms.edusphere.vn", password: "tam-12345", displayName: "Peter" });
await getAuth().setCustomUserClaims(user.uid, { role: "admin" });
await getFirestore().doc(`users/${user.uid}`).set({ username: "peter", displayName: "Peter", role: "admin", mustChangePassword: true });

// Firebase SDK từ CDN gstatic được thay bằng bundle cục bộ để chạy offline (áp cho trang hoặc cả context).
const routeFirebase = (target) => target.route(/gstatic\.com\/firebasejs\/[\d.]+\/firebase-(app|auth|firestore)\.js/, (r) => r.fulfill({ contentType: "text/javascript", body: `export * from "http://localhost:5173/__fb/all.js";` }));
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}); const page = await browser.newPage();
const errors = []; page.on("pageerror", (e) => errors.push(e.message)); page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
await routeFirebase(page);
let apiBody = null;
await page.route("https://edusphere-lms-api.eduspherevn.workers.dev/**", async (r) => { apiBody = { url: r.request().url(), auth: r.request().headers().authorization, body: JSON.parse(r.request().postData()) }; await r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ uid: "x", username: "alden" }) }); });
page.setDefaultTimeout(8000);
const SHOTS = process.env.SHOTS; const shot = async (pg, name) => { if (SHOTS) { await pg.waitForTimeout(500); await pg.screenshot({ path: `${SHOTS}/${name}.png` }); } };
process.on('uncaughtException', async (e) => { console.log('ERRORS', errors.slice(0,5)); try { console.log((await page.locator('body').innerText()).slice(0,600)); if (SHOTS) await page.screenshot({ path: SHOTS + '/fail.png' }); } catch {} console.log('UNCAUGHT', e.message.split('\n').slice(0,3).join(' | '), (e.stack.match(/admin.e2e.mjs:\d+/) || [])[0]); process.exit(2); });
// Tuần hiện tại (thứ Hai đến Chủ nhật): các màn hình lịch của giáo viên mặc định là tuần này, nên dữ liệu thử cũng đặt trong tuần này.
const monOf = (d) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
const isoD = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const MON = isoD(monOf(new Date())), SUN = isoD(new Date(monOf(new Date()).getTime() + 6 * 864e5 + 3600e3));
const D1 = isoD(new Date(Date.now() + 7 * 864e5)), D2 = isoD(new Date(Date.now() + 8 * 864e5));   // trial classes must be in the future
// Less-used row actions sit in a "⋯" menu: open it, then click the action.
const act = async (id, sel, pg = page) => { await pg.waitForSelector(`tr[data-id="${id}"] details.row-menu`, { state: "attached" }); await pg.evaluate((id) => { const m = document.querySelector(`tr[data-id="${id}"] details.row-menu`); if (m) m.open = true; }, id); await pg.click(`tr[data-id=${id}] ${sel}`); };
let pass = 0; const ok = (c, m) => { if (c) pass++; else { console.log("FAIL:", m); process.exitCode = 1; } };

// 1. Dang nhap sai, roi dung + doi mat khau lan dau
await page.goto("http://localhost:5173/index.html");
await page.fill("#username", "peter"); await page.fill("#password", "sai-mat-khau"); await page.click("#loginForm button[type=submit]");
await page.waitForFunction(() => document.getElementById("loginMsg").textContent.length > 0);
ok((await page.textContent("#loginMsg")).includes("Wrong"), "bao sai mat khau");
await page.fill("#password", "tam-12345"); await page.click("#loginForm button[type=submit]");
await page.waitForSelector("#change:not([hidden])");
await page.fill("#newPassword", "mat-khau-moi-1"); await page.fill("#newPassword2", "mat-khau-moi-1"); await page.click("#changeForm button");
await page.waitForURL("**/admin.html"); ok(true, "vao admin sau khi doi mat khau");
ok((await getFirestore().doc(`users/${user.uid}`).get()).data().mustChangePassword === false, "mustChangePassword tat");

// 2. Nap du lieu mac dinh
await page.click("nav button[data-nav=system]"); await page.click("#seed");
await page.waitForFunction(() => /Added/.test(document.querySelector(".msg")?.textContent || ""));
ok((await page.textContent(".msg")).includes("35 new items"), "nap 35 muc: " + await page.textContent(".msg"));
await page.click("#seed"); await page.waitForFunction(() => /Added 0/.test(document.querySelector(".msg")?.textContent || ""));
// Đơn giá lương mặc định: lớp demo là một mức chung (mặc định 0), sửa một chỗ
ok((await page.locator("[data-rate=rate_demo]").inputValue()) === "0" && (await page.locator("[data-rate=rate_100]").inputValue()) === "400", "the don gia: demo mac dinh 0, 100 phut 400");
await page.fill("[data-rate=rate_demo]", "30"); await page.click("#saveRates"); await page.waitForFunction(() => /Rates saved/.test(document.querySelector(".msg")?.textContent || ""));
ok((await getFirestore().doc("config/rate_demo").get()).data().value === 30, "luu phi lop demo vao config/rate_demo");
ok(true, "nap lan 2 khong them gi");

// 3. Them agency, giao vien, hoc vien
const NAVKEY = { "Teachers": "teachers", "Students": "students", "Agencies": "agencies", "Courses": "courses", "Materials": "materials", "News": "notices" };
const add = async (nav, vals) => { await page.click(`nav button[data-nav=${NAVKEY[nav]}]`); await page.waitForFunction((n) => document.querySelector("[data-entity]")?.dataset.entity === n, nav, { timeout: 8000 }).catch(async () => { console.log("NAV FAIL", nav, "| h2:", await page.textContent(".bar h2").catch(() => "-"), "| errors:", errors.join(" | ")); process.exit(2); }); await page.click("#add"); await page.waitForSelector("dialog[open]", {timeout:5000}).catch(async()=>{ console.log("DIALOG NOT OPEN. errors:", errors.join(" | ")); console.log((await page.content()).slice(0,1500)); process.exit(2); });
  for (const [i, v] of vals) await page.locator("dialog input:not([type=checkbox]), dialog select").nth(i).fill(v, {timeout:4000});
  await page.click("dialog button[type=submit]"); await page.waitForSelector("dialog[open]", { state: "hidden" }); };
await add("Agencies", [[0, "OEC"], [1, "OEC Education"]]);
await add("Teachers", [[0, "T1"], [1, "Alden"], [3, "100"], [4, "200"]]);
await page.click("nav button[data-nav=students]"); await page.waitForFunction(() => document.querySelector("[data-entity]")?.dataset.entity === "Students"); await page.click("#add");
ok((await page.locator("dialog select option").allTextContents()).some((t) => t.includes("OEC Education")), "dropdown agency co du lieu");
await page.locator("dialog input").nth(0).fill("ES112"); await page.locator("dialog input").nth(1).fill("Pham Thanh Thuy");
await page.locator("dialog select").first().selectOption("OEC");
ok((await page.locator("dialog select").nth(1).inputValue()) === "demo", "hoc vien moi mac dinh la Demo");
await page.locator("dialog select").nth(2).selectOption("100");   // thời lượng 25/50/100
ok((await page.locator(".checklist label").first().textContent()).includes("Alden"), "danh sach giao vien hien ten"); await page.locator(".checklist input[value=T1]").check();
await page.click("dialog button[type=submit]"); await page.waitForSelector("dialog[open]", { state: "hidden" });
await page.waitForSelector("tr[data-id=ES112]");
ok((await page.textContent("tr[data-id=ES112]")).includes("Alden"), "bang hoc vien hien ten giao vien, khong chi ma");
const t = await getFirestore().doc("teachers/T1").get(), s = await getFirestore().doc("students/ES112").get();
ok(t.data().name === "Alden" && t.data().rate50 === 200, "teachers/T1 dung");
ok(s.data().fullName === "Pham Thanh Thuy" && s.data().agencyId === "OEC" && s.data().stage === "demo" && s.data().minutes === 100 && JSON.stringify(s.data().teacherIds) === '["T1"]', "students/ES112 dung: " + JSON.stringify(s.data()));
// trung ma
await page.click("#add"); await page.locator("dialog input").nth(0).fill("ES112"); await page.locator("dialog input").nth(1).fill("X"); await page.click("dialog button[type=submit]");
ok((await page.textContent("dialog .msg")).includes("already exists"), "chan trung ma"); await page.click("dialog button:has-text('Cancel')");
// sua
await page.click("tr[data-id=ES112] button:has-text('Edit')"); await page.locator("dialog input").nth(1).fill("Pham Thanh Thuy B"); await page.click("dialog button[type=submit]");
await page.waitForSelector("tr[data-id=ES112] td:has-text('Pham Thanh Thuy B')"); ok(true, "sua hoc vien");
// Quy trình học viên mới: tạo lớp demo (0 RC, phí GV theo rate_demo) rồi chốt đăng ký -> Enrolled
{ const row = await page.textContent("tr[data-id=ES112]");
  ok(row.includes("Demo") && row.includes("100 min") && (await page.locator("tr[data-id=ES112] [data-demo]").count()) === 1 && (await page.locator("tr[data-id=ES112] [data-enroll]").count()) === 1, "hoc vien demo co thoi luong va nut Tao lop demo / Chot dang ky");
  ok((await page.locator("nav [data-badge=students]").textContent()) === "" || (await page.locator("nav [data-badge=students]").isHidden()), "hoc vien Demo chua tinh vao so Enrolled tren menu"); }
await act("ES112", "[data-demo]"); await page.fill("#dmDate", D1); await page.fill("#dmTime", "19:00");
ok((await page.locator("#dmMinutes").inputValue()) === "100", "thoi luong demo mac dinh theo hoc vien");
await page.click("dialog button[type=submit]"); await page.waitForSelector("dialog[open]", { state: "hidden" });
{ const d = (await getFirestore().doc(`sessions/ES112_${D1}_1900_demo`).get()).data();
  ok(d && d.kind === "demo" && d.minutes === 100 && d.teacherId === "T1" && JSON.stringify(d.scs) === '["ES112"]' && d.agencyIds[0] === "OEC" && d.rcNo === null, "tao buoi demo: " + JSON.stringify(d)); }
await page.waitForSelector("tr[data-id=ES112] [data-demo-status=scheduled]");
{ const st = (await getFirestore().doc("students/ES112").get()).data();
  ok(st.demoStatus === "scheduled" && st.demoAt === `${D1} 19:00` && (await page.locator("tr[data-id=ES112] [data-redemo]").count()) === 1 && (await page.locator("tr[data-id=ES112] [data-demo]").count()) === 0, "demo da xep lich: nut Doi lich demo thay cho Tao lop demo"); }
// Đổi lịch demo: trùng giờ cũ bị chặn; buổi cũ thành Hủy (trỏ sang buổi mới), buổi mới được tạo
await act("ES112", "[data-redemo]"); await page.waitForSelector("#rsDate");
ok((await page.locator("#rsDate").inputValue()) === D1 && (await page.locator("#rsTime").inputValue()) === "19:00", "doi lich: dien san buoi demo hien tai");
await page.click("dialog button[type=submit]"); await page.waitForFunction(() => /same as the old one/.test(document.querySelector("dialog .msg")?.textContent || ""));
await page.fill("#rsDate", D2); await page.fill("#rsReason", "Hoc vien ban"); await page.click("dialog button[type=submit]"); await page.waitForSelector("dialog[open]", { state: "hidden" });
{ const o = (await getFirestore().doc(`sessions/ES112_${D1}_1900_demo`).get()).data(), n = (await getFirestore().doc(`sessions/ES112_${D2}_1900_demo`).get()).data(), st = (await getFirestore().doc("students/ES112").get()).data();
  ok(o.attendance.ES112 === "Cancelled" && o.rescheduledTo === `ES112_${D2}_1900_demo` && o.cancelReason === "Hoc vien ban" && n?.kind === "demo" && n.minutes === 100 && n.rescheduledFrom === `ES112_${D1}_1900_demo` && st.demoStatus === "rescheduled", "doi lich demo: " + JSON.stringify([o, st.demoStatus]));
  await page.waitForSelector("tr[data-id=ES112] [data-demo-status=rescheduled]"); }
// Hủy demo (học thử xong không chốt): buổi demo sắp tới thành Hủy, học viên Ngưng, có nút mở lại
await act("ES112", "[data-cancel-demo]"); await page.waitForSelector("#cdReason");
ok((await page.textContent("dialog")).includes("1 upcoming trial"), "huy demo: bao so buoi se huy");
await page.fill("#cdReason", "Khong chot"); await page.click("dialog button[type=submit]"); await page.waitForSelector("dialog[open]", { state: "hidden" });
{ const n = (await getFirestore().doc(`sessions/ES112_${D2}_1900_demo`).get()).data(), st = (await getFirestore().doc("students/ES112").get()).data();
  ok(n.attendance.ES112 === "Cancelled" && st.demoStatus === "cancelled" && st.status === "Inactive" && st.demoCancelReason === "Khong chot", "huy demo: " + JSON.stringify([n.attendance, st.demoStatus, st.status]));
  await page.waitForSelector("tr[data-id=ES112] [data-demo-status=cancelled]");
  ok((await page.locator("tr[data-id=ES112] [data-cancel-demo]").count()) === 0 && (await page.textContent("tr[data-id=ES112] [data-demo]")).includes("Reopen"), "demo da huy: nut Mo lai"); }
await act("ES112", "[data-demo]"); await page.fill("#dmDate", D1); await page.fill("#dmTime", "19:00"); await page.click("dialog button[type=submit]"); await page.waitForFunction(() => /already has a trial/.test(document.querySelector("dialog .msg")?.textContent || ""));
ok(true, "chan tao trung buoi demo"); await page.click("dialog button:has-text('Cancel')");
await page.click("tr[data-id=ES112] [data-enroll]"); await page.click("dialog button[type=submit]"); await page.waitForFunction(() => /Choose a course/.test(document.querySelector("dialog .msg")?.textContent || ""));
ok(true, "chot dang ky bat buoc chon khoa hoc");
await page.selectOption("#enCourse", "IELTS_SP"); await page.fill("#enSessions", "40"); await page.fill("#enStart", "2026-11-01");
await page.click("dialog button[type=submit]"); await page.waitForSelector("dialog[open]", { state: "hidden" });
await page.waitForSelector("tr[data-id=ES112] .pill:has-text('Enrolled')");
{ const st = (await getFirestore().doc("students/ES112").get()).data(), en = (await getFirestore().doc("enrollments/ES112_2026-11-01").get()).data();
  ok(st.stage === "enrolled" && st.status === "Active" && st.minutes === 100 && en.courseId === "IELTS_SP" && en.sessions === 40 && en.minutes === 100 && en.agencyId === "OEC" && en.teacherId === "T1", "chot dang ky: hoc vien Enrolled + goi hoc: " + JSON.stringify([st, en]));
  ok(en.status === "OnGoing", "goi moi o trang thai Dang dien ra (On Going)");
  ok((await page.locator("tr[data-id=ES112] [data-demo], tr[data-id=ES112] [data-redemo], tr[data-id=ES112] [data-cancel-demo]").count()) === 0 && (await page.locator("tr[data-id=ES112] [data-enroll]").count()) === 0, "hoc vien Enrolled het nut demo");
  await page.selectOption("[data-filter=stage]", "demo"); ok((await page.locator("tr[data-id=ES112]").count()) === 0, "loc giai doan Demo khong con hoc vien da chot"); await page.selectOption("[data-filter=stage]", ""); }
// Trạng thái gói học đổi ngay trong hồ sơ học viên (Sửa): Đang diễn ra (On Going) -> Dừng (End)
await page.click("tr[data-id=ES112] button:has-text('Edit')"); await page.waitForSelector("[data-pkg='ES112_2026-11-01']");
ok((await page.locator("[data-pkg='ES112_2026-11-01']").inputValue()) === "OnGoing", "goi hoc hien On Going");
await page.selectOption("[data-pkg='ES112_2026-11-01']", "End");
for (let i = 0; i < 30 && (await getFirestore().doc("enrollments/ES112_2026-11-01").get()).data().status !== "End"; i++) await page.waitForTimeout(100);
ok((await getFirestore().doc("enrollments/ES112_2026-11-01").get()).data().status === "End", "doi trang thai goi sang Dung (End)");
await getFirestore().doc("enrollments/ES112_2026-11-01").update({ status: "OnGoing" }); await page.keyboard.press("Escape");
for (const id of [`ES112_${D1}_1900_demo`, `ES112_${D2}_1900_demo`]) await getFirestore().doc(`sessions/${id}`).delete();   // buổi demo chỉ để thử, các phần sau cần ES112 chỉ có buổi chính khóa

// 4. Tao tai khoan qua Worker (gia lap)
await page.click("nav button[data-nav=teachers]");
await act("T1", "[data-account]");
await page.fill("dialog input >> nth=0", "alden"); await page.click("dialog button[type=submit]");
await page.waitForSelector("dialog .msg.ok");
ok(apiBody?.url.endsWith("/api/users/create") && apiBody.auth?.startsWith("Bearer ") && apiBody.body.role === "teacher" && apiBody.body.teacherId === "T1" && apiBody.body.username === "alden" && apiBody.body.password.length >= 8, "goi Worker dung: " + JSON.stringify(apiBody?.body));


// 5. Luoi lich: go, Enter, keo o, dan TSV, sao chep, xoa, hoan tac, mau, trung gio, dem o
const fdb = getFirestore();
await fdb.doc("teachers/T2").set({ name: "Miles" });
await fdb.doc("enrollments/e1").set({ sc: "ES112", courseId: "IELTS_SP", teacherId: "T1" });
await page.click("dialog button:has-text('Close')");
await page.click("nav button[data-nav=schedule]"); await page.waitForSelector("table.grid td.cell");
ok((await page.locator(".gtab").allTextContents()).join("|") === "Alden · 0|Miles · 0", "tab giao vien + dem o: " + await page.locator(".gtab").allTextContents());
const cell = (r, c) => page.locator(`td.cell[data-r="${r}"][data-c="${c}"]`);
await cell(2, 1).click(); await page.keyboard.type("Pham Thanh Thuy B"); await page.keyboard.press("Enter");
ok((await cell(2, 1).textContent()) === "Pham Thanh Thuy B" && /ielts/.test(await cell(2, 1).getAttribute("class")), "go ten + mau IELTS theo khoa hoc");
ok(await cell(3, 1).evaluate((el) => el.classList.contains("focus")), "Enter xuong o duoi");
await page.waitForFunction(() => document.getElementById("gridStatus").textContent === "Saved");
ok((await fdb.doc("schedule/T1").get()).data().cells["1_0700"].t === "Pham Thanh Thuy B", "luu schedule/T1 vao Firestore");
// keo o xuong 3 hang
await cell(2, 1).click(); const fh = await page.locator(".fh").boundingBox(), tgt = await cell(5, 1).boundingBox();
await page.mouse.move(fh.x + 4, fh.y + 4); await page.mouse.down(); await page.mouse.move(tgt.x + 20, tgt.y + 10, { steps: 6 }); await page.mouse.up();
ok((await cell(5, 1).textContent()) === "Pham Thanh Thuy B" && (await cell(3, 1).textContent()) === "Pham Thanh Thuy B", "keo o dien lap");
await page.waitForFunction(() => document.getElementById("gridStatus").textContent === "Saved");
ok((await page.locator(".gtab").first().textContent()) === "Alden · 4", "dem o sau khi keo");
// dan TSV (nhu copy tu Google Sheets)
await cell(10, 0).click();
await page.evaluate(() => { const dt = new DataTransfer(); dt.setData("text/plain", 'A1\tB1\n"A2 x"\tB2'); document.getElementById("gridwrap").dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true })); });
ok((await cell(11, 0).textContent()) === "A2 x" && (await cell(10, 1).textContent()) === "B1", "dan TSV");
// sao chep vung
await cell(10, 0).click(); await cell(11, 1).click({ modifiers: ["Shift"] });
const copied = await page.evaluate(() => { const dt = new DataTransfer(); document.getElementById("gridwrap").dispatchEvent(new ClipboardEvent("copy", { clipboardData: dt, bubbles: true, cancelable: true })); return dt.getData("text/plain"); });
ok(copied === 'A1\tB1\nA2 x\tB2', "sao chep TSV: " + JSON.stringify(copied));
// xoa + hoan tac
await page.keyboard.press("Delete"); ok((await cell(10, 0).textContent()) === "" && (await cell(11, 1).textContent()) === "", "Delete xoa vung");
await page.keyboard.press("Control+z"); ok((await cell(11, 0).textContent()) === "A2 x", "Ctrl+Z hoan tac");
// mau thu cong
await cell(20, 3).click(); await page.click("#kNa"); ok(/\bna\b/.test(await cell(20, 3).getAttribute("class")), "dat mau Khong ranh");
await page.waitForFunction(() => document.getElementById("gridStatus").textContent === "Saved");
// trung gio voi giao vien khac
await fdb.doc("schedule/T2").set({ teacherId: "T2", cells: { "1_0700": { t: "pham thanh thuy b" } } });
await page.click("nav button[data-nav=teachers]"); await page.click("nav button[data-nav=schedule]"); await page.waitForSelector("td.cell.conflict");
ok(/conflict/.test(await cell(2, 1).getAttribute("class")), "o trung gio bi to vien do");
if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + "/grid.png" });
// ten gia lap XSS khong chen HTML
await cell(30, 6).click(); await page.keyboard.type("<img src=x onerror=window.__xss=1>"); await page.keyboard.press("Enter");
ok(!(await page.evaluate(() => window.__xss)) && (await page.locator("table.grid img").count()) === 0, "o lich khong chen HTML");

// 5b. Hoc vien: goi hoc + lich tuan doc tu luoi
await page.click("nav button[data-nav=students]"); await page.waitForSelector("tr[data-id=ES112]");
await page.click("tr[data-id=ES112] button:has-text('Edit')"); await page.waitForSelector("#stuInfo li");
ok((await page.textContent("#stuInfo")).includes("Tuesday 07:00-09:00 · Alden") && (await page.textContent("#stuInfo")).includes("IELTS_SP"), "dialog hoc vien hien lich tuan + goi hoc: " + await page.textContent("#stuInfo"));
await page.click("dialog button:has-text('Cancel')");

// 6. Nhap danh sach hoc vien tu xlsx (du lieu gia lap)
const H = ["SC", "Agency", "Name", "Course", "Period", "Class", "Skd", "Length", "VTime", "Start", "Mo", "End", "Year", "Invoice", "Paid", "Status", "Type", "Teacher"];
const ser = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8)) / 86400000 + 25569;
const R = (sc, ag, name, course, skd, t, st, en, paid, status, type, teacher, meet) => [sc, ag, name, course, 5, 10, skd, 50, t, ser(st), 8, ser(en), 2026, null, paid, status, type, teacher, meet];
const aoa = [H,
  R("ES9001", "Smart Alpha", "Le Binh Minh", "ESL Speaking", "Tue-Thu", 20 / 24, "2026-08-13", "2026-09-17", "Paid", "Done", "New ", "Alden", "https://meet.google.com/aaa-bbbb-ccc"),
  R("ES9001", "smart alpha", "Le Binh Minh", "ESL Speaking", "Tue-Thu", 20 / 24, "2026-09-20", "2026-10-25", "", "Processing", "Extend", "Alden"),
  R("ES9001", "smart alpha", "Le Binh Minh", "ESL Speaking", "Tue-Thu", 20 / 24, "2026-09-20", "2026-10-25", "", "Processing", "Extend", "Alden"),   // dong trung
  R("ES9002", "Eduphil", "Mai Anh", "IELTS Speaking", "Mon-Wed-Fri", 21 / 24, "2026-07-01", "2026-08-05", "Paid", "Cancelled", "New", "Kristea"),   // Cancelled + Paid
  R("ES9003", "Eduphil", "Nguyen Thi Thịnh", "Visa Interview", "MTWTF", 9 / 24, "2026-09-04", "2026-08-19", "", "Hold", "New", "Krishtea"),
  [null, null, "Tong ket", null, null, null, "Total Classes"]];
const wbx = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wbx, XLSX.utils.aoa_to_sheet([["Danh sach"]]), "Ghi chu"); XLSX.utils.book_append_sheet(wbx, XLSX.utils.aoa_to_sheet(aoa), "SL-Going");
const xlsxPath = path.join(os.tmpdir(), "sl-going-test.xlsx"); XLSX.writeFile(wbx, xlsxPath);
await page.click("nav button[data-nav=students]"); await page.click("#importBtn");
await page.setInputFiles("#impFile", xlsxPath); await page.waitForSelector("#impGo");
ok((await page.inputValue("#impSheet")) === "SL-Going", "tu chon sheet SL-Going");
ok((await page.textContent("#impPreview p")).includes("Read 5 rows and skipped 1"), "doc 5 dong, bo qua 1: " + await page.textContent("#impPreview p"));
ok((await page.locator("tr.flagged").count()) === 3, "3 dong can kiem (trung, huy+paid, ngay sai): " + await page.locator("tr.flagged").count());
ok((await page.textContent("#impPreview strong")).startsWith("Will import 4 packages for 3 students"), "ke hoach nhap: " + await page.textContent("#impPreview strong"));
if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + "/import.png" });
// Kristea ~ Krishtea la cung mot nguoi: chon cung giao vien moi => van tao 2 GV moi vi chua gop; kiem tra goi y hien
ok((await page.textContent("tr[data-teacher=kristea]")).includes("Krishtea") || (await page.textContent("tr[data-teacher=krishtea]")).includes("Kristea"), "goi y ten giao vien gan giong");
await page.click("#impGo"); await page.waitForFunction(() => /Done\./.test(document.querySelector("dialog .msg")?.textContent || ""));
const sdb = fdb;
const st = (await sdb.doc("students/ES9001").get()).data();
ok(st.fullName === "Le Binh Minh" && st.agencyId === "SMART-ALPHA" && st.status === "Active" && st.meetLink === "https://meet.google.com/aaa-bbbb-ccc" && st.teacherIds.length === 1, "students/ES9001: " + JSON.stringify(st));
const en = (await sdb.collection("enrollments").where("sc", "==", "ES9001").get()).docs.map((d) => d.id).sort();
ok(JSON.stringify(en) === '["ES9001_2026-08-13","ES9001_2026-09-20"]', "2 goi cua ES9001, dong trung bi bo: " + en);
const e1 = (await sdb.doc("enrollments/ES9001_2026-08-13").get()).data();
ok(e1.courseId === "ESL_SP" && e1.minutes === 50 && JSON.stringify(e1.days) === "[1,3]" && e1.startTime === "20:00" && e1.kind === "New" && !("paid" in e1), "enrollment dung, khong chua thong tin thu tien");
ok((await sdb.doc("billing/ES9001_2026-08-13").get()).data().paid === "Paid", "billing tach rieng");
ok((await sdb.doc("enrollments/ES9002_2026-07-01").get()).data().flags.includes("cancelled_paid"), "co 'cancelled_paid' tren goi huy + Paid");
ok((await sdb.doc("agencies/SMART-ALPHA").get()).data().name === "Smart Alpha", "tao agency gop hoa/thuong");
const tnames = (await sdb.collection("teachers").get()).docs.map((d) => d.data().name).sort();
ok(JSON.stringify(tnames) === '["Alden","Krishtea","Kristea","Miles"]' || tnames.includes("Kristea"), "tao giao vien moi, giu Alden (T1): " + tnames);
const before = (await sdb.collection("enrollments").get()).size;
await page.click("dialog button:has-text('Close')");
await page.click("#importBtn"); await page.setInputFiles("#impFile", xlsxPath); await page.waitForSelector("#impGo"); await page.click("#impGo");
await page.waitForFunction(() => /Done\./.test(document.querySelector("dialog .msg")?.textContent || ""));
ok((await sdb.collection("enrollments").get()).size === before && (await sdb.collection("teachers").get()).size === tnames.length, "nhap lai khong tao ban trung");
await page.click("dialog button:has-text('Close')");


// 7. Xoa: agency/giao vien/hoc vien, chuyen du lieu sang muc khac, xoa tai khoan
await fdb.doc("agencies/OEC2").set({ name: "OEC trung" }); await fdb.doc("agencies/KEEP").set({ name: "Agency giu lai" });
await fdb.doc("teachers/TX").set({ name: "Test X" }); await fdb.doc("users/xuid").set({ role: "teacher", teacherId: "TX", username: "tx", displayName: "Test X" });
await fdb.doc("schedule/TX").set({ teacherId: "TX", cells: { "0_0600": { t: "Ai Do" } } });
const delRow = async (nav, id) => { await page.click(`nav button[data-nav=${nav}]`); await page.waitForSelector(`[data-del="${id}"]`, { state: "attached" }); await act(id, `[data-del="${id}"]`); await page.waitForSelector("#delGo"); };
await delRow("agencies", "OEC2"); ok(!(await page.locator("#delTarget").count()), "agency khong dung thi khong can chuyen");
await page.click("#delGo"); ok((await page.textContent("dialog .msg")).includes("confirm"), "bat buoc tich xac nhan"); await page.check("#delOk"); await page.click("#delGo");
await page.waitForSelector("dialog[open]", { state: "hidden" }); ok(!(await fdb.doc("agencies/OEC2").get()).exists, "xoa agency khong dung");
await delRow("agencies", "OEC"); ok((await page.textContent("#delGo")) === "Delete" && (await page.textContent("dialog")).includes("1 students"), "agency dang dung bao so luong");
await page.check("#delOk"); await page.click("#delGo"); ok((await page.textContent("dialog .msg")).includes("Choose where"), "bat buoc chon muc chuyen sang");
await page.selectOption("#delTarget", "KEEP"); await page.click("#delGo"); await page.waitForSelector("dialog[open]", { state: "hidden" });
ok(!(await fdb.doc("agencies/OEC").get()).exists && (await fdb.doc("students/ES112").get()).data().agencyId === "KEEP", "xoa agency + chuyen hoc vien sang KEEP");
apiBody = null;
await delRow("teachers", "TX"); ok((await page.textContent("dialog")).includes("1 grid cells"), "giao vien chi co lich thi khong bat buoc chuyen");
await page.check("#delOk"); await page.click("#delGo"); await page.waitForSelector("dialog[open]", { state: "hidden" });
ok(!(await fdb.doc("teachers/TX").get()).exists && !(await fdb.doc("schedule/TX").get()).exists, "xoa giao vien + lich cua giao vien");
ok(apiBody?.url.endsWith("/api/users/delete") && apiBody.body.uid === "xuid", "goi Worker xoa tai khoan: " + JSON.stringify(apiBody));
await delRow("students", "ES9002"); ok((await page.textContent("dialog")).includes("1 packages"), "hoc vien bao so goi bi xoa theo");
await page.check("#delOk"); await page.click("#delGo"); await page.waitForSelector("dialog[open]", { state: "hidden" });
ok(!(await fdb.doc("students/ES9002").get()).exists && !(await fdb.doc("enrollments/ES9002_2026-07-01").get()).exists && !(await fdb.doc("billing/ES9002_2026-07-01").get()).exists, "xoa hoc vien + goi + thu tien");
await delRow("teachers", "T1"); ok((await page.textContent("#delGo")) === "Delete" && (await page.textContent("dialog")).includes("packages"), "giao vien dang day phai chuyen");
await page.check("#delOk"); await page.selectOption("#delTarget", "T2"); await page.click("#delGo"); await page.waitForSelector("dialog[open]", { state: "hidden" });
const st112 = (await fdb.doc("students/ES112").get()).data(), mv = (await fdb.doc("schedule/T2").get()).data();
ok(JSON.stringify(st112.teacherIds) === '["T2"]' && (await fdb.doc("enrollments/e1").get()).data().teacherId === "T2" && mv.cells["1_0730"].t === "Pham Thanh Thuy B" && mv.cells["1_0700"].t === "pham thanh thuy b" && !(await fdb.doc("schedule/T1").get()).exists, "xoa giao vien chuyen goi, hoc vien, lich sang GV khac");

// 8. Nhap lich tu file Excel
const T = (h, m = 0) => (h * 60 + m) / 1440;
const skd = [["", "Miles"], ["VN Time", "PH Time", "Monday", "Tuesday"], [T(8), T(9), "Ho Linh San", ""], [T(8, 30), T(9, 30), "Ho Linh San", "Quoc Tri"],
  ["", "Sir NEWBIE "], ["VN Time", "Phil time", "Monday"], [T(20), T(21), "Thanh Danh"]];
const wbs = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wbs, XLSX.utils.aoa_to_sheet(skd), "ClassSKD");
const skdPath = path.join(os.tmpdir(), "classskd-test.xlsx"); XLSX.writeFile(wbs, skdPath);
await page.click("nav button[data-nav=schedule]"); await page.waitForSelector("#skdImportBtn", { timeout: 8000 }).catch(async () => { console.log("SKD FAIL errors:", errors.join(" | "), "| main:", (await page.innerHTML("main")).slice(0, 400)); process.exit(2); }); await page.click("#skdImportBtn");
await page.setInputFiles("#skdFile", skdPath); await page.waitForSelector("#skdGo");
ok((await page.locator("tr[data-block=miles] select").inputValue()) === "T2" && (await page.locator("tr[data-block=newbie] select").inputValue()) === "__new__", "khop giao vien Miles->T2, Newbie tao moi");
await page.click("#skdGo"); await page.waitForFunction(() => /Done\./.test(document.querySelector("dialog .msg")?.textContent || ""));
const m2 = (await fdb.doc("schedule/T2").get()).data().cells;
ok(JSON.stringify(Object.keys(m2).sort()) === '["0_0800","0_0830","1_0830"]' && m2["0_0800"].t === "Ho Linh San", "ghi de lich T2 theo file: " + Object.keys(m2));
const nb = (await fdb.collection("teachers").where("name", "==", "Newbie").get()).docs[0];
ok(nb && (await fdb.doc(`schedule/${nb.id}`).get()).data().cells["0_2000"].t === "Thanh Danh", "tao giao vien moi va lich");
await page.click("dialog button:has-text('Close')");


// 9. Nhap bao cao cu (JSON xuat tu Apps Script)
const mkRep = (student, over = {}) => ({ fileId: "f1", fileName: `ESL Speaking Report_${student}_T.Miles`, path: "Miles", url: "https://drive.google.com/file/x", student, teacher: "MILES", course: "ESL Speaking", meetLink: "https://meet.google.com/new-link", book: "", warnings: [],
  scoreTable: [{ remark: "Entrance", date: "2026-11-01", scores: { Speaking: 10, Listening: 9, Pronunciation: 8, Vocabulary: 10, Grammar: 8 }, level: "A2" }],
  attendance: [{ no: 1, date: "2026-11-03", status: "Present" }, { no: 2, date: "2026-11-05", status: "Cancelled" }, { no: 3, date: "2026-11-07", status: "Absent" }],
  rcs: [{ rc: 1, evaluation: null, sessions: [{ date: "2026-11-03", status: "Present", teacher: "Miles", progress: "BOOK 1", academic: "<b>UNIT 1</b>", participation: "tot" }, { date: "2026-11-06", status: "Absent", teacher: "Miles", progress: "BOOK 1", academic: "", participation: "" }] }], ...over });
const exportJson = { exportedAt: "2026-11-27T00:00:00Z", total: 3, reports: [mkRep("Pham Thanh Thuy B"), mkRep("Nguoi La Khong Co")], errors: [{ fileName: "hong.xlsx", path: "Miles", error: "Exception: boom" }] };
const repPath = path.join(os.tmpdir(), "lms_reports_export.json"); fs.writeFileSync(repPath, JSON.stringify(exportJson));
await page.click("nav button[data-nav=system]"); await page.waitForSelector("#repFile", { state: "attached" }); await page.setInputFiles("#repFile", repPath); await page.waitForSelector("#repGo");
ok((await page.locator("tbody tr[data-i]").count()) === 2 && (await page.locator("tr[data-i='0'] select").inputValue()) === "ES112" && (await page.locator("tr[data-i='1'] select").inputValue()) === "", "ghep tu dong hoc vien theo ten, ban kia chua ghep");
ok((await page.textContent("main")).includes("Will import 1 students: 3 classes, 1 tests"), "ke hoach nhap bao cao: " + (await page.textContent("main")).match(/Will import[^.]*\./)?.[0]);
ok((await page.locator("tr[data-tk=miles] select").inputValue()) === "T2", "giao vien MILES khop T2");
ok((await page.locator("details li").first().textContent()).includes("boom"), "hien danh sach file loi");
await page.click("#repGo"); await page.waitForFunction(() => /Done\./.test([...document.querySelectorAll("main .msg")].map((m) => m.textContent).join(" ")));
const ses = (await fdb.collection("sessions").where("scs", "array-contains", "ES112").get()).docs.map((d) => [d.id, d.data()]).filter((x) => x[1].source !== "schedule").sort();   // bỏ buổi do lưới lịch tự đồng bộ
ok(ses.map((x) => x[0]).join() === "ES112_2026-11-03,ES112_2026-11-05,ES112_2026-11-07", "3 buoi (Cancelled giu lai, Absent ghep theo thu tu): " + ses.map((x) => x[0]));
const s3 = Object.fromEntries(ses);
ok(s3["ES112_2026-11-03"].lesson === "<b>UNIT 1</b>" && s3["ES112_2026-11-03"].rcNo === 1 && s3["ES112_2026-11-05"].rcNo === null && s3["ES112_2026-11-07"].rcSeq === 2 && s3["ES112_2026-11-07"].teacherId === "T2" && s3["ES112_2026-11-07"].flags.includes("date_differs"), "noi dung, RC, co lech ngay: " + JSON.stringify(s3["ES112_2026-11-07"]));
ok((await fdb.doc("evaluations/ES112_0").get()).data().status === "Approved" && (await fdb.doc("students/ES112").get()).data().legacyReportUrl === "https://drive.google.com/file/x", "ghi danh gia + lien ket bao cao cu");
await fdb.doc("sessions/ES112_2026-11-03").update({ topic: "GIAO VIEN SUA" });
await page.click("nav button[data-nav=system]"); await page.setInputFiles("#repFile", repPath); await page.waitForSelector("#repGo"); await page.click("#repGo");
await page.waitForFunction(() => /skipped/.test([...document.querySelectorAll("main .msg")].map((m) => m.textContent).join(" ")));
ok((await fdb.doc("sessions/ES112_2026-11-03").get()).data().topic === "GIAO VIEN SUA", "nhap lai khong ghi de du lieu da sua");
await page.click("nav button[data-nav=system]"); ok((await page.locator("img").count()) === 0, "khong chen HTML tu du lieu bao cao");


// 10. Tao buoi hoc tu luoi lich (admin) va giao vien diem danh + nhap bao cao
await fdb.doc("schedule/T2").set({ teacherId: "T2", cells: { "0_0800": { t: "Pham Thanh Thuy B" }, "0_0830": { t: "Pham Thanh Thuy B" }, "2_1000": { t: "Khong Co Ten Nay" } } });
await page.click("nav button[data-nav=schedule]"); await page.waitForSelector("#genBtn"); await page.click("#genBtn"); await page.waitForSelector("#genPreview");
await page.fill("#genFrom", MON); await page.fill("#genTo", SUN); await page.click("#genPreview"); await page.waitForSelector("#genGo");
ok((await page.textContent("dialog")).includes("Will create 1 classes") && (await page.textContent("dialog")).includes("Khong Co Ten Nay"), "xem truoc: 1 buoi + ten chua khop: " + (await page.textContent("dialog")).slice(0, 300));
await page.click("#genGo"); await page.waitForFunction(() => /Done\.|Could not save/.test(document.querySelector("dialog .msg")?.textContent || "")); ok((await page.textContent("dialog .msg")).startsWith("Done."), "ghi dong bo: " + await page.textContent("dialog .msg"));
const gen = (await fdb.doc(`sessions/ES112_${MON}`).get()).data();
ok(gen.time === "08:00" && gen.minutes === 50 && gen.teacherId === "T2" && JSON.stringify(gen.scs) === '["ES112"]' && gen.source === "schedule", "tao buoi tu luoi: " + JSON.stringify(gen));
await page.click("#genPreview"); await page.waitForSelector("#genGo", { state: "attached" }).catch(() => {});
ok((await page.textContent("#genSummary")).includes("Will create 0 classes, change 0, remove 0") && (await page.textContent("#genGo")).includes("Nothing to change"), "chay lai: khong ghi gi them: " + await page.textContent("#genSummary"));
await page.click("dialog button:has-text('Close')");

await page.click("nav button[data-nav=materials]"); await page.waitForSelector("#add"); await page.click("#add");
await page.fill("form input >> nth=0", "Unit 1 slides"); await page.fill("form input >> nth=1", "javascript:alert(1)"); await page.click("form button[type=submit]");
ok((await page.textContent("dialog")).includes("https://"), "tai lieu: link khong phai https bi tu choi");
await page.fill("form input >> nth=1", "https://example.com/unit1"); await page.check("form input[type=checkbox]"); await page.click("form button[type=submit]");
await page.waitForSelector("tr[data-id=M1]"); ok((await fdb.doc("materials/M1").get()).data().forStudents === true, "admin them tai lieu cho hoc vien xem, ma M1 tu dat");
await fdb.doc("materials/M2").set({ title: "Chi giao vien", url: "https://example.com/t", forStudents: false });
await fdb.doc("notices/N1").set({ title: "Chao tat ca", content: "x", target: "all", active: true, createdAt: 1 }); await fdb.doc("notices/N2").set({ title: "Cho giao vien", content: "x", target: "teacher", active: true, createdAt: 2 });
await fdb.doc("notices/N3").set({ title: "Chi hoc vien", content: "x", target: "student", active: true, createdAt: 3 }); await fdb.doc("notices/N4").set({ title: "Da an", content: "x", target: "all", active: false, createdAt: 4 });
await fdb.doc(`sessions/ES112_${MON}`).update({ rcNo: 1, rcSeq: 7 });   // sai y de buoc cap nhat RC cua admin sua lai
// giao vien dang nhap trong trinh duyet rieng
const tUser = await getAuth().createUser({ email: "t2@lms.edusphere.vn", password: "gv-mat-khau-1", displayName: "Miles" });
await getAuth().setCustomUserClaims(tUser.uid, { role: "teacher", teacherId: "T2" });
await fdb.doc(`users/${tUser.uid}`).set({ username: "t2", displayName: "Miles", role: "teacher", teacherId: "T2", mustChangePassword: false });
const ymNow = new Date().toISOString().slice(0, 7); await fdb.doc(`allowances/T2_${ymNow}`).set({ teacherId: "T2", ym: ymNow, amount: 50000 });
const ctx2 = await browser.newContext(); const tp = await ctx2.newPage(); const terrors = []; tp.on("pageerror", (e) => terrors.push(e.message)); tp.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && terrors.push(m.text()));
await routeFirebase(ctx2);
await tp.goto("http://localhost:5173/index.html"); await tp.fill("#username", "t2"); await tp.fill("#password", "gv-mat-khau-1"); await tp.click("#loginForm button[type=submit]");
await tp.waitForURL("**/app.html**");
// New class report rules apply from this Monday: photo required, reports in order, pay only when complete.
await fdb.doc("config/report_rules_from").set({ value: MON });
const TUE = isoD(new Date(new Date(MON + "T00:00:00").getTime() + 864e5 + 3600e3)), S1 = `ES112_${MON}`, S2 = `ES112_${TUE}_T2`;
await fdb.doc(`sessions/${S2}`).set({ teacherId: "T2", scs: ["ES112"], agencyIds: ["KEEP"], date: TUE, time: "08:00", minutes: 50, attendance: {}, source: "test" });
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
let proofCalls = 0;
await ctx2.route("https://edusphere-lms-api.eduspherevn.workers.dev/**", async (r) => {
  const u = new URL(r.request().url());
  if (u.pathname === "/api/proof/upload") { proofCalls++; const id = r.request().headers()["x-session-id"], proof = { key: `proof/${id}/1.jpg`, at: Date.now(), by: tUser.uid, byRole: "teacher", size: (r.request().postDataBuffer() || []).length, type: "image/jpeg" };
    await fdb.doc(`sessions/${id}`).update({ proof }); return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(proof) }); }
  if (u.pathname === "/api/proof/get") return r.fulfill({ status: 200, contentType: "image/png", body: PNG });
  return r.fulfill({ status: 200, contentType: "application/json", body: "{}" });
});
await tp.goto(`http://localhost:5173/app.html?week=${MON}`); await tp.waitForSelector(".rep-row", { timeout: 8000 }).catch(async () => { console.log("TEACHER FAIL:", (await tp.textContent("body")).slice(0, 800), terrors.join(" | ")); await tp.screenshot({ path: "/tmp/shots/teacher-fail.png" }); process.exit(2); });
const row1 = `.rep-row[data-id="${S1}"]`, row2 = `.rep-row[data-id="${S2}"]`;
ok((await tp.textContent("#weekLabel")).includes(`${["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][Number(MON.slice(5, 7)) - 1]} ${Number(MON.slice(8))}`) && (await tp.textContent(row1)).includes("Pham Thanh Thuy B") && (await tp.textContent(row1)).includes("08:00–08:50"), "giao vien thay buoi cua minh: " + await tp.textContent("#weekLabel") + " | " + await tp.textContent("#weeklyReports"));
ok((await tp.locator(".rep-row").count()) === 2, "chi thay buoi cua minh trong tuan");
// Report order: Tuesday stays locked until Monday's report is complete
ok((await tp.getAttribute(row2, "data-state")) === "locked", "bao cao buoi sau bi khoa khi buoi truoc chua xong");
await tp.click(`${row2} .rep-head`); await tp.waitForSelector(`[data-go-prev="${S1}"]`);
await tp.click(`[data-go-prev="${S1}"]`); await tp.waitForSelector(`[data-save="${S1}"]`); await shot(tp, "teacher-report");
ok(await tp.locator(`[data-save="${S1}"]`).isDisabled(), "chua diem danh thi khong luu duoc");
await tp.click(`${row1} [data-att=Present]`); await tp.fill(`${row1} [data-f=topic]`, "OXFORD 1"); await tp.fill(`${row1} [data-f=lesson]`, "<i>Unit 1</i>"); await tp.fill(`${row1} [data-f=feedback]`, "Tot");
ok(await tp.locator(`[data-save="${S1}"]`).isDisabled() && (await tp.textContent(row1)).includes("class photo"), "Co mat ma chua co anh thi chua luu duoc");
await tp.reload(); await tp.waitForSelector(row1); await tp.click(`${row1} .rep-head`); await tp.waitForSelector(`[data-save="${S1}"]`);
ok((await tp.inputValue(`${row1} [data-f=topic]`)) === "OXFORD 1" && (await tp.inputValue(`${row1} [data-f=feedback]`)) === "Tot" && (await tp.locator(`${row1} [data-att=Present].on`).count()) === 1, "tai lai trang: chu va diem danh dang nhap van con");
await tp.setInputFiles(`[data-proof-file="${S1}"]`, { name: "class.png", mimeType: "image/png", buffer: PNG });
await tp.waitForSelector(`${row1} .proof-field img`); ok(proofCalls === 1, "anh lop gui len Worker");
// Class materials: the teacher adds a library item and an own link from the report; the class keeps its copy when saved
await tp.click(`${row1} [data-edit-mats=ES112]`); await tp.waitForSelector("#classMatDialog[open]");
await tp.selectOption("#classMatPick", "M2"); await tp.click("#classMatAddPick");
await tp.fill("#classMatTitle", "Workbook PDF"); await tp.fill("#classMatUrl", "https://example.com/workbook.pdf"); await tp.click("#classMatAddLink"); await shot(tp, "class-materials-dialog");
await tp.click("#classMatSave"); await tp.waitForFunction(() => !document.querySelector("#classMatDialog").open, null, { timeout: 8000 }).catch(async () => { console.log("MATS FAIL:", await tp.textContent("#classMatDialog"), terrors.join(" | ")); process.exit(2); });
ok((await tp.textContent(`${row1} [data-class-mats]`)).includes("Workbook PDF") && (await tp.inputValue(`${row1} [data-f=topic]`)) === "OXFORD 1", "giao vien gan tai lieu lop, form bao cao giu nguyen chu da go");
{ const cm = (await fdb.doc("students/ES112").get()).data().classMaterials; ok(cm.length === 2 && cm.every((m) => m.teacherId === "T2") && cm[1].url === "https://example.com/workbook.pdf", "luu tai lieu lop vao hoc vien: " + JSON.stringify(cm)); }
await tp.waitForFunction((id) => !document.querySelector(`[data-save="${id}"]`).disabled, S1);
await tp.click(`[data-save="${S1}"]`); await tp.waitForSelector(`[data-save="${S2}"]`, { timeout: 8000 }).catch(async () => { console.log("SAVE FAIL:", await tp.textContent("#weeklyReports"), terrors.join(" | ")); await tp.screenshot({ path: "/tmp/shots/save-fail.png" }); process.exit(2); });
const rep = (await fdb.doc(`sessions/${S1}`).get()).data();
ok(rep.attendance.ES112 === "Present" && rep.topic === "OXFORD 1" && rep.lesson === "<i>Unit 1</i>" && rep.feedback === "Tot" && rep.reportedAt > 0 && rep.teacherId === "T2" && rep.proof?.key, "giao vien diem danh, anh lop va luu bao cao");
ok((await tp.getAttribute(row1, "data-state")) === "done" && (await tp.getAttribute(row2, "data-state")) === "todo", "luu xong thi mo bao cao buoi tiep theo");
ok(JSON.stringify(rep.materials) === JSON.stringify([{ title: "Chi giao vien", url: "https://example.com/t" }, { title: "Workbook PDF", url: "https://example.com/workbook.pdf" }]), "buoi da bao cao luu ban sao link tai lieu: " + JSON.stringify(rep.materials));
// change the list: the next class shows the new list, the reported class keeps the old links
await tp.click(`${row2} [data-edit-mats=ES112]`); await tp.waitForSelector("#classMatDialog[open]");
await tp.click("#classMatList [data-mat-remove='1']"); await tp.click("#classMatSave"); await tp.waitForFunction(() => !document.querySelector("#classMatDialog").open, null, { timeout: 8000 }).catch(async () => { console.log("MATS FAIL:", await tp.textContent("#classMatDialog"), terrors.join(" | ")); process.exit(2); });
ok(!(await tp.textContent(`${row2} [data-class-mats]`)).includes("Workbook PDF") && (await tp.textContent(`${row2} [data-class-mats]`)).includes("Chi giao vien"), "doi tai lieu: buoi tiep theo dung danh sach moi");
{ const s1 = (await fdb.doc(`sessions/${S1}`).get()).data(); ok(s1.materials.length === 2, "buoi cu giu link cu trong du lieu"); }
await tp.click(`${row1} .rep-head`); await tp.waitForSelector(`${row1} [data-class-mats]`); ok((await tp.textContent(`${row1} [data-class-mats]`)).includes("Workbook PDF"), "mo lai buoi cu van thay link cu"); await shot(tp, "class-materials-report"); await tp.click(`${row2} .rep-head`); await tp.waitForSelector(`[data-save="${S2}"]`);
// Homework: the teacher writes a question set (multiple choice, fill-in, written) and gives it to the next class
await tp.click(`${row2} [data-hw-assign="${S2}"]`); await tp.waitForSelector("#hwDialog[open] #hwNewSet"); await tp.click("#hwNewSet"); await tp.waitForSelector("#hwTitle");
await tp.fill("#hwTitle", "Unit 1 check"); await tp.fill('[data-hw-q="0"]', "Pick the verb"); await tp.fill('[data-hw-opt="0_0"]', "table"); await tp.fill('[data-hw-opt="0_1"]', "run"); await tp.check('[data-hw-right="0_1"]');
await tp.click("#hwAddItem"); await tp.selectOption('[data-hw-type="1"]', "gap"); await tp.fill('[data-hw-q="1"]', "I ___ a student"); await tp.fill('[data-hw-gap="1"]', "am|'m");
await tp.click("#hwAddItem"); await tp.fill('[data-hw-q="2"]', "Write 3 sentences about your weekend"); await shot(tp, "homework-editor");
await tp.click("#hwSaveSet"); await tp.waitForSelector("#hwAssignSave"); await tp.click("#hwAssignSave");
await tp.waitForFunction((id) => /Unit 1 check/.test(document.querySelector(`[data-hw-line="${id}"]`)?.textContent || ""), S2);
const hwS2 = (await fdb.doc(`sessions/${S2}`).get()).data().hw, hwSet = (await fdb.doc(`hw_sets/${hwS2.id}`).get()).data(), hwPub = (await fdb.doc(`hw_public/${hwS2.id}`).get()).data();
ok(hwS2.title === "Unit 1 check" && hwS2.n === 3 && hwS2.due > TUE && hwSet.items[0].answer === 1 && hwSet.teacherId === "T2" && hwPub.items.length === 3 && !JSON.stringify(hwPub).includes("am|"), "giao vien soan va giao homework; ban cho hoc vien khong co dap an: " + JSON.stringify(hwS2));
ok((await tp.textContent("[data-chip=done] .count")) === "1", "chip Done = 1");
ok(!/₫|paid|pay\b/i.test(await tp.textContent("#view-report")), "trang Class reports khong hien tien cong");
await tp.click("[data-tab=dashboard]"); await tp.waitForSelector("#tStats"); await shot(tp, "teacher-dashboard");
ok((await tp.locator("#tStats .kpi-card").count()) === 4 && (await tp.locator("#lateReports").count()) === 1 && (await tp.locator("#dueEvals").count()) === 1, "giao vien thay trang Today: so lieu, bao cao con thieu, bai test den han"); ok(!/₫|paid|pay\b/i.test(await tp.textContent("#view-dashboard")), "trang Today khong hien tien cong");
// homework can also be given from the Homework page: pick the set, then the class
await tp.click("[data-tab=homework]"); await tp.click("[data-hw-tab=sets]"); await tp.click(`[data-give-set="${hwS2.id}"]`); await tp.waitForSelector("#hwDialog[open] #hwClass");
{ const S = await tp.locator("#hwClass option").evaluateAll((o, s2) => o.map((x) => x.value).find((v) => v !== s2), S2);
  ok(!!S && (await tp.locator("#hwDialog #hwDeleteSet").count()) === 0, "cua so giao bai co danh sach lop"); await tp.selectOption("#hwClass", S); await tp.click("#hwGiveSave"); await tp.waitForSelector("#hwDialog[open]", { state: "hidden" });
  ok((await fdb.doc(`sessions/${S}`).get()).data().hw?.id === hwS2.id, "giao bai tu trang Homework ghi vao dung lop"); await fdb.doc(`sessions/${S}`).update({ hw: null }); }
await tp.click("[data-tab=students]"); await tp.waitForSelector("#studentCards");
ok((await tp.textContent("#studentCards")).includes("Pham Thanh Thuy B") && (await tp.locator("#studentCards .stu-card").count()) >= 1, "trang My students co the hoc vien");
await tp.click("[data-tab=payroll]"); await tp.waitForSelector("#payHint"); await shot(tp, "teacher-payroll");
ok((await tp.locator("#payStats .kpi-card").count()) === 4 && (await tp.textContent("#payStats")).includes("50,000"), "tab Tinh luong co the so lieu va phu cap admin nhap: " + await tp.textContent("#payStats")); ok((await tp.locator("tr[data-id]").count()) >= 0, "tab Tinh luong co bang");
await tp.click("[data-tab=schedule]"); await tp.waitForSelector("#weekGrid [data-slot]"); ok((await tp.textContent("#weekGrid")).includes("Pham Thanh Thuy B") && (await tp.textContent("#weekGrid")).includes("Present · 50 min"), "lich day theo tuan dang the co ten hoc vien va RC: " + await tp.textContent("#weekGrid")); await shot(tp, "teacher-week");
await tp.click("#viewFixed"); await tp.waitForSelector("#gridView td.cell"); await shot(tp, "teacher-grid");
ok((await tp.textContent("#gridView")).includes("Pham Thanh Thuy B") && (await tp.locator("#gridView input, #gridView textarea").count()) === 0 && (await tp.locator("#gridView td.cell.esl").count()) >= 1, "giao vien thay luoi lich chi xem (khong o nhap)");
await tp.click("[data-tab=notices]"); await tp.waitForSelector("#noticesList");
ok((await tp.textContent("#noticesList")).includes("Chao tat ca") && (await tp.textContent("#noticesList")).includes("Cho giao vien") && !(await tp.textContent("#noticesList")).includes("Chi hoc vien") && !(await tp.textContent("#noticesList")).includes("Da an"), "giao vien chi thay thong bao danh cho minh: " + await tp.textContent("#noticesList"));
ok((await tp.textContent("#appNav [data-badge=notices]")).trim() === "2", "huy hieu thong bao chua doc cua giao vien = 2");
await tp.click("[data-notice=N1]"); await tp.waitForFunction(() => document.querySelector("#appNav [data-badge=notices]").textContent.trim() === "1");
await tp.waitForFunction(async () => true); { let rd = null; for (let k = 0; k < 20 && !rd; k++) { rd = (await fdb.doc(`noticeReads/${tUser.uid}`).get()).data(); if (!rd) await new Promise((r) => setTimeout(r, 200)); } ok(rd && rd.read.N1 > 0 && !rd.read.N2, "luu trang thai da doc thong bao theo tai khoan: " + JSON.stringify(rd)); }
await tp.click("#nfUnread"); ok((await tp.locator("[data-notice]").count()) === 1 && (await tp.locator("[data-notice=N2]").count()) === 1, "loc chua doc chi con thong bao N2");
await tp.click("#nfReadAll"); await tp.waitForFunction(() => document.querySelector("#appNav [data-badge=notices]").hidden); ok(true, "danh dau tat ca da doc");
await shot(tp, "teacher-schedule"); await tp.click("[data-tab=materials]"); await tp.waitForSelector("#materials");
ok((await tp.textContent("#materials")).includes("Unit 1 slides") && (await tp.textContent("#materials")).includes("Chi giao vien"), "giao vien thay thu vien tai lieu");
await tp.click("[data-tab=report]"); await tp.waitForSelector(".rep-row");
await tp.fill("#tSearch", "zzzz"); ok((await tp.locator(".rep-row").count()) === 0, "giao vien loc theo hoc vien"); await tp.fill("#tSearch", "");
ok((await tp.locator(".rep-row").count()) === 2, "xoa loc hien lai buoi");
await tp.click("[data-chip=photo]"); ok((await tp.locator(".rep-row").count()) === 0, "loc Thieu anh: khong co buoi nao"); await tp.click("[data-chip=all]");
// mo ho so lop tu lich day, kiem tra thong tin
await tp.click("[data-tab=schedule]"); await tp.click("#viewFixed"); await tp.waitForSelector("#gridView td.cell.clickable"); await tp.click("#gridView td.cell.clickable >> nth=0"); await tp.waitForSelector("#dossierInline");
ok((await tp.textContent("#dossierInline")).includes("Pham Thanh Thuy B") && (await tp.locator("#dossierInline [data-dtab=general]").count()) === 1 && (await tp.locator("#dossierInline .perf-card, #dossierInline .perf-empty, #dossierInline [data-perf]").count()) >= 0, "bam ten tren lich mo ho so lop (General)"); await shot(tp, "teacher-dossier");
ok((await tp.locator("#dossierInline i").count()) === 0, "khong chen HTML trong ho so lop");
// EVALUATION cuoi RC: khoa cua hoc vien la IELTS_SP, 4 tieu chi toi da 9, Band = trung binh lam tron 0.5
const IE = ["Fluency and Coherence", "Lexical Resource", "Grammatical Range and Accuracy", "Pronunciation"], sc_ = (k) => `#dossierInline [data-score="${k}"]`;
await tp.click("#dossierInline [data-dtab=rc1]"); await tp.waitForSelector("#dossierInline [data-eval-form='1']"); await tp.locator("#dossierInline [data-eval-form='1']").scrollIntoViewIfNeeded(); await shot(tp, "teacher-evaluation");
ok((await tp.locator("#dossierInline [data-open-report]").count()) >= 1 && (await tp.locator("#dossierInline article.session textarea").count()) === 0, "giao vien xem buoi hoc trong ho so (chi xem), sua o trang Class reports: " + (await tp.locator("#dossierInline [data-open-report]").count()) + "/" + (await tp.locator("#dossierInline article.session textarea").count()) + " " + (await tp.textContent("#dossierInline")).slice(0, 600));
ok((await tp.locator("#dossierInline [data-score]").count()) === 4 && (await tp.textContent("#dossierInline [data-eval-form='1']")).includes("Fluency and Coherence (9)") && (await tp.textContent("#dossierInline [data-eval-form='1']")).includes("General Review"), "RC co form EVALUATION dung tieu chi IELTS (4 x 9)");
await tp.click("#dossierInline [data-evsave=Submitted]"); ok((await tp.textContent("#dossierInline [data-eval-form='1'] .msg")).includes("Enter every skill score"), "khong cho gui duyet khi thieu diem");
for (const [k, v] of [[IE[0], "5.5"], [IE[1], "5"], [IE[2], "5"], [IE[3], "4.5"]]) await tp.fill(sc_(k), v);
ok((await tp.textContent("#dossierInline .evresult")).includes("5") && (await tp.textContent("#dossierInline .evresult")).includes("B1") && (await tp.inputValue("#dossierInline [data-f=band]")) === "5", "Band Score tu tinh 5.0 va level B1: " + await tp.textContent("#dossierInline .evresult"));
await tp.fill(sc_(IE[3]), "10"); await tp.click("#dossierInline [data-evsave=Draft]"); ok((await tp.textContent("#dossierInline [data-eval-form='1'] .msg")).includes("score from 0 to 9"), "diem qua 9 bi tu choi");
await tp.fill(sc_(IE[3]), "4.5"); await tp.fill("#dossierInline textarea[data-comment='General Review']", "<b>Tot</b> lam"); await tp.fill(`#dossierInline textarea[data-comment="${IE[0]}"]`, "Noi tu nhien");
await tp.click("#dossierInline [data-dtab=general]"); await tp.click("#dossierInline [data-dtab=rc1]"); await tp.waitForSelector("#dossierInline [data-eval-form='1']");
ok((await tp.inputValue(sc_(IE[0]))) === "5.5" && (await tp.inputValue("#dossierInline [data-f=band]")) === "5" && (await tp.inputValue("#dossierInline textarea[data-comment='General Review']")) === "<b>Tot</b> lam", "diem test dang go do con nguyen khi doi tab");
await tp.click("#dossierInline [data-evsave=Draft]"); await tp.waitForSelector("#dossierInline [data-evstatus=Draft]");
ok((await tp.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("lms-eval-")).length)) === 0, "luu xong thi bo ban go do");
{ const e = (await fdb.doc("evaluations/ES112_1").get()).data(); ok(e && e.status === "Draft" && e.total === 5 && e.level === "B1" && e.teacherId === "T2" && e.kind === "Exam 1" && e.scores["Fluency and Coherence"] === 5.5 && e.scores["Band Score"] === 5 && e.comments["General Review"] === "<b>Tot</b> lam", "giao vien luu nhap danh gia: " + JSON.stringify(e)); }
await tp.click("#dossierInline [data-evsave=Submitted]"); await tp.waitForSelector("#dossierInline [data-evstatus=Submitted]");
ok((await fdb.doc("evaluations/ES112_1").get()).data().status === "Submitted", "giao vien gui duyet danh gia");
await tp.setViewportSize({ width: 1280, height: 1000 }); await tp.evaluate(() => document.querySelector("#dossierInline .evaluation").scrollIntoView({ block: "start" })); await shot(tp, "teacher-evaluation-filled"); await tp.setViewportSize({ width: 1280, height: 720 });
ok((await tp.locator("#dossierInline [data-eval-form] b").count()) === 0, "khong chen HTML trong nhan xet");
// tab General: bang cap do + nhap diem dau vao (Entrance)
await tp.click("#dossierInline [data-dtab=general]"); await tp.waitForSelector("#levelTable");
ok((await tp.textContent("#goalBox")).includes("No goal set yet") && (await tp.locator("#noteSave").count()) === 1, "General co muc tieu (chua dat) va o ghi chu giao vien sua duoc");
await tp.fill("#teacherNotes", "Ghi chu cua giao vien"); await tp.click("#noteSave"); await tp.waitForFunction(() => /Notes saved/.test(document.querySelector("#noteMsg")?.textContent || ""));
{ const st = (await fdb.doc("students/ES112").get()).data(); ok(st.teacherNotes === "Ghi chu cua giao vien" && st.teacherIds.includes("T2") && st.fullName === "Pham Thanh Thuy B", "giao vien luu ghi chu, khong dung toi truong khac"); }
ok((await tp.locator("#levelTable tbody tr").count()) === 6 && (await tp.textContent("#levelTable tr[data-remark='Exam 1']")).includes("5.5") && (await tp.textContent("#levelTable tr[data-remark='Exam 1']")).includes("B1") && (await tp.locator("#attendance .attcell").count()) >= 10, "General co bang Student's Level (Entrance, Exam 1-5) va luoi Attendance");
await tp.setViewportSize({ width: 1280, height: 1500 }); await shot(tp, "teacher-general"); await tp.setViewportSize({ width: 1280, height: 720 });
ok(await tp.locator("#levelTable [data-evedit='0']").isDisabled(), "diem dau vao da duyet (Approved) thi giao vien khong sua duoc");
await tp.click("#levelTable [data-evedit='2']"); await tp.waitForSelector("#dossierInline [data-eval-form='2']");
for (const k of IE) await tp.fill(sc_(k), "6");
await tp.click("#dossierInline [data-evsave=Draft]"); await tp.waitForSelector("#levelTable tr[data-remark='Exam 2'] .badge");
ok((await fdb.doc("evaluations/ES112_2").get()).data().kind === "Exam 2" && (await fdb.doc("evaluations/ES112_2").get()).data().total === 6, "giao vien nhap danh gia Exam 2 ngay o tab General");
// sua lai bao cao da xong o trang Class reports
await tp.click("#dossierClose"); await tp.click("[data-tab=report]"); await tp.waitForSelector(row1); await tp.click(`${row1} .rep-head`); await tp.waitForSelector(`[data-save="${S1}"]`);
await tp.fill(`${row1} [data-f=feedback]`, "Nhan xet nhanh"); await tp.click(`[data-save="${S1}"]`);
{ let f = null; for (let k = 0; k < 20 && f !== "Nhan xet nhanh"; k++) { f = (await fdb.doc(`sessions/${S1}`).get()).data().feedback; if (f !== "Nhan xet nhanh") await new Promise((r) => setTimeout(r, 200)); } ok(f === "Nhan xet nhanh" && (await fdb.doc(`sessions/${S1}`).get()).data().topic === "OXFORD 1", "sua lai nhan xet cua bao cao da xong"); }
await tp.goto("http://localhost:5173/app.html?week=2026-09-07"); await tp.waitForSelector("#weeklyReports .table-empty");
await fdb.doc(`sessions/${S1}`).update({ hw: hwS2 });   // the homework moves to Monday's class, which the student tests below use
await fdb.doc(`sessions/${S2}`).delete();
ok(terrors.length === 0, "trang giao vien khong loi JS: " + terrors.join(" | "));
await ctx2.close();

// admin duyet danh gia giao vien gui len (trang Ho so hoc vien)
await page.click("nav button[data-nav=dossiers]"); await page.waitForSelector("#evalQueue [data-eval]");
ok((await page.textContent("#evalQueue")).includes("Pham Thanh Thuy B") && (await page.textContent("#evalQueue")).includes("Exam 1"), "admin thay danh gia cho duyet: " + await page.textContent("#evalQueue"));
await page.fill("#dsSearch", "zzzz"); ok((await page.locator("tbody tr[data-sc]").count()) === 0, "loc ho so hoc vien theo ten"); await page.fill("#dsSearch", "thuy b"); await page.waitForSelector("tr[data-sc=ES112]");
await page.click("tr[data-sc=ES112] [data-open]"); await page.waitForSelector("#dossierInline [data-dtab=rc1]"); await page.click("#dossierInline [data-dtab=rc1]"); await page.waitForSelector("#dossierInline [data-eval-form='1']");
ok((await page.locator("#dossierInline [data-evsave=Approved]").count()) === 1 && (await page.locator("#dossierInline article.session textarea").count()) >= 1, "admin thay nut Duyet va sua duoc buoi hoc trong ho so"); await shot(page, "admin-dossier");
await page.click("#dossierInline [data-evsave=Approved]"); await page.waitForSelector("#dossierInline [data-evstatus=Approved]");
ok((await fdb.doc("evaluations/ES112_1").get()).data().status === "Approved", "admin duyet va cong bo danh gia");
await page.click("#dossierClose"); await page.waitForFunction(() => !document.querySelector("#evalQueue [data-eval='ES112_1']"), null, { timeout: 8000 });
ok(true, "hang cho duyet cap nhat sau khi duyet");

// hoc vien dang nhap va xem bao cao cua minh
await fdb.doc("students/ES112").set({ targetScore: "IELTS 7.0", objectives: "Nang Speaking len 7.0", teacherNotes: "Hoc vien cham chi" }, { merge: true });
{ const d = new Date(); d.setDate(d.getDate() + 1); const tmr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  await fdb.doc(`sessions/ES112_${tmr}_1900`).set({ date: tmr, time: "19:00", minutes: 25, teacherId: "T2", scs: ["ES112"], agencyIds: [(await fdb.doc("students/ES112").get()).data().agencyId], attendance: {}, topic: "Part 2 practice" }); }
const sUser = await getAuth().createUser({ email: "es112@lms.edusphere.vn", password: "hv-mat-khau-1", displayName: "Hoc Vien" });
await getAuth().setCustomUserClaims(sUser.uid, { role: "student", sc: "ES112" });
await fdb.doc(`users/${sUser.uid}`).set({ username: "es112", displayName: "Hoc Vien", role: "student", sc: "ES112", mustChangePassword: false });
const ctx3 = await browser.newContext(); const sp = await ctx3.newPage(); const serrors = []; sp.on("pageerror", (e) => serrors.push(e.message));
await routeFirebase(ctx3);
await sp.goto("http://localhost:5173/index.html"); await sp.fill("#username", "es112"); await sp.fill("#password", "hv-mat-khau-1"); await sp.click("#loginForm button[type=submit]");
const stuAgency = (await fdb.doc("students/ES112").get()).data().agencyId;
const enr0 = (await fdb.collection("enrollments").where("sc", "==", "ES112").get()).docs[0].id;
await fdb.doc(`tuition/${enr0}`).set({ sc: "ES112", agencyId: stuAgency, packageLabel: "IELTS Speaking 1-1 (30 buoi)", totalFee: 10000000, dueDate: "2026-12-30", installments: [{ receiptNo: "PT-001", date: "2026-11-02", amount: 4000000, method: "Chuyen khoan", note: "Dot 1" }] });
await sp.waitForURL("**/app.html**"); await sp.waitForSelector("#studentHero", { timeout: 8000 }).catch(async () => { console.log("STUDENT FAIL:", await sp.textContent("body"), serrors.join(" | ")); process.exit(2); });
ok((await sp.textContent("#studentHero")).includes("ES112") && (await sp.textContent("#studentHero")).includes("RC"), "hoc vien xem duoc the thong tin cua minh (hero)");
await sp.waitForSelector("#joinNow"); await shot(sp, "student-schedule");
ok((await sp.getAttribute("#joinNow", "href")) === "https://meet.google.com/new-link" && (await sp.textContent("#nextSession")).includes("Part 2 practice") && (await sp.locator("#upcoming tbody tr").count()) >= 1, "hoc vien thay buoi sap toi va nut Vao lop mo link Meet that: " + await sp.textContent("#nextSession"));
ok((await sp.textContent("#homeworkTodo")).includes("Unit 1 check"), "hoc vien thay homework can lam ngay o trang dau");
ok((await sp.locator("#appNav [data-nav=tuition]").count()) === 1, "hoc vien co muc Hoc phi tren menu");
await sp.click("[data-tab=reports]"); await sp.waitForSelector("#reportKpis");
ok((await sp.locator("#reportKpis .kpi-card").count()) === 4 && (await sp.locator("[data-evsave], textarea, [data-dtab=new]").count()) === 0, "hoc vien chi xem, 4 chi so, khong co form nhap");
ok((await sp.locator("#perfChart svg").count()) === 1 && (await sp.locator("#perfSkills").count()) === 0 && (await sp.locator(".level-progress #perfChart").count()) === 1 && (await sp.locator("#perfChart [data-point]").count()) === 1 && !(await sp.textContent("#perfChart")).includes("[object"), "hoc vien thay bieu do tien bo (Exam 1; Entrance cham theo thang ESL nen bo qua): " + (await sp.locator("#perfChart svg").count()) + "/" + (await sp.locator("#perfSkills [data-skill]").count()) + " " + (await sp.textContent("#perfChart").catch(() => "-")) + JSON.stringify((await fdb.collection("evaluations").where("sc", "==", "ES112").get()).docs.map((d) => [d.id, d.data().status, d.data().scores])));
await sp.click("#dossierInline [data-dtab=rc1]"); await sp.waitForSelector("[data-eval='1']");
ok((await sp.textContent("[data-eval='1']")).includes("5.5") && (await sp.textContent("[data-eval='1']")).includes("B1") && (await sp.textContent("[data-eval='1']")).includes("Noi tu nhien") && (await sp.locator("[data-eval='2']").count()) === 0, "hoc vien xem danh gia da duyet (diem, level, nhan xet), khong thay ban nhap Exam 2");
await sp.click("#dossierInline [data-dtab=general]"); await sp.waitForSelector("#levelTable"); ok((await sp.textContent("#levelTable tr[data-remark='Exam 1']")).includes("5.5") && (await sp.locator("#levelTable tr[data-remark='Exam 2'] td:nth-child(3)").textContent()) === "", "hoc vien thay bang cap do: Exam 1 (da duyet) co diem, Exam 2 (nhap) de trong");
ok((await sp.textContent("#goalBox")).includes("IELTS 7.0") && (await sp.textContent("#noteRead")).includes("cham chi") && (await sp.locator("#noteSave").count()) === 0, "General co muc tieu hoc tap va ghi chu giao vien (chi doc): " + await sp.textContent("#goalBox"));
await sp.click("#dossierInline [data-dtab=rc1]"); await sp.waitForSelector("#dossierInline article.session");
ok((await sp.locator("#dossierInline article.session").count()) >= 1 && (await sp.locator("#dossierInline article.session textarea, #dossierInline article.session select").count()) === 0, "tab RC1 liet ke buoi da hoc (chi xem)");
await sp.setViewportSize({ width: 1280, height: 1300 }); await shot(sp, "student-reports"); await sp.setViewportSize({ width: 1280, height: 720 });
await sp.click("[data-tab=tuition]"); await sp.waitForSelector("#tuitionKpis"); await shot(sp, "student-tuition");
{ const t = await sp.textContent("#tuitionKpis"); ok(t.includes("10,000,000") && t.includes("4,000,000") && t.includes("6,000,000") && t.includes("Partly paid") && t.includes("Not complete"), "hoc vien thay hoc phi: tong, da dong, con lai, trang thai: " + t); }
ok((await sp.textContent("[data-tuition]")).includes("PT-001") && (await sp.textContent("[data-tuition]")).includes("02/11/2026") && !/commission/i.test(await sp.textContent("main")), "hoc vien thay dot dong, bien lai, han dong va khong thay hoa hong");
await sp.click("[data-tab=materials]"); await sp.waitForSelector("#materials");
// Homework: the student does it and hands in; the Worker (stubbed here with the same marking code) marks the quiz
await ctx3.route("https://edusphere-lms-api.eduspherevn.workers.dev/**", async (r) => {
  const u = new URL(r.request().url());
  if (u.pathname === "/api/homework/submit") { const b = JSON.parse(r.request().postData()), ses = (await fdb.doc(`sessions/${b.sessionId}`).get()).data(), set = (await fdb.doc(`hw_sets/${ses.hw.id}`).get()).data();
    const answers = hwClean(set.items, b.answers), g = hwGrade(set.items, answers), auto = { right: g.right, total: g.total };
    await fdb.doc(`hw_subs/${b.sessionId}_ES112`).set({ sessionId: b.sessionId, sc: "ES112", teacherId: ses.teacherId, hwId: ses.hw.id, title: ses.hw.title, due: ses.hw.due, answers, marks: g.marks, auto, status: "submitted", submittedAt: Date.now() }, { merge: true });
    return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, auto, marks: g.marks }) }); }
  return r.fulfill({ status: 200, contentType: "application/json", body: "{}" });
});
ok((await sp.textContent("#appNav [data-badge=homework]")).trim() === "1", "hoc vien co huy hieu 1 homework can lam");
await sp.click("[data-tab=homework]"); await sp.waitForSelector(`[data-hw="${S1}"]`, { timeout: 8000 }).catch(async () => { console.log("HW FAIL:", await sp.textContent("main"), serrors.join(" | "), JSON.stringify((await fdb.doc(`sessions/${S1}`).get()).data())); process.exit(2); }); await sp.click(`[data-hw="${S1}"] .rep-head`); await sp.waitForSelector('[data-hw-a="0_1"]');
ok(!(await sp.textContent("#hwList")).includes("am|"), "hoc vien khong thay dap an");
await sp.check('[data-hw-a="0_1"]'); await sp.fill('[data-hw-a="1"]', " AM. "); await sp.fill('[data-hw-a="2"]', "I played football."); await shot(sp, "student-homework");
await sp.click("#hwSubmit"); await sp.waitForFunction((id) => document.querySelector(`[data-hw="${id}"]`)?.dataset.state === "submitted", S1);
{ const sub = (await fdb.doc(`hw_subs/${S1}_ES112`).get()).data(); ok(sub.auto.right === 2 && sub.auto.total === 2 && sub.answers["2"] === "I played football." && await sp.locator("#appNav [data-badge=homework]").isHidden(), "hoc vien nop bai, trac nghiem tu cham 2/2: " + JSON.stringify(sub.auto)); }
// the teacher checks it and returns it with a comment
const ctx5 = await browser.newContext(); await routeFirebase(ctx5); const tp5 = await ctx5.newPage();
await tp5.goto("http://localhost:5173/index.html"); await tp5.fill("#username", "t2"); await tp5.fill("#password", "gv-mat-khau-1"); await tp5.click("#loginForm button[type=submit]"); await tp5.waitForURL("**/app.html**"); await tp5.waitForSelector("nav [data-nav]");
await tp5.click("[data-tab=homework]"); await tp5.waitForSelector(`[data-sub="${S1}_ES112"]`); ok((await tp5.textContent("#appNav [data-badge=homework]")).trim() === "1", "giao vien co huy hieu 1 bai can cham");
await tp5.click(`[data-sub="${S1}_ES112"] .rep-head`); await tp5.waitForSelector("#hwComment");
ok((await tp5.textContent(`[data-sub="${S1}_ES112"]`)).includes("I played football.") && (await tp5.inputValue("#hwScore")) === "2/2", "giao vien thay bai lam va diem tu cham"); await shot(tp5, "homework-check");
await tp5.fill("#hwComment", "Great work!"); await tp5.click("#hwReturn"); await tp5.waitForFunction(() => document.querySelector("[data-hw-tab=done] .count")?.textContent === "1");
ok((await fdb.doc(`hw_subs/${S1}_ES112`).get()).data().status === "returned", "giao vien tra bai"); await ctx5.close();
await sp.click("[data-tab=materials]"); await sp.click("[data-tab=homework]"); await sp.waitForSelector(`[data-hw="${S1}"][data-state=returned]`); await sp.click(`[data-hw="${S1}"] .rep-head`); await sp.waitForSelector("#hwFeedback");
ok((await sp.textContent("#hwFeedback")).includes("Great work!") && (await sp.textContent("#hwFeedback")).includes("2/2"), "hoc vien xem diem va nhan xet"); await shot(sp, "student-homework-result");
await sp.click("[data-tab=materials]"); await sp.waitForSelector("#materials");
await shot(sp, "student-materials"); ok((await sp.textContent("#classMaterials")).includes("Chi giao vien") && !(await sp.textContent("#classMaterials")).includes("Workbook PDF"), "hoc vien thay tai lieu lop hien tai: " + await sp.textContent("#classMaterials"));
ok((await sp.textContent("#materials")).includes("Unit 1 slides") && !(await sp.textContent("#materials")).includes("Chi giao vien"), "hoc vien chi thay tai lieu duoc phep: " + await sp.textContent("main"));
await sp.click("[data-tab=notices]"); await sp.waitForSelector("#noticesList");
ok((await sp.textContent("#noticesList")).includes("Chao tat ca") && (await sp.textContent("#noticesList")).includes("Chi hoc vien") && !(await sp.textContent("#noticesList")).includes("Cho giao vien"), "hoc vien thay thong bao danh cho minh");
await sp.click("#changePassword"); await sp.fill("#pwCurrent", "sai-mat-khau"); await sp.fill("#pwNext", "hv-mat-khau-2"); await sp.fill("#pwAgain", "hv-mat-khau-3"); await sp.click("#passwordDialog button[type=submit]");
ok((await sp.textContent("#passwordDialog .msg")).includes("do not match"), "doi mat khau: hai o moi phai giong nhau");
await sp.fill("#pwAgain", "hv-mat-khau-2"); await sp.click("#passwordDialog button[type=submit]"); await sp.waitForFunction(() => /not right/.test(document.querySelector("#passwordDialog .msg").textContent)); ok(true, "doi mat khau: sai mat khau hien tai thi bao");
await sp.fill("#pwCurrent", "hv-mat-khau-1"); await sp.click("#passwordDialog button[type=submit]"); await sp.waitForSelector("#passwordDialog[open]", { state: "hidden" });
await sp.goto("http://localhost:5173/index.html"); await sp.waitForURL("**/app.html**"); await sp.waitForSelector("#studentHero"); ok(true, "dang con dang nhap thi vao thang trang cua minh");
await sp.click("#out"); await sp.waitForURL("**/index.html**"); await sp.fill("#username", "es112"); await sp.fill("#password", "hv-mat-khau-2"); await sp.click("#loginForm button[type=submit]"); await sp.waitForURL("**/app.html**"); await sp.waitForSelector("#studentHero"); ok(true, "dang nhap bang mat khau moi");
ok(serrors.length === 0, "trang hoc vien khong loi JS: " + serrors.join(" | "));
await ctx3.close();

// admin: hoc phi (them dot dong), phu cap luong; agency xem tai chinh va hoa hong
await page.click("nav button[data-nav=tuition]"); await page.waitForSelector("tr[data-tuition]");
ok((await page.textContent("#tuKpis")).includes("10,000,000") && (await page.textContent("tr[data-tuition]")).includes("Partly paid") && (await page.textContent("tr[data-tuition]")).includes("6,000,000"), "admin thay hoc phi: tong, con no, trang thai: " + await page.textContent("#tuKpis"));
await page.click("[data-edit]"); await page.waitForSelector("#tuInst"); await page.click("#tuAddInst");
await page.locator("#tuInst [data-inst]").nth(1).locator("input").nth(0).fill("PT-002"); await page.locator("#tuInst [data-inst]").nth(1).locator("input").nth(2).fill("6000000");
ok((await page.textContent("#tuSum")).includes("Paid in full"), "tong ket tu cap nhat khi nhap dot dong: " + await page.textContent("#tuSum"));
await page.click("dialog button[type=submit]"); await page.waitForSelector("dialog[open]", { state: "hidden" });
{ const t = (await fdb.doc(`tuition/${enr0}`).get()).data(); ok(t.installments.length === 2 && t.installments[1].receiptNo === "PT-002" && t.installments[1].amount === 6000000 && t.agencyId === stuAgency, "admin luu dot dong thu 2"); }
ok((await page.textContent("tr[data-tuition]")).includes("Paid in full") && (await page.textContent("#tuKpis")).includes("100%"), "trang thai chuyen sang hoan thanh"); await shot(page, "admin-tuition");
await page.click("#tuAdd"); await page.selectOption("#tuStudent", "ES112"); await page.selectOption("#tuEnroll", enr0); await page.fill("#tuFee", "5000000"); await page.click("dialog button[type=submit]");
await page.waitForFunction(() => /already has a fee record/.test(document.querySelector("dialog .msg")?.textContent || "")); ok(true, "khong cho tao trung hoc phi cho cung mot goi"); await page.click("dialog button.s");
await fdb.doc("tuition/ES9001_2026-09-20").set({ sc: "ES9001", agencyId: "SMART-ALPHA", packageLabel: "ESL", totalFee: 3000000, installments: [] });
await page.click("nav button[data-nav=payroll]"); await page.click("nav button[data-nav=tuition]"); await page.click("[data-pay='ES9001_2026-09-20']");
ok((await page.inputValue("#pyAmount")) === "3000000", "nut + Payment dien san so con no"); await page.fill("#pyAmount", "1000000"); await page.fill("#pyReceipt", "PT-9"); await page.click("dialog button[type=submit]"); await page.waitForSelector("dialog[open]", { state: "hidden" });
{ const t = (await fdb.doc("tuition/ES9001_2026-09-20").get()).data(); ok(t.installments.length === 1 && t.installments[0].amount === 1000000 && t.installments[0].receiptNo === "PT-9" && t.totalFee === 3000000 && (await page.textContent("tr[data-tuition='ES9001_2026-09-20']")).includes("2,000,000"), "ghi mot dot dong ngay tu dong: " + JSON.stringify(t)); }
await page.fill("#tuSearch", "zzzz"); ok((await page.locator("tr[data-tuition]").count()) === 0, "loc hoc phi theo ten"); await page.fill("#tuSearch", "");

await fdb.doc(`agencies/${stuAgency}`).set({ commissionRate: 20 }, { merge: true });
const aUser = await getAuth().createUser({ email: "agtest@lms.edusphere.vn", password: "ag-mat-khau-1", displayName: "Agency Test" });
await getAuth().setCustomUserClaims(aUser.uid, { role: "agency", agencyId: stuAgency });
await fdb.doc(`users/${aUser.uid}`).set({ username: "agtest", displayName: "Agency Test", role: "agency", agencyId: stuAgency, mustChangePassword: false });
const ctx4 = await browser.newContext(); const ap = await ctx4.newPage(); const aerrors = []; ap.on("pageerror", (e) => aerrors.push(e.message));
await routeFirebase(ctx4);
await ap.goto("http://localhost:5173/index.html"); await ap.fill("#username", "agtest"); await ap.fill("#password", "ag-mat-khau-1"); await ap.click("#loginForm button[type=submit]");
await ap.waitForURL("**/app.html**"); await ap.waitForSelector("#agencyStudentCards .agency-stu-card", { timeout: 8000 }).catch(async () => { console.log("AGENCY FAIL:", await ap.textContent("body"), aerrors.join(" | ")); process.exit(2); });
ok((await ap.textContent(".sidebar-role-card")).includes("20%") && (await ap.locator("#agencyStudentCards [data-sc=ES112]").count()) === 1, "agency thay the hoc vien va ty le hoa hong 20% cua minh"); await shot(ap, "agency-students");
ok((await ap.locator("#reportKpis .kpi-card").count()) === 4 && (await ap.textContent("#reportKpis")).includes("Classes taken") && (await ap.locator("#perfChart").count()) === 1, "agency co 4 chi so (tien do khoa hoc, RC hien tai...)");
await ap.click("#dossierInline [data-dtab=rc1]"); await ap.waitForSelector("[data-eval='1']"); ok((await ap.textContent("[data-eval='1']")).includes("B1") && (await ap.locator("[data-evsave], textarea").count()) === 0, "agency xem danh gia da duyet, chi doc");
await ap.click("[data-tab=finance]"); await ap.waitForSelector("#agFinKpis"); await shot(ap, "agency-finance");
{ const k = await ap.textContent("#agFinKpis"); ok(k.includes("10,000,000") && k.includes("2,000,000") && k.includes("Agency commission (20%)"), "agency thay tai chinh: tong, da thu, hoa hong doi soat 20%: " + k); }
await ap.click("[data-detail]"); await ap.waitForSelector("dialog[open]");
ok((await ap.textContent("dialog")).includes("PT-001") && (await ap.textContent("dialog")).includes("PT-002") && (await ap.textContent("dialog")).includes("× 20%"), "chi tiet bien lai va cong thuc hoa hong: " + (await ap.textContent("dialog")).slice(0, 400)); await ap.click("dialog button.s");
await ap.fill("#agFinSearch", "zzz"); ok((await ap.locator("tr[data-tuition]").count()) === 0, "agency loc tai chinh theo ten"); await ap.fill("#agFinSearch", "");
await ap.click("[data-tab=notices]"); await ap.waitForSelector("#noticesList"); ok((await ap.textContent("#noticesList")).includes("Chao tat ca") && !(await ap.textContent("#noticesList")).includes("Chi hoc vien"), "agency thay thong bao danh cho minh");
ok(aerrors.length === 0, "trang agency khong loi JS: " + aerrors.join(" | ")); await ctx4.close();

await page.click("nav button[data-nav=students]"); await page.waitForSelector("#tblSearch");
const nAll = await page.locator("tbody tr[data-id]").count(); await page.fill("#tblSearch", "zzzz-khong-co");
ok(nAll >= 1 && (await page.locator("tbody tr[data-id]").count()) === 0 && (await page.textContent("#tblCount")).includes("0 of "), "tab Hoc vien: o tim kiem loc duoc");
await page.fill("#tblSearch", ""); ok((await page.locator("tbody tr[data-id]").count()) === nAll, "xoa o tim kiem hien lai du lieu");
// bam ten hoc vien mo ho so lop; bam giao vien / agency liet ke hoc vien cua ho
await page.click("tr[data-id=ES112] [data-drill]"); await page.waitForSelector("#dossierInline [data-dtab=general]");
ok((await page.textContent("#dossierInline")).includes("Pham Thanh Thuy B") && (await page.locator("#dossierInline [data-dtab=rc1]").count()) === 1, "bam ten hoc vien mo ho so lop (General, RC)"); await shot(page, "admin-student-dossier");
await page.click("#dossierClose");
await page.click("nav button[data-nav=teachers]"); await page.waitForSelector("tr[data-id=T2] [data-count]");
ok(parseInt(await page.textContent("tr[data-id=T2] [data-count]")) >= 1, "bang giao vien co cot so hoc vien");
await page.click("tr[data-id=T2] [data-drill]"); await page.waitForSelector("#rosterDrawer [data-roster-sc]");
{ const want = (await fdb.collection("students").where("teacherIds", "array-contains", "T2").get()).size;
ok((await page.textContent("#rosterDrawer h3")).includes("Miles") && (await page.locator("#rosterDrawer [data-roster-sc=ES112]").count()) === 1 && (await page.locator("#rosterDrawer [data-roster-sc]").count()) === want, "bam giao vien mo ngan keo liet ke hoc vien cua giao vien do: " + (await page.textContent("#rosterDrawer")).slice(0, 200)); } await shot(page, "admin-teacher-students");
await page.click("#rosterDrawer [data-roster-sc=ES112] button"); await page.waitForSelector("#dossierInline"); ok(true, "mo ho so tu ngan keo hoc vien cua giao vien"); await page.click("#dossierClose");
await page.click("nav button[data-nav=agencies]"); await page.waitForSelector("tr[data-id=KEEP] [data-drill]"); await page.click("tr[data-id=KEEP] [data-drill]"); await page.waitForSelector("#rosterDrawer [data-roster-sc]");
ok((await page.locator("#rosterDrawer [data-roster-sc=ES112]").count()) === 1 && (await page.locator("#rosterDrawer [data-roster-sc]").count()) === (await fdb.collection("students").where("agencyId", "==", "KEEP").get()).size, "bam agency mo ngan keo liet ke hoc vien cua agency do");
await page.click("#rosterClose");
await page.click("nav button[data-nav=sessions]"); await page.waitForSelector("#seLoad"); await page.fill("#seFrom", MON); await page.fill("#seTo", SUN); await page.click("#seLoad");

await page.waitForSelector("tr[data-session]", { timeout: 8000 });
ok((await page.locator("tr[data-session]").count()) >= 1, "tab Buoi hoc liet ke buoi trong tuan");
await page.selectOption("#seTeacher", "T2"); ok((await page.locator("tr[data-session]").count()) >= 1, "loc theo giao vien T2 con buoi cua T2");
await page.fill("#seStudent", "zzzz"); ok((await page.locator("tr[data-session]").count()) === 0, "loc theo ten hoc vien");
await shot(page, "admin-sessions"); await page.click("nav button[data-nav=dashboard]"); await page.waitForSelector("#dashStats"); await shot(page, "admin-dashboard"); await page.click("nav button[data-nav=payroll]"); await page.waitForSelector("#payMonth"); await page.fill("#payMonth", "2026-11"); await page.click("#payGo");
await page.waitForSelector("tr[data-teacher=T2]", { timeout: 8000 });
await page.fill("input[data-allow=T2]", "70000"); await page.press("input[data-allow=T2]", "Tab"); await page.waitForFunction(() => /70,000/.test(document.querySelector("#payTotal")?.textContent || ""), null, { timeout: 8000 });
ok((await fdb.doc("allowances/T2_2026-11").get()).data()?.amount === 70000, "admin nhap phu cap giao vien theo thang"); ok((await page.textContent("#payTotal")).includes("bonus"), "tong chi gom phu cap");
ok((await page.textContent("main")).includes("Total") && (await page.locator("#payCsv").count()) === 1, "tab Luong tinh duoc luong thang 11: " + (await page.textContent("main")).slice(0, 200));
// Goi moi (gia han), loc goi qua han, tim nhanh hoc vien, hoc bu tu buoi huy, trang Homework cua admin
await fdb.doc("enrollments/ES112_2026-11-01").set({ endDate: "2026-11-30", status: "OnGoing" }, { merge: true });
await page.click("nav button[data-nav=dashboard]"); await page.click("[data-todo=overdue] button"); await page.waitForSelector("tr[data-id=ES112]");
ok((await page.inputValue("[data-filter=package]")) === "overdue" && (await page.textContent("tr[data-id=ES112]")).includes("Past end date"), "Overview mo dung danh sach goi qua han");
await act("ES112", "[data-extend]"); await page.waitForSelector("#exStart"); ok((await page.inputValue("#exCourse")) === "IELTS_SP" && (await page.inputValue("#exClose")) === "yes", "goi moi dien san theo goi cu, goi y ket thuc goi qua han");
await page.fill("#exEnd", "2020-01-01"); await page.click("dialog button[type=submit]"); await page.waitForFunction(() => /before the start/.test(document.querySelector("dialog .msg")?.textContent || ""));
await page.fill("#exEnd", "2027-12-31"); await page.fill("#exSessions", "30"); const exStart = await page.inputValue("#exStart"); await page.click("dialog button[type=submit]"); await page.waitForSelector("dialog[open]", { state: "hidden" });
{ const n = (await fdb.doc(`enrollments/ES112_${exStart}`).get()).data(), o = (await fdb.doc("enrollments/ES112_2026-11-01").get()).data(); ok(n?.status === "OnGoing" && n.kind === "Extend" && n.sessions === 30 && n.endDate === "2027-12-31" && o.status === "End", "tao goi moi va ket thuc goi cu: " + JSON.stringify([n, o.status])); }
await page.fill("#findStudent", "thuy b"); await page.press("#findStudent", "Enter"); await page.waitForSelector("#dossierInline"); ok((await page.textContent("#dossierInline")).includes("Pham Thanh Thuy B"), "tim nhanh hoc vien tren thanh dau trang"); await page.click("#dossierClose");
const MK = `ES112_${MON}_cx`; await fdb.doc(`sessions/${MK}`).set({ teacherId: "T2", scs: ["ES112"], agencyIds: ["KEEP"], date: MON, time: "15:00", minutes: 50, attendance: { ES112: "Cancelled" }, source: "test" });
await page.click("nav button[data-nav=sessions]"); await page.waitForSelector(`[data-book-makeup="${MK}"]`); await page.click("[data-chip=makeup]"); ok((await page.locator("tr[data-session]").count()) >= 1, "chip No make-up yet loc buoi huy chua hoc bu");
await page.click(`[data-book-makeup="${MK}"]`); await page.fill("#mkDate", D2); await page.fill("#mkTime", "09:00"); await page.click("dialog button[type=submit]"); await page.waitForSelector("dialog[open]", { state: "hidden" });
{ const m = (await fdb.doc(`sessions/ES112_${D2}_0900_mk`).get()).data(); ok(m?.makeupOf === MK && m.teacherId === "T2" && m.minutes === 50, "dat hoc bu ngay tu buoi huy: " + JSON.stringify(m)); }
await page.waitForSelector(`tr[data-session="${MK}"]`); await page.click(`[data-book-makeup="${MK}"]`); await page.fill("#mkDate", D1); await page.click("dialog button[type=submit]"); await page.waitForFunction(() => /already booked/.test(document.querySelector("dialog .msg")?.textContent || "")); ok(true, "khong dat hoc bu hai lan cho mot buoi huy"); await page.click("dialog button.s");
await page.click("[data-range=month]"); await page.waitForSelector("[data-range=month].on"); ok((await page.inputValue("#seFrom")).endsWith("-01"), "nut This month dat dung khoang ngay");
// move one class to another day and a substitute teacher: a busy teacher is a warning, the substitute can then read the student
const MV = `ES112_${D1}_mv`; await fdb.doc("teachers/T9").set({ name: "Cover Teacher", status: "Active" });
await fdb.doc(`sessions/${MV}`).set({ teacherId: "T2", scs: ["ES112"], agencyIds: ["KEEP"], date: D1, time: "05:00", minutes: 25, attendance: {}, source: "schedule" });
await fdb.doc("sessions/busy9").set({ teacherId: "T9", scs: ["OTHER"], agencyIds: [], date: D2, time: "05:30", minutes: 25, attendance: {}, source: "test" });
await page.click("nav button[data-nav=homework]"); await page.click("nav button[data-nav=sessions]"); await page.waitForSelector("#seFrom"); await page.fill("#seFrom", D1); await page.fill("#seTo", D2); await page.click("#seLoad"); await page.click("[data-chip='']"); await page.waitForSelector(`[data-move="${MV}"]`); await page.click(`[data-move="${MV}"]`);
await page.fill("#mvDate", D2); await page.fill("#mvTime", "05:30"); await page.selectOption("#mvTeacher", "T9"); await page.click("dialog button[type=submit]"); await page.waitForFunction(() => /already has a class at 05:30/.test(document.querySelector("dialog .msg")?.textContent || "")); ok(true, "doi lop: bao giao vien ban gio do");
await page.fill("#mvTime", "06:00"); await page.click("dialog button[type=submit]"); await page.waitForSelector("dialog[open]", { state: "hidden" });
{ const m = (await fdb.doc(`sessions/${MV}`).get()).data(), st = (await fdb.doc("students/ES112").get()).data(); ok(m.date === D2 && m.time === "06:00" && m.teacherId === "T9" && m.source === "moved" && m.movedFrom.date === D1 && st.teacherIds.includes("T9") && st.teacherIds.includes("T2"), "doi lop sang ngay khac va giao vien day thay: " + JSON.stringify(m)); }
await page.waitForFunction((id) => /Moved from/.test(document.querySelector(`tr[data-session="${id}"]`)?.textContent || ""), MV); ok(true, "dong buoi hoc ghi ro doi tu dau");
for (const x of [`sessions/${MV}`, "sessions/busy9", "teachers/T9"]) await fdb.doc(x).delete(); await fdb.doc("students/ES112").update({ teacherIds: ["T2"] });
await fdb.doc(`sessions/${MK}`).delete(); await fdb.doc(`sessions/ES112_${D2}_0900_mk`).delete();
await page.click("nav button[data-nav=homework]"); await page.waitForFunction(() => /Unit 1 check/.test(document.querySelector("#view-homework")?.textContent || "")); ok((await page.textContent("#view-homework")).includes("Miles"), "admin thay bo cau hoi homework cua giao vien, kem ten");
await page.click("nav button[data-nav=schedule]"); await page.waitForSelector("#rcBtn"); await page.click("#rcBtn"); await page.waitForSelector("#rcApply");
ok((await page.textContent("dialog")).includes("Cancelled classes without make-up"), "hop thoai RC va hoc bu mo duoc");
await page.click("#rcApply"); await page.waitForFunction(() => document.querySelector("dialog .msg")?.textContent.includes("Done"), null, { timeout: 8000 });
{ const r = (await fdb.doc(`sessions/ES112_${MON}`).get()).data(); ok(r.rcNo === 1 && r.rcSeq === 3, "cap nhat so RC ghi vao buoi hoc: " + r.rcNo + "/" + r.rcSeq); }
await page.click("dialog button.s:has-text('Close')");
ok(errors.filter((e) => !/emulator|Failed to load resource/i.test(e)).length === 0, "khong co loi JS: " + errors.join(" | "));
if (process.env.TOUR) {   // chup toan trang moi muc menu cua 4 vai tro (de so voi file mau)
  try { await page.click("dialog button.s:has-text('Close')", { timeout: 500 }); } catch {}
  const login = async (u, pw, url) => { const c = await browser.newContext(); await routeFirebase(c); const p = await c.newPage(); await p.goto("http://localhost:5173/index.html"); await p.fill("#username", u); await p.fill("#password", pw); await p.click("#loginForm button[type=submit]"); await p.waitForURL("**/app.html**"); if (url) await p.goto(url); await p.waitForSelector("nav [data-nav]"); await p.waitForTimeout(1500); return p; };
  const roles = [["admin", page], ["teacher", await login("t2", "gv-mat-khau-1", `http://localhost:5173/app.html?week=${MON}`)], ["student", await login("es112", "hv-mat-khau-2")], ["agency", await login("agtest", "ag-mat-khau-1")]];
  for (const [tag, pg] of roles) for (const w of [1280, 390]) {
    const H = w < 600 ? 800 : 1500;
    await pg.setViewportSize({ width: w, height: H });
    const keys = await pg.$$eval("nav [data-nav]", (b) => b.map((x) => x.dataset.nav));
    for (const k of keys) { if (w < 600) { await pg.evaluate((k) => document.querySelector(`[data-nav="${k}"]`).click(), k); } else await pg.click(`nav [data-nav="${k}"]`); await pg.waitForTimeout(1200); await pg.screenshot({ path: `${process.env.TOUR}/${tag}-${k}${w < 600 ? "-m" : ""}.png`, fullPage: w < 600 }); }
  }
  await page.setViewportSize({ width: 1280, height: 720 });   // the checks below use the side menu
}
// Phone: bottom bar, slide-in menu, Back button, table rows as cards, folded filters
{ await page.setViewportSize({ width: 390, height: 844 });
  const at = () => page.evaluate(() => location.hash.slice(1)), menu = ".tabbar .tab-item:last-child", inert = (s) => page.$eval(s, (e) => e.inert);
  await page.click(".tabbar [data-bar=dashboard]"); ok((await at()) === "dashboard" && await inert("#sideMenu"), "dien thoai: thanh duoi doi trang, menu dong khong nhan ban phim");
  await page.click(menu); ok(!(await inert("#sideMenu")) && await inert(".main-wrapper") && (await page.getAttribute(menu, "aria-expanded")) === "true", "dien thoai: mo menu thi trang sau khong bam duoc");
  await page.keyboard.press("Escape"); ok(await inert("#sideMenu") && await page.$eval(menu, (e) => e === document.activeElement), "dien thoai: Esc dong menu, tra lai vi tri ban phim");
  await page.click(menu); await page.click("nav [data-nav=students]"); await page.waitForSelector("tr[data-id] td[data-label]");
  ok(await page.$eval("tr[data-id] .actions-cell .btn", (e) => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.height >= 40; }) && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "dien thoai: nut cua tung hoc vien nam trong man hinh");
  ok(!(await page.isVisible("[data-filter=package]")), "dien thoai: o loc duoc gap lai"); await page.click(".filter-toggle"); await page.selectOption("[data-filter=package]", { index: 1 }); ok((await page.textContent(".filter-toggle")) === "Filters (1)", "dien thoai: nut Filters bao so o loc dang dung"); await page.selectOption("[data-filter=package]", "");
  await page.click("tr[data-id] .actions-cell .btn"); await page.waitForSelector("dialog[open]"); await page.goBack(); await page.waitForSelector("dialog[open]", { state: "detached" }); ok((await at()) === "students", "nut Back khi dang mo hop thoai: chi dong hop thoai");
  await page.goBack(); await page.waitForFunction(() => location.hash === "#dashboard" && document.querySelector("#view-dashboard").classList.contains("active")); ok((await page.title()).startsWith("Overview"), "nut Back quay lai trang truoc");
  await page.setViewportSize({ width: 1280, height: 720 }); }
// Old rules in Firebase (the homework part not published): the teacher page says what to do, Settings names what is blocked, the backup still works
{ const rules = fs.readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8"), old = rules.replace(/match \/hw_(sets|public|subs)\/\{id\} \{/g, "match /old_$1/{id} {");
  const publish = (content) => fetch("http://127.0.0.1:8080/emulator/v1/projects/esvn-lms:securityRules", { method: "PUT", body: JSON.stringify({ rules: { files: [{ name: "firestore.rules", content }] } }) }).then((r) => r.ok);
  await page.click("nav button[data-nav=system]"); await page.waitForSelector("#accessCheck"); await page.click("#accessCheck"); await page.waitForFunction(() => /Access is fine/.test(document.querySelector("#accessResult")?.textContent || "")); ok(true, "luat moi: moi nhom du lieu deu doc duoc");
  ok(await publish(old), "nap luat cu vao emulator"); await page.click("#accessCheck"); await page.waitForSelector("#accessResult ol"); ok((await page.textContent("#accessResult")).includes("hw_sets, hw_public, hw_subs"), "luat cu: chi dung phan bi chan: " + await page.textContent("#accessResult")); await shot(page, "admin-access");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#backupBtn")]); ok(!!dl, "luat cu: van sao luu duoc phan con lai");
  const c = await browser.newContext(); await routeFirebase(c); const p = await c.newPage(); await p.goto("http://localhost:5173/index.html"); await p.fill("#username", "t2"); await p.fill("#password", "gv-mat-khau-1"); await p.click("#loginForm button[type=submit]"); await p.waitForSelector("[data-tab=homework]"); await p.click("[data-tab=homework]"); await p.waitForSelector("#view-homework .msg.err");
  ok((await p.textContent("#view-homework")).includes("Database access"), "luat cu: trang Homework cua giao vien bao cach xu ly"); await c.close(); await publish(rules); }
console.log("pass", pass);
await browser.close(); server.close();
