import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  evaluate,
  rankByBestMatch,
  type IneligibleCode,
  type MatchResult,
} from '@homebridge/matching';
import {
  MIN_LIFESTYLE_ITEMS,
  type ListingCreate,
  type ListingPatch,
  type ListingSearch,
  type ListingStatus,
} from '@homebridge/shared';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth.decorators.js';
import { ProblemException } from '../common/problem.js';
import { APP_CONFIG, type AppConfig } from '../config/env.js';
import { withTransaction } from '../database/transaction.js';
import { ProfilesRepository, type StudentProfileView } from '../profiles/profiles.repository.js';
import { ListingsRepository, type ListingRecord } from './listings.repository.js';
import {
  distanceKm,
  housematePreferencesAllow,
  isMatchable,
  listingMatchInput,
  studentMatchInput,
} from './match-input.js';

const notFound = () =>
  new ProblemException(HttpStatus.NOT_FOUND, 'LISTING_NOT_FOUND', 'Listing not found');

const EDITABLE: ListingStatus[] = ['DRAFT', 'PENDING_REVIEW', 'PUBLISHED', 'PAUSED', 'REJECTED'];
const ARCHIVABLE: ListingStatus[] = ['DRAFT', 'PUBLISHED', 'PAUSED', 'REJECTED'];

export interface MatchView {
  eligible: boolean;
  band: MatchResult['band'];
  score: number | null;
  confidence: number | null;
  reasons: MatchResult['reasons'];
  differences: MatchResult['differences'];
  ineligibleReasons: MatchResult['ineligibleReasons'];
  missing: MatchResult['missing'];
}

type OwnerView = Omit<ListingRecord, 'host' | 'hostId' | 'publicLocation'> & { missing: string[] };

/** What students see: no host gender, no exact location (none is stored yet anyway). */
export interface PublicListingView {
  id: string;
  title: string;
  description: string | null;
  city: string;
  district: string | null;
  roomType: string;
  furnished: boolean;
  privateBathroom: boolean;
  kitchenAccess: boolean;
  amenities: string[];
  accessibilityFeatures: string[];
  rentMonthly: number | null;
  utilitiesIncluded: boolean;
  utilitiesEstimate: number;
  otherMonthlyCharges: number;
  totalMonthlyCost: number | null;
  depositAmount: number;
  availableFrom: string | null;
  availableTo: string | null;
  minMonths: number;
  maxMonths: number | null;
  smokingInHousehold: ListingRecord['smokingInHousehold'];
  petsInHousehold: boolean;
  householdLifestyle: ListingRecord['householdLifestyle'];
  householdSocial: ListingRecord['householdSocial'];
  assistance: ListingRecord['assistance'];
  rules: ListingRecord['rules'];
  publishedAt: string | null;
  isDemo: boolean;
  host: {
    firstName: string;
    languages: string[];
    bio: string | null;
    householdDescription: string | null;
  };
  distanceKm: number | null;
  match: MatchView | null;
}

export type ListingCard = Pick<
  PublicListingView,
  | 'id'
  | 'title'
  | 'district'
  | 'roomType'
  | 'furnished'
  | 'privateBathroom'
  | 'totalMonthlyCost'
  | 'utilitiesIncluded'
  | 'assistance'
  | 'availableFrom'
  | 'minMonths'
  | 'maxMonths'
  | 'isDemo'
  | 'distanceKm'
  | 'match'
> & { hostFirstName: string };

