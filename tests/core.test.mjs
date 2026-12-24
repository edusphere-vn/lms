// Kiem thu phan loi (khong can trinh duyet): npm run test:core
import test from "node:test"; import assert from "node:assert/strict";
import * as G from "../public/assets/grid-core.js";
import * as I from "../public/assets/import-core.js";

test("khoa o va gio", () => {
  assert.equal(G.cellKey(0, 0), "0_0600"); assert.equal(G.cellKey(G.ROWS - 1, 6), "6_2330");
  assert.deepEqual(G.parseKey("2_2000"), { c: 2, r: 28 }); assert.equal(G.hhmm(G.START_MIN + 60 + 30), "07:30");
});
test("normName bo dau va khoang trang", () => assert.equal(G.normName("  Nguyễn  Đức Thịnh "), "nguyen duc thinh"));
test("TSV: ngoac kep, xuong dong, tab", () => {
  const rows = G.parseTSV('A\tB\n"x\ny"\t"he said ""hi"""\n');
  assert.deepEqual(rows, [["A", "B"], ["x\ny", 'he said "hi"']]);
  assert.equal(G.toTSV(rows), 'A\tB\n"x\ny"\t"he said ""hi"""');
});
test("dan ma tran, bo phan ngoai luoi, null xoa o", () => {
  let c = G.pasteMatrix({}, G.ROWS - 1, 6, [[{ t: "a" }, { t: "b" }], [{ t: "c" }, null]]);
  assert.deepEqual(Object.keys(c), ["6_2330"]);
  c = G.pasteMatrix(c, G.ROWS - 1, 6, [[null]]); assert.deepEqual(c, {});
});
test("keo o lap lai mau (xuong, len, ngang)", () => {
  const base = G.pasteMatrix({}, 4, 0, [[{ t: "A" }], [{ t: "B" }]]);
  const src = { r0: 4, r1: 5, c0: 0, c1: 0 };
  const down = G.fillRect(base, src, { r0: 6, r1: 9, c0: 0, c1: 0 });
  assert.deepEqual([6, 7, 8, 9].map((r) => G.getCell(down, r, 0).t), ["A", "B", "A", "B"]);
  const up = G.fillRect(base, src, { r0: 2, r1: 3, c0: 0, c1: 0 });
  assert.deepEqual([2, 3].map((r) => G.getCell(up, r, 0).t), ["A", "B"]);
  const right = G.fillRect(base, src, { r0: 4, r1: 5, c0: 1, c1: 3 });
  assert.equal(G.getCell(right, 5, 3).t, "B");
});
test("vung dich khi keo", () => {
  const s = { r0: 2, r1: 3, c0: 1, c1: 1 };
  assert.deepEqual(G.fillTarget(s, 6, 1), { r0: 4, r1: 6, c0: 1, c1: 1 });
  assert.deepEqual(G.fillTarget(s, 3, 4), { r0: 2, r1: 3, c0: 2, c1: 4 });
  assert.equal(G.fillTarget(s, 2, 1), null);
});
test("o Khong ranh giu mau, khong tinh vao so o", () => {
  const c = { "0_0600": { t: "An" }, "0_0630": { t: "", k: "na" }, "0_0700": { t: "Binh", k: "res" } };
  assert.equal(G.countSlots(c), 1);
  assert.deepEqual(G.setCell({}, 0, 0, { t: "", k: "na" }), { "0_0600": { t: "", k: "na" } });
  assert.deepEqual(G.setCell({}, 0, 0, { t: "" }), {});
});
test("trung gio giua hai giao vien, lop nhom, bo qua o Khong ranh", () => {
  const all = {
    T1: { "1_2000": { t: "Minh Nghia" }, "1_2030": { t: "An, Binh" }, "2_2000": { t: "Zed", k: "na" } },
    T2: { "1_2000": { t: "minh nghia" }, "1_2030": { t: "Binh" }, "2_2000": { t: "Zed" } },
    T3: { "3_2000": { t: "Minh Nghia" } },
  };
  const c = G.findConflicts(all);
  assert.deepEqual([...c.T1].sort(), ["1_2000", "1_2030"]); assert.deepEqual([...c.T2].sort(), ["1_2000", "1_2030"]);
  assert.equal(c.T3, undefined);
});

// ---------- nhap danh sach hoc vien ----------
const H = ["SC", "Agency", "Name", "Course", "Period", "Class", "Skd", "Length", "VTime", "Start", "Mo", "End", "Year", "Invoice", "Paid", "Status", "Type", "Teacher"];
const serial = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8)) / 86400000 + 25569;
const row = (o) => [o.sc, o.agency ?? "TEC", o.name, o.course ?? "ESL Speaking", o.weeks ?? 5, o.sessions ?? 10, o.skd ?? "Mon-Thu", o.len ?? 50, o.time ?? 20 / 24, serial(o.start ?? "2026-08-10"), 8, serial(o.end ?? "2026-09-14"), 2026, null, o.paid ?? "Paid", o.status ?? "Done", o.type ?? "New ", o.teacher ?? "Nyle", o.meet];
test("doc lich tuan, ngay, gio", () => {
  assert.deepEqual(I.parseSkd("MOn-Wed-Fri"), { days: [0, 2, 4], flexible: false });
  assert.deepEqual(I.parseSkd("Tue - Thu").days, [1, 3]); assert.equal(I.parseSkd("MTWTF").flexible, true); assert.deepEqual(I.parseSkd("Sat-Sun").days, [5, 6]);
  assert.equal(I.parseDate(serial("2026-08-10")), "2026-08-10"); assert.equal(I.parseDate("14/9/2026"), "2026-09-14"); assert.equal(I.parseTime(21 / 24), "21:00"); assert.equal(I.parseTime("09:30:00"), "09:30");
  assert.equal(I.courseId("IELTS Speaking"), "IELTS_SP"); assert.equal(I.courseId("Visa Interview"), "VISA_F1"); assert.equal(I.courseId("Cooking"), "");
});
test("chuan hoa danh sach: gop ten, agency, canh bao", () => {
  const rows = [["Hoc vien dang hoc"], H,
    row({ sc: "ES1", name: "Minh Nghia", agency: "TEC", teacher: "Nyle", meet: "https://meet.google.com/aaa" }),
    row({ sc: "ES2", name: "Minh Nghia ", agency: "Tec", teacher: "Nyle ", start: "2026-09-14", end: "2026-10-19", type: "Extend" }),
    row({ sc: "ES2", name: "Minh Nghia", agency: "TEC", teacher: "Nyle", start: "2026-09-14", end: "2026-10-19" }),   // dong trung hoan toan
    row({ sc: "ES1", name: "Ai Do", teacher: "Nyle" }),                                                          // SC dung cho hoc vien khac
    [null, null, "Tong ket", null, null, null, "Total Classes"],                                                 // dong rac cuoi sheet
    row({ sc: "ES4", name: "Huy", agency: "Smart Alpha", status: "CANCELLED", paid: "Paid", teacher: "Kristea" }),
    row({ sc: "ES5", name: "Lan", agency: "Smart Alpha", status: "DOne", paid: null, start: "2026-09-04", end: "2026-08-19", teacher: "Krishtea" }),
    row({ sc: "ES6", name: "Mai", course: "Cooking", skd: "Mon-Wed-Fri", status: "Processing" }),
    row({ sc: "ES7", name: "Cuong", skd: "MTWTF", status: "Processing" }),
    [null, null, null]];
  const p = I.parseStudentList(rows, { teachers: [{ id: "T1", name: "Nyle" }], agencies: [{ id: "TEC", name: "TEC" }] });
  assert.equal(p.records.length, 8); assert.equal(p.skipped, 1);
  const by = Object.fromEntries(p.records.map((r) => [r.sc + (r.rowNo === 5 ? "x" : r.name === "Ai Do" ? "y" : ""), r]));
  assert.equal(by.ES1.meetLink, "https://meet.google.com/aaa"); assert.equal(by.ES1.rowNo, 3); assert.equal(by.ES1.kind, "New"); assert.equal(by.ES1.startTime, "20:00");
  assert.equal(by.ES2x.dup, true); assert.equal(by.ES2.dup, false); assert.ok(by.ES1y.flags.some((f) => f.code === "sc_name_conflict"));
  assert.deepEqual(by.ES4.flags.map((f) => f.code), ["cancelled_paid"]);
  assert.ok(by.ES5.flags.some((f) => f.code === "end_before_start")); assert.equal(by.ES5.status, "End");   // Done trong file = Dừng (End)
  assert.ok(by.ES6.flags.some((f) => f.code === "course_unknown")); assert.ok(by.ES6.flags.some((f) => f.code === "skd_mismatch" && f.level === "info"));
  assert.ok(by.ES7.flags.some((f) => f.code === "skd_flexible"));
  assert.equal(by.ES2.agencyId, "TEC"); assert.equal(by.ES4.agencyId, "SMART-ALPHA");
  assert.equal(p.agencies.find((a) => a.id === "SMART-ALPHA").count, 2);
  assert.equal(p.teachers.find((t) => t.key === "nyle").suggestId, "T1");
  assert.ok(p.teachers.find((t) => t.key === "kristea").similarTo?.includes("Krishtea") || p.teachers.find((t) => t.key === "krishtea").similarTo?.includes("Kristea"));
});
test("tao danh sach ghi: SC giu nguyen qua cac goi, giao vien moi, billing tach rieng", () => {
  const rows = [H,
    row({ sc: "ES1", name: "Minh Nghia", status: "Done", teacher: "Zae", meet: "https://meet.google.com/aaa" }),
    row({ sc: "ES1", name: "Minh Nghia", start: "2026-09-14", end: "2026-10-19", type: "Extend", status: "Processing", teacher: "Nyle" }),
    row({ sc: "ES4", name: "Huy", status: "Cancelled", paid: "", teacher: "Zae" }),
    row({ sc: "ES9", name: "Minh  Nghia", status: "Done", teacher: "Zae", start: "2026-05-01", end: "2026-06-05" })];
  const p = I.parseStudentList(rows, { teachers: [{ id: "T1", name: "Nyle" }], agencies: [] });
  const all = new Set(p.records.map((r) => r.rowNo)), base = { include: all, teacherMap: { nyle: "T1" }, existingTeacherIds: ["T1", "T7"] };
  const out = I.buildWrites(p, base), get = (path) => out.writes.find((w) => w.path === path);
  assert.equal(out.students, 3); assert.equal(out.enrollments, 4); assert.equal(out.newTeachers, 1);
  assert.equal(get("teachers/T8").data.name, "Zae");                                  // ma moi tiep theo T7
  assert.deepEqual(get("students/ES1").data.packageScs, ["ES1", "ES1"]);              // 2 goi cua cung SC
  assert.deepEqual(get("students/ES1").union.teacherIds.sort(), ["T1", "T8"]);
  assert.equal(get("students/ES1").data.status, "Active"); assert.equal(get("students/ES1").data.meetLink, "https://meet.google.com/aaa");
  assert.equal(get("enrollments/ES1_2026-08-10").data.teacherId, "T8"); assert.equal(get("enrollments/ES1_2026-09-14").data.teacherId, "T1");
  assert.equal(get("enrollments/ES1_2026-09-14").data.sc, "ES1");
  assert.equal(get("billing/ES1_2026-08-10").data.paid, "Paid"); assert.equal(get("billing/ES4_2026-08-10"), undefined);
  assert.equal(get("students/ES4").data.status, "Inactive"); assert.deepEqual(get("students/ES4").union.teacherIds, []);   // goi bi huy khong gan giao vien
  assert.ok(!("paid" in get("enrollments/ES1_2026-08-10").data));                      // giao vien doc duoc enrollments => khong chua thong tin thu tien
  // gop cac SC cung ten thanh 1 hoc vien (ma = SC som nhat)
  const merged = I.buildWrites(p, { ...base, mergeByName: true });
  assert.equal(merged.students, 2); assert.equal(merged.writes.find((w) => w.path === "students/ES1"), undefined);   // ES9 hoc som nhat nen la ma hoc vien
  assert.deepEqual(merged.writes.find((w) => w.path === "students/ES9").data.packageScs.sort(), ["ES1", "ES1", "ES9"]);
});
test("gop hai cach viet ten giao vien thanh mot giao vien moi", () => {
  const rows = [H, row({ sc: "ES1", name: "A", teacher: "Kristea" }), row({ sc: "ES2", name: "B", teacher: "Krishtea" })];
  const p = I.parseStudentList(rows, {});
  const out = I.buildWrites(p, { include: new Set(p.records.map((r) => r.rowNo)), teacherMap: { kristea: "__new__", krishtea: "~kristea" } });
  assert.equal(out.newTeachers, 1);
  const ids = out.writes.filter((w) => w.path.startsWith("enrollments/")).map((w) => w.data.teacherId);
  assert.equal(new Set(ids).size, 1);
});
test("khong co tieu de", () => assert.ok(I.parseStudentList([["a", "b"]]).error));

