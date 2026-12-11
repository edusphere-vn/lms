// Hàm đọc dữ liệu và gọi Worker dùng chung cho mọi trang (không dựng DOM).
import { getDocs, writeBatch, API_BASE } from "./firebase.js";

// Ảnh chụp Firestore thành mảng object; key là tên trường giữ mã tài liệu (mặc định "id").
export const rowsOf = (snap, key = "id") => snap.docs.map((d) => ({ [key]: d.id, ...d.data() }));
export const docs = async (q, key) => rowsOf(await getDocs(q), key);
// Danh sách { id, name } (giáo viên, agency...) để hiện tên thay cho mã.
export const namesOf = (snap) => snap.docs.map((d) => ({ id: d.id, name: d.data().name || d.id }));
// Phần dữ liệu phụ: lỗi (vd. thiếu quyền) thì dùng giá trị mặc định thay vì làm hỏng cả trang.
export const soft = (p, fallback) => p.catch(() => fallback);

// Ghi nhiều thao tác: chia thành nhiều batch vì Firestore giới hạn 500 thao tác mỗi batch.
// apply(batch, item) thêm đúng MỘT thao tác cho mỗi item. onProgress(đã ghi, tổng) gọi sau mỗi batch.
export async function writeInBatches(db, items, apply, { size = 400, onProgress } = {}) {
  for (let i = 0; i < items.length; i += size) {
    const b = writeBatch(db); for (const it of items.slice(i, i + size)) apply(b, it); await b.commit();
    onProgress?.(Math.min(i + size, items.length), items.length);
  }
}

// Gói học mới nhất (theo ngày bắt đầu) của từng học viên: { [sc]: enrollment }.
export function latestEnrollment(enrollments) {
  const out = {};
  for (const e of [...enrollments].sort((a, b) => (a.startDate || "").localeCompare(b.startDate || ""))) out[e.sc] = e;
  return out;
}

// Quyền (custom claims) trong token là nguồn mà luật Firestore đọc, nên cổng nào cũng kiểm tra trước khi tải dữ liệu.
const CLAIM_LABEL = { teacher: "teacher", student: "student", agency: "agency" };
export async function requireClaim(user, role, key) {
  const claims = (await user.getIdTokenResult()).claims;
  if (claims.role !== role || !claims[key]) throw new Error(`This account has no ${CLAIM_LABEL[role] || role} access yet (missing claim). Ask the admin to click Reset password.`);
  return claims;
}

// Gọi Worker (POST JSON, kèm ID token). Lỗi thì ném Error với thông báo tiếng Việt từ Worker.
export async function callApi(user, path, body, { refreshToken = false } = {}) {
  const res = await fetch(API_BASE + path, { method: "POST", headers: { authorization: `Bearer ${await user.getIdToken(refreshToken)}`, "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
  return data;
}
