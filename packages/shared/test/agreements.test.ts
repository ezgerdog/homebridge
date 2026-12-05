import { describe, expect, it } from 'vitest';
import {
  AgreementTermsSchema,
  addMonths,
  changedTerms,
  type AgreementTerms,
} from '../src/index.js';

const terms: AgreementTerms = {
  dates: { moveIn: '2027-02-01', months: 9, trialDays: 28 },
  money: {
    monthlyRent: 6000,
    billsIncluded: false,
    monthlyBills: 800,
    otherCharges: 0,
    deposit: 6000,
    paymentDay: 5,
  },
  help: { hoursPerWeek: 3, categories: ['GROCERY_SHOPPING'], usualTimes: 'Cumartesi sabahları' },
  house: { rules: ['QUIET_AFTER_22'], smoking: 'NONE', sharedSpaces: ['KITCHEN'], guests: '' },
  notes: '',
};

describe('agreement terms', () => {
  it('accepts sensible terms and enforces the deposit cap, task list and trial options', () => {
    expect(AgreementTermsSchema.safeParse(terms).success).toBe(true);
    const deposit = AgreementTermsSchema.safeParse({
      ...terms,
      money: { ...terms.money, deposit: 18001 },
    });
    expect(deposit.error?.issues[0]?.message).toBe('DEPOSIT_TOO_HIGH');
    const help = AgreementTermsSchema.safeParse({
      ...terms,
      help: { ...terms.help, categories: [] },
    });
    expect(help.error?.issues[0]?.message).toBe('CATEGORY_REQUIRED');
    expect(
      AgreementTermsSchema.safeParse({ ...terms, dates: { ...terms.dates, trialDays: 30 } })
        .success,
    ).toBe(false);
    expect(
      AgreementTermsSchema.safeParse({ ...terms, help: { ...terms.help, hoursPerWeek: 7 } })
        .success,
    ).toBe(false);
  });

  it('adds months without overflowing short months', () => {
    expect(addMonths('2027-02-01', 9)).toBe('2027-11-01');
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2027-11-15', 3)).toBe('2028-02-15');
  });

  it('lists which terms changed between versions', () => {
    const next = { ...terms, money: { ...terms.money, monthlyRent: 6500 }, notes: 'Kedi yok.' };
    expect(changedTerms(terms, next)).toEqual(['money.monthlyRent', 'notes']);
    expect(changedTerms(terms, terms)).toEqual([]);
  });
});
