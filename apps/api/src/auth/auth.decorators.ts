import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Request } from 'express';

export interface AuthContext {
  userId: string;
  role: 'STUDENT' | 'HOST' | 'ADMIN';
  sessionId: string;
}

export type AuthedRequest = Request & { auth?: AuthContext; id?: string };

export const IS_PUBLIC = 'hb:isPublic';
export const ROLES = 'hb:roles';

/** Marks a route (or controller) as reachable without a session. Everything else requires one. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Restricts a route to the given account roles. */
export const Roles = (...roles: AuthContext['role'][]) => SetMetadata(ROLES, roles);

/** Injects the authenticated user's context (only on non-public routes). */
export const CurrentAuth = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AuthContext => {
    const auth = ctx.switchToHttp().getRequest<AuthedRequest>().auth;
    if (!auth) throw new Error('CurrentAuth used on a route without SessionGuard context');
    return auth;
  },
);
