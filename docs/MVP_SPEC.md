# Porchlight — MVP Specification

- **Version:** 0.1 (Phase 2 draft)
- **Date:** 2026-12-01
- **Depends on:** `PRD.md`, `STATE_MACHINES.md`, `MATCHING_ENGINE_SPEC_v0.md`, ADR-0001

Acceptance criteria use Given/When/Then. "System" means the backend API; every authorization rule is enforced server-side, and the UI only reflects it.

---

## 1. Screen inventory and release classification

### Public

| Screen | Release | Notes |
|---|---|---|
| Landing page | MVP | Testimonials/impact sections use labeled demo content only |
| How It Works (incl. For Students / For Hosts sections) | MVP | Merged into one page with anchors to reduce navigation |
| Safety | MVP | Badge meanings, excluded tasks, emergency guidance |
| FAQ | MVP | |
| Privacy Policy, Terms, Accessibility Statement | MVP | Marked "prototype draft — not legally reviewed" |
| About, Contact, Help Center | V1 | Contact via footer email in MVP |

### Authentication

Login · Registration (with role selection) · Email verification · Forgot password · Reset password — **all MVP**. Role selection is merged into registration.

### Student app

| Screen | Release |
|---|---|
| Dashboard | MVP |
| Onboarding (multi-step) | MVP |
| Verification | MVP (simulated) |
| Profile (view/edit in one screen) | MVP |
| Search Homes (list) | MVP |
| Map Search | V1 |
| Listing Details (includes compatibility explanation panel) | MVP |
| Favorites | MVP |
| Saved Searches | V1 |
| Applications (list + detail) | MVP |
| Messages (list + conversation) | MVP |
| Meetings (inside application detail) | MVP |
| Agreement Details | MVP |
| Active Stay (includes move-in/move-out checklists) | MVP |
| Notifications | MVP |
| Safety Center (report, blocked users, guidance) | MVP |
| Settings (account, password, deletion, interface preferences) | MVP |
| Reviews | V1 |
| Support tickets | V1 (MVP: report form category "Support") |

Simplifications vs. brief: "Compatibility Details" becomes a panel/drawer inside Listing Details and Applicant Details; "Edit Profile" merges with "My Profile"; checklists live inside Active Stay.

### Host app

Dashboard · Onboarding · Verification · Profile · My Listings · Create/Edit Listing (wizard) · Listing Preview · Availability (inside listing editor) · Applications (list) · Applicant Details (with compatibility panel) · Messages · Meetings (inside applicant details) · Agreements · Active Stay · Notifications · Safety Center · Settings — **all MVP**. Reviews, Support tickets — V1.

### Admin portal

| Screen | Release |
|---|---|
| Admin Dashboard (queues summary) | MVP |
| Verification Requests | MVP |
| Listings Moderation Queue | MVP |
| Safety Reports (list + case detail) | MVP |
| Users (search, suspend, reinstate) | MVP |
| Audit Logs | MVP |
| Roles and Permissions | MVP read-only (roles seeded) |
| Disputes | V1 (MVP: report category `AGREEMENT_DISPUTE`) |
| Support Tickets, Reviews, Analytics, Content Management, Settings | V1 / Future |

---

## 2. Epics, user stories and acceptance criteria

### E1 — Authentication & accounts

**US-1.1 Register.** As a visitor, I want to register as a student or host so I can use Porchlight.
- Given a valid email, a password meeting policy (≥12 chars, not in a common-password list) and a confirmed age of 18+, when I submit, then an account is created with status `PENDING_EMAIL` and a verification email is sent (captured by the local mail catcher in development).
- Given an email that already exists, when I submit, then I see a generic message that does not confirm whether the account exists, and the existing owner receives a notification email.
- Registration without the 18+ confirmation is rejected.

**US-1.2 Verify email.**
- Given a valid unexpired single-use token (24 h), when opened, then the account becomes `ACTIVE` and the token is invalidated.
- An expired or used token shows a resend option; resends are rate limited (3/hour).