// ---------- lich tuan: gop khoang gio, nhap ClassSKD ----------
import * as S from "../public/assets/schedule-import-core.js";
test("lich tuan cua hoc vien: gop o lien tiep, nhieu giao vien", () => {
  const all = { T1: { "1_2000": { t: "Minh Nghia" }, "1_2030": { t: "minh nghia" }, "3_2000": { t: "Minh Nghia" }, "3_2100": { t: "Minh Nghia" }, "4_2000": { t: "Minh Nghia", k: "na" } }, T2: { "1_0900": { t: "Lan, Minh Nghia" } } };
  assert.deepEqual(G.slotsForName(all, "Minh Nghia"), [
    { teacherId: "T2", day: 1, from: "09:00", to: "09:30" }, { teacherId: "T1", day: 1, from: "20:00", to: "21:00" },
    { teacherId: "T1", day: 3, from: "20:00", to: "20:30" }, { teacherId: "T1", day: 3, from: "21:00", to: "21:30" }]);
  assert.deepEqual(G.slotsForName(all, ""), []);
});
test("khop ten giao vien: bo danh xung, sai 1 ky tu", () => {
  const ts = [{ id: "T1", name: "Alden" }, { id: "T2", name: "Krishtea" }, { id: "T3", name: "Jules" }];
  assert.equal(I.matchTeacher("ALDEN ", ts).id, "T1"); assert.equal(I.matchTeacher("Sir JULES ", ts).id, "T3");
  assert.deepEqual(I.matchTeacher("KRISTEA", ts), { id: "T2", exact: false }); assert.equal(I.matchTeacher("Nella", ts), null);
});
const time = (h, m = 0) => (h * 60 + m) / 1440;
test("doc ClassSKD: khoi giao vien, mau o, gio ngoai luoi", () => {
  const rows = [["", "Victoria"], ["VN Time", "PH Time", "Monday", "Tuesday"],
    [time(7), time(8), "", ""], [time(8), time(9), "", "Nguyen Nha Uyen"], [time(8, 30), time(9, 30), "", "Nguyen Nha Uyen"], [time(2), time(3), "Dem", ""],
    ["", "Sir JULES "], ["VN Time", "Phil time", "Monday"], [time(20), time(21), "Thanh Danh"], [time(20, 30), time(21, 30), ""]];
  const fills = { "2,2": "980000", "3,3": "9FC5E8", "9,2": "FFFF00", "5,2": "F4CCCC" };
  const p = S.parseClassSkd(rows, (r, c) => fills[`${r},${c}`] || "");
  assert.equal(p.blocks.length, 2); assert.equal(p.dropped, 1);
  const [v, j] = p.blocks;
  assert.deepEqual(v.cells["0_0700"], { t: "", k: "na" }); assert.deepEqual(v.cells["1_0800"], { t: "Nguyen Nha Uyen" }); assert.equal(v.count, 2); assert.equal(v.marked, 1);
  assert.equal(j.name, "Jules"); assert.equal(j.key, "jules"); assert.deepEqual(j.cells["0_2000"], { t: "Thanh Danh" }); assert.deepEqual(j.cells["0_2030"], { t: "", k: "res" });
  const w = S.buildScheduleWrites(p.blocks, { teacherMap: { victoria: "T1", jules: "__new__" }, existingIds: ["T1", "T4"], existingCells: { T1: { "6_2330": { t: "Cu" } } }, overwrite: false });
  assert.equal(w.newTeachers, 1); assert.equal(w.writes.find((x) => x.path === "teachers/T5").data.name, "Jules");
  assert.ok(w.writes.find((x) => x.path === "schedule/T1").data.cells["6_2330"]); assert.ok(w.writes.find((x) => x.path === "schedule/T5"));
});

// ---------- nhap bao cao hoc vien ----------
import * as RI from "../public/assets/reports-import-core.js";
test("ghep hoc vien theo ten khong dau, goi y ten gan giong", () => {
  const st = [{ sc: "A", fullName: "Hồ Linh San" }, { sc: "B", fullName: "Ho Linh San" }, { sc: "C", fullName: "Quoc Tri" }];
  assert.equal(RI.matchStudents(" ho  linh san", st).exact.length, 2);
  assert.equal(RI.matchStudents("Quoc Tri Nguyen", st).exact.length, 0);
  assert.deepEqual(RI.matchStudents("Quoc Trii", st).near.map((s) => s.sc), ["C"]);
});
const rep0 = (over = {}) => ({ student: "A", teacher: "Miles", url: "https://drive/x", meetLink: "https://meet/x", warnings: [], scoreTable: [], attendance: [], rcs: [], ...over });
const ctx0 = (o = {}) => ({ sc: "ES1", teacherIdFor: (n) => ({ miles: "T2", alden: "T1" })[String(n).toLowerCase()] || "", agencyId: "TEC", minDate: "2026-01-01", student: {}, ...o });
test("ghep khoi bao cao voi diem danh theo thu tu, lay ngay diem danh, danh dau lech", () => {
  const att = [["2026-10-20", "Present"], ["2026-11-17", "Present"], ["2026-11-20", "Cancelled"], ["2026-11-21", "Absent"]].map(([date, status], i) => ({ no: i + 1, date, status }));
  const blocks = [{ date: "2026-10-20", status: "Present", teacher: "Miles", progress: "P1", academic: "A1", participation: "C1" }, { date: "2026-10-17", status: "Present", teacher: "MILES", progress: "P2", academic: "", participation: "" },
    { date: "", status: "Absent", teacher: "Miles", progress: "", academic: "x", participation: "" }];
  const p = RI.planReport(rep0({ attendance: att, rcs: [{ rc: 1, sessions: blocks }] }), ctx0());
  const s = Object.fromEntries(p.writes.filter((w) => w.path.startsWith("sessions/")).map((w) => [w.path.slice(13), w.data]));
  assert.deepEqual(Object.keys(s), ["2026-10-20", "2026-11-17", "2026-11-20", "2026-11-21"]);   // ngay diem danh thang ngay go sai 10-17
  assert.equal(s["2026-11-17"].reportDate, "2026-10-17"); assert.ok(s["2026-11-17"].flags.includes("date_differs"));
  assert.deepEqual([s["2026-10-20"].rcNo, s["2026-10-20"].rcSeq, s["2026-11-20"].rcNo, s["2026-11-21"].rcSeq], [1, 1, null, 3]);   // Cancelled khong tinh RC
  assert.equal(s["2026-11-21"].topic, ""); assert.equal(s["2026-11-21"].lesson, "x"); assert.equal(s["2026-10-20"].teacherId, "T2");   // khoi khong ngay nhan ngay tu diem danh
  assert.equal(s["2026-11-20"].topic, undefined); assert.deepEqual(s["2026-11-20"].attendance, { ES1: "Cancelled" });
  assert.deepEqual(s["2026-10-20"].agencyIds, ["TEC"]);
});
test("khac so buoi tinh thi ghep theo ngay, buoi le thanh 'chi co o mot ben'; loc theo ngay toi thieu", () => {
  const att = [{ no: 1, date: "2026-02-01", status: "Present" }, { no: 2, date: "2025-12-30", status: "Present" }, { no: 3, date: "2026-02-05", status: "Present" }];
  const blocks = [{ date: "2026-02-01", status: "Present", teacher: "", progress: "p", academic: "", participation: "" }, { date: "2026-02-09", status: "Present", teacher: "", progress: "q", academic: "", participation: "" }];
  const p = RI.planReport(rep0({ attendance: att, rcs: [{ rc: 1, sessions: blocks }] }), ctx0({ minDate: "2026-01-01" }));
  const s = Object.fromEntries(p.writes.filter((w) => w.path.startsWith("sessions/")).map((w) => [w.path.slice(13), w.data]));
  assert.deepEqual(Object.keys(s), ["2026-02-01", "2026-02-05", "2026-02-09"]);
  assert.deepEqual(s["2026-02-05"].flags, ["attendance_only"]); assert.deepEqual(s["2026-02-09"].flags, ["report_only"]); assert.equal(s["2026-02-01"].teacherId, "T2");   // lay GV cua file
  assert.equal(p.flagged, 2);
});
test("danh gia: lay tu bang diem General, nhan xet tu tab RC co cung diem, bo danh gia mau khong khop", () => {
  const scores = { Speaking: 12, Listening: 10, Pronunciation: 9, Vocabulary: 12, Grammar: 9 };
  const rep = rep0({ scoreTable: [{ remark: "Entrance", date: "2026-10-17", scores: { Speaking: 10, Listening: 9, Pronunciation: 8, Vocabulary: 10, Grammar: 8 }, level: "A2" }, { remark: "Exam 1", date: "2026-11-21", scores, level: "A2" }, { remark: "Exam 2", date: "", scores: {}, level: "A0" }],
    rcs: [{ rc: 1, sessions: [], evaluation: { date: "2026-11-21", scores, comments: { "General Review": "tot" } } }, { rc: 2, sessions: [], evaluation: { date: "", scores: { Speaking: 15, Listening: 15, Pronunciation: 15, Vocabulary: 15, Grammar: 15 }, comments: {} } }] });
  const p = RI.planReport(rep, ctx0()), ev = Object.fromEntries(p.writes.filter((w) => w.path.startsWith("evaluations/")).map((w) => [w.path, w.data]));
  assert.deepEqual(Object.keys(ev), ["evaluations/ES1_0", "evaluations/ES1_1"]);
  assert.equal(ev["evaluations/ES1_1"].comments["General Review"], "tot"); assert.equal(ev["evaluations/ES1_1"].kind, "Exam 1"); assert.equal(ev["evaluations/ES1_0"].comments["General Review"], undefined);
  assert.ok(p.warnings.some((w) => w.includes("RC2"))); assert.equal(p.writes.at(-1).path, "students/ES1");
  assert.equal(p.writes.at(-1).data.meetLink, "https://meet/x");
});

