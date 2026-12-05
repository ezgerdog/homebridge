import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Who is really acting in this request. Set by SessionGuard when a trusted contact acts for
 * a host, so the audit log can record the contact as actor "on behalf of" the host without
 * threading a parameter through every service.
 */
export interface ActorContext {
  actorId: string;
  onBehalfOf: string;
}

export const actorContext = new AsyncLocalStorage<ActorContext>();
