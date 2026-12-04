# ADR-0003: Repository Foundation and Tooling

- **Status:** Accepted (owner go-ahead to move from prototypes to real code, 2026-12-03)
- **Date:** 2026-12-03

## Context

Phases 2–3.1 produced requirements and design prototypes. The owner asked to move "from demo to real" gradually. The first real code should be independently verifiable, need no infrastructure, and be on the critical path. The compatibility engine meets all three: it is a pure function specified in `MATCHING_ENGINE_SPEC_v0.md`.

## Decisions

1. **Monorepo with pnpm workspaces** (`apps/*`, `packages/*`). No Turborepo or Nx until build times justify one.
2. **First package: `@homebridge/matching`**, a dependency-free, pure TypeScript library. `apps/api` (NestJS) and possibly `apps/web` will import it later. It has no I/O, no clock, no randomness and no locale dependence.
3. **TypeScript 6.0.x, pinned (`~6.0.3`).** TypeScript 7 (the native compiler) is out, but `typescript-eslint` 8.74 supports only `<6.1`, and NestJS/Prisma compatibility is unverified. Revisit TypeScript 7 when the lint and framework toolchain supports it.
4. **Strict compiler settings:** `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax`, NodeNext ESM.
5. **Node 22 LTS** (`.nvmrc`, `engines`), `@types/node` 22.
6. **Testing:** Vitest for unit and property tests (fast-check). The brief's Jest/Supertest choice still applies to the NestJS app, where Jest is the framework default; this will be re-evaluated in Phase 4.
7. **Quality gate:** `pnpm check` = Prettier check → ESLint (flat config, `typescript-eslint` strict) → typecheck → tests. CI (GitHub Actions) will run the same command in Phase 5.
8. **Licensing:** `UNLICENSED` (all rights reserved) until the owner chooses a license. Choosing an open-source license is an owner decision, because it affects future commercialization.
9. **Git:** the repository is initialized and committed on the owner's machine, under the owner's own name only.

## Consequences

- The design prototypes (`design/`) stay in the repo as reference; their Python build is exposed as `pnpm design:build`.
- `apps/web`, `apps/api` and `packages/shared` are added in later steps, each with its own ADR where a choice is non-obvious.
