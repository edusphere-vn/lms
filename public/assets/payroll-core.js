// Tinh luong giao vien theo ky (ngay 1 den 30/31). Khong dung DOM, kiem thu bang node.
// Quy tac (Peter, tam thoi): 25p = rate_25, 50p = rate_50, 100p = rate_100; hoc vien vang = rate_absent_*; lop nhom tinh theo buoi,
// chi can mot hoc vien Present la tra du; tat ca Cancelled hoac chua diem danh = 0 (chua diem danh duoc bao rieng).
// Lop demo (session.kind = "demo"): moi buoi Co mat/Vang tinh dung MOT muc rate_demo (mac dinh 0), nen sau nay them bonus chi can sua rate_demo.
// Gia 100p mac dinh gap doi 50p (gia dinh, sua o config rate_100 / rate_absent_100).
import { rulesApply, missingParts, DEFAULT_RULES_FROM } from "./report-rules.js";
// From the report rules start date, a class is paid only when its report is complete (see report-rules.js).
export const DEFAULT_RATES = { r25: 100, r50: 200, r100: 400, a25: 25, a50: 50, a100: 100, demo: 0 };
const num = (v) => (v === "" || v == null || Number.isNaN(Number(v)) ? null : Number(v));
export function ratesFor(config, teacher) {
  const c = (k, d) => num(config?.[k]?.value) ?? d;
  const base = { r25: c("rate_25", DEFAULT_RATES.r25), r50: c("rate_50", DEFAULT_RATES.r50), r100: c("rate_100", DEFAULT_RATES.r100), a25: c("rate_absent_25", DEFAULT_RATES.a25), a50: c("rate_absent_50", DEFAULT_RATES.a50), a100: c("rate_absent_100", DEFAULT_RATES.a100) };
  const t = teacher || {};
  return { r25: num(t.rate25) ?? base.r25, r50: num(t.rate50) ?? base.r50, r100: num(t.rate100) ?? base.r100, a25: num(t.rateAbsent25) ?? base.a25, a50: num(t.rateAbsent50) ?? base.a50, a100: num(t.rateAbsent100) ?? base.a100,
    demo: c("rate_demo", DEFAULT_RATES.demo) };   // lớp demo: một mức chung cho mọi giáo viên
}
const tierOf = (minutes) => ((minutes || 25) >= 100 ? "100" : (minutes || 25) >= 50 ? "50" : "25");
export function sessionPay(s, rates, from = null) {
  const p = basePay(s, rates);
  if (from && p.amount && rulesApply(s, from)) { const missing = missingParts(s); if (missing.length) return { ...p, amount: 0, due: p.amount, missing }; }
  return p;
}
function basePay(s, rates) {
  const tier = tierOf(s.minutes), st = (s.scs || []).map((sc) => s.attendance?.[sc] || "");
  if (s.kind === "demo") {
    if (st.includes("Present")) return { status: "Present", amount: rates.demo, demo: true };
    if (st.includes("Absent")) return { status: "Absent", amount: rates.demo, demo: true };
  } else {
    if (st.includes("Present")) return { status: "Present", amount: rates["r" + tier] };
    if (st.includes("Absent")) return { status: "Absent", amount: rates["a" + tier] };
  }
  if (st.length && st.every((x) => x === "Cancelled")) return { status: "Cancelled", amount: 0 };
  return { status: "", amount: 0 };   // chua diem danh (hoac vua Cancelled vua trong)
}
export const monthRange = (ym) => { const [y, m] = ym.split("-").map(Number), last = new Date(Date.UTC(y, m, 0)).getUTCDate(); return { from: `${ym}-01`, to: `${ym}-${String(last).padStart(2, "0")}` }; };
// sessions: buoi trong ky; teachers: [{id, name, rate25...}]; config: {rate_25:{value}}
// allowances: { [teacherId]: {amount, note} } phụ cấp admin nhập theo tháng, cộng thêm vào lương buổi học
export function computePayroll({ sessions, teachers, config, allowances = {}, rulesFrom = DEFAULT_RULES_FROM, monthFrom = "" }) {
  const tmap = Object.fromEntries(teachers.map((t) => [t.id, t])), out = new Map();
  for (const s of [...sessions].sort((a, b) => (a.date + (a.time || "")).localeCompare(b.date + (b.time || "")))) {
    const tid = s.teacherId || "";
    if (!out.has(tid)) out.set(tid, { teacherId: tid, name: tmap[tid]?.name || tid || "(no teacher)", total: 0, present: 0, absent: 0, cancelled: 0, unreported: 0, incomplete: 0, late: 0, locked: 0, demo: 0, lines: [] });
    const row = out.get(tid), p = sessionPay(s, ratesFor(config, tmap[tid]), rulesFrom), late = !!monthFrom && s.date < monthFrom;
    row.total += p.amount; row.lines.push({ id: s.id, date: s.date, time: s.time || "", minutes: s.minutes || 25, scs: s.scs || [], status: p.status, amount: p.amount, demo: !!p.demo, locked: !!s.locked, missing: p.missing || [], due: p.due || 0, late });
    if (p.missing) row.incomplete++;
    if (late) row.late++;
    if (p.demo) row.demo++;   // lớp demo tính riêng, không cộng vào Có mặt / Vắng
    else if (p.status === "Present") row.present++; else if (p.status === "Absent") row.absent++; else if (p.status === "Cancelled") row.cancelled++; else row.unreported++;
    if (s.locked) row.locked++;
  }
  for (const [tid, a] of Object.entries(allowances)) if (num(a?.amount) && !out.has(tid)) out.set(tid, { teacherId: tid, name: tmap[tid]?.name || tid, total: 0, present: 0, absent: 0, cancelled: 0, unreported: 0, incomplete: 0, late: 0, locked: 0, demo: 0, lines: [] });
  for (const row of out.values()) { row.allowance = num(allowances[row.teacherId]?.amount) ?? 0; row.allowanceNote = allowances[row.teacherId]?.note || ""; row.grand = row.total + row.allowance; }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}
const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
export const payrollCsv = (rows, label) => "﻿" + [["Month", "Teacher", "Date", "Time", "Minutes", "Students", "Status", "Pay"].map(q).join(",")]
  .concat(rows.flatMap((r) => r.lines.map((l) => [label, r.name, l.date, l.time, l.minutes, l.scs.join("+"), (l.missing?.length ? "Report missing · " : "") + (l.demo ? "Trial · " : "") + (l.status || "Not marked") + (l.late ? " · late report" : ""), l.amount].map(q).join(","))))
  .concat(rows.flatMap((r) => [[label, r.name, "BONUS", "", "", "", r.allowanceNote || "", r.allowance || 0], [label, r.name, "TOTAL", "", "", "", "", r.grand ?? r.total]].map((x) => x.map(q).join(",")))).join("\n");