// ---------- tao buoi hoc tu luoi lich ----------
import * as SG from "../public/assets/session-gen-core.js";
test("dot lien tiep tren luoi: 2 o = 1 buoi 50 phut, o cach quang la buoi rieng", () => {
  const runs = SG.runsOf({ "1_2000": { t: "Minh" }, "1_2030": { t: "minh" }, "1_2130": { t: "Minh" }, "1_2200": { t: "An", k: "na" }, "3_0900": { t: "Lan, Binh" } });
  assert.deepEqual(runs.filter((r) => r.col === 1).map((r) => [r.rows, r.text]), [[2, "Minh"], [1, "Minh"]]);
  assert.equal(runs.length, 3);
});
test("tao buoi hoc tuan: thu trong tuan, ghep hoc vien, lop nhom, bo qua buoi da co", () => {
  const students = [{ sc: "ES1", fullName: "Minh Nghia", agencyId: "TEC" }, { sc: "ES2", fullName: "Lan" }, { sc: "ES3", fullName: "Binh" }, { sc: "ES4", fullName: "Trùng" }, { sc: "ES5", fullName: "Trung" }];
  const schedules = { T1: { "1_2000": { t: "Minh Nghia" }, "1_2030": { t: "Minh Nghia" }, "3_0900": { t: "Lan, Binh, Nguoi La" }, "4_1000": { t: "Trung" }, "0_0600": { t: "Minh Nghia" } } };
  const r = SG.generateSessions({ schedules, students, from: "2026-11-23", to: "2026-11-29", existing: new Set(["ES2_2026-11-26"]) });   // 23/11/2026 la thu Hai
  const by = Object.fromEntries(r.sessions.map((s) => [s.id, s.data]));
  assert.deepEqual(Object.keys(by).sort(), ["ES1_2026-11-23", "ES1_2026-11-24"]);
  assert.equal(by["ES1_2026-11-24"].minutes, 50); assert.equal(by["ES1_2026-11-24"].time, "20:00"); assert.deepEqual(by["ES1_2026-11-24"].agencyIds, ["TEC"]);
  assert.equal(by["ES1_2026-11-23"].time, "06:00"); assert.equal(by["ES1_2026-11-23"].minutes, 25);
  assert.equal(r.skippedExisting, 1);                                                    // ES2_2026-11-26 da co
  assert.ok(!by["ES2_2026-11-26"]); assert.equal(r.sessions.length, 2 + 0);
  assert.ok(r.unresolved.some((u) => u.name === "Nguoi La" && u.reason === "missing") && r.unresolved.some((u) => u.name === "Trung" && u.reason === "ambiguous"));
  assert.deepEqual([...SG.dateRange("2026-11-29", "2026-12-01")].map((d) => d.iso + ":" + d.col), ["2026-11-29:6", "2026-11-30:0", "2026-12-01:1"]);
});

test("dong bo lich: chi ghi phan thay doi, khong dung buoi da qua / da diem danh / khong do luoi tao", () => {
  const P = (id, date, time = "20:00", extra = {}) => ({ id, data: { date, time, minutes: 25, teacherId: "T1", scs: ["S1"], agencyIds: [], source: "schedule", attendance: {}, ...extra } });
  const E = (id, date, time = "20:00", extra = {}) => ({ id, date, time, minutes: 25, teacherId: "T1", scs: ["S1"], agencyIds: [], source: "schedule", attendance: {}, ...extra });
  const planned = [P("new", "2026-12-02"), P("same", "2026-12-03"), P("moved", "2026-12-04", "21:00"), P("past", "2026-11-28", "21:00"), P("done", "2026-12-05", "21:00"), P("imp", "2026-12-06", "21:00")];
  const existing = [E("same", "2026-12-03"), E("moved", "2026-12-04"), E("past", "2026-11-28"), E("done", "2026-12-05", "20:00", { attendance: { S1: "Present" } }), E("imp", "2026-12-06", "20:00", { source: "import" }),
    E("gone", "2026-12-07"), E("goneOld", "2026-11-27"), E("goneTouched", "2026-12-08", "20:00", { reportedAt: 1 }), E("makeup", "2026-12-09", "20:00", { source: "makeup" }), E("otherT", "2026-12-10", "20:00", { teacherId: "T2" })];
  const d = SG.diffSessions({ planned, existing, today: "2026-11-30" });
  assert.deepEqual(d.create.map((x) => x.id), ["new"]);
  assert.deepEqual(d.update.map((x) => [x.id, x.data.time]), [["moved", "21:00"]]);
  assert.deepEqual(d.remove.sort(), ["gone", "otherT"]);
  assert.equal(d.unchanged, 1); assert.equal(d.kept, 3);                 // past, done, imp
  const one = SG.diffSessions({ planned, existing, today: "2026-11-30", teacherIds: new Set(["T1"]) });
  assert.deepEqual(one.remove, ["gone"], "dong bo rieng mot giao vien khong xoa buoi cua giao vien khac");
  assert.equal(SG.diffSessions({ planned: [P("same", "2026-12-03")], existing: [E("same", "2026-12-03")], today: "2026-11-30" }).update.length, 0, "chay lai lan hai: khong ghi gi");
});

import { findClash } from "../public/assets/sessions-filter.js";
test("one moved class: the schedule sync leaves it alone, and a new time is checked against the other classes of the day", () => {
  const moved = { id: "S1_2026-12-03", date: "2026-12-04", time: "10:00", minutes: 25, teacherId: "T2", scs: ["S1"], agencyIds: [], source: "moved", attendance: {} };
  const plan = { id: "S1_2026-12-03", data: { date: "2026-12-03", time: "20:00", minutes: 25, teacherId: "T1", scs: ["S1"], agencyIds: [], source: "schedule" } };
  const d = SG.diffSessions({ planned: [plan], existing: [moved], today: "2026-11-30" }); assert.deepEqual([d.create.length, d.update.length, d.remove.length, d.kept], [0, 0, 0, 1]);
  assert.deepEqual(SG.diffSessions({ planned: [], existing: [moved], today: "2026-11-30" }).remove, [], "a moved class is not removed when the grid changes");
  const day = [{ id: "a", time: "10:00", minutes: 50, scs: ["S1"], teacherId: "T1", attendance: {} }, { id: "b", time: "12:00", minutes: 25, scs: ["S2"], teacherId: "T2", attendance: { S2: "Cancelled" } }];
  assert.equal(findClash(day, { time: "10:30", minutes: 25, scs: ["S1"], teacherId: "T9" }).student.id, "a");
  assert.equal(findClash(day, { time: "09:40", minutes: 25, scs: ["S3"], teacherId: "T1" }).teacher.id, "a");
  assert.equal(findClash(day, { time: "10:50", minutes: 25, scs: ["S1"], teacherId: "T1" }), null, "back to back is fine");
  assert.equal(findClash(day, { time: "12:00", minutes: 25, scs: ["S2"], teacherId: "T2" }), null, "a cancelled class leaves the time free");
  assert.equal(findClash(day, { id: "a", time: "10:00", minutes: 25, scs: ["S1"], teacherId: "T1" }), null, "a class never clashes with itself");
});