export interface SearchResponse {
  results: ListingCard[];
  /** Listings that matched the filters but conflict with a must-have; counted, never listed. */
  hidden: {
    total: number;
    reasons: Partial<Record<IneligibleCode | 'HOUSEMATE_PREFERENCE', number>>;
  };
  profileComplete: boolean;
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

function matchView(r: MatchResult): MatchView {
  return {
    eligible: r.eligible,
    band: r.band,
    score: r.score,
    confidence: r.confidence,
    reasons: r.reasons,
    differences: r.differences,
    ineligibleReasons: r.ineligibleReasons,
    missing: r.missing,
  };
}

/** Fields a host must fill before submitting a listing (STATE_MACHINES §1 guards). */
export function missingForListing(
  l: ListingRecord,
  today = new Date().toISOString().slice(0, 10),
): string[] {
  const missing: string[] = [];
  if (l.rentMonthly === null) missing.push('rentMonthly');
  if (l.availableFrom === null) missing.push('availableFrom');
  if (!l.description || l.description.trim().length < 20) missing.push('description');
  if (Object.keys(l.householdLifestyle).length < MIN_LIFESTYLE_ITEMS)
    missing.push('householdLifestyle');
  if (l.availableTo !== null && l.availableTo < today) missing.push('availableTo');
  return missing;
}

function ownerView(l: ListingRecord): OwnerView {
  const view: Partial<ListingRecord> = { ...l };
  delete view.host;
  delete view.hostId;
  delete view.publicLocation;
  return { ...(view as OwnerView), missing: missingForListing(l) };
}

@Injectable()
export class ListingsService {
  constructor(
    private readonly repo: ListingsRepository,
    private readonly profiles: ProfilesRepository,
    private readonly audit: AuditService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async mine(hostId: string): Promise<OwnerView[]> {
    return (await this.repo.listForHost(hostId)).map(ownerView);
  }

  async create(hostId: string, input: ListingCreate, requestId?: string): Promise<OwnerView> {
    const id = await withTransaction(this.repo.pool, async (db) => {
      const created = await this.repo.create(db, hostId, input);
      await this.audit.record(
        {
          action: 'LISTING_CREATED',
          actorId: hostId,
          targetType: 'LISTING',
          targetId: created,
          ...(requestId ? { requestId } : {}),
        },
        db,
      );
      return created;
    });
    return ownerView((await this.repo.get(id)) as ListingRecord);
  }

  async update(
    hostId: string,
    id: string,
    patch: ListingPatch,
    requestId?: string,
  ): Promise<OwnerView> {
    await withTransaction(this.repo.pool, async (db) => {
      const l = await this.ownedForUpdate(db, hostId, id);
      if (!EDITABLE.includes(l.status)) {
        throw new ProblemException(
          HttpStatus.CONFLICT,
          'LISTING_LOCKED',
          'This listing can no longer be edited',
        );
      }
      this.checkMerged(l, patch);
      const material = Object.keys(patch).some((k) => k !== 'formStep');
      await this.repo.update(db, id, patch, material);
      if (material && l.status === 'REJECTED') {
        await this.repo.setStatus(db, id, 'REJECTED', 'DRAFT', hostId, 'HOST_EDITED');
      }
      if (material && l.status === 'PUBLISHED') {
        // A changed listing goes back to review before students see it again.
        await this.repo.setStatus(db, id, 'PUBLISHED', 'PENDING_REVIEW', hostId, 'MATERIAL_CHANGE');
        await this.autoApprove(db, id);
      }
      if (material) {
        await this.audit.record(
          {
            action: 'LISTING_UPDATED',
            actorId: hostId,
            targetType: 'LISTING',
            targetId: id,
            metadata: { fields: Object.keys(patch) },
            ...(requestId ? { requestId } : {}),
          },
          db,
        );
      }
    });
    return ownerView((await this.repo.get(id)) as ListingRecord);
  }

  async submit(hostId: string, id: string): Promise<OwnerView> {
    if (!(await this.repo.hostOnboarded(hostId))) {
      throw new ProblemException(
        HttpStatus.UNPROCESSABLE_ENTITY,
        'PROFILE_INCOMPLETE',
        'Complete your host profile first',
      );
    }
    await withTransaction(this.repo.pool, async (db) => {
      const l = await this.ownedForUpdate(db, hostId, id);
      if (l.status !== 'DRAFT' && l.status !== 'REJECTED') {
        throw new ProblemException(
          HttpStatus.CONFLICT,
          'INVALID_TRANSITION',
          `A ${l.status} listing cannot be submitted`,
        );
      }
      const missing = missingForListing(l);
      if (missing.length > 0) {
        throw new ProblemException(
          HttpStatus.UNPROCESSABLE_ENTITY,
          'LISTING_INCOMPLETE',
          'Complete the required listing fields first',
          undefined,
          missing.map((path) => ({
            path,
            code: path === 'availableTo' ? 'DATE_IN_PAST' : 'required',
            message: 'Required',
          })),
        );
      }
      await this.repo.setStatus(db, id, l.status, 'PENDING_REVIEW', hostId);
      await this.autoApprove(db, id);
    });
    return ownerView((await this.repo.get(id)) as ListingRecord);
  }

  async transition(
    hostId: string,
    id: string,
    action: 'pause' | 'resume' | 'archive',
  ): Promise<OwnerView> {
    await withTransaction(this.repo.pool, async (db) => {
      const l = await this.ownedForUpdate(db, hostId, id);
      const to: ListingStatus =
        action === 'pause' ? 'PAUSED' : action === 'resume' ? 'PUBLISHED' : 'ARCHIVED';
      const allowed =
        (action === 'pause' && l.status === 'PUBLISHED') ||
        (action === 'resume' && l.status === 'PAUSED' && !l.suspended) ||
        (action === 'archive' && ARCHIVABLE.includes(l.status));
      if (!allowed) {
        throw new ProblemException(
          HttpStatus.CONFLICT,
          'INVALID_TRANSITION',
          `Cannot ${action} a ${l.status} listing`,
        );
      }
      await this.repo.setStatus(db, id, l.status, to, hostId);
      if (to === 'ARCHIVED') await this.cancelOpenApplications(db, id, hostId);
    });
    return ownerView((await this.repo.get(id)) as ListingRecord);
  }

  /**
   * STATE_MACHINES §2: removing a listing cancels its open applications, their active
   * meetings and makes their conversations read-only. Students are notified.
   */
  private async cancelOpenApplications(
    db: Parameters<ListingsRepository['setStatus']>[0],
    id: string,
    actor: string,
  ) {
    const { rows } = await db.query<{ id: string; student_id: string; status: string }>(
      `WITH open AS (
         SELECT id, student_id, status FROM application
         WHERE listing_id = $1 AND status IN ('SUBMITTED', 'UNDER_REVIEW', 'INTERVIEW_REQUESTED', 'CONDITIONALLY_ACCEPTED')
         FOR UPDATE
       )
       UPDATE application a SET status = 'CANCELLED', decided_at = now(), updated_at = now() FROM open
       WHERE a.id = open.id RETURNING a.id, open.student_id, open.status::text AS status`,
      [id],
    );
    for (const app of rows) {
      await db.query(
        `INSERT INTO status_transition (entity_type, entity_id, from_status, to_status, actor_id, reason)
         VALUES ('APPLICATION', $1, $2, 'CANCELLED', $3, 'LISTING_ARCHIVED')`,
        [app.id, app.status, actor],
      );
      await db.query(
        `UPDATE meeting SET status = 'CANCELLED', updated_at = now()
         WHERE application_id = $1 AND status IN ('PROPOSED', 'CONFIRMED')`,
        [app.id],
      );
      await db.query(
        `UPDATE conversation SET closed_at = now() WHERE application_id = $1 AND closed_at IS NULL`,
        [app.id],
      );
      await db.query(
        `INSERT INTO notification (user_id, type, params, link) VALUES ($1, 'APPLICATION_CANCELLED', '{}', $2)`,
        [app.student_id, `/applications/${app.id}`],
      );
    }
  }

  /** Owners see everything about their listing; students only see visible, allowed listings. */
  async getForViewer(auth: AuthContext, id: string): Promise<OwnerView | PublicListingView> {
    const l = await this.repo.get(id);
    if (!l) throw notFound();
    if (auth.role === 'HOST' && l.hostId === auth.userId) return ownerView(l);
    if (auth.role !== 'STUDENT' || l.status !== 'PUBLISHED' || l.suspended) throw notFound();
    const student = await this.profiles.getStudent(auth.userId);
    if (!student || !housematePreferencesAllow(this.studentGender(student), l.host))
      throw notFound();
    const ctx = await this.studentContext(student);
    return this.publicView(l, ctx);
  }

  async search(studentId: string, filters: ListingSearch): Promise<SearchResponse> {
    const student = await this.profiles.getStudent(studentId);
    if (!student)
      throw new ProblemException(
        HttpStatus.NOT_FOUND,
        'PROFILE_NOT_FOUND',
        'This account has no profile',
      );
    const ctx = await this.studentContext(student);
    const hidden: SearchResponse['hidden'] = { total: 0, reasons: {} };
    const count = (code: IneligibleCode | 'HOUSEMATE_PREFERENCE') => {
      hidden.reasons[code] = (hidden.reasons[code] ?? 0) + 1;
    };

    const visible: { l: ListingRecord; result: MatchResult | null; km: number | null }[] = [];
    for (const l of await this.repo.searchPublished(filters)) {
      if (!isMatchable(l)) continue;
      if (!housematePreferencesAllow(this.studentGender(student), l.host)) {
        hidden.total += 1;
        count('HOUSEMATE_PREFERENCE');
        continue;
      }
      const km = this.km(ctx, l);
      const result = ctx.complete
        ? evaluate(studentMatchInput(student, km), listingMatchInput(l))
        : null;
      if (result && !result.eligible) {
        hidden.total += 1;
        for (const r of result.ineligibleReasons) count(r.code);
        continue;
      }
      visible.push({ l, result, km });
    }

    let ordered = visible;
    if (filters.sort === 'price') {
      ordered = [...visible].sort(
        (a, b) =>
          (a.l.totalMonthlyCost ?? 0) - (b.l.totalMonthlyCost ?? 0) || a.l.id.localeCompare(b.l.id),
      );
    } else if (filters.sort === 'best' && ctx.complete) {
      const byId = new Map(visible.map((v) => [v.l.id, v]));
      ordered = rankByBestMatch(
        visible.map((v) => ({
          listingId: v.l.id,
          publishedAt: v.l.publishedAt ?? '',
          result: v.result as MatchResult,
        })),
      ).map((r) => byId.get(r.listingId) as (typeof visible)[number]);
    } // 'newest' (and 'best' without a complete profile) keep the repository's order.

    return {
      results: ordered.map(({ l, result, km }) => this.card(l, result, km)),
      hidden,
      profileComplete: ctx.complete,
    };
  }

  // ---------------------------------------------------------------------------

  private studentGender(s: StudentProfileView) {
    return { gender: s.gender, housematePreference: s.housemateGenderPreference };
  }

  private async studentContext(student: StudentProfileView) {
    return {
      student,
      complete: student.onboardingCompletedAt !== null,
      university: await this.repo.universityLocation(student.universityId),
    };
  }

  private km(
    ctx: { university: { lat: number; lng: number } | null },
    l: ListingRecord,
  ): number | null {
    return ctx.university && l.publicLocation ? distanceKm(ctx.university, l.publicLocation) : null;
  }

  private publicView(
    l: ListingRecord,
    ctx: Awaited<ReturnType<ListingsService['studentContext']>>,
  ): PublicListingView {
    const km = this.km(ctx, l);
    const result =
      ctx.complete && isMatchable(l)
        ? evaluate(studentMatchInput(ctx.student, km), listingMatchInput(l))
        : null;
    return {
      id: l.id,
      title: l.title,
      description: l.description,
      city: l.city,
      district: l.district,
      roomType: l.roomType,
      furnished: l.furnished,
      privateBathroom: l.privateBathroom,
      kitchenAccess: l.kitchenAccess,
      amenities: l.amenities,
      accessibilityFeatures: l.accessibilityFeatures,
      rentMonthly: l.rentMonthly,
      utilitiesIncluded: l.utilitiesIncluded,
      utilitiesEstimate: l.utilitiesEstimate,
      otherMonthlyCharges: l.otherMonthlyCharges,
      totalMonthlyCost: l.totalMonthlyCost,
      depositAmount: l.depositAmount,
      availableFrom: l.availableFrom,
      availableTo: l.availableTo,
      minMonths: l.minMonths,
      maxMonths: l.maxMonths,
      smokingInHousehold: l.smokingInHousehold,
      petsInHousehold: l.petsInHousehold,
      householdLifestyle: l.householdLifestyle,
      householdSocial: l.householdSocial,
      assistance: l.assistance,
      rules: l.rules,
      publishedAt: l.publishedAt,
      isDemo: l.isDemo,
      host: {
        firstName: firstName(l.host.displayName),
        languages: l.host.languages,
        bio: l.host.bio,
        householdDescription: l.host.householdDescription,
      },
      distanceKm: km,
      match: result ? matchView(result) : null,
    };
  }

  private card(l: ListingRecord, result: MatchResult | null, km: number | null): ListingCard {
    return {
      id: l.id,
      title: l.title,
      district: l.district,
      roomType: l.roomType,
      furnished: l.furnished,
      privateBathroom: l.privateBathroom,
      totalMonthlyCost: l.totalMonthlyCost,
      utilitiesIncluded: l.utilitiesIncluded,
      assistance: l.assistance,
      availableFrom: l.availableFrom,
      minMonths: l.minMonths,
      maxMonths: l.maxMonths,
      isDemo: l.isDemo,
      distanceKm: km,
      hostFirstName: firstName(l.host.displayName),
      match: result
        ? {
            ...matchView(result),
            reasons: result.reasons.slice(0, 3),
            differences: result.differences.slice(0, 2),
          }
        : null,
    };
  }

  private async ownedForUpdate(
    db: Parameters<ListingsRepository['get']>[1],
    hostId: string,
    id: string,
  ) {
    const l = await this.repo.get(id, db, true);
    if (!l || l.hostId !== hostId || l.status === 'ARCHIVED') throw notFound();
    return l;
  }

  /** Cross-field rules that depend on values already stored (the schema checks the patch alone). */
  private checkMerged(l: ListingRecord, patch: ListingPatch): void {
    const rent = patch.rentMonthly ?? l.rentMonthly;
    const deposit = patch.depositAmount ?? l.depositAmount;
    if (rent !== null && deposit > rent * 3) {
      throw new ProblemException(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_FAILED',
        'Invalid listing',
        undefined,
        [
          {
            path: 'depositAmount',
            code: 'DEPOSIT_TOO_HIGH',
            message: 'Deposit is above three months of rent',
          },
        ],
      );
    }
    const from = patch.availableFrom ?? l.availableFrom;
    const to = patch.availableTo === undefined ? l.availableTo : patch.availableTo;
    if (from && to && to < from) {
      throw new ProblemException(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_FAILED',
        'Invalid listing',
        undefined,
        [
          {
            path: 'availableTo',
            code: 'END_BEFORE_START',
            message: 'End date is before the start date',
          },
        ],
      );
    }
    const min = patch.minMonths ?? l.minMonths;
    const max = patch.maxMonths === undefined ? l.maxMonths : patch.maxMonths;
    if (max !== null && max < min) {
      throw new ProblemException(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_FAILED',
        'Invalid listing',
        undefined,
        [
          {
            path: 'maxMonths',
            code: 'MAX_BELOW_MIN',
            message: 'Maximum stay is below the minimum',
          },
        ],
      );
    }
  }

  /** Demo deployments approve right away; otherwise the listing waits for a moderator (R11). */
  private async autoApprove(
    db: Parameters<ListingsRepository['setStatus']>[0],
    id: string,
  ): Promise<void> {
    if (!this.config.demoAutoApproveListings) return;
    await this.repo.setStatus(db, id, 'PENDING_REVIEW', 'PUBLISHED', null, 'DEMO_AUTO_APPROVED');
  }
}
