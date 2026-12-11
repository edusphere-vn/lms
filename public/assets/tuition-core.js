// Học phí theo gói học: tổng tiền, các đợt đã đóng, công nợ, trạng thái và hoa hồng agency. Không dùng DOM, kiểm thử bằng node.
// Bản ghi: { sc, agencyId, packageLabel, totalFee, installments:[{receiptNo, date, amount, method, note}], dueDate }
export const DEFAULT_COMMISSION = 15;   // % mặc định cho agency chưa đặt tỷ lệ riêng
const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
export const paidOf = (r) => (r?.installments || []).reduce((a, i) => a + Math.max(0, n(i.amount)), 0);
export const debtOf = (r) => Math.max(0, n(r?.totalFee) - paidOf(r));
// paid: đã đóng đủ (hoàn thành), partial: đóng một phần, pending: chưa đóng đợt nào
export function statusOf(r) { const total = n(r?.totalFee), paid = paidOf(r); if (total > 0 && paid >= total) return "paid"; return paid > 0 ? "partial" : "pending"; }
export const isOverdue = (r, today) => !!r?.dueDate && debtOf(r) > 0 && r.dueDate < today;
export const STATUS_TEXT = { paid: "Paid in full", partial: "Partly paid", pending: "Not paid" };
export const STATUS_PILL = { paid: "emerald", partial: "amber", pending: "rose" };   // màu nhãn trạng thái học phí
export const lastPayment = (r) => (r?.installments || []).map((i) => i.date || "").filter(Boolean).sort().pop() || "";
export const rateOf = (agency) => { const p = Number(agency?.commissionRate); return Number.isFinite(p) && agency?.commissionRate !== "" && agency?.commissionRate != null && p >= 0 && p <= 100 ? p : DEFAULT_COMMISSION; };
// estimated: tạm tính trên tổng gói; reconciled: đối soát trên số tiền đã thu
export const commissionOf = (r, ratePct) => ({ estimated: Math.round(n(r?.totalFee) * ratePct / 100), reconciled: Math.round(paidOf(r) * ratePct / 100) });
export function totalsOf(records, ratePct = DEFAULT_COMMISSION) {
  const t = { totalFee: 0, paid: 0, debt: 0, estimated: 0, reconciled: 0, count: records.length };
  for (const r of records) { const c = commissionOf(r, ratePct); t.totalFee += n(r.totalFee); t.paid += paidOf(r); t.debt += debtOf(r); t.estimated += c.estimated; t.reconciled += c.reconciled; }
  t.ratio = t.totalFee > 0 ? Math.round(t.paid / t.totalFee * 100) : 0;
  return t;
}
// Kiểm tra dữ liệu admin nhập, trả về danh sách lỗi (rỗng nếu hợp lệ)
export function validateTuition(r) {
  const errs = [];
  if (!(n(r.totalFee) > 0)) errs.push("Total fee must be more than 0.");
  (r.installments || []).forEach((i, k) => { if (!(n(i.amount) > 0)) errs.push(`Payment ${k + 1}: amount must be more than 0.`); if (!i.date) errs.push(`Payment ${k + 1}: choose the date.`); });
  return errs;
}