import * as RC from "../public/assets/rc-core.js";
test("RC: Present/Absent tinh, Cancelled khong, 10 buoi = 1 RC, xep theo ngay gio qua nhieu giao vien", () => {
  const ss = [];
  for (let i = 1; i <= 11; i++) ss.push({ id: `a${i}`, date: `2026-01-${String(i).padStart(2, "0")}`, time: "08:00", scs: ["S1"], attendance: { S1: i === 3 ? "Cancelled" : i === 4 ? "Absent" : "Present" }, teacherId: i % 2 ? "T1" : "T2" });
  const { updates } = RC.recomputeRc(ss), by = Object.fromEntries(updates.map((u) => [u.id, u.data]));
  assert.equal(by.a3, undefined);                                   // buoi huy khong co so (khong can cap nhat)
  assert.deepEqual([by.a1.rcNo, by.a1.rcSeq], [1, 1]);
  assert.deepEqual([by.a4.rcNo, by.a4.rcSeq], [1, 3]);              // vang van tinh, huy khong chen vao
  assert.deepEqual([by.a10.rcNo, by.a10.rcSeq], [1, 9]);
  assert.deepEqual([by.a11.rcNo, by.a11.rcSeq], [1, 10]);
  ss.push({ id: "b", date: "2026-02-01", time: "08:00", scs: ["S1"], attendance: { S1: "Present" } });
  const u2 = RC.recomputeRc(ss.map((s) => ({ ...s, ...(by[s.id] || {}) }))).updates;
  assert.deepEqual(u2.map((u) => [u.id, u.data.rcNo, u.data.rcSeq]), [["b", 2, 1]]);   // chi buoi moi thay doi
});
test("RC: lop nhom moi hoc vien co so rieng; buoi da chot luong khong bi sua", () => {
  const ss = [{ id: "g1", date: "2026-01-01", time: "09:00", scs: ["A", "B"], attendance: { A: "Present", B: "Cancelled" } }, { id: "g2", date: "2026-01-02", time: "09:00", scs: ["B"], attendance: { B: "Present" }, locked: true }];
  const r = RC.recomputeRc(ss);
  assert.deepEqual(r.updates[0].data.rc, { A: { no: 1, seq: 1 } });
  assert.equal(r.skippedLocked, 1);
});
test("hoc bu: tim buoi huy chua bu, tao buoi bu co makeupOf va het cho sau khi co", () => {
  const ss = [{ id: "c1", date: "2026-01-05", time: "10:00", minutes: 50, scs: ["S1"], attendance: { S1: "Cancelled" }, teacherId: "T1", agencyIds: ["X"] }];
  const p = RC.pendingMakeups(ss); assert.equal(p.length, 1);
  const m = RC.makeupSession(p[0], { date: "2026-01-08", time: "11:00", teacherId: "T2" });
  assert.equal(m.data.makeupOf, "c1"); assert.equal(m.data.minutes, 50); assert.deepEqual(m.data.scs, ["S1"]);
  assert.equal(RC.pendingMakeups([...ss, { id: m.id, ...m.data }]).length, 0);
});

import * as PY from "../public/assets/payroll-core.js";
test("luong: 25p/50p, vang, huy, lop nhom, don gia rieng cua giao vien, ky thang", () => {
  const cfg = { rate_25: { value: 100 }, rate_50: { value: 200 }, rate_absent_25: { value: 25 }, rate_absent_50: { value: 50 } };
  const S = (id, minutes, att, extra = {}) => ({ id, date: "2026-11-05", time: "08:00", minutes, teacherId: "T1", scs: Object.keys(att), attendance: att, ...extra });
  const rows = PY.computePayroll({ config: cfg, teachers: [{ id: "T1", name: "Alden" }], sessions: [
    S("a", 25, { X: "Present" }), S("b", 50, { X: "Present" }), S("c", 25, { X: "Absent" }), S("d", 50, { X: "Absent" }),
    S("e", 25, { X: "Cancelled" }), S("f", 50, { X: "Absent", Y: "Present" }), S("g", 25, { X: "" })] });
  assert.equal(rows[0].total, 100 + 200 + 25 + 50 + 0 + 200 + 0);
  assert.deepEqual([rows[0].present, rows[0].absent, rows[0].cancelled, rows[0].unreported], [3, 2, 1, 1]);
  const r2 = PY.computePayroll({ config: cfg, teachers: [{ id: "T1", name: "A", rate25: 120 }], sessions: [S("a", 25, { X: "Present" }), S("b", 50, { X: "Present" })] });
  assert.equal(r2[0].total, 320);                                   // 120 rieng + 200 chung
  assert.deepEqual(PY.monthRange("2026-02"), { from: "2026-02-01", to: "2026-02-28" });
  assert.deepEqual(PY.monthRange("2026-11"), { from: "2026-11-01", to: "2026-11-30" });
  assert.ok(PY.payrollCsv(rows, "2026-11").includes("TOTAL"));
});

import * as RP from "../public/assets/report-core.js";
test("bao cao hoc vien: an buoi huy, dem 10 buoi/RC, moi nhat truoc, danh gia cua dung hoc vien", () => {
  const ss = Array.from({ length: 12 }, (_, i) => ({ id: "s" + i, date: `2026-01-${String(i + 1).padStart(2, "0")}`, scs: ["A"], attendance: { A: i === 2 ? "Cancelled" : "Present" } }));
  ss.push({ id: "x", date: "2026-01-20", scs: ["B"], attendance: { B: "Present" } });
  const r = RP.buildReport({ sc: "A", sessions: ss, evaluations: [{ sc: "A", rcNo: 1 }, { sc: "B", rcNo: 1 }] });
  assert.equal(r.counted, 11); assert.equal(r.items[0].id, "s11"); assert.ok(!r.items.some((s) => s.id === "s2"));
  assert.deepEqual([r.rcNo, r.inRc], [2, 1]); assert.equal(r.evaluations.length, 1);
});

import * as SF from "../public/assets/sessions-filter.js";
test("loc buoi hoc: theo giao vien, ten hoc vien khong dau, trang thai", () => {
  const ss = [{ id: "1", date: "2026-01-02", teacherId: "T1", scs: ["A"], attendance: { A: "Present" } }, { id: "2", date: "2026-01-01", teacherId: "T2", scs: ["B"], attendance: {} }];
  const names = { A: "Đào Hữu", B: "Lê Văn" }, o = { names, normName: G.normName };
  assert.deepEqual(SF.filterSessions(ss, {}, o).map((s) => s.id), ["2", "1"]);
  assert.deepEqual(SF.filterSessions(ss, { teacherId: "T1" }, o).map((s) => s.id), ["1"]);
  assert.deepEqual(SF.filterSessions(ss, { student: "dao huu" }, o).map((s) => s.id), ["1"]);
  assert.deepEqual(SF.filterSessions(ss, { status: "none" }, o).map((s) => s.id), ["2"]);
  assert.equal(SF.sessionStatus(ss[0]), "Present");
});

import * as EV from "../public/assets/eval-core.js";
test("danh gia cuoi RC: ESL tong /100 va CEFR", () => {
  const spec = EV.evalSpec("ESL_SP");
  assert.equal(spec.totalMax, 100); assert.equal(spec.criteria.length, 5);
  assert.deepEqual(EV.computeResult(spec, { Speaking: 15, Listening: 15, Pronunciation: 15, Vocabulary: 15, Grammar: 15 }), { total: 75, level: "B2" });
  assert.equal(EV.computeResult(spec, { Speaking: 15 }).total, null);
  assert.equal(EV.computeResult(spec, { Speaking: 0, Listening: 0, Pronunciation: 0, Vocabulary: 0, Grammar: 0 }).level, "A0");
  assert.equal(EV.computeResult(spec, { Speaking: 20, Listening: 20, Pronunciation: 20, Vocabulary: 20, Grammar: 20 }).level, "C2");
});
test("danh gia cuoi RC: IELTS Band lam tron 0.5", () => {
  const spec = EV.evalSpec("IELTS_SP");
  assert.equal(spec.max, 9); assert.equal(spec.totalKey, "Band Score");
  assert.deepEqual(EV.computeResult(spec, { "Fluency and Coherence": 5.5, "Lexical Resource": 5, "Grammatical Range and Accuracy": 5, Pronunciation: 4.5 }), { total: 5, level: "B1" });
  assert.equal(EV.computeResult(spec, { "Fluency and Coherence": 6, "Lexical Resource": 6, "Grammatical Range and Accuracy": 6, Pronunciation: 7 }).total, 6.5);
  assert.equal(EV.computeResult(spec, { "Fluency and Coherence": 5, "Lexical Resource": 5, "Grammatical Range and Accuracy": 5, Pronunciation: 6 }).total, 5.5);
  assert.equal(EV.evalSpec("KHONG_CO").ielts, false);
});
test("danh gia cuoi RC: kiem tra diem va tao ban ghi", () => {
  const esl = EV.evalSpec("ESL_AD"), ie = EV.evalSpec("IELTS_SP");
  assert.equal(EV.validateScores(esl, { Speaking: 21 }).length, 1); assert.equal(EV.validateScores(esl, { Speaking: 7.5 }).length, 1); assert.equal(EV.validateScores(esl, { Speaking: 20, Grammar: "" }).length, 0);
  assert.equal(EV.validateScores(ie, { Pronunciation: 5.25 }).length, 1); assert.equal(EV.validateScores(ie, { Pronunciation: 5.5 }).length, 0);
  const ev = EV.makeEvaluation({ sc: "ES112", no: 2, spec: esl, date: "2026-11-20", scores: { Speaking: "15", Listening: 14, Pronunciation: 13, Vocabulary: 12, Grammar: 11 }, comments: { Speaking: " tốt ", Listening: "" }, teacherId: "T2", agencyId: "OEC", status: "Draft", now: 1 });
  assert.equal(ev.kind, "Exam 2"); assert.equal(ev.total, 65); assert.equal(ev.level, "B1"); assert.deepEqual(ev.comments, { Speaking: "tốt" }); assert.equal(ev.scores.Speaking, 15); assert.equal(EV.evalId("ES112", 2), "ES112_2");
  const b = EV.makeEvaluation({ sc: "X", no: 0, spec: ie, date: "", scores: { "Fluency and Coherence": 6, "Lexical Resource": 6, "Grammatical Range and Accuracy": 6, Pronunciation: 6 }, band: "6.5", status: "Submitted" });
  assert.equal(b.kind, "Entrance"); assert.equal(b.total, 6.5); assert.equal(b.scores["Band Score"], 6.5); assert.equal(b.level, "B2");
  assert.equal(EV.totalOf({ scores: { Speaking: 10, Listening: 10, Pronunciation: 10, Vocabulary: 10, Grammar: 10 } }, esl), 50);
});

