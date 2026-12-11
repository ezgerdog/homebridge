# Porchlight — Development Status

_Last updated: 2026-12-11 (R11)_

## Current phase

**R1 (compatibility engine), R2 (database schema), R3 (API foundation), R4 (authentication + profiles) and R5 (web app with the first real screens) are done. R6 (onboarding wizards), R7 (trusted contacts), R8 (listings and search), R9 (applications, meetings, messages) and R10 (shared living agreement) and R11 (coordinator console) are done. The R6–R11 roadmap from RESEARCH_HOMESHARE is complete.**

Phase 3.2 (static HTML screens) is replaced by designing each screen while it is built in the real web app, using the design system from 3.1. This avoids building every screen twice.

## Phase log

| Phase / step | Status | Output |
|---|---|---|
| 1 Discovery | Done | Discovery report (delivered in chat, 2026-12-01) |
| 2 Requirements | Accepted | `PRD.md`, `MVP_SPEC.md`, `STATE_MACHINES.md`, `MATCHING_ENGINE_SPEC_v0.md`, ADR-0001 |
| 3.1 Design system | Done | `design/tokens/*`, `design/prototypes/components.*`, `design/i18n/{en,tr}.json`, `docs/DESIGN_SYSTEM.md`, ADR-0002 (EN/TR in MVP) |
| 3.2 Screen prototypes | Replaced | Screens will be designed in the real app (see above) |
| **R1 Foundation + matching engine** | **Done** | pnpm monorepo, strict TS, ESLint, Prettier; `@homebridge/matching` v0.1.0; ADR-0003 |
| **R2 Data model** | **Done** | `packages/db`: SQL migration (35 tables, 12 triggers, 148 constraints), 67 database tests, `docs/DATA_MODEL.md` (ERD), ADR-0004, docker-compose. Prisma models not yet generated (see blockers) |
| **R3 API foundation** | **Done** | `apps/api`: NestJS 12, Zod config, RFC 9457 errors, Zod validation pipe, health/readiness, Helmet, CORS, rate limit, pino logs with request ids, OpenAPI; 25 e2e tests; ADR-0005 |
| **R4 Auth & profiles** | **Done** | `packages/shared` (Zod schemas), register / verify email / login / logout / password reset, server-side hashed sessions, CSRF origin guard, secure-by-default session guard, per-account lockout, student & host profiles with onboarding, universities endpoint; 31 new API tests + 18 schema tests; ADR-0006 |
| **R5 Web app** | **Done** | `apps/web`: Next.js 16, next-intl EN/TR routing, landing, register, verify email, sign in, forgot/reset password, dashboard; runtime same-origin `/api` proxy; `TRUST_PROXY` in the API; 11 Playwright e2e tests with axe; ADR-0007 |
| **Public demo** | **Live** | https://homebridge-ruby.vercel.app (Vercel) → API on Render → Supabase Postgres (schema `homebridge`, least-privilege role); `docs/DEPLOYMENT.md` |
| **R6 Onboarding** | **Done** | Student wizard (6 steps: about, budget and dates, routine, help, living together, review) and host wizard (3 steps); saves per step and resumes where you left off; shared Zod schemas; Standard/Larger text switch, larger by default for hosts; 5 new e2e tests with axe. Room size moves to R8 with listings. |
| **R6.1 Gender and account menu** | **Done** | Gender (required, "prefer not to say" allowed) and an opt-in housemate gender preference on both profiles, never shown or scored (ADR-0008, migration `20261204000000_gender`, applied to Supabase); header account menu (Dashboard, My profile, Sign out) and compact header controls |
| **R7 Trusted contacts** | **Done** | Invitation link, separate CONTACT account, EDIT/MESSAGE permissions, host-only decisions, audited actions; ADR-0013 |
| **R8 Listings and search** | **Done** | Listing wizard with drafts, search with filters and match reasons; ADR-0010 |
| **R9 Applications and messaging** | **Done** | Apply, intro meeting, conversation, safety notices; ADR-0011 |
| **R10 Agreement v2** | **Done** | Draft, versions, acceptances bound to a hash, printable view; ADR-0012 |
| **R11 Coordinator console** | **Done** | Assisted onboarding with recorded consent, check-ins at 1 week/1/3/6/12 months, report queue and reporter view; ADR-0014 |

Previous Phase 1 design files (`homebridge-design-doc.md`, `homebridge-landing.html`, `homebridge-cards.html`, `homebridge-dashboard.html`) were **not available** and have not been reviewed.

