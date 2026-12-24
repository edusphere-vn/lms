// Tao buoi hoc cu the (co ngay) tu luoi lich tuan lap lai. Khong dung DOM, kiem thu bang node.
import { holidayOn } from "./holiday-core.js";
import { normName, splitNames, parseKey, rowTime } from "./grid-core.js";

export const MINUTES_PER_CELL = 25;   // 1 o tren luoi = 1 khung 25 phut (2 o lien tiep = buoi 50 phut)
const pad = (n) => String(n).padStart(2, "0");
export function* dateRange(from, to) {
  const [y, m, d] = from.split("-").map(Number); let t = Date.UTC(y, m - 1, d);
  const end = Date.UTC(...to.split("-").map((v, i) => (i === 1 ? Number(v) - 1 : Number(v))));
  for (; t <= end; t += 86400000) { const x = new Date(t); yield { iso: `${x.getUTCFullYear()}-${pad(x.getUTCMonth() + 1)}-${pad(x.getUTCDate())}`, col: (x.getUTCDay() + 6) % 7 }; }
}
// Cac "dot" lien tiep cung noi dung tren moi cot cua mot giao vien: [{col, row, rows, text}]
export function runsOf(cells) {
  const byCol = {};
  for (const [k, cell] of Object.entries(cells || {})) { if (cell.k || !cell.t) continue; const { r, c } = parseKey(k); (byCol[c] ||= []).push({ r, t: cell.t }); }
  const out = [];
  for (const [c, list] of Object.entries(byCol)) {
    list.sort((a, b) => a.r - b.r);
    let cur = null;
    for (const x of list) {
      if (cur && x.r === cur.row + cur.rows && normName(x.t) === normName(cur.text)) cur.rows++;
      else { if (cur) out.push(cur); cur = { col: Number(c), row: x.r, rows: 1, text: x.t }; }
    }
    if (cur) out.push(cur);
  }
  return out;
}
// holidays: ngay nghi cua trung tam (holiday-core.js), khong tao buoi trong nhung ngay do.
// schedules: {teacherId: cells}; students: [{sc, fullName, agencyId, stage}] (stage "demo": buoi chi gom hoc vien demo duoc danh dau kind "demo"); existing: Set(id) cua buoi da co trong khoang ngay.
export function generateSessions({ schedules, students, from, to, existing = new Set(), holidays = [] }) {
  const byName = new Map();
  for (const s of students) { const k = normName(s.fullName); if (k) (byName.get(k) || byName.set(k, []).get(k)).push(s); }
  const days = [...dateRange(from, to)].filter((d) => !holidayOn(holidays, d.iso)), sessions = [], unresolved = new Map(), usedIds = new Set(); let skippedExisting = 0;
  // thứ tự giáo viên cố định (theo mã) để id buổi học luôn giống nhau dù đồng bộ toàn bộ hay một giáo viên
  for (const [teacherId, cells] of Object.entries(schedules).sort(([a], [b]) => a.localeCompare(b))) {
    const runs = runsOf(cells);
    for (const day of days) for (const run of runs.filter((r) => r.col === day.col).sort((a, b) => a.row - b.row)) {
      const scs = [], hits = [], agencyIds = new Set(), flags = [];
      for (const name of splitNames(run.text)) {
        const hit = byName.get(normName(name));
        if (hit?.length === 1 && hit[0].stage === "demo" && hit[0].demoStatus === "cancelled") continue;   // demo đã hủy: tên còn trên lưới cũng không tạo buổi
        if (hit?.length === 1) { scs.push(hit[0].sc); hits.push(hit[0]); if (hit[0].agencyId) agencyIds.add(hit[0].agencyId); }
        else { const key = `${teacherId}|${name}|${hit?.length ? "trung ten" : "khong co"}`; unresolved.set(key, { teacherId, name, reason: hit?.length ? "ambiguous" : "missing", count: (unresolved.get(key)?.count || 0) + 1 }); }
      }
      if (!scs.length) continue;
      const time = rowTime(run.row);
      let id = `${scs[0]}_${day.iso}`;
      if (existing.has(id) || usedIds.has(id)) { const alt = `${id}_${time.replace(":", "")}`; if (existing.has(id) && !usedIds.has(id)) { skippedExisting++; continue; } id = alt; if (existing.has(id)) { skippedExisting++; continue; } }
      usedIds.add(id);
      sessions.push({ id, data: { date: day.iso, time, minutes: run.rows * MINUTES_PER_CELL, teacherId, scs, agencyIds: [...agencyIds], attendance: {}, rcNo: null, rcSeq: null, flags, source: "schedule", ...(hits.every((x) => x.stage === "demo") ? { kind: "demo" } : {}) } });
    }
  }
  const perTeacher = {}; for (const s of sessions) perTeacher[s.data.teacherId] = (perTeacher[s.data.teacherId] || 0) + 1;
  return { sessions, unresolved: [...unresolved.values()], skippedExisting, perTeacher };
}

// ---- Dong bo lich -> buoi hoc: chi ghi phan thay doi ----
// Buoi da "dung toi" (da diem danh, da bao cao, da chot luong, co noi dung) hoac khong do luoi tao ra (nhap bao cao cu, hoc bu, demo)
// thi khong bao gio bi sua hay xoa.
const SYNC_FIELDS = ["date", "time", "minutes", "teacherId", "scs", "agencyIds", "kind"];
export const isTouched = (s) => !!(s.locked || s.reportedAt || s.topic || s.lesson || s.feedback || Object.values(s.attendance || {}).some(Boolean));
const same = (a, b) => SYNC_FIELDS.every((k) => JSON.stringify(a[k] ?? null) === JSON.stringify(b[k] ?? null));
// planned: ket qua generateSessions (goi voi existing rong de id on dinh); existing: buoi da co trong cung khoang ngay;
// today: ngay hom nay (YYYY-MM-DD). Ngay da qua: chi tao buoi con thieu, khong sua, khong xoa.
// teacherIds (tuy chon, Set): chi xoa buoi cua cac giao vien nay (khi dong bo rieng mot giao vien).
// Tra ve { create:[{id,data}], update:[{id,data}], remove:[id], unchanged, kept }.
export function diffSessions({ planned, existing, today, teacherIds = null }) {
  const ex = new Map(existing.map((s) => [s.id, s])), plannedIds = new Set(planned.map((p) => p.id));
  const create = [], update = [], remove = []; let unchanged = 0, kept = 0;
  for (const p of planned) {
    const e = ex.get(p.id);
    if (!e) { create.push(p); continue; }
    if (e.source !== "schedule" || isTouched(e) || p.data.date < today) { kept++; continue; }
    if (same(e, p.data)) { unchanged++; continue; }
    update.push({ id: p.id, data: Object.fromEntries(SYNC_FIELDS.map((k) => [k, p.data[k] ?? null])) });
  }
  for (const e of existing) {
    if (plannedIds.has(e.id) || e.date < today || e.source !== "schedule" || isTouched(e)) continue;
    if (teacherIds && !teacherIds.has(e.teacherId)) continue;
    remove.push(e.id);
  }
  return { create, update, remove, unchanged, kept };
}
