// Hàm dựng DOM và định dạng dùng chung (luôn dùng textContent, không chèn HTML từ dữ liệu).
export const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) { if (k.startsWith("on")) el.addEventListener(k.slice(2), v); else if (v !== false && v != null) el.setAttribute(k, v === true ? "" : v); }
  for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return el;
};
export const dmy = (s) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : "");
export const dm = (s) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}` : "");
export const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const todayIso = () => iso(new Date());
// Thứ Hai (0 giờ) của tuần chứa ngày d.
export const mondayOf = (d) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
export const vnd = (n) => `${Math.round(Number(n) || 0).toLocaleString("en-US")} ₫`;
const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// "Mon" for "2026-12-14"; "Dec 14" for "2026-12-14"
export const dayName = (s) => (s ? DAY[new Date(s + "T00:00:00").getDay()] : "");
// "1 student", "3 students"
export const plural = (n, one, many = one + "s") => `${n} ${Number(n) === 1 ? one : many}`;
export const shortDate = (s) => (s ? `${MON[Number(s.slice(5, 7)) - 1]} ${Number(s.slice(8, 10))}` : "");
export const norm = (x) => String(x ?? "").toLowerCase().replace(/đ/g, "d").normalize("NFD").replace(/[̀-ͯ]/g, "");
export const initials = (name) => { const p = String(name || "?").trim().split(/\s+/); return ((p[0]?.[0] || "") + (p.length > 1 ? p[p.length - 1][0] : "")).toUpperCase() || "?"; };
export const endTime = (t, min) => { const m = Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) + min; return `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; };
export const byTime = (a, b) => (a.date + (a.time || "")).localeCompare(b.date + (b.time || ""));
export const safeUrl = (u) => (/^https:\/\/\S+$/.test(u || "") ? u : null);
export const pill = (text, kind = "slate", extra = "") => h("span", { class: `pill pill-${kind} ${extra}`.trim() }, text);
export function toast(msg) {
  let box = document.getElementById("toastContainer");
  if (!box) { box = h("div", { id: "toastContainer", class: "toast-container", "aria-live": "polite" }); document.body.append(box); }
  const t = h("div", { class: "toast-item" }, h("span", { class: "toast-dot" }), msg); box.append(t); setTimeout(() => t.remove(), 3500);
}
export function downloadText(name, text, mime = "text/csv;charset=utf-8") {
  const a = h("a", { href: URL.createObjectURL(new Blob(["﻿" + text], { type: mime })), download: name }); document.body.append(a); a.click(); a.remove();
}
// Chép vào bộ nhớ tạm; trả về false nếu trình duyệt không cho phép.
export async function copyText(text) { try { await navigator.clipboard.writeText(text); return true; } catch { return false; } }
export const csvCell = (v) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
