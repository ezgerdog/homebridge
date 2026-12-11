<p><img src="design/brand/mark.svg" alt="" width="64" height="64"></p>

# Porchlight

**Intergenerational shared living, engineered for trust.** Porchlight matches university students who need an affordable room with older homeowners who have one to spare and would value company and a little everyday help.

The hard part of this product is not listing rooms. It is helping two strangers live together safely: explaining why they might fit, making expectations explicit, and making sure nothing changes without both people agreeing. This repository is built around that.

**Live demo: [homebridge-ruby.vercel.app](https://homebridge-ruby.vercel.app)** · API docs: [Swagger](https://homebridge-api-2jrm.onrender.com/api/docs)

> The demo runs on free tiers; the first request after a quiet period can take up to a minute while the API wakes up. No email is sent in the demo, so new accounts are treated as verified.

> Formerly called HomeBridge; renamed in December 2026 to avoid confusion with the Homebridge smart-home project. Internal package names (`@homebridge/*`) and the repository name still use the old name.

> **Portfolio prototype, in active development.** There are no real users, partners or measured outcomes. All people, homes and universities in this repository are fictional.

## Highlights

- **An explainable matching engine.** Hard constraints first (dates, smoking, pets, help hours, firm budget), then seven weighted preference dimensions. It returns a band ("Strong match"), never a fake-precise percentage, with the reasons, the differences worth discussing, and what information is missing. Deterministic, versioned, and property-tested on thousands of random inputs. It has no input for age, gender, nationality, religion or health.
- **Rules the database itself enforces.** A room cannot be double-booked (PostgreSQL exclusion constraint on date ranges). An agreement version comes into force only after _both_ people accepted that exact content hash. Messages cannot cross a block. Audit records are append-only. Even a bug in the API cannot break these.
- **Defensive authentication.** argon2id, hashed server-side session tokens, `__Host-` cookies, CSRF origin checks, no account enumeration, per-account lockout, instant session revocation, and every route private unless explicitly marked public.
- **Bilingual and accessible by design.** English and Turkish from day one. The design system targets WCAG 2.2 AA (axe-checked), with large touch targets and an optional larger-text mode for older users, without a separate "senior mode".
- **Tested where it matters.** 236 unit and integration tests run against a real PostgreSQL database, plus 24 browser end-to-end tests (sign-up to dashboard, preparing, accepting, changing and printing the shared living agreement, applying and arranging an intro meeting with messages, creating and publishing a listing, searching and filtering, password reset, profile photo upload, the account menu and settings, the student and host onboarding wizards, language and text-size switching, axe accessibility scans). For the most important rules, the code was deliberately broken to confirm that the tests fail.

## Screens

| Landing (English, desktop)                                                                        | Landing (Turkish, mobile)                                                                          |
| ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| ![Porchlight landing page in English](docs/screenshots/landing-en.png)                            | ![Porchlight landing page in Turkish on a phone](docs/screenshots/landing-tr-mobile.png)           |
| **Registration with validation errors**                                                           | **Signed-in dashboard**                                                                            |
| ![Registration form showing field errors in Turkish](docs/screenshots/register-validation-tr.png) | ![Dashboard greeting a host and listing missing profile fields](docs/screenshots/dashboard-tr.png) |

All names and content in the screenshots are fictional demo data.

## Architecture

```mermaid
flowchart LR
  browser(["Browser"]) -->|"same-origin /api/*"| web
  web["apps/web (Next.js 16)<br/>EN/TR · /api proxy"] -->|"REST /api/v1<br/>session cookie"| api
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

| Area                                                                  | Status         | Tests                         |
| --------------------------------------------------------------------- | -------------- | ----------------------------- |
| Compatibility engine (`packages/matching`)                            | Implemented    | 52 (incl. 7 property-based)   |
| Validation schemas (`packages/shared`)                                | Implemented    | 38                            |
| Database schema, 38 tables (`packages/db`)                            | Implemented    | 73 (incl. a concurrency race) |
| API foundation: config, RFC 9457 errors, health, security, OpenAPI    | Implemented    | 26                            |
| Registration, email verification, login, sessions, password reset     | Implemented    | 19                            |
| Student and host profiles, onboarding                                 | Implemented    | 12                            |
| Design system v0.1 (EN/TR, light/dark)                                | HTML prototype | axe: 0 violations             |
| Listings, search, applications, messaging, agreements                 | Implemented    | API + e2e, axe: 0 violations  |
| Trusted contacts (invite, act for host, host-only decisions, audit)   | Implemented    | 6 API + 1 e2e                 |
| Coordinator console (assisted sign-up, check-ins, report queue)       | Implemented    | 3 API + 2 e2e                 |
| Web app: landing, register, verify, sign in, reset, dashboard (EN/TR) | Implemented    | 11 e2e, axe: 0 violations     |
| Onboarding wizards (student 6 steps, host 3 steps), larger-text mode  | Implemented    | 5 e2e, axe: 0 violations      |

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
| Testing  | Vitest, fast-check, Supertest, Playwright, axe-core, real PostgreSQL             |
| Tooling  | pnpm workspaces, ESLint (typescript-eslint strict), Prettier, Docker Compose     |
| Web      | Next.js 16 (App Router), React 19, next-intl 4, Tailwind CSS 4, Fontsource       |
| Planned  | shadcn/ui, Prisma client                                                         |

## Running locally

Requirements: Node 22, pnpm 10, Docker.

```bash
cp .env.example .env
docker compose -f infrastructure/docker-compose.yml up -d   # PostgreSQL 16
pnpm install
pnpm check                                                   # format, lint, build, typecheck, all tests

pnpm --filter @homebridge/db prisma:migrate:deploy           # apply migrations to your dev database
pnpm --filter @homebridge/api start:local                    # http://localhost:3001/api/docs
pnpm --filter @homebridge/web dev                            # http://localhost:3000
pnpm test:e2e                                                # browser tests (after pnpm build)
```

In development, emails (verification and reset links) are written to the API log instead of being sent.

Tests create a throwaway database for each run and drop it afterwards; they never touch your development data.

## Repository layout

```
apps/web/            Next.js web app (EN/TR), same-origin /api proxy, Playwright e2e
apps/api/            NestJS REST API
packages/matching/   compatibility engine (pure TypeScript)
packages/shared/     Zod schemas and types shared by the API and the web app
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

Porchlight is deliberately **not** a care marketplace. Medical or personal care, medication, lifting, managing money and round-the-clock supervision are excluded in the product, in the validation schemas and in the database. Help is capped at six hours a week and agreed by both people. Identity and student verification are simulated in this prototype, and no real documents are collected. Legal questions (tenancy, employment, data protection under KVKK/GDPR) are listed as open items that need professional review before any launch.

## License

All rights reserved (no license chosen yet).