// ---------- hoc phi, phu cap ----------
import { computePayroll } from "../public/assets/payroll-core.js";
import { paidOf, debtOf, statusOf, isOverdue, rateOf, commissionOf, totalsOf, validateTuition, lastPayment } from "../public/assets/tuition-core.js";
test("tuition status, debt, commission", () => {
  const none = { totalFee: 10000000, installments: [] }, part = { totalFee: 10000000, installments: [{ amount: 4000000, date: "2026-11-02" }, { amount: 1000000, date: "2026-11-20" }] }, full = { totalFee: 5000000, installments: [{ amount: 5000000, date: "2026-11-01" }] };
  assert.equal(statusOf(none), "pending"); assert.equal(statusOf(part), "partial"); assert.equal(statusOf(full), "paid");
  assert.equal(paidOf(part), 5000000); assert.equal(debtOf(part), 5000000); assert.equal(debtOf(full), 0); assert.equal(lastPayment(part), "2026-11-20");
  assert.equal(statusOf({ totalFee: 0, installments: [] }), "pending");
  assert.equal(isOverdue({ ...part, dueDate: "2026-11-10" }, "2026-11-29"), true); assert.equal(isOverdue({ ...full, dueDate: "2026-11-10" }, "2026-11-29"), false); assert.equal(isOverdue({ ...part }, "2026-11-29"), false);
  assert.equal(rateOf({}), 15); assert.equal(rateOf({ commissionRate: 20 }), 20); assert.equal(rateOf({ commissionRate: 0 }), 0); assert.equal(rateOf({ commissionRate: "" }), 15); assert.equal(rateOf({ commissionRate: 150 }), 15);
  assert.deepEqual(commissionOf(part, 15), { estimated: 1500000, reconciled: 750000 });
  const t = totalsOf([none, part, full], 15); assert.equal(t.totalFee, 25000000); assert.equal(t.paid, 10000000); assert.equal(t.debt, 15000000); assert.equal(t.ratio, 40); assert.equal(t.estimated, 3750000);
});
test("tuition validation", () => {
  assert.equal(validateTuition({ totalFee: 100, installments: [{ amount: 50, date: "2026-11-01" }] }).length, 0);
  assert.equal(validateTuition({ totalFee: 0, installments: [] }).length, 1);
  assert.equal(validateTuition({ totalFee: 100, installments: [{ amount: 0, date: "" }] }).length, 2);
});
test("payroll allowance adds to total and creates row for teacher without sessions", () => {
  const rows = computePayroll({ sessions: [{ id: "a", date: "2026-11-02", time: "09:00", minutes: 50, teacherId: "T1", scs: ["S1"], attendance: { S1: "Present" } }], teachers: [{ id: "T1", name: "A" }, { id: "T2", name: "B" }], config: {}, allowances: { T1: { amount: 50, note: "thuong" }, T2: { amount: 30 } } });
  assert.equal(rows.length, 2); const a = rows.find((r) => r.teacherId === "T1"), b = rows.find((r) => r.teacherId === "T2");
  assert.equal(a.total, 200); assert.equal(a.allowance, 50); assert.equal(a.grand, 250); assert.equal(b.total, 0); assert.equal(b.grand, 30);
});

// ---- Thoi luong 25/50/100 phut, lop demo (phi giao vien = rate_demo, mac dinh 0), buoi demo khong tinh RC ----
import { sessionPay, ratesFor } from "../public/assets/payroll-core.js";
import * as DM from "../public/assets/demo-core.js";
const ses = (o) => ({ id: "x", date: "2026-11-02", time: "09:00", minutes: 25, teacherId: "T1", scs: ["S1"], attendance: { S1: "Present" }, ...o });
test("luong: 25/50/100 phut va vang theo tung muc", () => {
  const r = ratesFor({}, {});
  assert.deepEqual([25, 50, 100].map((m) => sessionPay(ses({ minutes: m }), r).amount), [100, 200, 400]);
  assert.deepEqual([25, 50, 100].map((m) => sessionPay(ses({ minutes: m, attendance: { S1: "Absent" } }), r).amount), [25, 50, 100]);
  assert.equal(ratesFor({ rate_100: { value: 500 } }, { rate100: 700 }).r100, 700, "don gia rieng cua giao vien thang cau hinh");
  assert.equal(ratesFor({ rate_100: { value: 500 } }, {}).r100, 500);
});
test("luong: lop demo tra 0 mac dinh, dat rate_demo mot cho la doi cho moi buoi demo", () => {
  const sessions = [ses({ id: "d1", kind: "demo", minutes: 50 }), ses({ id: "d2", kind: "demo", minutes: 100, attendance: { S1: "Absent" } }), ses({ id: "d3", kind: "demo", attendance: { S1: "Cancelled" } }), ses({ id: "n1", minutes: 50 })];
  const [a] = computePayroll({ sessions, teachers: [{ id: "T1", name: "A" }], config: {} });
  assert.equal(a.total, 200, "chi buoi chinh khoa 50p duoc tra");
  assert.deepEqual([a.demo, a.present, a.absent, a.cancelled], [2, 1, 0, 1]);
  assert.equal(a.lines.filter((l) => l.demo).length, 2);
  const [b] = computePayroll({ sessions, teachers: [{ id: "T1", name: "A" }], config: { rate_demo: { value: 30 } } });
  assert.equal(b.total, 200 + 30 + 30, "Present va Absent cua demo cung tra rate_demo; Cancelled van 0");
  assert.equal(sessionPay(ses({ kind: "demo" }), ratesFor({ rate_demo: { value: 30 } }, { rate50: 999 })).amount, 30, "don gia rieng cua giao vien khong anh huong demo");
});
test("RC: buoi demo khong duoc danh so va khong can hoc bu", () => {
  const list = [ses({ id: "d", kind: "demo", date: "2026-11-01" }), ses({ id: "a", date: "2026-11-02" }), ses({ id: "c", kind: "demo", date: "2026-11-03", attendance: { S1: "Cancelled" } })];
  const { updates } = RC.recomputeRc(list);
  const byId = Object.fromEntries(updates.map((u) => [u.id, u.data]));
  assert.equal(byId.a.rcNo, 1); assert.equal(byId.a.rcSeq, 1, "buoi chinh khoa dau tien la buoi 1 du truoc do co buoi demo");
  assert.ok(!byId.d || byId.d.rcNo === null);
  assert.equal(RC.pendingMakeups(list).length, 0);
});
test("lap lich: buoi chi gom hoc vien demo duoc danh dau kind demo; bao cao hoc vien bo qua buoi demo", () => {
  const cells = { "0_0900": { t: "Anna Le" }, "1_0900": { t: "Bao Tran" } };
  const r = SG.generateSessions({ schedules: { T1: cells }, students: [{ sc: "D1", fullName: "Anna Le", stage: "demo" }, { sc: "E1", fullName: "Bao Tran", stage: "enrolled" }], from: "2026-11-02", to: "2026-11-03" });
  const kinds = Object.fromEntries(r.sessions.map((s) => [s.data.scs[0], s.data.kind]));
  assert.deepEqual(kinds, { D1: "demo", E1: undefined });
  const rep = RP.buildReport({ sc: "D1", sessions: [ses({ scs: ["D1"], kind: "demo", attendance: { D1: "Present" } }), ses({ id: "y", scs: ["D1"], attendance: { D1: "Present" } })] });
  assert.equal(rep.counted, 1);
});
test("demo-core: tao buoi demo, chot dang ky thanh hoc vien chinh thuc", () => {
  assert.deepEqual(DM.MINUTE_OPTIONS, [25, 50, 100]);
  assert.equal(DM.stageOf({}), "enrolled"); assert.equal(DM.stageOf({ stage: "demo" }), "demo");
  const st = { sc: "ES9", agencyId: "AG1", minutes: 50, stage: "demo", teacherIds: ["T1"] };
  const d = DM.demoSession({ student: st, date: "2026-12-01", time: "19:30", teacherId: "T1" });
  assert.equal(d.id, "ES9_2026-12-01_1930_demo"); assert.equal(d.data.minutes, 50); assert.equal(d.data.kind, "demo"); assert.deepEqual(d.data.agencyIds, ["AG1"]);
  assert.equal(DM.demoSession({ student: st, date: "2026-12-01", time: "19:30", teacherId: "T1", minutes: 100 }).data.minutes, 100);
  const p = DM.enrollPlan({ student: st, courseId: "ESL_SP", teacherId: "T1", teacherName: "Jules", sessions: 40, startDate: "2026-12-07", now: 1 });
  assert.equal(p.student.stage, "enrolled"); assert.equal(p.student.status, "Active"); assert.equal(p.student.minutes, 50);
  assert.equal(p.enrollment.id, "ES9_2026-12-07"); assert.equal(p.enrollment.data.courseId, "ESL_SP"); assert.equal(p.enrollment.data.sessions, 40); assert.equal(p.enrollment.data.agencyId, "AG1");
  assert.equal(DM.validateEnroll({ courseId: "", teacherId: "T1", startDate: "2026-12-07" }), "Choose a course.");
  assert.equal(DM.validateEnroll({ courseId: "A", teacherId: "T1", startDate: "2026-12-07" }), "");
});

