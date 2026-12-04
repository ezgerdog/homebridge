import {
  type CanActivate,
  type ExecutionContext,
  HttpStatus,
  Inject,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ProblemException } from '../common/problem.js';
import { APP_CONFIG, type AppConfig } from '../config/env.js';
import { type AuthContext, type AuthedRequest, IS_PUBLIC, ROLES } from './auth.decorators.js';
import { AuthRepository } from './auth.repository.js';
import { readCookie, sessionCookieName } from './cookies.js';
import { sha256 } from './crypto.js';

const TOUCH_INTERVAL_MS = 5 * 60_000;

/**
 * Global guard: every route requires a valid session unless marked @Public().
 * Secure by default, so a new endpoint cannot be exposed by forgetting a decorator.
 */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly repo: AuthRepository,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const req = context.switchToHttp().getRequest<AuthedRequest>();
    const token = readCookie(req.headers.cookie, sessionCookieName(this.config));
    const session = token ? await this.repo.findActiveSession(sha256(token)) : undefined;
    if (!session) {
      throw new ProblemException(
        HttpStatus.UNAUTHORIZED,
        'UNAUTHENTICATED',
        'Authentication required',
      );
    }

    if (Date.now() - session.last_seen_at.getTime() > TOUCH_INTERVAL_MS) {
      await this.repo.touchSession(session.session_id);
    }
    req.auth = { userId: session.user_id, role: session.role, sessionId: session.session_id };

    const roles = this.reflector.getAllAndOverride<AuthContext['role'][] | undefined>(
      ROLES,
      targets,
    );
    if (roles && !roles.includes(session.role)) {
      throw new ProblemException(
        HttpStatus.FORBIDDEN,
        'FORBIDDEN_ROLE',
        'This action is not available for your account type',
      );
    }
    return true;
  }
}
