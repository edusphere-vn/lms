// Centre holidays (no DOM, tested with node). Stored in config/holidays as { list: [{ from, to, name, noticeId? }] }.
// On these days the schedule grid makes no classes; classes it had already made are removed by the next sync.
export const holidaysOf = (config) => [...(config?.holidays?.list || [])].sort((a, b) => a.from.localeCompare(b.from));
export const holidayOn = (list, date) => list.find((x) => date >= x.from && date <= x.to) || null;
// The holiday that is on now or starts within `days` days, for the strip on the teacher and student pages.
export const nextHoliday = (list, today, soon) => list.find((x) => x.to >= today && x.from <= soon) || null;
export const MAX_DAYS = 60;
export function validateHoliday({ from, to, name }, list, today) {
  if (!String(name || "").trim()) return "Enter the holiday's name.";
  if (!from || !to || from > to) return "Check the dates.";
  if (to < today) return "This holiday is already over.";
  if ((Date.parse(to) - Date.parse(from)) / 864e5 >= MAX_DAYS) return `A holiday can be at most ${MAX_DAYS} days.`;
  const clash = list.find((x) => from <= x.to && to >= x.from);
  return clash ? `These dates overlap with ${clash.name}.` : "";
}
