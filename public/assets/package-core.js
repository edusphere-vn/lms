// Trạng thái gói học (enrollments.status). Thuần hàm, kiểm thử bằng node.
// Dữ liệu cũ (file SL-Going, bản trước) dùng Processing/Active/Done nên mọi chỗ đọc đều đi qua pkgStatus() để quy về 4 trạng thái chuẩn.
import { isCounted } from "./rc-core.js";
export const PACKAGE_STATUSES = [
  ["OnGoing", "On going", "emerald"],
  ["Hold", "On hold", "amber"],
  ["End", "Ended", "slate"],
  ["Cancelled", "Cancelled", "rose"],
];
const ALIAS = { ongoing: "OnGoing", "on going": "OnGoing", processing: "OnGoing", active: "OnGoing", "": "OnGoing",
  end: "End", ended: "End", done: "End", finished: "End", stop: "End", stopped: "End",
  hold: "Hold", "on hold": "Hold", cancelled: "Cancelled", canceled: "Cancelled", cancel: "Cancelled" };
// Gói chưa ghi trạng thái coi như đang diễn ra. Giá trị lạ giữ nguyên để admin thấy và sửa.
export const pkgStatus = (raw) => ALIAS[String(raw ?? "").trim().toLowerCase().replace(/[\s_-]+/g, " ")] || String(raw).trim();
export const pkgLabel = (raw) => { const k = pkgStatus(raw); return PACKAGE_STATUSES.find(([v]) => v === k)?.[1] || k; };
export const pkgPill = (raw) => { const k = pkgStatus(raw), row = PACKAGE_STATUSES.find(([v]) => v === k); return row ? [row[1], row[2]] : [k, "slate"]; };
export const isOngoing = (e) => pkgStatus(e?.status) === "OnGoing";
// Gói "Đang diễn ra" mà ngày kết thúc đã qua: nhắc admin chuyển sang Dừng (End) hoặc gia hạn.
export const isOverdueOngoing = (e, today) => isOngoing(e) && !!e?.endDate && e.endDate < today;
// Gói cần nhìn của một học viên: gói đang diễn ra mới nhất; không có thì gói mới nhất.
export function currentPackage(list) {
  const newest = [...list].sort((a, b) => (b.startDate || "").localeCompare(a.startDate || ""));
  return newest.find(isOngoing) || newest[0] || null;
}
// Buổi đã học và còn lại của gói đang dùng: đếm buổi Present/Absent từ ngày bắt đầu gói, nên gói cũ của học viên gia hạn không bị trừ vào gói mới.
// packages: các gói của MỘT học viên; sessions phải có đủ buổi từ ngày bắt đầu gói. null = gói không ghi số buổi.
export const LOW_LEFT = 5;   // còn từng này buổi trở xuống thì nhắc gia hạn
export const usedClasses = (sessions, sc, from, before = "") => sessions.filter((s) => s.kind !== "demo" && s.date >= from && (!before || s.date < before) && (s.scs || []).includes(sc) && isCounted(s.attendance?.[sc])).length;
export function packageUse(packages, sessions, sc) {
  const p = currentPackage(packages), total = Number(p?.sessions) || 0;
  if (!total) return null;
  const used = usedClasses(sessions, sc, p.startDate || "");
  return { used, total, left: Math.max(0, total - used) };
}
// Trạng thái học viên suy ra từ các gói (dùng khi nhập dữ liệu): có gói đang diễn ra = Active, có gói Hold = Hold, còn lại = Inactive.
export function studentStatusFrom(statuses) {
  const ks = statuses.filter((s) => s != null && String(s).trim() !== "").map(pkgStatus);
  return ks.includes("OnGoing") ? "Active" : ks.includes("Hold") ? "Hold" : ks.length ? "Inactive" : "";
}
