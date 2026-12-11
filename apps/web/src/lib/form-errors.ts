'use client';

import type { z } from 'zod';
import type { Problem } from './api-client';

export type FieldErrors = Record<string, string>;

/**
 * Turns Zod issues (client-side) or API validation errors (server-side) into
 * { fieldPath: messageKey }. Our schemas use stable codes such as PASSWORD_TOO_SHORT
 * as messages; anything else falls back to a generic key.
 */
const KNOWN = new Set([
  'EMAIL_INVALID',
  'PASSWORD_TOO_SHORT',
  'PASSWORD_TOO_LONG',
  'PASSWORD_TOO_COMMON',
  'PASSWORD_TOO_SIMPLE',
  'PASSWORD_CONTAINS_EMAIL',
  'AGE_CONFIRMATION_REQUIRED',
  'UNKNOWN_UNIVERSITY',
  'CATEGORY_REQUIRED',
  'DATE_IN_PAST',
  'DEPOSIT_TOO_HIGH',
  'END_BEFORE_START',
  'MAX_BELOW_MIN',
  'DUPLICATE_RULE',
  'LOCATION_REQUIRED',
  'MEETING_TIME_RANGE',
  'HOURS_ABOVE_LISTING',
  'TRIAL_DAYS',
  'CONSENT_REQUIRED',
  'QUESTION_REQUIRED',
  'RESOLUTION_REQUIRED',
  'ACTION_NOTE_REQUIRED',
]);

function keyFor(message: string, code: string): string {
  if (KNOWN.has(message)) return message;
  if (KNOWN.has(code)) return code;
  if (code === 'required' || code === 'too_small' || code === 'invalid_type') return 'required';
  return 'invalid';
}

export function fromZod(error: z.ZodError): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of error.issues) {
    const path = issue.path.map(String).join('.');
    out[path] ??= keyFor(issue.message, issue.code);
  }
  return out;
}

export function fromProblem(problem: Problem): FieldErrors {
  const out: FieldErrors = {};
  for (const e of problem.errors ?? []) out[e.path] ??= keyFor(e.message, e.code);
  return out;
}
