import type { IsoDate } from './types.js';

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

/** Average Gregorian month length, used only to express day counts as months in explanations. */
export const AVG_DAYS_PER_MONTH = 30.436875;

/**
 * Converts `YYYY-MM-DD` to a UTC day number. Pure and time-zone independent:
 * only Date.UTC is used, never the system clock or local time.
 */
export function toDayNumber(date: IsoDate): number {
  const m = ISO_DATE.exec(date);
  if (!m) throw new RangeError(`Invalid ISO date: ${date}`);
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const ms = Date.UTC(y, mo - 1, d);
  const check = new Date(ms);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) {
    throw new RangeError(`Invalid calendar date: ${date}`);
  }
  return ms / MS_PER_DAY;
}

/** Adds calendar months to a day number, clamping to the last day of the target month. */
export function addMonths(day: number, months: number): number {
  if (!Number.isInteger(months) || months < 0) {
    throw new RangeError(`months must be a non-negative integer, got ${months}`);
  }
  const d = new Date(day * MS_PER_DAY);
  const y = d.getUTCFullYear();
  const targetMonth = d.getUTCMonth() + months;
  const lastDay = new Date(Date.UTC(y, targetMonth + 1, 0)).getUTCDate();
  const dayOfMonth = Math.min(d.getUTCDate(), lastDay);
  return Date.UTC(y, targetMonth, dayOfMonth) / MS_PER_DAY;
}

export interface Window {
  start: number;
  /** Exclusive end; Infinity for open-ended. */
  end: number;
}

export function intersect(a: Window, b: Window): Window | null {
  const start = Math.max(a.start, b.start);
  const end = Math.min(a.end, b.end);
  return end > start ? { start, end } : null;
}
