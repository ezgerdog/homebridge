import { ASSISTANCE_CATEGORIES, HOUSE_RULES } from '@homebridge/matching';
import { z } from 'zod';
import { HOUSEHOLD_SMOKING, MAX_DEPOSIT_MONTHS } from './listings.js';

/**
 * Shared Living Agreement v2 (RESEARCH_HOMESHARE §3, ADR-0012).
 *
 * A version's content = the editable terms below + facts the server fills in (parties, home)
 * + the identity of the fixed clauses. Clause text lives in the web app's translations, keyed
 * by CLAUSES_VERSION, so the hash pins exactly which wording both people accepted.
 */
export const AGREEMENT_SCHEMA_VERSION = 2;
export const CLAUSES_VERSION = '2026-12';

/** Fixed sections every agreement contains, in reading order. */
export const FIXED_CLAUSES = [
  'PRIVACY',
  'ABSENCES',
  'NO_CARE_WORK',
  'GIFTS_AND_WILLS',
  'MONEY_AND_CARDS',
  'INSURANCE',
  'PROBLEMS',
  'REVIEWS',
  'CHANGES',
  'ENDING',
] as const;

export const SHARED_SPACES = ['KITCHEN', 'LIVING_ROOM', 'BATHROOM', 'BALCONY', 'LAUNDRY'] as const;
export const TRIAL_DAY_OPTIONS = [7, 14, 28, 42] as const;
export const NOTICE_DAYS_TRIAL = 7;
export const NOTICE_DAYS_AFTER = 30;

export const AGREEMENT_STATUSES = [
  'DRAFT',
  'PROPOSED',
  'ACCEPTED',
  'CHANGE_PROPOSED',
  'DECLINED',
  'WITHDRAWN',
  'ENDED',
] as const;
export type AgreementStatus = (typeof AGREEMENT_STATUSES)[number];

const Money = z.number().int().min(0).max(1_000_000);

export const AgreementTermsSchema = z
  .object({
    dates: z
      .object({
        moveIn: z.iso.date(),
        months: z.number().int().min(1).max(36),
        trialDays: z
          .number()
          .int()
          .refine((d) => (TRIAL_DAY_OPTIONS as readonly number[]).includes(d), {
            error: 'TRIAL_DAYS',
          }),
      })
      .strict(),
    money: z
      .object({
        monthlyRent: Money,
        billsIncluded: z.boolean(),
        monthlyBills: Money,
        otherCharges: Money,
        deposit: Money,
        paymentDay: z.number().int().min(1).max(28),
      })
      .strict(),
    help: z
      .object({
        hoursPerWeek: z.number().int().min(0).max(6),
        categories: z.array(z.enum(ASSISTANCE_CATEGORIES)).max(ASSISTANCE_CATEGORIES.length),
        usualTimes: z.string().trim().max(200),
      })
      .strict(),
    house: z
      .object({
        rules: z.array(z.enum(HOUSE_RULES)).max(HOUSE_RULES.length),
        smoking: z.enum(HOUSEHOLD_SMOKING),
        sharedSpaces: z.array(z.enum(SHARED_SPACES)).max(SHARED_SPACES.length),
        guests: z.string().trim().max(300),
      })
      .strict(),
    notes: z.string().trim().max(1000),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.money.deposit > v.money.monthlyRent * MAX_DEPOSIT_MONTHS) {
      ctx.addIssue({ code: 'custom', path: ['money', 'deposit'], message: 'DEPOSIT_TOO_HIGH' });
    }
    if (v.help.hoursPerWeek > 0 && v.help.categories.length === 0) {
      ctx.addIssue({ code: 'custom', path: ['help', 'categories'], message: 'CATEGORY_REQUIRED' });
    }
    if (new Set(v.house.rules).size !== v.house.rules.length) {
      ctx.addIssue({ code: 'custom', path: ['house', 'rules'], message: 'DUPLICATE_RULE' });
    }
  });
export type AgreementTerms = z.infer<typeof AgreementTermsSchema>;

export interface AgreementContent {
  schemaVersion: typeof AGREEMENT_SCHEMA_VERSION;
  clausesVersion: typeof CLAUSES_VERSION;
  clauses: readonly (typeof FIXED_CLAUSES)[number][];
  parties: { host: string; student: string };
  home: { city: string; district: string | null; roomType: string; privateBathroom: boolean };
  /** Planned end, exclusive (the day the room is handed back). */
  plannedEnd: string;
  noticeDaysTrial: number;
  noticeDaysAfter: number;
  /** The database CHECK caps this at 6 (agreement_version_assistance_cap). */
  agreedAssistanceHours: number;
  terms: AgreementTerms;
}

/** Adds whole months to an ISO date, clamping to the month's last day (31 Jan + 1 → 28/29 Feb). */
export function addMonths(isoDate: string, months: number): string {
  const [y, m, d] = isoDate.split('-').map(Number) as [number, number, number];
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  target.setUTCDate(Math.min(d, last));
  return target.toISOString().slice(0, 10);
}

export const AcceptAgreementSchema = z
  .object({ versionId: z.uuid(), contentHash: z.string().regex(/^[0-9a-f]{64}$/) })
  .strict();
export const AgreementNoteSchema = z.object({ note: z.string().trim().min(5).max(1000) }).strict();

/** Paths whose values differ between two term sets, e.g. ["money.monthlyRent", "notes"]. */
export function changedTerms(a: AgreementTerms, b: AgreementTerms): string[] {
  const out: string[] = [];
  for (const section of ['dates', 'money', 'help', 'house'] as const) {
    const left = a[section] as Record<string, unknown>;
    const right = b[section] as Record<string, unknown>;
    for (const key of Object.keys(right)) {
      if (JSON.stringify(left[key]) !== JSON.stringify(right[key])) out.push(`${section}.${key}`);
    }
  }
  if (a.notes !== b.notes) out.push('notes');
  return out;
}
