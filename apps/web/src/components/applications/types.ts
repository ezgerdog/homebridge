import type { Explanation } from '@/components/listings/types';

export type ApplicationStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'UNDER_REVIEW'
  | 'INTERVIEW_REQUESTED'
  | 'CONDITIONALLY_ACCEPTED'
  | 'ACCEPTED'
  | 'REJECTED'
  | 'WITHDRAWN'
  | 'EXPIRED'
  | 'CANCELLED';

export interface ApplicationSummary {
  id: string;
  status: ApplicationStatus;
  submittedAt: string;
  listingId: string;
  listingTitle: string;
  listingDistrict: string | null;
  conversationId: string | null;
  conversationOpen: boolean;
  otherName: string;
  university?: string | null;
  unread: number;
}

export interface Meeting {
  id: string;
  status:
    'PROPOSED' | 'CONFIRMED' | 'DECLINED' | 'CANCELLED' | 'SUPERSEDED' | 'COMPLETED' | 'NOT_HELD';
  startsAt: string;
  format: 'IN_PERSON' | 'VIDEO' | 'PHONE';
  locationText: string | null;
  proposedByMe: boolean;
  myHeldAnswer: boolean | null;
  otherHeldAnswer: boolean | null;
}

export interface ApplicationDetail extends Omit<
  ApplicationSummary,
  'otherName' | 'unread' | 'university'
> {
  role: 'HOST' | 'STUDENT';
  moveIn: string;
  desiredMonths: number;
  offeredHours: number;
  introMessage: string;
  listing: {
    id: string;
    title: string;
    district: string | null;
    totalMonthlyCost: number | null;
    requestedHours: number;
  };
  student: {
    firstName: string;
    bio: string | null;
    fieldOfStudy: string | null;
    languages: string[];
    university: { nameTr: string; nameEn: string } | null;
    hasPhoto: boolean;
  } | null;
  host: { firstName: string; hasPhoto: boolean } | null;
  match: {
    eligible: boolean;
    band: 'STRONG' | 'GOOD' | 'MODERATE' | 'LIMITED' | 'INSUFFICIENT_INFORMATION' | null;
    reasons: Explanation[];
    differences: Explanation[];
    ineligibleReasons: { code: string }[];
  } | null;
  agreementId: string | null;
  meeting: Meeting | null;
  pastMeetings: Meeting[];
  actions: {
    withdraw: boolean;
    reject: boolean;
    inviteToMeet: boolean;
    proposeNewTime: boolean;
    offer: boolean;
  };
}

export interface Conversation {
  id: string;
  viewerRole?: 'HOST' | 'STUDENT' | 'CONTACT';
  hostName?: string;
  studentName?: string;
  applicationId: string;
  listingTitle: string;
  otherName: string;
  otherRole: 'HOST' | 'STUDENT';
  closed: boolean;
  lastMessage?: string | null;
  lastMessageAt?: string | null;
  unread?: number;
}

export interface Message {
  id: string;
  mine: boolean;
  senderRole: 'HOST' | 'STUDENT' | 'CONTACT';
  contactName: string | null;
  body: string;
  safetyFlags: string[];
  createdAt: string;
}

export const ACTIVE_STATUSES: ApplicationStatus[] = [
  'SUBMITTED',
  'UNDER_REVIEW',
  'INTERVIEW_REQUESTED',
  'CONDITIONALLY_ACCEPTED',
];
