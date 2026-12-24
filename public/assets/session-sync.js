// Đồng bộ lưới lịch tuần -> buổi học có ngày cụ thể, CHỈ GHI PHẦN THAY ĐỔI (tạo buổi mới, sửa buổi đổi giờ, xóa buổi không còn trên lưới).
// Buổi đã qua, đã điểm danh/báo cáo/chốt lương, hoặc không do lưới tạo ra (học bù, demo, nhập báo cáo cũ) không bao giờ bị ghi lại.
// Ba cách chạy: (1) tự động cho một giáo viên ngay sau khi lưới của người đó được lưu, (2) mỗi ngày một lần khi admin mở trang,
// (3) bấm tay trong hộp thoại "Sync classes from the grid". Cửa sổ mặc định: hôm nay + 13 ngày.
import { collection, getDocs, getDoc, doc, query, where, setDoc } from "./firebase.js";
import { rowsOf, writeInBatches } from "./data.js";
import { holidaysOf } from "./holiday-core.js";
import { generateSessions, diffSessions } from "./session-gen-core.js";
import { todayIso, addDays } from "./dom.js";

export const SYNC_DAYS = 14;
export const syncWindow = (days = SYNC_DAYS) => { const from = todayIso(); return { from, to: addDays(from, days - 1) }; };
const rangeQuery = (db, from, to) => query(collection(db, "sessions"), where("date", ">=", from), where("date", "<=", to));

// Buổi đã có trong khoảng ngày. Một giáo viên: dùng chỉ mục (teacherId, date) nên chỉ đọc buổi của người đó;
// nếu chỉ mục chưa được tạo trên Firebase thì đọc theo ngày rồi lọc (tốn lượt đọc hơn nhưng vẫn chạy).
async function existingSessions(db, { from, to, teacherId }) {
  if (!teacherId) return rowsOf(await getDocs(rangeQuery(db, from, to)));
  try { return rowsOf(await getDocs(query(collection(db, "sessions"), where("teacherId", "==", teacherId), where("date", ">=", from), where("date", "<=", to)))); }
  catch (e) { if (e.code !== "failed-precondition") throw e; return rowsOf(await getDocs(rangeQuery(db, from, to))).filter((s) => s.teacherId === teacherId); }
}

// Tính kế hoạch đồng bộ. schedules/students truyền vào nếu trang đã có sẵn (đỡ lượt đọc), không thì tự đọc.
export async function planSync(db, { from, to, teacherId = null, schedules = null, students = null, today = todayIso() }) {
  const [sch, stu, existing, off] = await Promise.all([
    schedules ? schedules : getDocs(collection(db, "schedule")).then((x) => Object.fromEntries(x.docs.map((d) => [d.id, d.data().cells || {}]))),
    students ? students : getDocs(collection(db, "students")).then((x) => rowsOf(x, "sc")),
    existingSessions(db, { from, to, teacherId }), getDoc(doc(db, "config", "holidays"))]);
  const gen = generateSessions({ schedules: sch, students: stu, from, to, holidays: holidaysOf({ holidays: off.data() }) });   // sinh từ TẤT CẢ lưới để id buổi giống hệt khi đồng bộ toàn bộ
  const planned = teacherId ? gen.sessions.filter((p) => p.data.teacherId === teacherId) : gen.sessions;
  const diff = diffSessions({ planned, existing, today, teacherIds: teacherId ? new Set([teacherId]) : null });
  if (diff.create.length) {   // id mới có thể đã thuộc một buổi nằm ngoài phần vừa đọc (giáo viên khác, hoặc buổi đã dời sang ngày khác): không ghi đè
    const taken = await Promise.all(diff.create.map((p) => getDoc(doc(db, "sessions", p.id)).then((d) => d.exists())));
    diff.kept += taken.filter(Boolean).length; diff.create = diff.create.filter((_, i) => !taken[i]);
  }
  return { ...diff, unresolved: teacherId ? gen.unresolved.filter((u) => u.teacherId === teacherId) : gen.unresolved };
}
export const changeCount = (p) => p.create.length + p.update.length + p.remove.length;

export async function applySync(db, plan) {
  const now = Date.now(), ops = [
    ...plan.create.map((p) => (b) => b.set(doc(db, "sessions", p.id), { ...p.data, createdAt: now })),
    ...plan.update.map((u) => (b) => b.update(doc(db, "sessions", u.id), { ...u.data, syncedAt: now })),
    ...plan.remove.map((id) => (b) => b.delete(doc(db, "sessions", id)))];
  await writeInBatches(db, ops, (b, f) => f(b));
  return ops.length;
}

// Mỗi ngày một lần (lần đầu admin mở trang trong ngày): nối thêm ngày mới vào cuối cửa sổ và sửa các thay đổi còn sót.
export async function dailySync(db) {
  const today = todayIso(), ref = doc(db, "config", "session_sync"), last = (await getDoc(ref)).data();
  if (last?.lastDay === today) return null;
  const { from, to } = syncWindow(), plan = await planSync(db, { from, to, today });
  const n = await applySync(db, plan);
  await setDoc(ref, { lastDay: today, at: Date.now(), created: plan.create.length, updated: plan.update.length, removed: plan.remove.length });
  return { ...plan, written: n };
}
