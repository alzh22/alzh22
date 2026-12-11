// NYSE trading calendar (full-day closures) for the years the reports cover. Dates are ET (YYYY-MM-DD).
const HOLIDAYS = new Set([
  // 2025
  '2025-01-01', '2025-01-09', '2025-01-20', '2025-02-17', '2025-04-18', '2025-05-26', '2025-06-19', '2025-07-04',
  '2025-09-01', '2025-11-27', '2025-12-25',
  // 2026
  '2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25', '2026-06-19', '2026-07-03', '2026-09-07',
  '2026-11-26', '2026-12-25',
  // 2027
  '2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31', '2027-06-18', '2027-07-05', '2027-09-06',
  '2027-11-25', '2027-12-24',
]);

function utc(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

/** 0 = Sunday … 6 = Saturday. */
export function weekdayOf(dateStr) {
  return new Date(utc(dateStr)).getUTCDay();
}

export function isTradingDay(dateStr) {
  const wd = weekdayOf(dateStr);
  return wd !== 0 && wd !== 6 && !HOLIDAYS.has(dateStr);
}

export function addDays(dateStr, n) {
  return new Date(utc(dateStr) + n * 86_400_000).toISOString().slice(0, 10);
}

/** Trading days from `from` to `to`, both inclusive. */
export function tradingDays(from, to) {
  const out = [];
  for (let s = from; s <= to; s = addDays(s, 1)) if (isTradingDay(s)) out.push(s);
  return out;
}

/** Months 'YYYY-MM' from `from` to `to`, both inclusive. */
export function monthsBetween(from, to) {
  const out = [];
  let [y, m] = from.split('-').map(Number);
  const [ty, tm] = to.split('-').map(Number);
  while (y < ty || (y === ty && m <= tm)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    if (++m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}
