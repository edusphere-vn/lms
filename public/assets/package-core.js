// Trạng thái gói học (enrollments.status). Thuần hàm, kiểm thử bằng node.
// Dữ liệu cũ (file SL-Going, bản trước) dùng Processing/Active/Done nên mọi chỗ đọc đều đi qua pkgStatus() để quy về 4 trạng thái chuẩn.
export const PACKAGE_STATUSES = [
  ["OnGoing", "Đang diễn ra (On Going)", "emerald"],
  ["Hold", "Tạm dừng (Hold)", "amber"],
  ["End", "Dừng (End)", "slate"],
  ["Cancelled", "Hủy (Cancelled)", "rose"],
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
// Trạng thái học viên suy ra từ các gói (dùng khi nhập dữ liệu): có gói đang diễn ra = Active, có gói Hold = Hold, còn lại = Inactive.
export function studentStatusFrom(statuses) {
  const ks = statuses.filter((s) => s != null && String(s).trim() !== "").map(pkgStatus);
  return ks.includes("OnGoing") ? "Active" : ks.includes("Hold") ? "Hold" : ks.length ? "Inactive" : "";
}
