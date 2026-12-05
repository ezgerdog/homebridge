import { z } from 'zod';

export const APPLICATION_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'UNDER_REVIEW',
  'INTERVIEW_REQUESTED',
  'CONDITIONALLY_ACCEPTED',
  'ACCEPTED',
  'REJECTED',
  'WITHDRAWN',
  'EXPIRED',
  'CANCELLED',
] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

/** STATE_MACHINES §2: the statuses that count as "active". */
export const ACTIVE_APPLICATION_STATUSES = [
  'SUBMITTED',
  'UNDER_REVIEW',
  'INTERVIEW_REQUESTED',
  'CONDITIONALLY_ACCEPTED',
] as const satisfies readonly ApplicationStatus[];
export const MAX_ACTIVE_APPLICATIONS = 5;

export const MEETING_FORMATS = ['IN_PERSON', 'VIDEO', 'PHONE'] as const;
export const MEETING_STATUSES = [
  'PROPOSED',
  'CONFIRMED',
  'DECLINED',
  'CANCELLED',
  'SUPERSEDED',
  'COMPLETED',
  'NOT_HELD',
] as const;
export type MeetingStatus = (typeof MEETING_STATUSES)[number];

export const INTRO_MIN = 50;
export const INTRO_MAX = 1000;

export const ApplicationCreateSchema = z
  .object({
    moveIn: z.iso.date(),
    desiredMonths: z.number().int().min(1).max(36),
    offeredHours: z.number().int().min(0).max(6),
    introMessage: z.string().trim().min(INTRO_MIN).max(INTRO_MAX),
  })
  .strict();
export type ApplicationCreate = z.infer<typeof ApplicationCreateSchema>;

export const ApplicationRejectSchema = z
  .object({ note: z.string().trim().max(500).optional() })
  .strict();
export type ApplicationReject = z.infer<typeof ApplicationRejectSchema>;

/** A meeting time must be in the future and within the next 60 days. */
export const MEETING_MAX_DAYS_AHEAD = 60;

export const MeetingProposalSchema = z
  .object({
    startsAt: z.iso.datetime({ offset: true }),
    format: z.enum(MEETING_FORMATS),
    locationText: z.string().trim().max(300).optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.format === 'IN_PERSON' && !v.locationText) {
      ctx.addIssue({ code: 'custom', path: ['locationText'], message: 'LOCATION_REQUIRED' });
    }
  });
export type MeetingProposal = z.infer<typeof MeetingProposalSchema>;

export const MeetingHeldSchema = z.object({ held: z.boolean() }).strict();

export const MessageCreateSchema = z.object({ body: z.string().trim().min(1).max(2000) }).strict();

export const REPORT_CATEGORIES = [
  'HARASSMENT',
  'INAPPROPRIATE_ASSISTANCE_REQUEST',
  'PAYMENT_ISSUE',
  'PRIVACY_VIOLATION',
  'SUSPICIOUS_BEHAVIOR',
  'OTHER',
] as const;

export const ReportCreateSchema = z
  .object({
    category: z.enum(REPORT_CATEGORIES),
    description: z.string().trim().min(10).max(2000),
    messageId: z.uuid().optional(),
  })
  .strict();
export type ReportCreate = z.infer<typeof ReportCreateSchema>;

export const SAFETY_FLAGS = [
  'PAYMENT_REQUEST',
  'PHONE_NUMBER',
  'EXTERNAL_LINK',
  'OFF_PLATFORM',
] as const;
export type SafetyFlag = (typeof SAFETY_FLAGS)[number];

const PATTERNS: Record<SafetyFlag, RegExp> = {
  // Money before meeting is the most common homeshare scam (deposit, "kapora", gift cards).
  PAYMENT_REQUEST:
    /\b(iban|tr\s?\d{2}(\s?\d{4}){2,}|kapora|havale|eft|para\s+(gönder|yatır|at)|ödeme\s+yap|western\s*union|moneygram|send\s+(me\s+)?money|wire\s+transfer|bank\s+transfer|gift\s*card|hediye\s*kart|kripto|crypto|bitcoin|usdt|papara)/iu,
  // 10+ digits, allowing spaces, dots, dashes and a leading +.
  PHONE_NUMBER: /(\+?\d[\s.-]?){10,}/u,
  EXTERNAL_LINK: /(https?:\/\/|www\.)\S+/iu,
  OFF_PLATFORM: /\b(whatsapp|telegram|signal|instagram|facebook|wp'?den)\b/iu,
};

/**
 * Flags that show a safety notice next to a message. They never block sending: people may
 * legitimately share a phone number once they have met. The notice reminds both sides.
 */
export function detectSafetyFlags(body: string): SafetyFlag[] {
  return SAFETY_FLAGS.filter((flag) => PATTERNS[flag].test(body));
}