**US-1.3 Log in / log out.**
- Successful login creates a server-side session; the cookie is `HttpOnly`, `Secure` (in production), `SameSite=Lax`, with session rotation at login.
- 5 failed attempts per account per 15 min trigger a temporary throttle; error messages never reveal which field was wrong.
- Logout invalidates the session server-side.

**US-1.4 Reset password.**
- The reset token is single-use, expires in 30 min, and is stored hashed. A successful reset invalidates all sessions.

**US-1.5 Delete account.**
- Given no `ACCEPTED` agreement or `ACTIVE` stay, when I confirm deletion with my password, then personal profile data is anonymized, listings are archived, and open applications are withdrawn.
- Given an active agreement or stay, deletion is blocked with an explanation of how to end the stay first.
- Safety reports and audit records are retained in pseudonymized form (retention policy in Phase 4).

### E2 — Onboarding & profiles

**US-2.1 Student onboarding.** Steps: basics → university & study → budget & dates → lifestyle → social & assistance preferences → house-rule acceptance → safety guidelines → done.
- Every step saves a draft server-side; I can leave and resume at the same step.
- A progress indicator shows "Step n of N" as text, not only visually.
- Validation errors are announced to screen readers and linked to fields.
- Finishing onboarding is required before applying, not before browsing.

**US-2.2 Host onboarding.** Steps: basics → home & household → social preferences → platform expectations (excluded tasks shown and acknowledged) → safety guidelines → first listing (optional, can be done later).
- Each step has a short plain-language explanation and an optional "Why do we ask this?" disclosure.
- Touch targets ≥ 44×44 px; base text ≥ 16 px with a larger-text option.

**US-2.3 Public vs. private profile.**
- Public student profile: display name, photo, short bio, university, field of study, languages, verification badges, preference summary.
- Public host profile: display name, photo, short bio, general area, languages, household description, badges.
- Never public: email, phone, date of birth/age (unless the host opts to show it), exact address, accessibility needs, verification records.
- Given a user who is not a counterparty, when they request a private field via the API, then the field is absent from the response (DTO-level exclusion, tested).

### E3 — Simulated verification

**US-3.1 Submit verification.**
- A student or host can submit a demo verification request; the form states "Demo — do not upload real documents" and accepts no file uploads in MVP (a synthetic reference code is generated instead).
- Status follows `STATE_MACHINES.md §6`.

**US-3.2 Admin review.**
- A Moderator can approve, reject (with reason code) or request more information. Every action is written to the audit log with the admin ID and reason.

**US-3.3 Badge display.**
- Badge texts: "Email verified", "Identity verified (demo)", "Student status verified (demo)". Each badge has a tooltip/disclosure: "This confirms [X] only. It is not a background check or a safety guarantee."

### E4 — Listings

**US-4.1 Create listing (wizard).** Steps: room basics → costs → photos & descriptions → amenities & accessibility → house rules → requested assistance → availability & stay length → preview → submit.
- Monthly rent, utilities (included/excluded with estimate), deposit and other mandatory charges are required; the total monthly cost is computed and shown.
- The deposit cannot exceed the jurisdiction limit from config (`TR: 3 × monthly rent`).
- Requested assistance can only use catalog categories; hours ≤ 6.
- Each photo requires alt text (min 10 chars) before submission; photos are re-encoded server-side and EXIF/GPS metadata is stripped.
- The exact address is stored separately and encrypted; the public location is computed by grid snapping.

**US-4.2 Preview.** The preview renders the exact public view, including what is hidden.

**US-4.3 Moderation.**
- Submitting moves the listing to `PENDING_REVIEW`. A Moderator approves (→ `PUBLISHED`) or rejects with a reason code (→ `REJECTED`, host notified).
- Editing material fields (price, costs, photos, description, rules, assistance) of a `PUBLISHED` listing returns it to `PENDING_REVIEW`; non-material fields (availability end date, pause) do not.

**US-4.4 Pause / archive.** The host can pause or archive according to the state machine; archiving with open applications cancels them and notifies applicants.

### E5 — Discovery

