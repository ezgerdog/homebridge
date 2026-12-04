# HomeBridge

**Intergenerational shared living, engineered for trust.** HomeBridge matches university students who need an affordable room with older homeowners who have one to spare and would value company and a little everyday help.

The hard part of this product is not listing rooms. It is helping two strangers live together safely: explaining why they might fit, making expectations explicit, and making sure nothing changes without both people agreeing. This repository is built around that.

> **Portfolio prototype, in active development.** There are no real users, partners or measured outcomes. All people, homes and universities in this repository are fictional.

## Highlights

- **An explainable matching engine.** Hard constraints first (dates, smoking, pets, help hours, firm budget), then seven weighted preference dimensions. It returns a band ("Strong match"), never a fake-precise percentage, with the reasons, the differences worth discussing, and what information is missing. Deterministic, versioned, and property-tested on thousands of random inputs. It has no input for age, gender, nationality, religion or health.
- **Rules the database itself enforces.** A room cannot be double-booked (PostgreSQL exclusion constraint on date ranges). An agreement version comes into force only after _both_ people accepted that exact content hash. Messages cannot cross a block. Audit records are append-only. Even a bug in the API cannot break these.
- **Defensive authentication.** argon2id, hashed server-side session tokens, `__Host-` cookies, CSRF origin checks, no account enumeration, per-account lockout, instant session revocation, and every route private unless explicitly marked public.
- **Bilingual and accessible by design.** English and Turkish from day one. The design system targets WCAG 2.2 AA (axe-checked), with large touch targets and an optional larger-text mode for older users, without a separate "senior mode".
- **Tested where it matters.** 193 automated tests run against a real PostgreSQL database. For the most important rules, the code was deliberately broken to confirm that the tests fail.

## Architecture

```mermaid
flowchart LR
  web["Web app (Next.js)<br/><i>planned</i>"] -->|"REST /api/v1<br/>session cookie"| api
  subgraph api["apps/api (NestJS 12)"]
    guards["Origin → rate limit → session guards"] --> modules["Auth · Profiles · Universities · Health"]
  end
  modules --> shared["packages/shared<br/>Zod schemas (EN/TR error codes)"]
  modules --> matching["packages/matching<br/>compatibility engine (pure TS)"]
  modules --> db[("PostgreSQL 16<br/>packages/db: migrations,<br/>constraints, triggers")]
  shared --> matching
```

A modular monolith: one deployable API, clear module boundaries, shared validation between client and server, and a matching engine with no I/O that can be tested on its own.

## What works today

| Area                                                               | Status         | Tests                         |
| ------------------------------------------------------------------ | -------------- | ----------------------------- |
| Compatibility engine (`packages/matching`)                         | Implemented    | 52 (incl. 7 property-based)   |
| Validation schemas (`packages/shared`)                             | Implemented    | 18                            |
| Database schema, 35 tables (`packages/db`)                         | Implemented    | 67 (incl. a concurrency race) |
| API foundation: config, RFC 9457 errors, health, security, OpenAPI | Implemented    | 25                            |
| Registration, email verification, login, sessions, password reset  | Implemented    | 19                            |
| Student and host profiles, onboarding                              | Implemented    | 12                            |
| Design system v0.1 (EN/TR, light/dark)                             | HTML prototype | axe: 0 violations             |
| Listings, search, applications, messaging, agreements              | Planned        |                               |
| Web app                                                            | Planned        |                               |

### API endpoints (v1)

| Method  | Path                                                                       | Access         |
| ------- | -------------------------------------------------------------------------- | -------------- |
| `GET`   | `/api/v1/health`, `/api/v1/health/ready`                                   | public         |
| `POST`  | `/api/v1/auth/register`, `/verify-email`, `/resend-verification`, `/login` | public         |
| `POST`  | `/api/v1/auth/password-reset/request`, `/password-reset/confirm`           | public         |
| `POST`  | `/api/v1/auth/logout`                                                      | signed in      |
| `GET`   | `/api/v1/auth/me`, `/api/v1/profiles/me`                                   | signed in      |
| `PATCH` | `/api/v1/profiles/me/student` · `/api/v1/profiles/me/host`                 | student · host |
| `POST`  | `/api/v1/profiles/me/complete-onboarding`                                  | student, host  |
| `GET`   | `/api/v1/universities`                                                     | public         |

Interactive documentation: `/api/docs` (Swagger UI) when the API runs locally.

## Tech stack

| Layer    | Choice                                                                           |
| -------- | -------------------------------------------------------------------------------- |
| Language | TypeScript 6 (strict), Node.js 22, ESM                                           |
| API      | NestJS 12 (Express 5), Zod 4, pino, Helmet, @nestjs/throttler                    |
| Database | PostgreSQL 16 (citext, btree_gist), hand-written SQL migrations in Prisma format |
| Auth     | argon2id, opaque server-side sessions, HttpOnly cookies                          |
| Testing  | Vitest, fast-check, Supertest, axe-core, real PostgreSQL                         |
| Tooling  | pnpm workspaces, ESLint (typescript-eslint strict), Prettier, Docker Compose     |
| Planned  | Next.js, Tailwind CSS, shadcn/ui, Prisma client                                  |

## Running locally

Requirements: Node 22, pnpm 10, Docker.

```bash
cp .env.example .env
docker compose -f infrastructure/docker-compose.yml up -d   # PostgreSQL 16
pnpm install
pnpm check                                                   # format, lint, build, typecheck, all tests

pnpm --filter @homebridge/db prisma:migrate:deploy           # apply migrations to your dev database
pnpm --filter @homebridge/api start:local                    # http://localhost:3001/api/docs
```

In development, emails (verification and reset links) are written to the API log instead of being sent.

Tests create a throwaway database for each run and drop it afterwards; they never touch your development data.

## Repository layout

```
apps/api/            NestJS REST API
packages/matching/   compatibility engine (pure TypeScript)
packages/shared/     Zod schemas and types shared with the future web app
packages/db/         PostgreSQL migrations, Prisma config, database constraint tests
design/              design tokens, component prototypes, EN/TR strings
docs/                product requirements, specs, data model, decision records
infrastructure/      Docker Compose for local PostgreSQL
```

## Documentation

- Product: [PRD](docs/PRD.md) · [MVP specification](docs/MVP_SPEC.md) · [state machines](docs/STATE_MACHINES.md)
- Engineering: [matching engine spec](docs/MATCHING_ENGINE_SPEC_v0.md) · [data model and ERD](docs/DATA_MODEL.md) · [design system](docs/DESIGN_SYSTEM.md)
- Decisions: [architecture decision records](docs/adr/) · [current status](docs/STATUS.md)

## Product boundaries

HomeBridge is deliberately **not** a care marketplace. Medical or personal care, medication, lifting, managing money and round-the-clock supervision are excluded in the product, in the validation schemas and in the database. Help is capped at six hours a week and agreed by both people. Identity and student verification are simulated in this prototype, and no real documents are collected. Legal questions (tenancy, employment, data protection under KVKK/GDPR) are listed as open items that need professional review before any launch.

## License

All rights reserved (no license chosen yet).
