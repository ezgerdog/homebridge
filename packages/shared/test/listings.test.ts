import { describe, expect, it } from 'vitest';
import {
  DISTRICTS,
  ISTANBUL_DISTRICTS,
  ListingCreateSchema,
  ListingPatchSchema,
  ListingSearchSchema,
} from '../src/index.js';

const codes = (r: { success: boolean; error?: { issues: { message: string }[] } }) =>
  r.error?.issues.map((i) => i.message) ?? [];

describe('listing schemas', () => {
  it('needs only a title and a district to start a draft', () => {
    expect(
      ListingCreateSchema.safeParse({ title: 'Room in Moda', district: 'Kadıköy' }).success,
    ).toBe(true);
    expect(ListingCreateSchema.safeParse({ title: 'Room in Moda' }).success).toBe(false);
    expect(ListingCreateSchema.safeParse({ title: 'Room', district: 'Narnia' }).success).toBe(
      false,
    );
  });

  it('caps the deposit at three months of rent and help at six hours with a named task', () => {
    expect(
      codes(ListingPatchSchema.safeParse({ rentMonthly: 5000, depositAmount: 15001 })),
    ).toContain('DEPOSIT_TOO_HIGH');
    expect(ListingPatchSchema.safeParse({ rentMonthly: 5000, depositAmount: 15000 }).success).toBe(
      true,
    );
    expect(
      codes(ListingPatchSchema.safeParse({ assistance: { weeklyHours: 2, categories: [] } })),
    ).toContain('CATEGORY_REQUIRED');
    expect(
      ListingPatchSchema.safeParse({ assistance: { weeklyHours: 7, categories: ['ERRANDS'] } })
        .success,
    ).toBe(false);
  });

  it('rejects duplicate rules, reversed dates and an empty patch', () => {
    const rule = { rule: 'QUIET_AFTER_22', mandatory: false };
    expect(codes(ListingPatchSchema.safeParse({ rules: [rule, rule] }))).toContain(
      'DUPLICATE_RULE',
    );
    expect(
      codes(
        ListingPatchSchema.safeParse({ availableFrom: '2027-02-01', availableTo: '2027-01-01' }),
      ),
    ).toContain('END_BEFORE_START');
    expect(codes(ListingPatchSchema.safeParse({}))).toContain('EMPTY_PATCH');
  });

  it('parses search query strings', () => {
    expect(ListingSearchSchema.parse({ maxPrice: '7000', privateBathroom: 'true' })).toEqual({
      maxPrice: 7000,
      privateBathroom: true,
      sort: 'best',
    });
    expect(ListingSearchSchema.safeParse({ unknown: '1' }).success).toBe(false);
  });

  it('has a centre point inside Istanbul for every district', () => {
    expect(DISTRICTS).toHaveLength(39);
    for (const [lat, lng] of Object.values(ISTANBUL_DISTRICTS)) {
      expect(lat).toBeGreaterThan(40.7);
      expect(lat).toBeLessThan(41.4);
      expect(lng).toBeGreaterThan(28.0);
      expect(lng).toBeLessThan(29.9);
    }
  });
});