**US-5.1 Search.**
- Filters: city, university, max total monthly cost, move-in date, stay duration, room type, private bathroom, furnished, assistance level, amenities, accessibility features, smoking, pets, maximum distance bucket.
- Sort: Best match (default when logged in with completed onboarding), Lowest total cost, Nearest, Recently added, Earliest availability.
- Results are paginated (cursor, 20 per page); empty, loading and error states are designed.
- Gender, age, nationality and religion are not available as filters.

**US-5.2 Listing card.** Shows main photo (with alt text), total monthly cost, general area, title, compatibility ring with band label, host display name, verified badges, up to 3 assistance tags, distance bucket, availability date, favorite button. Card is a single link target plus a separate favorite button (no nested interactive elements).

**US-5.3 Favorites.** Toggle favorite with optimistic UI and rollback on error; the favorites list shows unavailable listings greyed out with status.

### E6 — Compatibility

**US-6.1 See match quality.** Given a completed student profile, listings show a band label. Ineligible listings are hidden by default; a toggle "Show homes that don't meet my requirements" reveals them with the failed conditions listed and no score.

**US-6.2 Understand the match.** The explanation panel lists: top matching reasons (max 5), important differences (max 3), missing information, the model version, and the disclaimer "This is a preference-based indicator, not a safety guarantee or prediction."

**US-6.3 Host view.** Hosts see the same band and explanation for each applicant, phrased from the host's perspective.

### E7 — Applications

**US-7.1 Apply.** Given a published listing, a completed profile, verified email and fewer than 5 active applications, when I submit move-in date, duration, introduction message (50–1000 chars) and confirmed assistance offer, then an application is created as `SUBMITTED` and a conversation opens.
- A second active application to the same listing is rejected (unique constraint).
- An application where eligibility fails at submission time is rejected with reasons.

**US-7.2 Host review.** The host sees applicants sorted by band, then by submission time, with profile, explanation and message. Actions follow `STATE_MACHINES.md §2`.

**US-7.3 Concurrency.** Given two concurrent requests that each try to conditionally accept a different application for the same listing, then at most one succeeds; the other receives `409 Conflict`. Verified by an integration test with parallel requests.

**US-7.4 Expiry & withdrawal.** Applications without host action for 14 days become `EXPIRED` (scheduled job); students can withdraw any non-terminal application.

### E8 — Meetings (minimal)

**US-8.1** Either party can propose a meeting (date/time, format: in person / phone / video link pasted by users, location text). The other confirms or declines. Rescheduling creates a new proposal and supersedes the previous one.
**US-8.2** After the meeting time, both parties are asked "Did the meeting take place?"; the meeting becomes `COMPLETED` when both confirm.
**US-8.3** Meeting screens show safety guidance (public place or trusted person present for first meetings; do not transfer money before an agreement).

### E9 — Messaging

**US-9.1** Conversations exist only per application; only the two participants (and Trust & Safety, only for reported messages) can read them — tested for every role.
**US-9.2** Messages: text only in MVP, 1–2000 chars, rate limit 30/min per user, rendered as plain text (no HTML).
**US-9.3** Polling every 10 s while a conversation is open, with unread counts in navigation.
**US-9.4** Messages containing IBAN-like patterns, phone numbers or payment-request keywords show a non-blocking safety notice to the recipient.
**US-9.5** Blocking a user immediately prevents new messages, applications and meeting proposals in both directions; existing conversations become read-only.
**US-9.6** Any message can be reported; reporting attaches the message ID, not the whole thread, to the case.

### E10 — Shared Living Agreement

**US-10.1 Draft.** When an application becomes `CONDITIONALLY_ACCEPTED`, the system creates an agreement draft pre-filled from listing and application data.
**US-10.2 Edit & propose.** The host edits the draft (costs, dates, rules, private/shared spaces, guest policy, quiet hours, agreed assistance ≤ requested ≤ 6 h, boundaries, cancellation and early-departure terms) and proposes it. Proposing creates an immutable version with a SHA-256 content hash and records the host's acceptance of that version.
**US-10.3 Accept / request changes / decline.** The student sees the full version and a diff against the previous version, then accepts (records acceptance bound to the version hash), requests changes (with comment; agreement returns to `DRAFT`), or declines.
**US-10.4 Change after acceptance.** Either party may propose a new version; the previously accepted version stays in force until the counterparty accepts. No field of an accepted version can be edited (enforced at DB level by not having update paths and by a trigger in Phase 4).
**US-10.5 Download summary.** Both parties can download a summary (HTML-to-PDF in V1; printable page in MVP) labeled "Prototype — not a legally validated contract".