## Verified facts vs. assumptions

Verified (commands actually run, results observed):

- `pnpm check` passes from a clean build: Prettier, ESLint, build (including `next build`), `tsc --noEmit`, 259 tests (52 matching + 38 shared + 73 database + 96 API), against PostgreSQL 16.15. (2026-12-11)
- `pnpm test:e2e`: 27 Playwright tests pass (2026-12-11; R11 added assisted onboarding and check-in → report → reply → resolve). Earlier 25 (2026-12-05; R7 added invite → contact sign-up → acting banner → audited action → revoke). Before that 16 (R6 added the student and host wizards, text size and the onboarding guard). Earlier 11 in Chrome against production builds and a throwaway database: register → link from log → verify → sign in → dashboard → sign out → protected redirect; unverified sign-in refused; generic wrong-password error with focus; shared-schema validation; password reset end to end; bogus verification link; locale negotiation; language switch; axe 0 violations (landing EN/TR/mobile, registration errors, dashboard). (2026-12-04)
- The e2e suite caught two real bugs, both fixed: Next.js rewrites froze `API_URL` at build time (replaced by a runtime proxy route), and the error alert sometimes did not receive focus.
- Auth mutation check: disabling the session guard, origin guard, account lockout and session revocation on password reset made 19 tests fail; restoring made all pass.
- Real-process auth smoke test: register → verification link from log → verify → login → profile with cookie → logout → 401; no password or session token in logs.
- The built API was started as a real process: liveness, readiness (against a migrated database), 404 problem response and Swagger UI answered as expected; an invalid environment made it exit with code 1 and a list of invalid variables.
- Database mutation check: removing four rules (stay overlap, single conditional acceptance, message permissions, mutual acceptance) made 8 tests fail; restoring the migration made all pass.
- `prisma.config.ts` typechecks against Prisma 7.10.1 types; `infrastructure/docker-compose.yml` passes `docker compose config`.
- `@homebridge/matching`: 52 tests pass (4 files): scenarios T1–T14 and extra cases, worked examples recomputed independently, unit tests, 7 property-based tests × 2 000 random cases. Coverage: lines 96.4 %, statements 95.0 %, branches 89.3 %, functions 100 %.
- `pnpm --filter @homebridge/matching build` emits ESM and type declarations.
- Brand color contrast ratios (navy/white 14.56, sage/white 5.18, honey/white 1.98, navy/honey 7.37, sage/navy 2.81).
- axe-core scan of the component gallery: 0 violations in EN and TR, light/dark, 1280/390 px.
- Language switch updates text, `<html lang>`, title, ARIA labels and runtime strings; 195/195 i18n keys present in both locales, enforced by the build.

Assumptions (not validated):

- All matching weights, thresholds and limits (5 applications, 14-day expiry, 6 h cap) are product assumptions.

## Toolchain versions (pinned)

Node 22 · pnpm 10.28 · TypeScript 6.0.3 (not 7, see ADR-0003) · ESLint 10 · typescript-eslint 8.74 · Prettier 3.10 · Vitest 5.1 · fast-check 4.11 · PostgreSQL 16 · pg 8.23 · Prisma 7.10.1 (not the 8.0 RC, see ADR-0004) · NestJS 12.6 (ESM, Express 5) · Next.js 16.5 · React 19.3 · next-intl 4.16 · Tailwind 4.3 · Playwright 1.65 · Zod 4.6 · Helmet 8 · nestjs-pino 5 · @nestjs/throttler 6 · SWC 1.16 · @node-rs/argon2 2.2

## Decision impact map

| Decision | Affected documents/sections |
|---|---|
| ADR-0001 D1 rent decoupled | PRD §6, MVP E4, Agreement fields |
| ADR-0001 D2 MVP scope (amended by ADR-0002) | MVP_SPEC §1, §3, §4; PRD §7 |
| ADR-0001 D3 household constraint | Matching spec §3 E8 → implemented as `MANDATORY_RULE` |
| ADR-0001 D4 model v0 | Matching spec §4–§7 → `MODEL_V0` in `packages/matching/src/config.ts` |
| ADR-0001 D5 agreement nature | MVP E10, STATE_MACHINES §4 |
| ADR-0001 D6 tech refinements | R2–R5 |
| ADR-0001 D7 typography/color | Design system |
| ADR-0001 D8 18+ | MVP US-1.1 |
| ADR-0001 D9–D15 | MVP E7–E9, STATE_MACHINES §2–§3, PRD §9 |
| ADR-0003 tooling | Root config files, all packages |
| ADR-0004 data layer | `packages/db`, `docs/DATA_MODEL.md` |
| ADR-0005 API foundation | `apps/api` (supersedes the Jest assumption in ADR-0003) |
| ADR-0006 auth & sessions | `apps/api/src/auth`, `apps/api/src/profiles`, `packages/shared` |
| ADR-0008 gender preference | `20261204000000_gender`, `packages/shared/src/profiles.ts`, onboarding wizards |
| ADR-0007 web app | `apps/web`, `TRUST_PROXY` in `apps/api` |

