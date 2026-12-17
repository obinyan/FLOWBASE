// When scheduled reports go out. Shared by the browser (to show the next send time) and the server.

export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export const DEFAULT_SCHEDULE = { enabled: false, frequency: "weekly", weekday: 1, monthDay: 1, sendHour: 8, recipients: [], include: { sales: true, payments: true, tasks: true, work: true } };

export function scheduleFromRow(row) {
  if (!row) return { ...DEFAULT_SCHEDULE, include: { ...DEFAULT_SCHEDULE.include } };
  return {
    enabled: Boolean(row.enabled), frequency: row.frequency === "monthly" ? "monthly" : "weekly",
    weekday: Number(row.weekday) || 1, monthDay: Number(row.month_day) || 1, sendHour: Number.isFinite(Number(row.send_hour)) ? Number(row.send_hour) : 8,
    recipients: Array.isArray(row.recipients) ? row.recipients.map(String) : [],
    include: { sales: row.include?.sales !== false, payments: row.include?.payments !== false, tasks: row.include?.tasks !== false, work: row.include?.work !== false },
    nextRunAt: row.next_run_at || "", lastSentAt: row.last_sent_at || "", lastError: row.last_error || "",
  };
}

export function scheduleToRow(schedule, nextRunAt) {
  return {
    enabled: Boolean(schedule.enabled), frequency: schedule.frequency === "monthly" ? "monthly" : "weekly",
    weekday: Math.min(7, Math.max(1, Number(schedule.weekday) || 1)), month_day: Math.min(28, Math.max(1, Number(schedule.monthDay) || 1)),
    send_hour: Math.min(23, Math.max(0, Number(schedule.sendHour) || 0)), recipients: [...new Set((schedule.recipients || []).map(String))],
    include: { sales: schedule.include?.sales !== false, payments: schedule.include?.payments !== false, tasks: schedule.include?.tasks !== false, work: schedule.include?.work !== false },
    next_run_at: schedule.enabled ? nextRunAt : null,
  };
}

const validZone = (timeZone) => { try { new Intl.DateTimeFormat("en-US", { timeZone }); return timeZone; } catch { return "UTC"; } };

/** Year, month, day, weekday (1 = Monday) and hour of an instant, in a time zone. */
function partsIn(date, timeZone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "numeric", day: "numeric", hour: "numeric", hourCycle: "h23", weekday: "short" })
    .formatToParts(date).map((p) => [p.type, p.value]));
  const weekday = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(parts.weekday) + 1;
  return { year: Number(parts.year), month: Number(parts.month), day: Number(parts.day), hour: Number(parts.hour), weekday };
}

/** The instant when it is `hour`:00 on year-month-day in that time zone. */
function instantAt(year, month, day, hour, timeZone) {
  let guess = Date.UTC(year, month - 1, day, hour);
  for (let i = 0; i < 3; i += 1) {
    const p = partsIn(new Date(guess), timeZone);
    const shown = Date.UTC(p.year, p.month - 1, p.day, p.hour);
    const wanted = Date.UTC(year, month - 1, day, hour);
    if (shown === wanted) break;
    guess += wanted - shown;
  }
  return new Date(guess);
}

/** Next time the report should go out, strictly after `from`. */
export function nextRunAt(schedule, timeZone = "UTC", from = new Date()) {
  const zone = validZone(timeZone);
  const start = partsIn(from, zone);
  for (let offset = 0; offset < 70; offset += 1) {
    const day = new Date(Date.UTC(start.year, start.month - 1, start.day + offset, 12));
    const y = day.getUTCFullYear(); const m = day.getUTCMonth() + 1; const d = day.getUTCDate();
    const weekday = ((day.getUTCDay() + 6) % 7) + 1;
    const matches = schedule.frequency === "monthly" ? d === Number(schedule.monthDay || 1) : weekday === Number(schedule.weekday || 1);
    if (!matches) continue;
    const at = instantAt(y, m, d, Number(schedule.sendHour) || 0, zone);
    if (at > from) return at;
  }
  return null;
}

/** The period a report covers when it is sent at `at`: the last 7 days, or the previous calendar month. */
export function reportPeriod(frequency, timeZone = "UTC", at = new Date()) {
  const zone = validZone(timeZone);
  if (frequency === "monthly") {
    const p = partsIn(at, zone);
    const firstThis = instantAt(p.year, p.month, 1, 0, zone);
    const prev = new Date(Date.UTC(p.year, p.month - 2, 1, 12));
    const firstPrev = instantAt(prev.getUTCFullYear(), prev.getUTCMonth() + 1, 1, 0, zone);
    return { from: firstPrev, to: firstThis, label: firstPrev.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: zone }) };
  }
  const from = new Date(at.getTime() - 7 * 86400000);
  const fmt = (date) => date.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: zone });
  return { from, to: at, label: `${fmt(from)} – ${fmt(new Date(at.getTime() - 1))}` };
}

export function describeSchedule(schedule) {
  const hour = Number(schedule.sendHour) || 0;
  const time = `${String(hour).padStart(2, "0")}:00`;
  if (schedule.frequency === "monthly") {
    const d = Number(schedule.monthDay) || 1;
    const suffix = d % 10 === 1 && d !== 11 ? "st" : d % 10 === 2 && d !== 12 ? "nd" : d % 10 === 3 && d !== 13 ? "rd" : "th";
    return `Monthly, on the ${d}${suffix} at ${time}, covering the previous month`;
  }
  return `Weekly, every ${WEEKDAYS[(Number(schedule.weekday) || 1) - 1]} at ${time}, covering the last 7 days`;
}
