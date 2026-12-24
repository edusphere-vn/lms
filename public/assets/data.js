// Hàm đọc dữ liệu và gọi Worker dùng chung cho mọi trang (không dựng DOM).
import { collection, getDocs, onSnapshot, writeBatch, API_BASE } from "./firebase.js";

// Ảnh chụp Firestore thành mảng object; key là tên trường giữ mã tài liệu (mặc định "id").
export const rowsOf = (snap, key = "id") => snap.docs.map((d) => ({ [key]: d.id, ...d.data() }));
export const docs = async (q, key) => rowsOf(await getDocs(q), key);
// The same rows as docs(), read from the server once per open tab and then kept up to date by a listener: opening the page
// again costs no reads, only classes that change do. For large reads that repeat (the free plan has 50,000 reads a day).
// range: what the key covers right now (e.g. dates); a new range replaces the old listener.
const live = new Map();
export async function liveDocs(key, range, q) {
  if (live.get(key)?.range !== range) {
    live.get(key)?.stop();
    const entry = { range, snap: null, stop: () => {} }; live.set(key, entry);
    entry.first = new Promise((resolve, reject) => {
      entry.stop = onSnapshot(q, (snap) => { entry.snap = snap; resolve(); }, (e) => { if (live.get(key) === entry) live.delete(key); reject(e); });
    });
  }
  const entry = live.get(key); await entry.first;
  return rowsOf(entry.snap);
}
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

// Gọi Worker kèm ID token. body là object (gửi JSON) hoặc Blob ảnh (gửi nguyên). Lỗi thì ném Error với thông báo từ Worker.
async function workerFetch(user, path, body, { refreshToken = false, headers = {} } = {}) {
  const raw = body instanceof Blob;
  const res = await fetch(API_BASE + path, { method: "POST", headers: { authorization: `Bearer ${await user.getIdToken(refreshToken)}`, "content-type": raw ? body.type || "image/jpeg" : "application/json", ...headers }, body: raw ? body : JSON.stringify(body) });
  if (!res.ok) { const d = await res.json().catch(() => ({})); throw new Error(d.error || `Error ${res.status}`); }
  return res;
}
export const callApi = async (user, path, body, opts) => (await workerFetch(user, path, body, opts)).json().catch(() => ({}));
export const uploadImage = async (user, path, sessionId, blob) => (await workerFetch(user, path, blob, { headers: { "x-session-id": sessionId } })).json();
// Ảnh riêng tư đọc qua Worker, giữ lại object URL đến khi đóng trang.
const imageUrls = new Map();
export function imageUrl(user, path, body, key) {
  if (!imageUrls.has(key)) {
    const p = workerFetch(user, path, body).then((res) => res.blob()).then((b) => URL.createObjectURL(b));
    imageUrls.set(key, p); p.catch(() => imageUrls.delete(key));
  }
  return imageUrls.get(key);
}
// config/* thành { [khóa]: dữ liệu }; không đọc được thì coi như chưa cấu hình.
export const loadConfig = async (db) => Object.fromEntries((await soft(docs(collection(db, "config")), [])).map((c) => [c.id, c]));
