# ADR-0006: Authentication, Sessions and Profiles (R4)

- **Status:** Accepted (R4, 2026-12-04)
- **Date:** 2026-12-04

## Context

R4 adds the first features that handle real personal data: registration, email verification, login, password reset and the user's own profile. One of HomeBridge's two user groups is older adults, who are frequent targets of account takeover and fraud, so authentication is designed defensively from the start.

## Decisions

### Credentials
1. **Passwords are hashed with argon2id** (`@node-rs/argon2`, m = 19 MiB, t = 2, p = 1: the OWASP minimum recommendation). Policy: 12–128 characters, at least 5 distinct characters, not on a common-password list, must not contain the email's local part. Passphrases and Turkish characters are allowed. A breached-password check (k-anonymity range API) is planned for production.
2. **No account enumeration.** Registration, resend-verification and password-reset requests return the same `202 {"status":"ACCEPTED"}` whether or not the email exists. If someone registers with a taken email, the existing owner gets an "account already exists" email instead. Login returns the same `401 INVALID_CREDENTIALS` for an unknown email and a wrong password, and still spends an argon2 verification on unknown emails so response time does not reveal which.
3. **Brute-force protection on two levels:** a per-IP limit on credential endpoints (`AUTH_RATE_LIMIT_PER_MINUTE`, default 10) and a per-account lock after 5 failed attempts in 15 minutes (`429 LOGIN_THROTTLED`, even for the correct password). The lock resets after a successful login or password reset. Failed attempts are counted from the append-only audit log, so no extra table is needed.

### Sessions
4. **Server-side sessions, not JWTs.** A 32-byte random token is sent as a cookie; only its SHA-256 hash is stored, so a database leak does not expose usable sessions. Sessions can be revoked instantly (logout, password reset, suspension), which stateless JWTs cannot do without extra infrastructure.
5. **Cookie:** `HttpOnly; SameSite=Lax; Path=/; Max-Age=14 days`. In production it is also `Secure` and named `__Host-hb_session`, which browsers only accept over HTTPS without a `Domain` attribute (blocks subdomain cookie injection).
6. **CSRF:** SameSite=Lax plus an `OriginGuard` that rejects state-changing requests carrying a foreign `Origin` header (`403 ORIGIN_NOT_ALLOWED`). Requests without `Origin` (curl, native apps) are allowed because they cannot carry a victim's browser cookies.
7. **Secure by default:** a global `SessionGuard` requires a valid session on every route. Public routes opt out explicitly with `@Public()`. A test mounts an undecorated route and asserts it returns 401. Roles are checked with `@Roles(...)` (`403 FORBIDDEN_ROLE`).
8. **Revocation:** a password reset deletes all sessions for the user; a suspended or deleted account's sessions stop working immediately (the session lookup joins on `status = 'ACTIVE'`).

### Email tokens
9. Verification (24 h) and reset (30 min) tokens are single-use, stored hashed, and consumed with `UPDATE … WHERE id = (SELECT … FOR UPDATE)` inside a transaction, so a token cannot be used twice even by concurrent requests. At most 3 emails of each kind per hour per account, enforced silently.
10. **Email transport:** a `Mailer` interface with a development `LogMailer` (writes the email, including the link, to the log). Emails are rendered in the user's language (EN/TR). A real provider is needed before any public deployment, and the log transport must not be used in production because it logs recipient addresses.

### Profiles
11. `GET /profiles/me`, `PATCH /profiles/me/student|host` (partial, `null` clears a value, unknown fields rejected), `POST /profiles/me/complete-onboarding` (`422 PROFILE_INCOMPLETE` lists missing fields).
12. The student profile `version` increments only when a field that affects matching changes (it is part of the compatibility cache key from ADR-0004); bio or display-name edits do not invalidate cached matches.
13. Validation schemas live in `@homebridge/shared` and reuse the compatibility engine's catalogs and thresholds (assistance categories, house rules, minimum lifestyle answers), so onboarding, the API and the engine cannot drift apart.

### Audit
14. Registration, email verification, logins (success, failure, lockout), logout, password reset and profile changes are written to the append-only `audit_log` with the request id.

## Verification

- 56 API e2e tests (31 new for R4) and 18 schema tests.
- Mutation check: disabling the session guard, the origin guard, the account lockout and session revocation on reset made 19 tests fail; restoring the code made all pass.
- Real-process smoke test: register → verification link from the log → verify → login → `GET /profiles/me` with the cookie → logout → 401. Neither the password nor the session token appeared in the logs.

## Deferred

Multi-factor authentication, breached-password checks, "sign out other devices" UI, account deletion endpoint (US-1.5), admin authentication and permissions, and email change.
