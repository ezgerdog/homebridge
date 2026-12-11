import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { LoginInput, PublicUser, RegisterInput } from '@homebridge/shared';
import { randomBytes } from 'node:crypto';
import { AuditService } from '../audit/audit.service.js';
import { ProblemException } from '../common/problem.js';
import { APP_CONFIG, type AppConfig } from '../config/env.js';
import { pgErrorCode, PG_UNIQUE_VIOLATION, withTransaction } from '../database/transaction.js';
import { MAILER, type Mailer } from '../mail/mailer.js';
import { AuthRepository, toPublicUser, type UserRow } from './auth.repository.js';
import {
  generateToken,
  hashPassword,
  sha256,
  verifyAgainstDummy,
  verifyPassword,
} from './crypto.js';

export const VERIFY_TOKEN_TTL_MINUTES = 24 * 60;
export const RESET_TOKEN_TTL_MINUTES = 30;
export const MAX_VERIFY_EMAILS_PER_HOUR = 3;
export const MAX_RESET_EMAILS_PER_HOUR = 3;
export const MAX_FAILED_LOGINS = 5;
export const FAILED_LOGIN_WINDOW_MINUTES = 15;

export interface RequestMeta {
  requestId?: string;
  userAgent?: string;
}

const invalidCredentials = () =>
  new ProblemException(
    HttpStatus.UNAUTHORIZED,
    'INVALID_CREDENTIALS',
    'Email or password is incorrect',
  );

const invalidToken = () =>
  new ProblemException(
    HttpStatus.BAD_REQUEST,
    'TOKEN_INVALID',
    'This link is invalid or has expired',
  );

/**
 * Registration, email verification, login and password reset (MVP_SPEC E1).
 *
 * Account enumeration is avoided: registration, resend and reset requests answer the
 * same way whether or not the email exists, and login spends the same password-hashing
 * time for unknown emails.
 */
