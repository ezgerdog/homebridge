import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import { Observable, tap } from 'rxjs';
import { AuditService } from '../audit/audit.service.js';
import type { AuthedRequest } from '../auth/auth.decorators.js';
import { actorContext } from '../common/actor-context.js';

/**
 * Every successful change a trusted contact makes is recorded with who did it and for whom
 * (RESEARCH_HOMESHARE D4). The host sees these entries on their "Trusted contacts" page.
 */
@Injectable()
export class ContactAuditInterceptor implements NestInterceptor {
  constructor(private readonly audit: AuditService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest<AuthedRequest & { route?: { path?: string } }>();
    const auth = req.auth;
    if (!auth?.contact) return next.handle();
    // Run the handler inside the actor context so AuditService records the contact as actor.
    const store = { actorId: auth.actorId, onBehalfOf: auth.userId };
    const handled = new Observable<unknown>((subscriber) =>
      actorContext.run(store, () => next.handle().subscribe(subscriber)),
    );
    if (req.method === 'GET' || req.method === 'HEAD') return handled;
    const route = `${req.method} ${req.route?.path ?? req.path}`;
    return handled.pipe(
      tap(() => {
        void this.audit.record({
          action: 'CONTACT_ACTION',
          actorId: auth.actorId,
          targetType: 'USER',
          targetId: auth.userId,
          metadata: { onBehalfOf: auth.userId, label: route },
        });
      }),
    );
  }
}
