import type { AgreementContent, AgreementTerms } from '@homebridge/shared';

export interface AgreementVersionView {
  id: string;
  number: number;
  contentHash: string;
  content: AgreementContent;
  createdAt: string;
  proposedByMe: boolean;
  acceptedByMe: string | null;
  acceptedByOther: string | null;
}

export interface AgreementView {
  id: string;
  status:
    'DRAFT' | 'PROPOSED' | 'ACCEPTED' | 'CHANGE_PROPOSED' | 'DECLINED' | 'WITHDRAWN' | 'ENDED';
  role: 'HOST' | 'STUDENT';
  applicationId: string;
  conversationId: string | null;
  listingTitle: string;
  otherName: string;
  hostName: string;
  studentName: string;
  limits: { maxHours: number };
  draftTerms: AgreementTerms | null;
  latest: AgreementVersionView | null;
  inForce: AgreementVersionView | null;
  changed: string[];
  actions: {
    editDraft: boolean;
    accept: boolean;
    requestChanges: boolean;
    decline: boolean;
    withdraw: boolean;
    proposeChange: boolean;
    withdrawChange: boolean;
    rejectChange: boolean;
  };
}