@Injectable()
export class AuthService {
  constructor(
    private readonly repo: AuthRepository,
    private readonly audit: AuditService,
    @Inject(MAILER) private readonly mailer: Mailer,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async register(input: RegisterInput, meta: RequestMeta): Promise<void> {
    const passwordHash = await hashPassword(input.password);
    const { token, hash } = generateToken();
    try {
      const user = await withTransaction(this.repo.pool, async (db) => {
        const created = await this.repo.insertUser(db, {
          email: input.email,
          passwordHash,
          role: input.role,
          locale: input.locale,
        });
        await this.repo.insertProfile(db, created.id, input.role, input.displayName);
        if (this.config.demoAutoVerifyEmail) {
          // Demo deployment: no email is sent, so the address is treated as verified.
          // The verification record is flagged is_demo so it is never mistaken for a real check.
          await this.repo.markEmailVerified(
            db,
            created.id,
            `DEMO-${randomBytes(9).toString('base64url')}`,
            true,
          );
        } else {
          await this.repo.insertEmailToken(
            db,
            created.id,
            'VERIFY_EMAIL',
            hash,
            VERIFY_TOKEN_TTL_MINUTES,
          );
        }
        await this.audit.record(
          {
            action: 'USER_REGISTERED',
            actorId: created.id,
            targetType: 'USER',
            targetId: created.id,
            ...rid(meta),
          },
          db,
        );
        return created;
      });
      if (this.config.demoAutoVerifyEmail) return;
      await this.mailer.send({
        to: user.email,
        template: 'VERIFY_EMAIL',
        locale: user.locale,
        params: { link: `${this.config.webBaseUrl}/verify-email?token=${token}` },
      });
    } catch (error) {
      if (pgErrorCode(error) !== PG_UNIQUE_VIOLATION) throw error;
      // The email is taken. Tell the owner instead of the requester (US-1.1).
      const existing = await this.repo.findUserByEmail(input.email);
      if (existing && existing.status !== 'DELETED') {
        await this.mailer.send({
          to: existing.email,
          template: 'ACCOUNT_ALREADY_EXISTS',
          locale: existing.locale,
          params: { link: `${this.config.webBaseUrl}/login` },
        });
      }
    }
  }

  async verifyEmail(token: string, meta: RequestMeta): Promise<void> {
    await withTransaction(this.repo.pool, async (db) => {
      const userId = await this.repo.consumeEmailToken(db, sha256(token), 'VERIFY_EMAIL');
      if (!userId) throw invalidToken();
      await this.repo.markEmailVerified(
        db,
        userId,
        `EMAIL-${randomBytes(9).toString('base64url')}`,
      );
      await this.audit.record(
        {
          action: 'EMAIL_VERIFIED',
          actorId: userId,
          targetType: 'USER',
          targetId: userId,
          ...rid(meta),
        },
        db,
      );
    });
  }

  async resendVerification(email: string): Promise<void> {
    const user = await this.repo.findUserByEmail(email);
    if (!user || user.status !== 'PENDING_EMAIL') return;
    if (
      (await this.repo.countRecentTokens(user.id, 'VERIFY_EMAIL', 60)) >= MAX_VERIFY_EMAILS_PER_HOUR
    )
      return;
    const { token, hash } = generateToken();
    await this.repo.insertEmailToken(
      this.repo.pool,
      user.id,
      'VERIFY_EMAIL',
      hash,
      VERIFY_TOKEN_TTL_MINUTES,
    );
    await this.mailer.send({
      to: user.email,
      template: 'VERIFY_EMAIL',
      locale: user.locale,
      params: { link: `${this.config.webBaseUrl}/verify-email?token=${token}` },
    });
  }

  /** Returns the new session token (to be set as a cookie) and the user. */
  async login(input: LoginInput, meta: RequestMeta): Promise<{ token: string; user: PublicUser }> {
    const user = await this.repo.findUserByEmail(input.email);
    if (!user || user.status === 'DELETED' || !user.password_hash) {
      await verifyAgainstDummy(input.password);
      await this.audit.record({ action: 'LOGIN_FAILED', reason: 'UNKNOWN_EMAIL', ...rid(meta) });
      throw invalidCredentials();
    }

    if (
      (await this.repo.countRecentFailedLogins(user.id, FAILED_LOGIN_WINDOW_MINUTES)) >=
      MAX_FAILED_LOGINS
    ) {
      await this.audit.record({
        action: 'LOGIN_THROTTLED',
        targetType: 'USER',
        targetId: user.id,
        ...rid(meta),
      });
      throw new ProblemException(
        HttpStatus.TOO_MANY_REQUESTS,
        'LOGIN_THROTTLED',
        'Too many failed attempts. Try again in 15 minutes or reset your password.',
      );
    }

    if (!(await verifyPassword(user.password_hash, input.password))) {
      await this.audit.record({
        action: 'LOGIN_FAILED',
        targetType: 'USER',
        targetId: user.id,
        reason: 'WRONG_PASSWORD',
        ...rid(meta),
      });
      throw invalidCredentials();
    }

    this.assertCanSignIn(user);
    const { token, hash } = generateToken();
    await this.repo.insertSession(user.id, hash, this.config.sessionTtlDays, meta.userAgent);
    await this.audit.record({
      action: 'LOGIN_SUCCEEDED',
      actorId: user.id,
      targetType: 'USER',
      targetId: user.id,
      ...rid(meta),
    });
    return { token, user: toPublicUser(user) };
  }

  async logout(sessionId: string, userId: string, meta: RequestMeta): Promise<void> {
    await this.repo.deleteSession(sessionId);
    await this.audit.record({
      action: 'LOGOUT',
      actorId: userId,
      targetType: 'USER',
      targetId: userId,
      ...rid(meta),
    });
  }

  async requestPasswordReset(email: string): Promise<void> {
    const user = await this.repo.findUserByEmail(email);
    if (!user || user.status === 'DELETED' || user.status === 'SUSPENDED') return;
    if (
      (await this.repo.countRecentTokens(user.id, 'RESET_PASSWORD', 60)) >=
      MAX_RESET_EMAILS_PER_HOUR
    )
      return;
    const { token, hash } = generateToken();
    await this.repo.insertEmailToken(
      this.repo.pool,
      user.id,
      'RESET_PASSWORD',
      hash,
      RESET_TOKEN_TTL_MINUTES,
    );
    await this.mailer.send({
      to: user.email,
      template: 'PASSWORD_RESET',
      locale: user.locale,
      params: { link: `${this.config.webBaseUrl}/reset-password?token=${token}` },
    });
  }

  /** Sets a new password and signs the user out everywhere. */
  async confirmPasswordReset(token: string, newPassword: string, meta: RequestMeta): Promise<void> {
    const passwordHash = await hashPassword(newPassword);
    await withTransaction(this.repo.pool, async (db) => {
      const hash = sha256(token);
      let userId = await this.repo.consumeEmailToken(db, hash, 'RESET_PASSWORD');
      let firstPassword = false;
      if (!userId) {
        // A first-password link (assisted host or coordinator account, ADR-0014). It went to
        // the person's inbox, so using it also confirms the email address.
        userId = await this.repo.consumeEmailToken(db, hash, 'SET_PASSWORD');
        firstPassword = userId !== undefined;
      }
      if (!userId) throw invalidToken();
      await this.repo.updatePassword(db, userId, passwordHash);
      if (firstPassword) {
        await this.repo.markEmailVerified(
          db,
          userId,
          `EMAIL-${randomBytes(9).toString('base64url')}`,
        );
      }
      await this.repo.deleteAllSessions(db, userId);
      await this.audit.record(
        {
          action: firstPassword ? 'FIRST_PASSWORD_SET' : 'PASSWORD_RESET_COMPLETED',
          actorId: userId,
          targetType: 'USER',
          targetId: userId,
          ...rid(meta),
        },
        db,
      );
    });
  }

  async me(userId: string): Promise<PublicUser> {
    const user = await this.repo.findUserById(userId);
    if (!user)
      throw new ProblemException(
        HttpStatus.UNAUTHORIZED,
        'UNAUTHENTICATED',
        'Authentication required',
      );
    return toPublicUser(user);
  }

  private assertCanSignIn(user: UserRow): void {
    if (user.status === 'PENDING_EMAIL') {
      throw new ProblemException(
        HttpStatus.FORBIDDEN,
        'EMAIL_NOT_VERIFIED',
        'Confirm your email address before signing in',
      );
    }
    if (user.status === 'SUSPENDED') {
      throw new ProblemException(
        HttpStatus.FORBIDDEN,
        'ACCOUNT_SUSPENDED',
        'This account is suspended',
      );
    }
  }
}

function rid(meta: RequestMeta): { requestId?: string } {
  return meta.requestId ? { requestId: meta.requestId } : {};
}
