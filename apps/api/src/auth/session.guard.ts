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
import {
  ADMIN_ROLE,
  type AuthContext,
  type AuthedRequest,
  CONTACT_PERMISSION,
  HOST_ONLY,
  IS_PUBLIC,
  ROLES,
} from './auth.decorators.js';
import { AuthRepository } from './auth.repository.js';
import { readCookie, sessionCookieName } from './cookies.js';
import { sha256 } from './crypto.js';

const TOUCH_INTERVAL_MS = 5 * 60_000;
const forbidden = (code: string, detail: string) =>
  new ProblemException(HttpStatus.FORBIDDEN, code, detail);

/**
 * Global guard: every route requires a valid session unless marked @Public().
 * Secure by default, so a new endpoint cannot be exposed by forgetting a decorator.
 *
 * A trusted contact with an active link acts as their host (ADR-0013): role checks use the
 * host's role, @HostOnly routes are refused, and writes need the matching permission.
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
    const auth: AuthContext = {
      userId: session.user_id,
      role: session.role,
      sessionId: session.session_id,
      actorId: session.user_id,
    };
    if (session.role === 'CONTACT') {
      const link = await this.repo.findActiveContactLink(session.user_id);
      if (link) {
        auth.userId = link.hostId;
        auth.role = 'HOST';
        auth.contact = link;
        this.checkContact(context, req.method, link.permissions);
      }
    }
    if (session.role === 'ADMIN') auth.adminRoles = await this.repo.findAdminRoles(session.user_id);
    req.auth = auth;

    const roles = this.reflector.getAllAndOverride<AuthContext['role'][] | undefined>(
      ROLES,
      targets,
    );
    if (roles && !roles.includes(auth.role)) {
      throw forbidden('FORBIDDEN_ROLE', 'This action is not available for your account type');
    }
    const adminRole = this.reflector.getAllAndOverride<string | undefined>(ADMIN_ROLE, targets);
    if (adminRole && !auth.adminRoles?.includes(adminRole)) {
      throw forbidden('FORBIDDEN_ROLE', 'This action is not available for your account type');
    }
    return true;
  }

  private checkContact(context: ExecutionContext, method: string, permissions: string[]) {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(HOST_ONLY, targets)) {
      throw forbidden('HOST_ONLY', 'Only the host can make this decision');
    }
    const declared = this.reflector.getAllAndOverride<'EDIT' | 'MESSAGE' | 'NONE' | undefined>(
      CONTACT_PERMISSION,
      targets,
    );
    const reading = method === 'GET' || method === 'HEAD';
    const needed = declared ?? (reading ? 'NONE' : 'EDIT');
    if (needed !== 'NONE' && !permissions.includes(needed)) {
      throw forbidden('CONTACT_PERMISSION', `The host has not given you the ${needed} permission`);
    }
  }
}
