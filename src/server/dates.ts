// Calendar-based prepaid durations. A "month"/"year" means the same calendar
// date in the following month/year with day clamping at month ends, not 30/365
// fixed days.
export function addCalendarMonths(from: Date, months: number): Date {
  const result = new Date(from.getTime());
  const targetMonth = result.getUTCMonth() + months;
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(targetMonth);
  const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(day, lastDay));
  return result;
}

export function addCalendarYears(from: Date, years: number): Date {
  const result = new Date(from.getTime());
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCFullYear(result.getUTCFullYear() + years);
  const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(day, lastDay));
  return result;
}

export type PrepaidDuration = {months?: number; years?: number};

export function addDuration(from: Date, duration: PrepaidDuration): Date {
  if (duration.months) return addCalendarMonths(from, duration.months);
  if (duration.years) return addCalendarYears(from, duration.years);
  throw new Error('A prepaid duration is required.');
}

// Stacking rule: the new prepaid period starts at max(now, current expiry).
export function stackExpiry(now: Date, currentExpiry: Date | null | undefined, duration: PrepaidDuration): {from: Date; to: Date} {
  const from = currentExpiry && currentExpiry.getTime() > now.getTime() ? currentExpiry : now;
  return {from, to: addDuration(from, duration)};
}