import * as PK from "../public/assets/package-core.js";
test("trang thai goi hoc: du lieu cu quy ve On Going / End / Hold / Cancelled", () => {
  assert.deepEqual(["Processing", "Active", "", undefined, "on going", "OnGoing"].map(PK.pkgStatus), Array(6).fill("OnGoing"));
  assert.deepEqual(["Done", "end", "END"].map(PK.pkgStatus), ["End", "End", "End"]);
  assert.equal(PK.pkgStatus("hold"), "Hold"); assert.equal(PK.pkgStatus("Canceled"), "Cancelled"); assert.equal(PK.pkgStatus("Lạ"), "Lạ");
  assert.equal(PK.pkgLabel("Processing"), "On going"); assert.equal(PK.pkgLabel("Done"), "Ended");
  assert.ok(PK.isOverdueOngoing({ status: "Processing", endDate: "2026-11-01" }, "2026-11-30"));
  assert.ok(!PK.isOverdueOngoing({ status: "End", endDate: "2026-11-01" }, "2026-11-30"));
  assert.equal(PK.studentStatusFrom(["End", "OnGoing"]), "Active"); assert.equal(PK.studentStatusFrom(["Done", "Hold"]), "Hold");
  assert.equal(PK.studentStatusFrom(["Done"]), "Inactive"); assert.equal(PK.studentStatusFrom(["", undefined]), "");
  assert.equal(DM.enrollPlan({ student: { sc: "X" }, courseId: "C", teacherId: "T", startDate: "2026-12-01" }).enrollment.data.status, "OnGoing");
});
test("demo: doi lich (buoi cu thanh Huy, tro sang buoi moi) va huy demo", () => {
  const st = { sc: "D1", minutes: 25, stage: "demo" };
  const old = { id: "D1_2026-12-01_1900_demo", date: "2026-12-01", time: "19:00", minutes: 50, kind: "demo", attendance: {} };
  const r = DM.reschedulePlan({ student: st, old, date: "2026-12-03", time: "20:00", teacherId: "T2" });
  assert.equal(r.create.id, "D1_2026-12-03_2000_demo"); assert.equal(r.create.data.minutes, 50, "giu thoi luong buoi cu");
  assert.deepEqual(r.cancelOld, { id: old.id, data: { "attendance.D1": "Cancelled", rescheduledTo: r.create.id, cancelReason: "Trial moved" } });
  assert.deepEqual([r.student.demoStatus, r.student.demoAt, r.student.demoSessionId], ["rescheduled", "2026-12-03 20:00", r.create.id]);
  assert.ok(DM.reschedulePlan({ student: st, old, date: "2026-12-01", time: "19:00", teacherId: "T2" }).error);
  assert.equal(DM.reschedulePlan({ student: st, old: { ...old, attendance: { D1: "Present" } }, date: "2026-12-03", time: "20:00", teacherId: "T2" }).cancelOld, null, "buoi da hoc khong bi huy");
  const sessions = [old, { ...old, id: "past", date: "2026-11-20" }, { ...old, id: "main", kind: undefined }, { ...old, id: "done", date: "2026-12-02", attendance: { D1: "Absent" } }];
  const c = DM.cancelDemoPlan({ student: st, sessions, today: "2026-11-30", reason: "Không chốt", now: 5 });
  assert.deepEqual(c.sessions.map((x) => x.id), [old.id]);
  assert.deepEqual(c.student, { demoStatus: "cancelled", status: "Inactive", demoCancelReason: "Không chốt", demoCancelledAt: 5 });
  assert.equal(DM.demoStatusOf({}), ""); assert.equal(DM.demoStatusOf({ demoStatus: "rescheduled" }), "rescheduled");
  const g = SG.generateSessions({ schedules: { T1: { "0_0900": { t: "Anna" }, "1_0900": { t: "Bao" } } }, students: [{ sc: "D1", fullName: "Anna", stage: "demo", demoStatus: "cancelled" }, { sc: "D2", fullName: "Bao", stage: "demo" }], from: "2026-11-02", to: "2026-11-03" });
  assert.deepEqual(g.sessions.map((x) => x.data.scs[0]), ["D2"], "demo da huy khong tao buoi tu luoi"); assert.equal(g.unresolved.length, 0);
});


// ---- Class report rules (Dec 2026): photo, order lock, pay only for complete reports ----
import * as RR from "../public/assets/report-rules.js";
import * as PC from "../public/assets/perf-chart.js";
const cls = (o) => ({ id: o.id, teacherId: "T1", scs: ["S1"], date: "2026-12-15", time: "09:00", minutes: 50, attendance: {}, ...o });
const done = { attendance: { S1: "Present" }, proof: { key: "proof/x/1.jpg" }, topic: "Unit 3", lesson: "Past tense", feedback: "Good" };
test("report-rules: what is missing and when a report is complete", () => {
  assert.deepEqual(RR.missingParts(cls({ id: "a" })), ["attendance"]);
  assert.deepEqual(RR.missingParts(cls({ id: "a", attendance: { S1: "Present" } })), ["photo", "progress", "studied", "comment"]);
  assert.deepEqual(RR.missingParts(cls({ id: "a", attendance: { S1: "Absent" } })), ["photo"]);
  assert.deepEqual(RR.missingParts(cls({ id: "a", attendance: { S1: "Cancelled" } })), []);
  assert.deepEqual(RR.missingParts(cls({ id: "a", kind: "demo", attendance: { S1: "Present" }, proof: { key: "k" } })), []);
  assert.ok(RR.isComplete(cls({ id: "a", ...done })));
  assert.deepEqual(RR.missingParts(cls({ id: "a", ...done, proof: { key: "k", invalid: true } })), ["photo"]);
  assert.deepEqual(RR.missingParts(cls({ id: "a", scs: ["S1", "S2"], ...done })), ["attendance"]);   // group class: every student marked
  assert.equal(RR.rulesFrom({}), RR.DEFAULT_RULES_FROM);
  assert.equal(RR.rulesFrom({ report_rules_from: { value: "2027-01-01" } }), "2027-01-01");
  assert.equal(RR.rulesFrom({ report_rules_from: { value: "junk" } }), RR.DEFAULT_RULES_FROM);
});
test("report-rules: next report opens only after the previous one, never before class starts", () => {
  const now = new Date(2026, 11, 20, 12, 0).getTime(), from = "2026-12-14";
  const a = cls({ id: "a", date: "2026-12-15" }), b = cls({ id: "b", date: "2026-12-17" }), c = cls({ id: "c", date: "2026-12-25" });
  const other = cls({ id: "o", date: "2026-12-14", scs: ["S9"] }), old = cls({ id: "old", date: "2026-12-10" }), lockedPay = cls({ id: "l", date: "2026-12-14", locked: true });
  const all = [a, b, c, other, old, lockedPay];
  assert.equal(RR.lockOf(a, all, { now, from }), null);                    // first open report: other student / old / payroll-closed ones do not block
  assert.equal(RR.lockOf(b, all, { now, from }).kind, "previous");
  assert.equal(RR.lockOf(b, all, { now, from }).prev.id, "a");
  assert.equal(RR.lockOf(c, all, { now, from }).kind, "future");
  assert.equal(RR.lockOf(old, all, { now, from }), null);                  // before the rules start date: no lock
  Object.assign(a, done);
  assert.equal(RR.lockOf(b, all, { now, from }), null);
  assert.equal(RR.lockOf(b, [a, b, cls({ id: "x", teacherId: "T2", date: "2026-12-16" })], { now, from }), null);   // another teacher's class does not block
});
test("payroll: incomplete reports are not paid; late reports are marked", () => {
  const rates = PY.ratesFor({}, {});
  const p1 = PY.sessionPay(cls({ id: "a", attendance: { S1: "Present" } }), rates, "2026-12-14");
  assert.equal(p1.amount, 0); assert.equal(p1.due, 200); assert.deepEqual(p1.missing, ["photo", "progress", "studied", "comment"]);
  assert.equal(PY.sessionPay(cls({ id: "a", ...done }), rates, "2026-12-14").amount, 200);
  assert.equal(PY.sessionPay(cls({ id: "a", date: "2026-12-01", attendance: { S1: "Present" } }), rates, "2026-12-14").amount, 200);   // before the start date: old rule
  const rows = PY.computePayroll({ sessions: [cls({ id: "a", date: "2026-12-20", ...done }), cls({ id: "b", date: "2026-12-21", attendance: { S1: "Absent" } }), cls({ id: "c", date: "2026-12-15", ...done })],
    teachers: [{ id: "T1", name: "T" }], config: {}, rulesFrom: "2026-12-14", monthFrom: "2026-12-16" });
  assert.equal(rows[0].total, 400); assert.equal(rows[0].incomplete, 1); assert.equal(rows[0].late, 1);
  assert.equal(rows[0].lines.find((l) => l.id === "b").due, 50);
});
test("perf-chart: progress series and skill gains", () => {
  const spec = EV.evalSpec("ESL_AD");
  const evs = [{ rcNo: 2, scores: { Speaking: 14, Listening: 13, Pronunciation: 12, Vocabulary: 12, Grammar: 11 } }, { rcNo: 0, scores: { Speaking: 10, Listening: 10, Pronunciation: 10, Vocabulary: 9, Grammar: 9 } }, { rcNo: 1, scores: {} }];
  const pts = PC.progressSeries(evs, spec);
  assert.deepEqual(pts.map((p) => [p.no, p.kind, p.total]), [[0, "Entrance", 48], [2, "Exam 2", 62]]);
  assert.ok(pts[0].level && pts[1].level);
  assert.deepEqual(PC.skillGains(pts, spec)[0], { skill: "Speaking", from: 10, to: 14 });
  assert.deepEqual(PC.skillGains(pts.slice(0, 1), spec), []);
  assert.ok(PC.levelLines(spec, 0, 100).length >= 3);
  assert.deepEqual(PC.progressSeries([{ rcNo: 0, scores: { Speaking: 10, Listening: 10, Pronunciation: 10, Vocabulary: 9, Grammar: 9 } }, { rcNo: 1, scores: { "Band Score": 5 } }], EV.evalSpec("IELTS_SP")).map((p) => p.no), [1]);   // other-scale score dropped
});

