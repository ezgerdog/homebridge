# ADR-0005: API Foundation (R3)

- **Status:** Accepted (R3, 2026-12-03)
- **Date:** 2026-12-03

## Context

R3 creates the NestJS application that later modules (auth, profiles, listings, applications…) plug into. Everything here is cross-cutting: configuration, errors, logging, security headers, rate limiting, health checks and API documentation.

## Decisions

1. **NestJS 12.6** (latest stable on 2026-12-03). It ships as native ESM (`"type": "module"`) on Express 5, which matches the repository's ESM/NodeNext setup. NestJS 12 post-dates the assistant's training data, so its behavior was verified by tests rather than assumed. One difference found: body-parser errors arrive wrapped in a `BadRequestException` with the original error as `cause`.
2. **Configuration is validated with Zod at startup** (`src/config/env.ts`). The process exits with a list of invalid variables. Messages name variables, never values, so secrets are not logged.
3. **Errors use RFC 9457 Problem Details** (`application/problem+json`) with a stable `code` (e.g. `VALIDATION_FAILED`, `LISTING_ALREADY_RESERVED`), `instance` and `requestId`. The web app translates `code` into English or Turkish; `title` is an English developer fallback. Validation errors list every field (`errors[].path/code/message`). Unexpected errors become a generic 500 with no internal detail; the stack is logged server-side.
4. **Validation with Zod** via `ZodValidationPipe`, not class-validator. The same schemas will be shared with the web app in `packages/shared` (ADR-0001 D6).
5. **Routing:** `/api/v1/...` (global prefix + URI versioning, default version 1). OpenAPI JSON at `/api/docs-json`, Swagger UI at `/api/docs`; enabled by default outside production.
6. **Health:** `/api/v1/health` (liveness, no dependencies) and `/api/v1/health/ready` (database reachable and migrated, 1.5 s timeout, 503 otherwise). Both are excluded from rate limiting and request logging.
7. **Security baseline:** Helmet headers, `x-powered-by` disabled, CORS allowlist from `CORS_ORIGINS` with credentials (for the upcoming cookie sessions), JSON body limit 100 kB, global rate limit (default 120 requests/minute per IP; `@nestjs/throttler`).
8. **Logging:** structured JSON via `nestjs-pino`; a request id is accepted from a well-formed `X-Request-Id` header or generated, and echoed back; `authorization`, `cookie` and `set-cookie` are redacted.
9. **Data access is temporary:** a `pg` pool (`DB_POOL`) until the Prisma client can be generated (ADR-0004). Feature modules will access data only through repositories, so swapping the pool for Prisma stays local.
10. **Tests:** Vitest with SWC (`unplugin-swc`), because esbuild does not emit the decorator metadata NestJS dependency injection needs. E2E tests boot the real app through `createApp()`, the same factory `main.ts` uses, against a throwaway migrated database. This supersedes the earlier Jest assumption in ADR-0003.

## Open points

- **Trust proxy** must be configured when the API runs behind a reverse proxy, otherwise rate limiting sees the proxy's IP. Deferred to the deployment phase.
- **Rate-limit storage** is in-memory (per process). A shared store (e.g. Redis) is needed only when running more than one API instance.
