import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Request } from 'express';

export interface ContactLink {
  /** trusted_contact.id */
  id: string;
  hostId: string;
  hostName: string;
  name: string;
  permissions: ('EDIT' | 'MESSAGE')[];
}

/**
 * `userId`/`role` are the account the request acts as. For a trusted contact acting for a
 * host they are the host's; `actorId` is always the person signed in (ADR-0013).
 */
export interface AuthContext {
  userId: string;
  role: 'STUDENT' | 'HOST' | 'ADMIN' | 'CONTACT';
  sessionId: string;
  actorId: string;
  contact?: ContactLink;
  /** Admin roles (admin_role keys) of an ADMIN account, e.g. COORDINATOR. */
  adminRoles?: string[];
}

export type AuthedRequest = Request & { auth?: AuthContext; id?: string };

export const IS_PUBLIC = 'hb:isPublic';
export const ROLES = 'hb:roles';
export const HOST_ONLY = 'hb:hostOnly';
export const CONTACT_PERMISSION = 'hb:contactPermission';
export const ADMIN_ROLE = 'hb:adminRole';

/** Marks a route (or controller) as reachable without a session. Everything else requires one. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Restricts a route to the given account roles. */
export const Roles = (...roles: AuthContext['role'][]) => SetMetadata(ROLES, roles);

/** Restricts a route to ADMIN accounts holding the given admin role (ADR-0014). */
export const AdminRole = (key: 'COORDINATOR') => SetMetadata(ADMIN_ROLE, key);

/** Decisions that only the host can make, never a trusted contact acting for them. */
export const HostOnly = () => SetMetadata(HOST_ONLY, true);

/**
 * What a trusted contact needs for this route. Default: GET needs nothing extra, other
 * methods need EDIT. 'NONE' exempts a write (e.g. signing out).
 */
export const ContactPermission = (permission: 'EDIT' | 'MESSAGE' | 'NONE') =>
  SetMetadata(CONTACT_PERMISSION, permission);

/** Injects the authenticated user's context (only on non-public routes). */
export const CurrentAuth = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AuthContext => {
    const auth = ctx.switchToHttp().getRequest<AuthedRequest>().auth;
    if (!auth) throw new Error('CurrentAuth used on a route without SessionGuard context');
    return auth;
  },
);