import * as CM from "../public/assets/class-materials-core.js";
test("class materials: new classes use the current list, reported classes keep their copy", () => {
  const st = { ES1: { classMaterials: [{ title: "Book", url: "https://x/book" }, { title: "T2 only", url: "https://x/t2", teacherId: "T2" }, { title: "bad", url: "http://x" }] }, ES2: { classMaterials: [{ title: "Book", url: "https://x/book" }, { title: "Words", url: "https://x/w" }] } };
  const next = { scs: ["ES1"], teacherId: "T1" };
  assert.deepEqual(CM.materialsOfSession(next, st), [{ title: "Book", url: "https://x/book" }]);
  assert.deepEqual(CM.currentForSession({ scs: ["ES1", "ES2"], teacherId: "T2" }, st).map((m) => m.url), ["https://x/book", "https://x/t2", "https://x/w"]);
  const saved = { ...next, attendance: { ES1: "Present" }, reportedAt: 1, materials: CM.snapshotOnSave(next, st) };
  st.ES1.classMaterials = [{ title: "New book", url: "https://x/new" }];
  assert.deepEqual(CM.materialsOfSession(saved, st), [{ title: "Book", url: "https://x/book" }]);
  assert.deepEqual(CM.snapshotOnSave(saved, st), saved.materials);   // saving again keeps the first copy
  assert.deepEqual(CM.materialsOfSession({ ...next, reportedAt: 1 }, st), []);   // reported before the feature: nothing
  assert.deepEqual(CM.materialsOfSession(next, st), [{ title: "New book", url: "https://x/new" }]);
});
test("class materials: a teacher edit keeps other teachers' links", () => {
  const all = [{ title: "A", url: "https://x/a" }, { title: "T2", url: "https://x/t2", teacherId: "T2" }, { title: "T1", url: "https://x/t1", teacherId: "T1" }];
  const out = CM.mergeEdit(all, "T1", [{ title: "T1 new", url: "https://x/n", teacherId: "T1" }, { title: "dup", url: "https://x/t2" }, { title: "bad", url: "ftp://x" }]);
  assert.deepEqual(out.map((m) => m.url), ["https://x/t2", "https://x/n"]);
  assert.deepEqual(CM.mergeEdit(all, "", [all[0]]).map((m) => m.url), ["https://x/a"]);   // admin edits the whole list
});

import * as HW from "../public/assets/hw-core.js";
test("homework: a set is checked before saving and students get it without answers", () => {
  const { set, errors } = HW.cleanSet({ title: " Unit 1 ", items: [{ t: "mcq", q: "Pick", options: ["a", " b ", ""], answer: "1" }, { t: "gap", q: "I ___", answer: "am|'m" }, { t: "link", url: "https://quizlet.com/x" }, { t: "photo", q: "Write" }] });
  assert.deepEqual(errors, []); assert.equal(set.title, "Unit 1"); assert.deepEqual(set.items[0].options, ["a", "b"]); assert.equal(set.items[0].answer, 1);
  const pub = HW.publicOf(set); assert.equal(JSON.stringify(pub).includes("am|"), false); assert.equal(pub.items[0].answer, undefined); assert.equal(pub.items[2].url, "https://quizlet.com/x");
  assert.equal(HW.needsPhoto(set), true);
  assert.ok(HW.cleanSet({ title: "", items: [] }).errors.length >= 2);
  assert.match(HW.cleanSet({ title: "x", items: [{ t: "mcq", q: "q", options: ["a", "b"], answer: 5 }] }).errors[0], /right choice/);
  assert.match(HW.cleanSet({ title: "x", items: [{ t: "link", url: "http://x" }] }).errors[0], /https/);
});
test("homework: state for the student and default due date", () => {
  const s = { hw: { id: "H", due: "2026-12-20" } };
  assert.equal(HW.hwState(s, null, "2026-12-19"), "todo"); assert.equal(HW.hwState(s, null, "2026-12-21"), "late");
  assert.equal(HW.hwState(s, { submittedAt: 1, status: "submitted" }, "2026-12-21"), "submitted"); assert.equal(HW.hwState(s, { status: "returned", submittedAt: 1 }, "x"), "returned");
  assert.equal(HW.hwState(s, { status: "draft" }, "2026-12-19"), "todo");
  assert.equal(HW.defaultDue("2026-12-28"), "2027-01-04");
});

// ---- Clock, cycle strip, package extension (Dec 2026 UI pass) ----
import * as TC from "../public/assets/time-core.js";
test("time-core: Vietnam date and time, whatever the clock zone of the computer", () => {
  assert.deepEqual(TC.vnNow(Date.UTC(2026, 11, 22, 17, 30)), { date: "2026-12-23", time: "00:30" });
  assert.equal(TC.addMinutes("23:40", 50), "00:30"); assert.equal(TC.addMinutes("00:10", -60), "23:10");
  const cls = { date: "2026-12-23", time: "09:00", minutes: 50 }, at = (h, m) => Date.UTC(2026, 11, 23, h - 7, m);
  assert.equal(TC.classPhase(cls, at(8, 59)), "next"); assert.equal(TC.classPhase(cls, at(9, 0)), "now"); assert.equal(TC.classPhase(cls, at(9, 49)), "now"); assert.equal(TC.classPhase(cls, at(9, 50)), "past");
  assert.equal(TC.minutesTo(cls, at(8, 40)), 20); assert.equal(TC.minutesTo(cls, at(9, 5)), -5); assert.equal(TC.minutesTo({ date: "2026-12-23" }), null);
  assert.equal(TC.classPhase({ date: "2026-12-22" }, at(9, 0)), "past"); assert.equal(TC.classPhase({ date: "2026-12-23" }, at(9, 0)), "now");
});
test("report-rules: a report opens at the Vietnam start time, not at the teacher's local time", () => {
  const s = cls({ id: "a", date: "2026-12-20", time: "20:00" }), from = "2026-12-14";
  assert.equal(RR.lockOf(s, [s], { now: Date.UTC(2026, 11, 20, 12, 59), from }).kind, "future");   // 19:59 in Vietnam, already 20:59 in the Philippines
  assert.equal(RR.lockOf(s, [s], { now: Date.UTC(2026, 11, 20, 13, 0), from }), null);
});
test("homework: an empty choice before the right one does not move the right answer", () => {
  const { set, errors } = HW.cleanSet({ title: "t", items: [{ t: "mcq", q: "q", options: ["a", "", "b", "c"], answer: 2 }] });
  assert.deepEqual(errors, []); assert.equal(set.items[0].options[set.items[0].answer], "b");
  assert.match(HW.cleanSet({ title: "t", items: [{ t: "mcq", q: "q", options: ["a", "", "b"], answer: 1 }] }).errors[0], /right choice/);
});
test("report-core: marks of the current cycle", () => {
  const list = Array.from({ length: 12 }, (_, i) => ({ id: "s" + i, date: `2026-12-${String(i + 1).padStart(2, "0")}`, time: "08:00", scs: ["S1"], attendance: { S1: i === 11 ? "Absent" : "Present" }, rc: { S1: { no: i < 10 ? 1 : 2, seq: (i % 10) + 1 } } }));
  assert.deepEqual(RP.buildReport({ sc: "S1", sessions: list }).marks, ["Present", "Absent"]);
  assert.deepEqual(RP.cycleMarks(list, "S1", 2), ["Present", "Absent"]); assert.equal(RP.cycleMarks(list, "S1", 1).length, 10);
});
import * as DM2 from "../public/assets/demo-core.js";
test("demo-core: extend adds a package and can end the old one", () => {
  const p = DM2.extendPlan({ student: { sc: "S1", agencyId: "A", minutes: 50 }, closeId: "S1_2026-10-01", courseId: "BIZ_EN", teacherId: "T1", teacherName: "Ann", sessions: "20", startDate: "2026-12-24", endDate: "2027-02-01", now: 5 });
  assert.equal(p.enrollment.id, "S1_2026-12-24"); assert.equal(p.enrollment.data.kind, "Extend"); assert.equal(p.enrollment.data.sessions, 20); assert.equal(p.enrollment.data.endDate, "2027-02-01"); assert.equal(p.enrollment.data.minutes, 50);
  assert.deepEqual(p.close, { id: "S1_2026-10-01", data: { status: "End", statusAt: 5 } }); assert.ok(!("stage" in p.student));
  assert.equal(DM2.nextStart({ endDate: "2026-12-31" }, "2026-12-23"), "2027-01-01"); assert.equal(DM2.nextStart({ endDate: "2026-12-01" }, "2026-12-23"), "2026-12-23"); assert.equal(DM2.nextStart(null, "2026-12-23"), "2026-12-23");
  assert.match(DM2.validateEnroll({ courseId: "c", teacherId: "t", startDate: "2026-12-24", endDate: "2026-12-01" }), /before the start/);
});

// ---- package left, holidays, free times, leave, students to watch, teacher quality ----
import * as PKU from "../public/assets/package-core.js";
import * as HD from "../public/assets/holiday-core.js";
import { freeTimes } from "../public/assets/free-core.js";
import * as LV from "../public/assets/leave-core.js";
import { watchReasons } from "../public/assets/watch-core.js";
import { teacherQuality } from "../public/assets/quality-core.js";
import { evalSpec as specOf } from "../public/assets/eval-core.js";
const cls = (id, date, st, extra = {}) => ({ id, date, time: "19:00", minutes: 25, teacherId: "T1", scs: ["A"], attendance: st ? { A: st } : {}, ...extra });