## Blockers

- **Prisma CLI cannot run in the cloud workspace**: its schema-engine binary is downloaded from `binaries.prisma.sh`, which is not on the network allowlist. Not verified here: `prisma validate`, `prisma migrate deploy`, `prisma db pull`, `prisma generate`. Either the owner runs those locally, or that domain is added to the workspace network allowlist.
- Not verified here: `docker compose up` (pulling `postgres:16-alpine`). Tests were run against the sandbox's PostgreSQL 16 instead.

## Open items for the owner

1. Initialize Git and make the first commit on your machine (commands in the R1 hand-off).
2. Choose a license, or keep "all rights reserved".
3. Provide the previous design files if available.

## R6.2 — Profile photo and account pages (done)

- Optional profile photo: re-encoded to a 320×320 JPEG without metadata (ADR-0009), shown in onboarding and the header avatar.
- Account menu: Dashboard, My profile, Matches, Settings, Sign out.
- Settings page (email, account type, language, text size, password reset link); Matches page explains that matching opens with R8.

## R8 — Listings and search (done)

- Hosts: five-step listing form (room, rent and dates, daily life, help, review) with drafts, publish, pause and remove; "My listings" page.
- Students: search with filters (district, price, help hours, room type, own bathroom) and sorting; each card shows the match band and reasons; listings that conflict with a must-have are hidden and counted by reason.
- Listing page: costs, room, daily life, help, house rules, host introduction and "why you might get on".
- Six fictional, labelled demo listings (`packages/db/seed/demo-listings.sql`). See ADR-0010.
- Not yet: listing photos, applications and messaging (R9).

## R9 — Applications, intro meetings and messages (done)

- Students apply from a listing (introduction, move-in, stay, weekly hours); up to five open applications.
- Hosts see applicants with match reasons phrased for them, suggest an intro meeting (in person, video or phone), decline with an optional note, and offer the room after the meeting took place.
- Messaging opens only when the host suggests a meeting; safety notices on payment requests, phone numbers, links and off-platform moves; report button.
- Menu shows counts of unread messages and things waiting for an answer. See ADR-0011.
- Not yet: expiry job, blocking from the UI.

## R10 — Shared Living Agreement (done)

- Offering the room creates a prefilled draft; the host edits and sends it; the student accepts (after confirming they read it), asks for changes (the note also goes to messages) or declines.
- First acceptance confirms the stay, reserves the room and cancels other applications in one transaction.
- Later changes are new versions the other person accepts or rejects; changed terms are highlighted.
- Large-type printable version with acceptances, SHA-256 fingerprint and signature lines. See ADR-0012.

## R7 — Trusted contacts (done)

- Hosts invite up to three helpers from "My contacts": a name, the relationship and what they may do (make changes, messages). The page gives a link valid for seven days.
- The helper creates a separate account from the link and then sees the host's pages with a banner "Acting for {host}".
- Accepting or declining applicants, offering the room, confirming the agreement, removing listings and managing contacts stay with the host.
- Every change a helper makes is recorded under their name and listed on the host's page; removing a helper ends access straight away. See ADR-0013.

## R11 — Coordinator console (done)

- Coordinators (ADMIN accounts with the COORDINATOR role) see an overview with alerts, the report queue, check-ins and assisted sign-ups.
- Assisted onboarding: during a call or visit the coordinator reads a consent text and opens the host account; the host chooses their own password from an emailed link.
- Check-ins: "How is it going?" for both housemates 1 week and 1, 3, 6 and 12 months after move-in, scheduled by the database. "There is a problem" opens a report.
- Reports move through the state machine; questions and the outcome are shared with the reporter, who can answer under "My reports". See ADR-0014.
- The e2e test found a real bug, fixed: after taking a report, the "next step" choice kept its empty starting value, so saving did nothing.
