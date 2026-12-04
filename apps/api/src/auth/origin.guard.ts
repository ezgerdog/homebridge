import {
  type CanActivate,
  type ExecutionContext,
  HttpStatus,
  Inject,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';
import { ProblemException } from '../common/problem.js';
import { APP_CONFIG, type AppConfig } from '../config/env.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF defense in depth, alongside SameSite=Lax session cookies: a state-changing
 * request that carries an Origin header must come from an allowed origin. Requests
 * without Origin (curl, server-to-server, native apps) are not affected; they cannot
 * carry a victim's browser cookies.
 */
@Injectable()
export class OriginGuard implements CanActivate {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    if (SAFE_METHODS.has(req.method)) return true;
    const origin = req.headers.origin;
    if (origin === undefined || this.config.corsOrigins.includes(origin)) return true;
    throw new ProblemException(
      HttpStatus.FORBIDDEN,
      'ORIGIN_NOT_ALLOWED',
      'Request origin is not allowed',
    );
  }
}
