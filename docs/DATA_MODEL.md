# Porchlight — Data Model (R2)

- **Version:** 0.1, migration `20261203000000_init`
- **Date:** 2026-12-03
- **Source of truth:** `packages/db/prisma/migrations/*/migration.sql` (ADR-0004)
- **Tests:** `packages/db/test/*.test.ts`, run against a real PostgreSQL 16 database

35 tables, 12 triggers, 148 named or inline constraints. Every rule in the tables below is enforced **by the database**, so a bug in the API cannot violate it.

## 1. Entity relationship diagram

Core entities and relationships. Columns are abbreviated; see the migration for the full definitions.

```mermaid
erDiagram
  app_user ||--o| student_profile : "is (role STUDENT)"
  app_user ||--o| host_profile : "is (role HOST)"
  app_user ||--o{ session : has
  app_user ||--o{ email_token : has
  app_user ||--o{ user_admin_role : "has (role ADMIN)"
  admin_role ||--o{ user_admin_role : grants
  admin_role ||--o{ admin_role_permission : bundles
  admin_permission ||--o{ admin_role_permission : in

  university ||--o{ student_profile : attends
  student_profile ||--o{ student_rule_answer : answers

  host_profile ||--o{ listing : offers
  listing ||--o| listing_private_location : "exact address (encrypted)"
  listing ||--o{ listing_photo : has
  listing ||--o{ listing_rule : has
  student_profile ||--o{ favorite : saves
  listing ||--o{ favorite : "saved in"

  compatibility_model_version ||--o{ compatibility_result : produced
  student_profile ||--o{ compatibility_result : for
  listing ||--o{ compatibility_result : for

  listing ||--o{ application : receives
  student_profile ||--o{ application : submits
  application ||--o{ meeting : schedules
  application ||--|| conversation : opens
  conversation ||--o{ conversation_participant : has
  conversation ||--o{ message : contains
  app_user ||--o{ user_block : blocks

  application ||--o| agreement : "leads to"
  agreement ||--o{ agreement_version : "versions (immutable)"
  agreement_version ||--o{ agreement_acceptance : "accepted by"
  agreement ||--o| stay : "results in"
  stay ||--o{ stay_checklist_item : tracks

  app_user ||--o{ verification_request : requests
  app_user ||--o{ report : files
  report ||--o{ report_note : has
  app_user ||--o{ notification : receives
  app_user ||--o{ audit_log : "acts in"
```

`status_transition` is deliberately not drawn: it is a polymorphic history table keyed by `(entity_type, entity_id)` (ADR-0004).

## 2. Domains

| Domain | Tables | Notes |
|---|---|---|
| Identity & access | `app_user`, `session`, `email_token`, `admin_role`, `admin_permission`, `admin_role_permission`, `user_admin_role` | Opaque session tokens and email tokens are stored only as SHA-256 hashes |
| Profiles | `university`, `student_profile`, `student_rule_answer`, `host_profile` | Profile type must match the user's role (trigger) |
| Listings | `listing`, `listing_private_location`, `listing_photo`, `listing_rule`, `favorite` | Public location is grid-snapped; exact location is a separate table |
| Compatibility | `compatibility_model_version`, `compatibility_result` | Cache of `@homebridge/matching` results; key includes profile, listing and model versions |
| Applications | `application`, `meeting`, `status_transition` | State machines from `STATE_MACHINES.md` |
| Messaging | `conversation`, `conversation_participant`, `message`, `user_block` | One conversation per application |
| Agreements & stays | `agreement`, `agreement_version`, `agreement_acceptance`, `stay`, `stay_checklist_item` | Versions and acceptances are immutable |
| Trust & safety | `verification_request`, `report`, `report_note`, `notification`, `audit_log` | Audit and status history are append-only |

## 3. Invariants enforced by the database

