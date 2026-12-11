# Deployment (public demo)

The public demo runs on free tiers of three services. Everything in it is fictional.

| Part     | Service                   | Config in this repo     |
| -------- | ------------------------- | ----------------------- |
| Web app  | Vercel (Next.js)          | `apps/web/vercel.json`  |
| API      | Render (Node web service) | `render.yaml`           |
| Database | Supabase (PostgreSQL 17)  | see "Database" below    |

```
Browser ──> Vercel: apps/web ──/api/* (same-origin proxy)──> Render: apps/api ──> Supabase Postgres
```

## Demo-only settings

- `DEMO_MODE=true` (web) and `DEMO_AUTO_VERIFY_EMAIL=true` (API). The demo sends no email, so new accounts count as email-verified, and the screens say so. The verification record is stored with `is_demo = true`.
- `DEMO_AUTO_APPROVE_LISTINGS=true` (API). There is no moderator yet, so submitted listings are published at once (ADR-0010).
- Demo listings: run `packages/db/seed/demo-listings.sql` once against the database (on Supabase with `search_path = homebridge, extensions`). It is safe to run again.
- `API_DOCS_ENABLED=true`, so reviewers can open Swagger at `<api>/api/docs`.
- The free Render service sleeps when idle. The first request after a while can take 30 to 60 seconds.

## Coordinator accounts

There is no public sign-up for coordinators (ADR-0014). Create one with the API's script, which prints a one-time link (valid 7 days) for the coordinator to choose their own password:

```
DATABASE_URL=<owner connection string> WEB_BASE_URL=https://<web host> \
  pnpm --filter @homebridge/api build && pnpm --filter @homebridge/api coordinator:create -- coordinator@example.org tr
```

## Database

On Supabase the tables live in a dedicated `homebridge` schema rather than `public`, so they are not exposed through Supabase's auto-generated REST API. The migration in `packages/db/prisma/migrations` is applied with two changes:

1. Extensions are created `WITH SCHEMA extensions`.
2. `SET search_path TO homebridge, extensions` is added before the DDL.

The API connects as a least-privilege role, `homebridge_api`. It has DML only (no DDL, no superuser), and its `search_path` is set to `homebridge, extensions`. It connects through the Supavisor session pooler, because Render has no IPv6 route to the direct database host:

```
postgresql://homebridge_api.<project-ref>:<password>@<pooler-host>:5432/postgres?sslmode=no-verify
```

`sslmode=no-verify` encrypts the connection but does not verify Supabase's certificate chain. A production deployment should pin Supabase's CA certificate instead.

## Environment variables

API (Render):

| Variable                 | Value                                   |
| ------------------------ | --------------------------------------- |
| `DATABASE_URL`           | pooler URL above (secret)               |
| `CORS_ORIGINS`           | `https://homebridge-ruby.vercel.app` |
| `WEB_BASE_URL`           | `https://homebridge-ruby.vercel.app` |
| `TRUST_PROXY`            | `2` (Vercel proxy + Render load balancer) |
| `DEMO_AUTO_VERIFY_EMAIL` | `true`                                  |
| `DEMO_AUTO_APPROVE_LISTINGS` | `true`                              |

Web (Vercel):

| Variable    | Value                                |
| ----------- | ------------------------------------ |
| `API_URL`   | `https://homebridge-api-2jrm.onrender.com` |
| `DEMO_MODE` | `true`                               |
