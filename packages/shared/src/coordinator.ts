import { z } from 'zod';
import { DisplayNameSchema, EmailSchema, LOCALES } from './auth.js';
import { GENDERS, HOUSEMATE_GENDER_PREFERENCES } from './profiles.js';

/** Coordinator console (R11, ADR-0014, RESEARCH_HOMESHARE D5 and D6). */

// ---------------------------------------------------------------------------
// Check-ins
// ---------------------------------------------------------------------------

export const CHECK_IN_MILESTONES = ['WEEK_1', 'MONTH_1', 'MONTH_3', 'MONTH_6', 'MONTH_12'] as const;
export type CheckInMilestone = (typeof CHECK_IN_MILESTONES)[number];
export const CHECK_IN_ANSWERS = ['GOOD', 'OK', 'PROBLEM'] as const;
export type CheckInAnswer = (typeof CHECK_IN_ANSWERS)[number];

/** A check-in still unanswered this many days after it was due shows as overdue. */
export const CHECK_IN_OVERDUE_DAYS = 7;

export const CheckInAnswerSchema = z
  .object({
    answer: z.enum(CHECK_IN_ANSWERS),
    note: z.string().trim().max(1000).optional(),
  })
  .strict();
export type CheckInAnswerInput = z.infer<typeof CheckInAnswerSchema>;

// ---------------------------------------------------------------------------
// Reports (STATE_MACHINES §7)
// ---------------------------------------------------------------------------

export const REPORT_STATUSES = [
  'SUBMITTED',
  'ASSIGNED',
  'UNDER_REVIEW',
  'INFO_REQUESTED',
  'ACTION_TAKEN',
  'RESOLVED',
  'CLOSED',
] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];
export const OPEN_REPORT_STATUSES: readonly ReportStatus[] = [
  'SUBMITTED',
  'ASSIGNED',
  'UNDER_REVIEW',
  'INFO_REQUESTED',
  'ACTION_TAKEN',
];
export const REPORT_SEVERITIES = ['URGENT', 'HIGH', 'NORMAL'] as const;
export type ReportSeverity = (typeof REPORT_SEVERITIES)[number];

/** Moves a coordinator can make. Assigning (SUBMITTED → ASSIGNED) has its own action. */
export const REPORT_TRANSITIONS: Record<ReportStatus, readonly ReportStatus[]> = {
  SUBMITTED: ['ASSIGNED'],
  ASSIGNED: ['UNDER_REVIEW'],
  UNDER_REVIEW: ['INFO_REQUESTED', 'ACTION_TAKEN', 'RESOLVED'],
  INFO_REQUESTED: ['UNDER_REVIEW'],
  ACTION_TAKEN: ['RESOLVED'],
  RESOLVED: ['CLOSED', 'UNDER_REVIEW'],
  CLOSED: [],
};

export const RESOLUTION_CODES = [
  'RESOLVED_BY_TALKING',
  'NO_ACTION_NEEDED',
  'WARNING_GIVEN',
  'LISTING_REMOVED',
  'STAY_ENDED',
  'ACCOUNT_SUSPENDED',
  'DUPLICATE',
  'OTHER',
] as const;
export type ResolutionCode = (typeof RESOLUTION_CODES)[number];

const NoteText = z.string().trim().min(1).max(2000);

export const ReportTransitionSchema = z
  .object({
    to: z.enum(['UNDER_REVIEW', 'INFO_REQUESTED', 'ACTION_TAKEN', 'RESOLVED', 'CLOSED']),
    note: NoteText.optional(),
    resolutionCode: z.enum(RESOLUTION_CODES).optional(),
  })
  .strict()
  .refine((v) => v.to !== 'INFO_REQUESTED' || v.note !== undefined, {
    path: ['note'],
    error: 'QUESTION_REQUIRED',
  })
  .refine((v) => v.to !== 'RESOLVED' || v.resolutionCode !== undefined, {
    path: ['resolutionCode'],
    error: 'RESOLUTION_REQUIRED',
  })
  .refine((v) => v.to !== 'ACTION_TAKEN' || v.note !== undefined, {
    path: ['note'],
    error: 'ACTION_NOTE_REQUIRED',
  });
export type ReportTransition = z.infer<typeof ReportTransitionSchema>;

export const ReportNoteSchema = z
  .object({ body: NoteText, visibleToReporter: z.boolean().default(false) })
  .strict();
export type ReportNoteInput = z.infer<typeof ReportNoteSchema>;

export const ReportSeveritySchema = z.object({ severity: z.enum(REPORT_SEVERITIES) }).strict();

/** The reporter answers a coordinator's question. */
export const ReportReplySchema = z.object({ body: NoteText }).strict();

// ---------------------------------------------------------------------------
// Assisted onboarding
// ---------------------------------------------------------------------------

/** Version of the consent wording the coordinator reads out; stored with each record. */
export const ASSISTED_CONSENT_VERSION = '2026-12';
export const ASSISTED_CONSENT_METHODS = ['PHONE', 'VISIT'] as const;
export const SET_PASSWORD_LINK_DAYS = 7;

export const AssistedHostSchema = z
  .object({
    displayName: DisplayNameSchema,
    email: EmailSchema,
    locale: z.enum(LOCALES).default('tr'),
    gender: z.enum(GENDERS),
    housemateGenderPreference: z.enum(HOUSEMATE_GENDER_PREFERENCES).default('ANY'),
    generalArea: z.string().trim().max(120).optional(),
    householdDescription: z.string().trim().max(600).optional(),
    consentMethod: z.enum(ASSISTED_CONSENT_METHODS),
    consentConfirmed: z.literal(true, { error: 'CONSENT_REQUIRED' }),
    note: z.string().trim().max(600).optional(),
  })
  .strict();
export type AssistedHost = z.infer<typeof AssistedHostSchema>;
