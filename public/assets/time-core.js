// Clock helpers (no DOM, tested with node). Every class time in the LMS is Vietnam time (UTC+7, no daylight saving),
// so "today" and "has the class started" must not depend on the clock zone of the computer: teachers sit in the Philippines.
const VN_OFFSET = 7 * 3600e3;
const p2 = (n) => String(n).padStart(2, "0");

// { date: "2026-12-23", time: "09:45" } in Vietnam at the moment `now` (ms)
export function vnNow(now = Date.now()) {
  const d = new Date(now + VN_OFFSET);
  return { date: `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`, time: `${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}` };
}
// "09:00" plus minutes -> "09:50" (wraps after midnight)
export function addMinutes(t, min) {
  const m = (Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) + min + 1440) % 1440;
  return `${p2(Math.floor(m / 60))}:${p2(m % 60)}`;
}
// Minutes until a class starts (negative once it has started); null without a time.
export const minutesTo = (s, now = Date.now()) => (s.time ? Math.ceil((Date.parse(`${s.date}T${s.time}:00Z`) - VN_OFFSET - now) / 60e3) : null);
// Where a class is right now: "past", "now" or "next". A class without a time counts for its whole day.
export function classPhase(s, now = Date.now()) {
  const n = vnNow(now);
  if (s.date !== n.date) return s.date < n.date ? "past" : "next";
  if (!s.time) return "now";
  if (n.time < s.time) return "next";
  const start = Number(s.time.slice(0, 2)) * 60 + Number(s.time.slice(3)), at = Number(n.time.slice(0, 2)) * 60 + Number(n.time.slice(3));
  return at < start + (s.minutes || 25) ? "now" : "past";
}
