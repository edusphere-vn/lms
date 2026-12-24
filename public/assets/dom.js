import { vnNow, addMinutes } from "./time-core.js";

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
export const todayIso = () => vnNow().date;   // ngày theo giờ Việt Nam, không theo múi giờ của máy
export const dateOf = (s) => new Date(s + "T00:00:00");
// Thứ Hai (0 giờ) của tuần chứa ngày d.
export const mondayOf = (d) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
export const addDays = (s, n) => { const d = dateOf(s); d.setDate(d.getDate() + n); return iso(d); };
export const thisMonday = () => mondayOf(dateOf(todayIso()));
export const vnd = (n) => `${Math.round(Number(n) || 0).toLocaleString("en-US")} ₫`;
const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
// "Mon" for "2026-12-14"
export const dayName = (s) => (s ? DAY[new Date(s + "T00:00:00").getDay()] : "");
// "1 student", "3 students"
export const plural = (n, one, many = one + "s") => `${n} ${Number(n) === 1 ? one : many}`;
// "21/12 – 27/12/2026" for a Monday
export const weekLabel = (mon) => { const a = iso(mon); return `${dm(a)} – ${dmy(addDays(a, 6))}`; };
export const norm = (x) => String(x ?? "").toLowerCase().replace(/đ/g, "d").normalize("NFD").replace(/[̀-ͯ]/g, "");
export const initials = (name) => { const p = String(name || "?").trim().split(/\s+/); return ((p[0]?.[0] || "") + (p.length > 1 ? p[p.length - 1][0] : "")).toUpperCase() || "?"; };
export const endTime = addMinutes;   // giờ kết thúc = giờ bắt đầu + số phút
export const byTime = (a, b) => (a.date + (a.time || "")).localeCompare(b.date + (b.time || ""));
export const safeUrl = (u) => (/^https:\/\/\S+$/.test(u || "") ? u : null);
export const pill = (text, kind = "slate", extra = "") => h("span", { class: `pill pill-${kind} ${extra}`.trim() }, text);
// One number in the strip at the top of a page. onclick makes the whole tile a button that opens the place behind the number.
export const kpi = (label, value, sub, { tone = "", onclick = null, ...attrs } = {}) => h(onclick ? "button" : "div", { class: `kpi-card ${tone && "kpi-" + tone}`.trim(), type: onclick ? "button" : null, onclick, ...attrs },
  h("span", { class: "kpi-label" }, label), h("span", { class: "kpi-value mono" }, value), h("span", { class: "kpi-sub" }, sub));
const absences = (marks) => marks.filter((m) => m === "Absent").length;
// Says what the orange ticks of a cycle strip mean, right behind its "RC1, 3/10".
export const absentNote = (marks = []) => (absences(marks) ? h("span", { class: "absent-note" }, `, ${absences(marks)} absent`) : null);
// The 10-class cycle, one tick per class: the shape everyone at the centre counts in. marks[i] = "Present" | "Absent" of class i+1.
export const cycleStrip = (seq = 0, marks = [], { no = null } = {}) => h("span", { class: "cycle" + (seq >= 10 ? " full" : ""), role: "img", "aria-label": `${no ? `Cycle ${no}: ` : ""}${seq} of 10 classes${absences(marks) ? `, ${absences(marks)} absent` : ""}` },
  Array.from({ length: 10 }, (_, i) => h("i", { class: i < seq ? (marks[i] === "Absent" ? "absent" : "on") : "" })));
// A dialog element that is created once and reused.
export function dialogEl(id, cls) {
  let dlg = document.getElementById(id);
  if (!dlg) { dlg = h("dialog", { id, class: cls || null }); document.body.append(dlg); }
  return dlg;
}
// A small form in a dialog. fields: [[label, input]]. onSubmit returns "" when saved (the dialog closes) or the sentence to show.
export function formDialog(dlg, { title, intro, fields, submitText, onSubmit, errorText = (e) => "Could not save: " + (e.code || e.message) }) {
  const msg = h("div", { class: "msg err", role: "alert" }), submit = h("button", { type: "submit", class: "p" }, submitText);
  const form = h("form", { method: "dialog" }, h("h3", {}, title), intro ? h("p", { class: "note" }, intro) : null, fields.map(([label, input]) => [h("label", { for: input.id || null }, label), input]), msg,
    h("div", { class: "row" }, h("button", { type: "button", class: "s", onclick: () => dlg.close() }, "Cancel"), submit));
  form.addEventListener("submit", async (e) => {
    e.preventDefault(); msg.textContent = ""; submit.disabled = true;
    try { const problem = await onSubmit(); if (problem) msg.textContent = problem; else dlg.close(); } catch (err) { msg.textContent = errorText(err); }
    submit.disabled = false;
  });
  dlg.setAttribute("aria-label", title); dlg.replaceChildren(form); dlg.showModal();
}
// undo: a function; the message then carries an Undo button and stays longer.
export function toast(msg, { undo = null } = {}) {
  let box = document.getElementById("toastContainer");
  if (!box) { box = h("div", { id: "toastContainer", class: "toast-container", "aria-live": "polite" }); document.body.append(box); }
  const t = h("div", { class: "toast-item" }, h("span", { class: "toast-dot" }), msg, undo ? h("button", { type: "button", class: "toast-undo", onclick: () => { t.remove(); undo(); } }, "Undo") : null); box.append(t); setTimeout(() => t.remove(), undo ? 8000 : 3500);
}
export function downloadText(name, text, mime = "text/csv;charset=utf-8") {
  const a = h("a", { href: URL.createObjectURL(new Blob(["﻿" + text], { type: mime })), download: name }); document.body.append(a); a.click(); a.remove();
}
// Chép vào bộ nhớ tạm; trả về false nếu trình duyệt không cho phép.
export async function copyText(text) { try { await navigator.clipboard.writeText(text); return true; } catch { return false; } }
export const csvCell = (v) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