test("classes left: only the running package counts, not the classes of an older one", () => {
  const packs = [{ sc: "A", startDate: "2026-01-01", sessions: 20, status: "End" }, { sc: "A", startDate: "2026-06-01", sessions: 10, status: "OnGoing" }];
  const old = Array.from({ length: 20 }, (_, i) => cls("o" + i, `2026-02-${String(i + 1).padStart(2, "0")}`, "Present"));
  const now = [cls("n1", "2026-06-01", "Present"), cls("n2", "2026-06-02", "Absent"), cls("n3", "2026-06-03", "Cancelled"), cls("n4", "2026-06-04", ""), cls("n5", "2026-06-05", "Present", { kind: "demo" })];
  assert.deepEqual(PKU.packageUse(packs, [...old, ...now], "A"), { used: 2, total: 10, left: 8 });
  assert.equal(PKU.packageUse([{ sc: "A", startDate: "2026-06-01" }], now, "A"), null);
});
test("holidays: no classes from the grid, classes already made are removed, hand-booked ones stay", () => {
  const list = [{ from: "2026-12-01", to: "2026-12-02", name: "Tet" }], args = { schedules: { T1: { "0_1900": { t: "Anna" }, "1_1900": { t: "Anna" }, "3_1900": { t: "Anna" } } }, students: [{ sc: "A", fullName: "Anna" }], from: "2026-11-30", to: "2026-12-06" };
  const all = SG.generateSessions(args).sessions, planned = SG.generateSessions({ ...args, holidays: list }).sessions;
  assert.deepEqual(all.map((s) => s.data.date), ["2026-11-30", "2026-12-01", "2026-12-03"]); assert.deepEqual(planned.map((s) => s.data.date), ["2026-11-30", "2026-12-03"]);
  const existing = [...all.map((s) => ({ id: s.id, ...s.data })), cls("mk", "2026-12-02", "", { source: "makeup" })];
  assert.deepEqual(SG.diffSessions({ planned, existing, today: "2026-11-30" }).remove, ["A_2026-12-01"]);
  assert.match(HD.validateHoliday({ from: "2026-12-02", to: "2026-12-05", name: "X" }, list, "2026-11-30"), /overlap/);
  assert.equal(HD.validateHoliday({ from: "2026-12-03", to: "2026-12-05", name: "X" }, list, "2026-11-30"), "");
  assert.match(HD.validateHoliday({ from: "2026-12-03", to: "2027-03-05", name: "X" }, list, "2026-11-30"), /at most/);
});
test("free times: grid, booked classes, shift, leave and the student's own classes", () => {
  const base = { date: "2026-12-07", minutes: 50, scs: ["A"], names: ["Anna"], now: { date: "2026-12-01", time: "10:00" }, day: [], teachers: [{ id: "T1", name: "Al", shift: "evening" }, { id: "T2", name: "Bea" }, { id: "T3", status: "Inactive" }],
    schedules: { T1: { "0_1900": { t: "Bao" }, "0_2000": { t: "", k: "na" }, "0_2130": { t: "Anna" } }, T2: {} } };   // 07/12/2026 is a Monday
  const f = freeTimes(base);
  assert.deepEqual(f.T1, ["17:00", "17:30", "18:00", "20:30", "22:00", "22:30", "23:00"]); assert.equal(f.T3, undefined);
  assert.ok(f.T2.includes("06:00") && !f.T2.includes("21:00") && !f.T2.includes("21:30") && f.T2.includes("22:00"), "Anna's own class blocks every teacher");
  assert.equal(freeTimes({ ...base, leaves: [{ teacherId: "T2", from: "2026-12-06", to: "2026-12-08" }] }).T2, undefined);
  // moving Anna's 21:30 class: that time opens again, for a substitute and for the teacher
  const own = { id: "x", date: "2026-12-07", time: "21:30", minutes: 25, teacherId: "T1", scs: ["A"], attendance: {} }, m = freeTimes({ ...base, minutes: 25, day: [own], exceptId: "x" });
  assert.ok(m.T2.includes("21:30") && m.T1.includes("21:30"));
  assert.ok(!freeTimes({ ...base, minutes: 25, day: [own] }).T2.includes("21:30"));
  assert.ok(!freeTimes({ ...base, minutes: 25, day: [{ id: "b", time: "08:00", minutes: 50, teacherId: "T2", scs: ["B"], attendance: {} }] }).T2.includes("08:30"));
  assert.deepEqual(freeTimes({ ...base, now: { date: "2026-12-07", time: "22:30" } }).T1, ["23:00"]); assert.deepEqual(freeTimes({ ...base, now: { date: "2026-12-08", time: "00:00" } }), {});
});
test("leave: checks and the classes to cover", () => {
  const ok = { from: "2026-12-10", to: "2026-12-11", reason: "Family" };
  assert.equal(LV.validateLeave(ok, [], "2026-12-01"), ""); assert.match(LV.validateLeave({ ...ok, reason: " " }, [], "2026-12-01"), /reason/); assert.match(LV.validateLeave(ok, [], "2026-12-12"), /later/);
  assert.match(LV.validateLeave(ok, [{ ...ok, status: "approved" }], "2026-12-01"), /already/); assert.equal(LV.validateLeave(ok, [{ ...ok, status: "declined" }], "2026-12-01"), "");
  const list = [cls("a", "2026-12-10", ""), cls("b", "2026-12-10", "Cancelled"), cls("c", "2026-12-12", ""), cls("d", "2026-12-11", "", { teacherId: "T2" })];
  assert.deepEqual(LV.classesToCover({ teacherId: "T1", ...ok }, list).map((s) => s.id), ["a"]);
});
test("students to watch: absences, lower score, homework", () => {
  const day = (i) => `2026-12-${String(i).padStart(2, "0")}`, spec = specOf("ESL_SP"), base = { sc: "A", evaluations: [], handedIn: new Set(), spec, today: "2026-12-20" };
  const list = [1, 2, 3, 4].map((i) => cls("s" + i, day(i), i < 4 ? "Absent" : "Present"));
  assert.deepEqual(watchReasons({ ...base, sessions: list }).map((r) => r.kind), ["absent"]); assert.deepEqual(watchReasons({ ...base, sessions: list.slice(1) }), []);
  const ev = (rcNo, total, date, status = "Approved") => ({ sc: "A", rcNo, total, date, status, scores: {} });
  assert.deepEqual(watchReasons({ ...base, sessions: [], evaluations: [ev(1, 70, "2026-10-01"), ev(2, 60, "2026-12-01")] }).map((r) => r.text), ["Exam 2: 60, down from 70"]);
  for (const evs of [[ev(1, 70, "2026-10-01"), ev(2, 68, "2026-12-01")], [ev(1, 70, "2026-01-01"), ev(2, 60, "2026-02-01")], [ev(1, 70, "2026-10-01"), ev(2, 60, "2026-12-01", "Submitted")], [ev(1, 60, "2026-12-01")]]) assert.deepEqual(watchReasons({ ...base, sessions: [], evaluations: evs }), []);
  const hw = [5, 6].map((i) => cls("h" + i, day(i), "Present", { hw: { due: day(i + 2) } }));
  assert.deepEqual(watchReasons({ ...base, sessions: hw }).map((r) => r.kind), ["homework"]); assert.deepEqual(watchReasons({ ...base, sessions: hw, handedIn: new Set(["h5_A"]) }), []);
});
test("teacher quality: on time, late, missing, substitute, renewed", () => {
  const full = { topic: "t", lesson: "l", feedback: "f", proof: { key: "k" } }, at = (s) => Date.parse(s + ":00+07:00");
  const sessions = [cls("a", "2026-12-15", "Present", { ...full, firstReportAt: at("2026-12-16T19:00"), reportedAt: at("2026-12-20T10:00") }), cls("b", "2026-12-16", "Present", { ...full, reportedAt: at("2026-12-18T10:00") }),
    cls("c", "2026-12-17", ""), cls("d", "2026-12-20", ""), cls("e", "2026-12-18", "Cancelled"), cls("f", "2026-12-18", "Present", { ...full, teacherId: "T2", movedFrom: { teacherId: "T1" }, reportedAt: at("2026-12-18T20:00") })];
  const enrollments = [{ sc: "A", teacherId: "T1", startDate: "2026-09-01", endDate: "2026-12-10" }, { sc: "A", teacherId: "T1", startDate: "2026-12-11" }, { sc: "B", teacherId: "T1", startDate: "2026-09-01", endDate: "2026-12-05" }, { sc: "C", teacherId: "T1", startDate: "2026-09-01", endDate: "2026-12-30" }];
  const [t1, t2] = teacherQuality({ teachers: [{ id: "T1", name: "Al" }, { id: "T2", name: "Bea" }], sessions, enrollments, ym: "2026-12", today: "2026-12-20", rulesFrom: "2026-12-14", now: at("2026-12-20T21:00") });
  assert.deepEqual([t1.taught, t1.onTime, t1.late, t1.missing, t1.cancelled, t1.handedOver, t1.onTimePct, t1.ended, t1.renewed], [2, 1, 1, 1, 1, 1, 33, 2, 1]); assert.equal(t2.onTimePct, 100);
});

// ---- Day board and the headline of a student's report ----
import * as DB from "../public/assets/day-core.js";
const dayCls = (o) => ({ teacherId: "T1", scs: ["S1"], date: "2026-12-15", time: "09:00", minutes: 50, attendance: {}, ...o });
test("day-core: state of a class now", () => {
  const from = "2026-12-14", at = (h, m) => Date.UTC(2026, 11, 15, h - 7, m), st = (o, now) => DB.dayState(dayCls({ id: "a", ...o }), from, now);   // the class is 09:00-09:50
  assert.equal(st({}, at(8, 0)), "next"); assert.equal(st({}, at(9, 10)), "now"); assert.equal(st({}, at(10, 0)), "todo");
  assert.equal(st(done, at(9, 10)), "done"); assert.equal(st({ attendance: { S1: "Present" } }, at(10, 0)), "todo"); assert.equal(st({ attendance: { S1: "Cancelled" } }, at(8, 0)), "off");
  assert.equal(st({ date: "2026-12-10", attendance: { S1: "Present" } }, at(10, 0)), "done");   // before the report rules only attendance counts
});
test("day-core: rows, lanes and the hours shown", () => {
  const d = DB.dayRows([dayCls({ id: "a", time: "09:10" }), dayCls({ id: "b", time: "09:30", minutes: 25 }), dayCls({ id: "c", time: "10:00", minutes: 25 }), dayCls({ id: "d", teacherId: "T2", time: "20:00", minutes: 25 }), dayCls({ id: "e", time: "" })]);
  assert.equal(d.from, 540); assert.equal(d.to, 1230); assert.deepEqual(d.rows.map((r) => [r.teacherId, r.lanes]), [["T1", 2], ["T2", 1]]);
  assert.deepEqual(d.rows[0].blocks.map((b) => [b.s.id, b.lane]), [["a", 0], ["b", 1], ["c", 0]]);
  assert.deepEqual(DB.dayRows([]).rows, []);
});
test("perf-chart: headline of the report", () => {
  const ielts = EV.evalSpec("IELTS_SP"), esl = EV.evalSpec("ESL_AD"), p = (no, total) => ({ no, kind: EV.kindOf(no), total });
  assert.equal(PC.progressHeadline([p(0, 4.5), p(2, 5.5)], ielts), "Up 1 band since the entrance test"); assert.equal(PC.progressHeadline([p(1, 48), p(2, 62)], esl), "Up 14 points since Exam 1");
  assert.equal(PC.progressHeadline([p(1, 62), p(2, 60)], esl), "Latest test: 60/100"); assert.equal(PC.progressHeadline([p(1, 5)], ielts), "Latest test: band 5");
});