| # | Rule | Mechanism | Test |
|---|---|---|---|
| 1 | One room cannot have overlapping confirmed/active stays | `EXCLUDE USING gist` on `(listing_id, daterange)` | `agreements-and-stays` |
| 2 | One student cannot hold overlapping stays | `EXCLUDE USING gist` on `(student_id, daterange)` | `agreements-and-stays` |
| 3 | Back-to-back stays are allowed | `daterange(..., '[)')`, exclusive end | `agreements-and-stays` |
| 4 | One open application per student per listing | Partial unique index | `applications` |
| 5 | At most one conditional acceptance per listing, even under concurrency | Partial unique index (verified with two racing connections) | `applications` |
| 6 | Submitted applications are complete (intro 50–1000 chars, dates, hours) | CHECK | `applications` |
| 7 | One active meeting per application; completion needs both confirmations | Partial unique index + CHECK; deferred FK for rescheduling | `applications` |
| 8 | Only participants can message; no messages across a block; closed conversations are read-only; messages cannot be edited | Triggers | `messaging` |
| 9 | Agreement content hash is computed by the database | `BEFORE INSERT` trigger (SHA-256 of the stored jsonb) | `agreements-and-stays` |
| 10 | Agreement versions and acceptances are immutable | Triggers | `agreements-and-stays` |
| 11 | An acceptance is bound to the exact content hash | Composite FK `(version_id, content_hash)` | `agreements-and-stays` |
| 12 | Only the student and host can accept | Trigger | `agreements-and-stays` |
| 13 | A version comes into force only after both parties accepted it | Trigger on `agreement` | `agreements-and-stays` |
| 14 | Assistance ≤ 6 h/week everywhere (profile, listing, application, agreement content) | CHECK constraints | several |
| 15 | Listing hours match the chosen assistance level; categories present exactly when hours > 0 | CHECK | `listings` |
| 16 | Stored total monthly cost equals rent + charges (+ utilities when excluded) | CHECK | `listings` |
| 17 | A published listing has a publish time and an approximate location; a suspended listing is never visible | CHECK | `listings` |
| 18 | Photos require meaningful alt text (≥ 10 chars); positions can be swapped atomically | CHECK + deferrable unique | `listings` |
| 19 | Emails are unique case-insensitively; ACTIVE requires a verified email | `citext` + CHECK | `identity-and-profiles` |
| 20 | Profile and admin role must match the account role | Trigger | `identity-and-profiles` |
| 21 | Identity/student verification can only be demo records in the prototype | CHECK | `trust-and-safety` |
| 22 | One open verification request per user and type; rejections record a reason | Partial unique index + CHECK | `trust-and-safety` |
| 23 | Reports identify their subject, cannot target the reporter, record assignee and outcome | CHECK | `trust-and-safety` |
| 24 | Audit log and status history are append-only; users referenced there cannot be hard-deleted | Triggers | `trust-and-safety` |
| 25 | Exactly one active matching model; ineligible results carry no score | Partial unique index + CHECK | `trust-and-safety` |
| 26 | Enum catalogs match the matching engine (`assistance_category`, `assistance_level`, `house_rule`) | Test compares DB enums with `@homebridge/matching` | `schema` |

A mutation check was run on 2026-12-03: removing rules 1, 5, 8 and 13 from the migration made 8 tests fail; restoring the migration made all 67 pass.

## 4. Sensitive data

| Data | Where | Protection |
|---|---|---|
| Exact address and coordinates | `listing_private_location` | Separate table; address encrypted in the application (AES-256-GCM) before storage; revealed to the student only when the agreement is accepted (ADR-0001 D13) |
| Password | `app_user.password_hash` | argon2id hash only |
| Session and email tokens | `session.token_hash`, `email_token.token_hash` | SHA-256 of the token; token never stored |
| Private messages | `message` | Readable only by participants (API) and by Trust & Safety for reported messages |
| Safety reports | `report`, `report_note` | Restricted to T&S permissions; never shown to the reported user |
| Agreements | `agreement*` | Parties only; T&S during a dispute |
| Verification | `verification_request` | Demo records only; no documents stored |

Not stored at all: date of birth (only an 18+ confirmation timestamp), religion, ethnicity, nationality, health or disability data. A schema test fails if a column with such a name appears. Gender is the one exception (ADR-0008): `gender` and `housemate_gender_preference` on the two profile tables, used only for an opt-in housemate preference, never shown or scored.

## 5. Deletion and retention

- **Accounts are anonymized, not hard-deleted.** A user referenced by the audit log or status history cannot be deleted (the append-only trigger blocks the `ON DELETE SET NULL`). Account deletion (MVP US-1.5) sets `status = 'DELETED'`, clears the password hash and replaces personal fields in the profile.
- Sessions, email tokens, profile answers and favorites cascade with the account row where hard deletion is possible (e.g. test data).
- Retention periods for messages, reports and audit records are a Phase 4 decision and need legal review (KVKK).

## 6. Not in this migration (by design)

Reviews, saved searches, support tickets, trusted contacts and payments are Version 1 or later (MVP_SPEC §4) and will arrive as new migrations.
