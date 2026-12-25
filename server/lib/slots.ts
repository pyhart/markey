// Free times for a booking. The order of work (working hours, minus busy times with buffers, then the booking window) follows cal.com's slots and date-ranges, MIT, (c) Cal.com, Inc. Written new for this project.
import { DateTime } from "luxon";
export type Hours = { [day in "1" | "2" | "3" | "4" | "5" | "6" | "7"]?: [string, string][] } & { dates?: Record<string, [string, string][]> };
export type SlotType = { minutes: number; buffer_minutes: number; notice_hours: number; days_ahead: number; timezone: string; hours: Hours };
/** Start times in UTC. Wall clock hours are resolved in the host's zone for each date, so summer time changes come out right. */
export function slots(t: SlotType, busy: { from: Date; to: Date }[], o: { from: Date; to: Date; now?: Date }): Date[] {
  const now = +(o.now ?? new Date()), first = Math.max(+o.from, now + t.notice_hours * 3_600_000), last = Math.min(+o.to, +DateTime.fromMillis(now, { zone: t.timezone }).plus({ days: t.days_ahead }).endOf("day")), out = new Set<number>(), step = t.minutes * 60_000, gap = t.buffer_minutes * 60_000; if (first >= last) return [];
  for (let d = DateTime.fromMillis(first, { zone: t.timezone }).startOf("day"); +d <= last; d = d.plus({ days: 1 })) {
    const ranges = t.hours.dates?.[d.toISODate()!] ?? t.hours[String(d.weekday) as "1"] ?? [];
    for (const [a, b] of ranges) { const at = (v: string) => { const [h, m] = v.split(":").map(Number); return h === 23 && m === 59 ? +d.plus({ days: 1 }) : +d.set({ hour: h, minute: m }); }, end = at(b);
      for (let s = at(a); s + step <= end; s += step) { if (s < first || s >= last) continue; if (busy.some((x) => +x.from - gap < s + step && +x.to + gap > s)) continue; out.add(s); } }
  }
  return [...out].sort((x, y) => x - y).map((x) => new Date(x));
}
export function checkHours(h: Hours): string | null { const T = /^([01]\d|2[0-3]):[0-5]\d$/; for (const list of [...["1", "2", "3", "4", "5", "6", "7"].map((k) => (h as any)[k] ?? []), ...Object.values(h.dates ?? {})]) for (const [a, b] of list) if (!T.test(a) || !T.test(b) || a >= b) return "Each time range must start before it ends"; return null; }
