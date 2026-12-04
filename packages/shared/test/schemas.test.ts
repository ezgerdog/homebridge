import { MODEL_V0 } from '@homebridge/matching';
import { describe, expect, it } from 'vitest';
import {
  EmailSchema,
  LoginSchema,
  MIN_LIFESTYLE_ITEMS,
  PasswordSchema,
  RegisterSchema,
  StudentProfilePatchSchema,
  TokenSchema,
} from '../src/index.js';

const messages = (r: { success: boolean; error?: { issues: { message: string }[] } }) =>
  r.success ? [] : (r.error?.issues.map((i) => i.message) ?? []);

describe('EmailSchema', () => {
  it('trims and lowercases', () => {
    expect(EmailSchema.parse('  Deniz@Example.TEST ')).toBe('deniz@example.test');
  });
  it('rejects invalid addresses', () => {
    expect(EmailSchema.safeParse('not-an-email').success).toBe(false);
  });
});

describe('PasswordSchema', () => {
  it.each([
    ['short', 'PASSWORD_TOO_SHORT'],
    ['x'.repeat(129), 'PASSWORD_TOO_LONG'],
    ['Password1234', 'PASSWORD_TOO_COMMON'],
    ['abababababab', 'PASSWORD_TOO_SIMPLE'],
  ])('%s → %s', (password, code) => {
    expect(messages(PasswordSchema.safeParse(password))).toContain(code);
  });
  it('accepts a long passphrase, including Turkish characters', () => {
    expect(PasswordSchema.safeParse('çok güzel bir şifre cümlesi').success).toBe(true);
  });
});

describe('RegisterSchema', () => {
  const valid = {
    email: 'deniz@example.test',
    password: 'correct-horse-battery-staple',
    role: 'STUDENT',
    displayName: ' Deniz ',
    ageConfirmed: true,
  };
  it('defaults the locale to English and trims the name', () => {
    expect(RegisterSchema.parse(valid)).toMatchObject({ locale: 'en', displayName: 'Deniz' });
  });
  it('only allows STUDENT and HOST', () => {
    expect(RegisterSchema.safeParse({ ...valid, role: 'ADMIN' }).success).toBe(false);
  });
  it('requires explicit 18+ confirmation', () => {
    expect(messages(RegisterSchema.safeParse({ ...valid, ageConfirmed: false }))).toContain(
      'AGE_CONFIRMATION_REQUIRED',
    );
  });
  it('rejects unknown fields (no mass assignment)', () => {
    expect(RegisterSchema.safeParse({ ...valid, status: 'ACTIVE' }).success).toBe(false);
  });
});

describe('LoginSchema and TokenSchema', () => {
  it('does not apply password policy at login', () => {
    expect(LoginSchema.safeParse({ email: 'a@b.co', password: 'x' }).success).toBe(true);
  });
  it('accepts only 43-character base64url tokens', () => {
    expect(TokenSchema.safeParse('A'.repeat(43)).success).toBe(true);
    expect(TokenSchema.safeParse('A'.repeat(42)).success).toBe(false);
    expect(TokenSchema.safeParse(`${'A'.repeat(42)}=`).success).toBe(false);
  });
});

describe('StudentProfilePatchSchema', () => {
  it('allows clearing values with null', () => {
    expect(StudentProfilePatchSchema.parse({ budget: null, dates: null })).toEqual({
      budget: null,
      dates: null,
    });
  });
  it('caps assistance at 6 hours and limits categories to the catalog', () => {
    expect(
      StudentProfilePatchSchema.safeParse({ assistance: { maxWeeklyHours: 7, categories: [] } })
        .success,
    ).toBe(false);
    expect(
      StudentProfilePatchSchema.safeParse({
        assistance: { maxWeeklyHours: 2, categories: ['PERSONAL_CARE'] },
      }).success,
    ).toBe(false);
  });
  it('rejects impossible dates', () => {
    expect(
      StudentProfilePatchSchema.safeParse({ dates: { moveIn: '2027-02-30', desiredMonths: 6 } })
        .success,
    ).toBe(false);
  });
  it('rejects an empty patch', () => {
    expect(messages(StudentProfilePatchSchema.safeParse({}))).toContain('EMPTY_PATCH');
  });
});

describe('consistency with the compatibility engine', () => {
  it('onboarding requires as many lifestyle answers as the engine needs', () => {
    expect(MIN_LIFESTYLE_ITEMS).toBe(MODEL_V0.minLifestyleItems);
  });
});
