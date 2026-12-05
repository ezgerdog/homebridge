import { describe, expect, it } from 'vitest';
import {
  ContactInviteSchema,
  ContactPermissionsSchema,
  ContactRegisterSchema,
} from '../src/contacts.js';

const codes = (r: { success: boolean; error?: { issues: { message: string }[] } }) =>
  r.success ? [] : (r.error?.issues.map((i) => i.message) ?? []);

describe('ContactInviteSchema', () => {
  it('accepts a name, relationship and any subset of permissions', () => {
    for (const permissions of [[], ['EDIT'], ['MESSAGE'], ['EDIT', 'MESSAGE']]) {
      expect(
        ContactInviteSchema.safeParse({
          contactName: 'Zeynep',
          relationship: 'GRANDCHILD',
          permissions,
        }).success,
      ).toBe(true);
    }
  });

  it('rejects duplicate or unknown permissions, unknown relationships and extra fields', () => {
    expect(codes(ContactPermissionsSchema.safeParse({ permissions: ['EDIT', 'EDIT'] }))).toContain(
      'DUPLICATE_PERMISSION',
    );
    expect(ContactPermissionsSchema.safeParse({ permissions: ['DECIDE'] }).success).toBe(false);
    expect(
      ContactInviteSchema.safeParse({ contactName: 'Z', relationship: 'BOSS', permissions: [] })
        .success,
    ).toBe(false);
    expect(
      ContactInviteSchema.safeParse({
        contactName: 'Zeynep',
        relationship: 'CHILD',
        permissions: [],
        role: 'HOST',
      }).success,
    ).toBe(false);
  });
});

describe('ContactRegisterSchema', () => {
  const base = {
    displayName: 'Zeynep Kaya',
    email: 'zeynep@example.com',
    password: 'Torun-hesabi-2026!',
    ageConfirmed: true,
  };

  it('defaults the locale to Turkish', () => {
    const r = ContactRegisterSchema.safeParse(base);
    expect(r.success && r.data.locale).toBe('tr');
  });

  it('requires the age confirmation and a password that does not contain the email name', () => {
    expect(codes(ContactRegisterSchema.safeParse({ ...base, ageConfirmed: false }))).toContain(
      'AGE_CONFIRMATION_REQUIRED',
    );
    expect(
      codes(ContactRegisterSchema.safeParse({ ...base, password: 'zeynep-sifresi-uzun-2026' })),
    ).toContain('PASSWORD_CONTAINS_EMAIL');
  });
});
