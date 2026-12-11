import { describe, expect, it } from 'vitest';
import {
  AssistedHostSchema,
  CheckInAnswerSchema,
  REPORT_TRANSITIONS,
  ReportTransitionSchema,
} from '../src/coordinator.js';

const codes = (r: { success: boolean; error?: { issues: { message: string }[] } }) =>
  r.success ? [] : (r.error?.issues.map((i) => i.message) ?? []);

describe('CheckInAnswerSchema', () => {
  it('accepts the three answers with an optional note and nothing else', () => {
    expect(CheckInAnswerSchema.safeParse({ answer: 'GOOD' }).success).toBe(true);
    expect(CheckInAnswerSchema.safeParse({ answer: 'PROBLEM', note: 'Gürültü' }).success).toBe(
      true,
    );
    expect(CheckInAnswerSchema.safeParse({ answer: 'GREAT' }).success).toBe(false);
    expect(CheckInAnswerSchema.safeParse({ answer: 'OK', reportId: 'x' }).success).toBe(false);
  });
});

describe('ReportTransitionSchema', () => {
  it('asks for a question, a resolution or an action note where the step needs one', () => {
    expect(codes(ReportTransitionSchema.safeParse({ to: 'INFO_REQUESTED' }))).toContain(
      'QUESTION_REQUIRED',
    );
    expect(codes(ReportTransitionSchema.safeParse({ to: 'RESOLVED' }))).toContain(
      'RESOLUTION_REQUIRED',
    );
    expect(codes(ReportTransitionSchema.safeParse({ to: 'ACTION_TAKEN' }))).toContain(
      'ACTION_NOTE_REQUIRED',
    );
    expect(
      ReportTransitionSchema.safeParse({ to: 'RESOLVED', resolutionCode: 'RESOLVED_BY_TALKING' })
        .success,
    ).toBe(true);
    expect(ReportTransitionSchema.safeParse({ to: 'ASSIGNED' }).success).toBe(false);
  });

  it('follows the state machine: a closed report goes nowhere and resolved can be reopened', () => {
    expect(REPORT_TRANSITIONS.CLOSED).toEqual([]);
    expect(REPORT_TRANSITIONS.RESOLVED).toContain('UNDER_REVIEW');
    expect(REPORT_TRANSITIONS.SUBMITTED).not.toContain('RESOLVED');
  });
});

describe('AssistedHostSchema', () => {
  const base = {
    displayName: 'Gülten Aydın',
    email: 'gulten@example.com',
    gender: 'FEMALE',
    consentMethod: 'PHONE',
    consentConfirmed: true,
  };

  it('needs the recorded consent and defaults to Turkish and any housemate', () => {
    const r = AssistedHostSchema.safeParse(base);
    expect(r.success && [r.data.locale, r.data.housemateGenderPreference]).toEqual(['tr', 'ANY']);
    expect(codes(AssistedHostSchema.safeParse({ ...base, consentConfirmed: false }))).toContain(
      'CONSENT_REQUIRED',
    );
    expect(AssistedHostSchema.safeParse({ ...base, consentMethod: 'EMAIL' }).success).toBe(false);
  });

  it('never takes a password: the host chooses it from their own link', () => {
    expect(AssistedHostSchema.safeParse({ ...base, password: 'secret-pass-2026' }).success).toBe(
      false,
    );
  });
});
