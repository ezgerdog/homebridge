import { HttpStatus, Injectable } from '@nestjs/common';
import {
  MIN_LIFESTYLE_ITEMS,
  type HostProfilePatch,
  type StudentProfilePatch,
} from '@homebridge/shared';
import { AuditService } from '../audit/audit.service.js';
import { type FieldError, ProblemException } from '../common/problem.js';
import { pgErrorCode, PG_FOREIGN_KEY_VIOLATION, withTransaction } from '../database/transaction.js';
import {
  type HostProfileView,
  ProfilesRepository,
  type StudentProfileView,
} from './profiles.repository.js';

export type ProfileView = (StudentProfileView | HostProfileView) & {
  missingForOnboarding: string[];
};

const noProfile = () =>
  new ProblemException(HttpStatus.NOT_FOUND, 'PROFILE_NOT_FOUND', 'This account has no profile');

/** Required before onboarding can be completed (MVP_SPEC US-2.1 / US-2.2). */
export function missingForStudent(p: StudentProfileView): string[] {
  const missing: string[] = [];
  if (!p.gender) missing.push('gender');
  if (!p.universityId) missing.push('universityId');
  if (!p.budget) missing.push('budget');
  if (!p.dates) missing.push('dates');
  if (Object.keys(p.lifestyle).length < MIN_LIFESTYLE_ITEMS) missing.push('lifestyle');
  if (!p.assistance) missing.push('assistance');
  return missing;
}

export function missingForHost(p: HostProfileView): string[] {
  const missing: string[] = [];
  if (!p.gender) missing.push('gender');
  if (!p.generalArea) missing.push('generalArea');
  if (!p.householdDescription) missing.push('householdDescription');
  return missing;
}

@Injectable()
export class ProfilesService {
  constructor(
    private readonly repo: ProfilesRepository,
    private readonly audit: AuditService,
  ) {}

  async get(userId: string, role: string): Promise<ProfileView> {
    if (role === 'STUDENT') {
      const p = await this.repo.getStudent(userId);
      if (!p) throw noProfile();
      return { ...p, missingForOnboarding: missingForStudent(p) };
    }
    if (role === 'HOST') {
      const p = await this.repo.getHost(userId);
      if (!p) throw noProfile();
      return { ...p, missingForOnboarding: missingForHost(p) };
    }
    throw noProfile();
  }

  async updateStudent(
    userId: string,
    patch: StudentProfilePatch,
    requestId?: string,
  ): Promise<ProfileView> {
    try {
      await withTransaction(this.repo.pool, async (db) => {
        await this.repo.updateStudent(db, userId, patch);
        if (patch.locale) await this.repo.setLocale(db, userId, patch.locale);
        await this.audit.record(
          {
            action: 'PROFILE_UPDATED',
            actorId: userId,
            targetType: 'USER',
            targetId: userId,
            metadata: { fields: Object.keys(patch) },
            ...(requestId ? { requestId } : {}),
          },
          db,
        );
      });
    } catch (error) {
      if (pgErrorCode(error) === PG_FOREIGN_KEY_VIOLATION) {
        throw new ProblemException(
          HttpStatus.BAD_REQUEST,
          'VALIDATION_FAILED',
          'The request contains invalid fields',
          undefined,
          [
            {
              path: 'universityId',
              code: 'UNKNOWN_UNIVERSITY',
              message: 'No university with this id',
            },
          ],
        );
      }
      throw error;
    }
    return this.get(userId, 'STUDENT');
  }

  async updateHost(
    userId: string,
    patch: HostProfilePatch,
    requestId?: string,
  ): Promise<ProfileView> {
    await withTransaction(this.repo.pool, async (db) => {
      await this.repo.updateHost(db, userId, patch);
      if (patch.locale) await this.repo.setLocale(db, userId, patch.locale);
      await this.audit.record(
        {
          action: 'PROFILE_UPDATED',
          actorId: userId,
          targetType: 'USER',
          targetId: userId,
          metadata: { fields: Object.keys(patch) },
          ...(requestId ? { requestId } : {}),
        },
        db,
      );
    });
    return this.get(userId, 'HOST');
  }

  async completeOnboarding(userId: string, role: 'STUDENT' | 'HOST'): Promise<ProfileView> {
    const profile = await this.get(userId, role);
    if (profile.missingForOnboarding.length > 0) {
      const errors: FieldError[] = profile.missingForOnboarding.map((path) => ({
        path,
        code: 'REQUIRED',
        message: 'Required to complete onboarding',
      }));
      throw new ProblemException(
        HttpStatus.UNPROCESSABLE_ENTITY,
        'PROFILE_INCOMPLETE',
        'Complete the required profile fields first',
        undefined,
        errors,
      );
    }
    await this.repo.markOnboardingComplete(userId, role);
    return this.get(userId, role);
  }
}