### E11 — Stays

**US-11.1** Agreement acceptance creates a `CONFIRMED` stay; the exclusion constraint prevents overlapping confirmed/active stays for one listing.
**US-11.2** The move-in checklist (keys, house tour, emergency contacts exchanged, rules reviewed) is completed by both parties; the stay becomes `ACTIVE` on/after the move-in date when both confirm.
**US-11.3** The active stay dashboard shows the agreement summary, agreed assistance (as a description, not a time-tracker), upcoming dates, change-request and report entry points. No location tracking, no assistance logs.
**US-11.4** Ending: either party requests ending with a date and reason; a move-out checklist follows; the stay becomes `COMPLETED` with an end reason.

### E12 — Trust & Safety

**US-12.1 Report.** Users can report a user, listing, message, agreement issue or unsafe condition, choosing a category and urgency. A banner states: "Porchlight is not an emergency service. In an emergency in Turkey, call 112."
**US-12.2 Confidentiality.** The reported party is never notified automatically. The reporter can see their own case status.
**US-12.3 Triage.** Trust & Safety admins see a queue ordered by severity then age; they can assign, request information, take an action (warn, pause listing, suspend account, end conversation access) and resolve, each with a reason and an audit entry.
**US-12.4 Least privilege.** Moderators cannot read safety reports; T&S cannot moderate listings unless they also hold that permission. Tested via permission matrix.

### E13 — Notifications

In-app notifications for: verification result, listing moderation result, new application, application status change, new message (aggregated per conversation), meeting proposal/confirmation, agreement proposal/acceptance/change, stay dates (3 days before move-in/out), report status. Each has a deep link; previews never include message content or addresses.

### E14 — Admin & audit

**US-14.1** Every admin action and every security-relevant user action (login, password change, agreement acceptance, block, report) writes an append-only audit record: actor, action, target type/id, reason, timestamp, request ID.
**US-14.2** Admins viewing a private user profile must select an access reason; the access itself is audited.

### E15 — Demo environment

**US-15.1** Reproducible seed (`pnpm db:seed`) creates fictional universities, ≥ 8 hosts, ≥ 12 students, ≥ 12 listings in varied states, applications in each state, one active stay, one completed stay, sample agreements with versions, and sample reports. All records carry `isDemo = true` and the UI shows a "Demo data" marker.
**US-15.2** Public demo accounts (student, host, read-only admin) cannot change passwords, delete accounts or perform destructive admin actions; the database resets nightly in the hosted demo (Phase 13).

---

## 3. Non-functional requirements

| Area | Requirement |
|---|---|
| Accessibility | WCAG 2.2 AA; axe checks on all MVP pages in CI; keyboard-only E2E for the golden path |
| Performance | Search API p95 < 500 ms on seed data locally; LCP < 2.5 s on landing (measured, not claimed) |
| Security | OWASP ASVS L1 as checklist baseline; dependency scanning in CI; secrets only via env |
| Privacy | No health data; data minimization review per new field; exact address encrypted |
| i18n | English and Turkish complete (ADR-0002); visible language switcher; `<html lang>` matches locale; all strings via translation keys; dates/numbers/currency via `Intl`; Turkish-aware search folding ("Kadikoy" finds "Kadıköy"); CI fails on missing or mismatched keys |
| Browser support | Latest 2 versions of Chrome, Safari, Firefox, Edge; iOS Safari and Android Chrome |
| Observability | Structured JSON logs with request ID; `/health` and `/ready` endpoints |

## 4. Out of scope for MVP

Real payments · real document verification · map view · reviews · saved searches · email notifications · WebSocket · attachments in messages · trusted contact role · native apps · analytics dashboards · institutional accounts · machine translation of user content.
