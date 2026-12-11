# Porchlight — State Machines

- **Version:** 0.1 (Phase 2 draft)
- **Date:** 2026-12-01

Rules that apply to every machine:

1. Transitions are executed only by domain services, never by direct status writes from controllers.
2. Each transition validates **actor**, **current state** and **guards** inside a database transaction.
3. Each transition writes a `*StatusHistory` row (from, to, actorId or `SYSTEM`, reason, timestamp).
4. Invalid transitions return `409 Conflict` with code `INVALID_TRANSITION`.
5. Transition tables are implemented as data (a map), so they can be unit-tested exhaustively.

---

## 1. Listing

```mermaid
stateDiagram-v2
  [*] --> DRAFT
  DRAFT --> PENDING_REVIEW: host submits
  PENDING_REVIEW --> PUBLISHED: moderator approves
  PENDING_REVIEW --> REJECTED: moderator rejects
  REJECTED --> DRAFT: host edits
  PUBLISHED --> PENDING_REVIEW: host edits material field
  PUBLISHED --> PAUSED: host pauses / moderator suspends
  PAUSED --> PUBLISHED: host resumes (no material change, not suspended)
  PUBLISHED --> RESERVED: system (agreement ACCEPTED)
  RESERVED --> OCCUPIED: system (stay ACTIVE)
  RESERVED --> PUBLISHED: system (stay CANCELLED before move-in)
  OCCUPIED --> PUBLISHED: host relists after stay COMPLETED
  OCCUPIED --> ARCHIVED: host archives after stay COMPLETED
  DRAFT --> ARCHIVED: host
  PUBLISHED --> ARCHIVED: host
  PAUSED --> ARCHIVED: host
  REJECTED --> ARCHIVED: host
```

| From | To | Actor | Guards | Side effects |
|---|---|---|---|---|
| DRAFT | PENDING_REVIEW | Host (owner) | Required fields complete; all photos have alt text; deposit ≤ jurisdiction cap; assistance ≤ 6 h | Moderation queue item |
| PENDING_REVIEW | PUBLISHED | Moderator | — | Notify host; audit |
| PENDING_REVIEW | REJECTED | Moderator | Reason code required | Notify host; audit |
| PUBLISHED | PENDING_REVIEW | Host | Material field changed | Hidden from search |
| PUBLISHED | PAUSED | Host / Moderator | Moderator requires reason; sets `suspended=true` | Hidden from search; open applications stay open (host pause) or are cancelled (suspension) |
| PAUSED | PUBLISHED | Host | `suspended=false` | — |
| PUBLISHED | RESERVED | System | Agreement accepted | Remaining open applications → CANCELLED |
| RESERVED | OCCUPIED | System | Stay became ACTIVE | — |
| RESERVED | PUBLISHED | System | Stay cancelled before move-in | — |
| OCCUPIED | PUBLISHED / ARCHIVED | Host | Stay COMPLETED | — |
| * (not RESERVED/OCCUPIED/PENDING_REVIEW) | ARCHIVED | Host | — | Open applications → CANCELLED with notification |

Terminal: `ARCHIVED`.

---

## 2. Application

```mermaid
stateDiagram-v2
  [*] --> DRAFT
  DRAFT --> SUBMITTED: student submits
  SUBMITTED --> UNDER_REVIEW: host opens application
  UNDER_REVIEW --> INTERVIEW_REQUESTED: host requests meeting
  INTERVIEW_REQUESTED --> CONDITIONALLY_ACCEPTED: host offers (meeting COMPLETED)
  CONDITIONALLY_ACCEPTED --> ACCEPTED: system (agreement ACCEPTED)
  SUBMITTED --> REJECTED: host
  UNDER_REVIEW --> REJECTED: host
  INTERVIEW_REQUESTED --> REJECTED: host
  CONDITIONALLY_ACCEPTED --> REJECTED: host / system (agreement declined)
  SUBMITTED --> WITHDRAWN: student
  UNDER_REVIEW --> WITHDRAWN: student
  INTERVIEW_REQUESTED --> WITHDRAWN: student
  CONDITIONALLY_ACCEPTED --> WITHDRAWN: student
  SUBMITTED --> EXPIRED: system (14 days, no host action)
  UNDER_REVIEW --> EXPIRED: system (14 days, no host action)
  SUBMITTED --> CANCELLED: system
  UNDER_REVIEW --> CANCELLED: system
  INTERVIEW_REQUESTED --> CANCELLED: system
```

| Transition | Guards |
|---|---|
| DRAFT → SUBMITTED | Listing PUBLISHED; student onboarding complete; email verified; < 5 active applications; no other active application to this listing; eligibility passes at submission |
| → INTERVIEW_REQUESTED | Actor is listing owner; a meeting proposal is created in the same transaction |
| INTERVIEW_REQUESTED → CONDITIONALLY_ACCEPTED | A meeting for this application is COMPLETED; **no other CONDITIONALLY_ACCEPTED application for this listing** (partial unique index `ux_application_listing_conditional`); listing row locked `FOR UPDATE` |
| CONDITIONALLY_ACCEPTED → ACCEPTED | Triggered only by agreement acceptance, same transaction |
| → CANCELLED | Listing archived/suspended/reserved for another applicant; student account deleted; block between parties |

"Active" = SUBMITTED, UNDER_REVIEW, INTERVIEW_REQUESTED, CONDITIONALLY_ACCEPTED.
Terminal: ACCEPTED, REJECTED, WITHDRAWN, EXPIRED, CANCELLED.
`EXPIRED` timer resets on any host action.

---

## 3. Meeting

```mermaid
stateDiagram-v2
  [*] --> PROPOSED
  PROPOSED --> CONFIRMED: counterparty confirms
  PROPOSED --> DECLINED: counterparty declines
  PROPOSED --> SUPERSEDED: either party proposes new time
  PROPOSED --> CANCELLED: proposer cancels
  CONFIRMED --> SUPERSEDED: either party reschedules
  CONFIRMED --> CANCELLED: either party
  CONFIRMED --> COMPLETED: both confirm it took place (after start time)
  CONFIRMED --> NOT_HELD: either party reports it did not happen
```

Guards: start time in the future at proposal; only application participants; a new proposal sets the previous active meeting to SUPERSEDED in the same transaction. Only one non-terminal meeting per application.

---

## 4. Agreement

```mermaid
stateDiagram-v2
  [*] --> DRAFT: application CONDITIONALLY_ACCEPTED
  DRAFT --> PROPOSED: host proposes version vN
  PROPOSED --> DRAFT: student requests changes
  PROPOSED --> ACCEPTED: student accepts vN
  PROPOSED --> DECLINED: student declines
  DRAFT --> WITHDRAWN: host withdraws
  PROPOSED --> WITHDRAWN: host withdraws
  ACCEPTED --> CHANGE_PROPOSED: either party proposes vN+1
  CHANGE_PROPOSED --> ACCEPTED: counterparty accepts (vN+1 in force)
  CHANGE_PROPOSED --> ACCEPTED: counterparty rejects / proposer withdraws (vN stays in force)
  ACCEPTED --> ENDED: stay COMPLETED or CANCELLED
```

Invariants:

- `AgreementVersion` rows are immutable. `contentHash = SHA-256(canonical JSON of content)`.
- `Agreement.inForceVersionId` changes only when **both** parties have an `AgreementAcceptance` for the same `versionId` and matching `contentHash`.
- Proposing a version records the proposer's acceptance of that version.
- Agreed assistance hours ≤ listing requested hours ≤ 6; deposit ≤ jurisdiction cap.
- On ACCEPTED (first time): application → ACCEPTED, listing → RESERVED, stay → CONFIRMED, other active applications → CANCELLED — **one transaction**.
- DECLINED (student) → application WITHDRAWN; WITHDRAWN (host) → application REJECTED: the person who walks away decides the outcome (ADR-0012). The listing stays PUBLISHED and the conversation closes.
- Change proposals: CHANGE_PROPOSED → ACCEPTED on acceptance (new version in force, stay dates follow), on rejection by the counterparty or withdrawal by the proposer (previous version stays in force).

---

## 5. Stay

```mermaid
stateDiagram-v2
  [*] --> CONFIRMED: agreement ACCEPTED
  CONFIRMED --> ACTIVE: move-in checklist done by both, date ≥ moveIn
  CONFIRMED --> CANCELLED: either party before move-in (reason)
  ACTIVE --> ENDING: either party requests end (date, reason)
  ENDING --> ACTIVE: request withdrawn
  ENDING --> COMPLETED: move-out checklist done or end date passed
  ACTIVE --> COMPLETED: planned end date passed + move-out confirmed
```

`endReason`: NATURAL, EARLY_MUTUAL, EARLY_UNILATERAL, PLATFORM_ACTION.
DB invariant: `EXCLUDE USING gist (listing_id WITH =, period WITH &&) WHERE (status IN ('CONFIRMED','ACTIVE','ENDING'))`.

---

## 6. Verification request

```mermaid
stateDiagram-v2
  [*] --> NOT_STARTED
  NOT_STARTED --> PENDING: user submits
  PENDING --> UNDER_REVIEW: moderator claims
  UNDER_REVIEW --> VERIFIED: approve
  UNDER_REVIEW --> REJECTED: reject (reason)
  UNDER_REVIEW --> INFO_REQUIRED: request info
  INFO_REQUIRED --> PENDING: user resubmits
  REJECTED --> PENDING: user resubmits (after 24 h)
  VERIFIED --> EXPIRED: system at expiresAt
  EXPIRED --> PENDING: user resubmits
```

Types: `EMAIL` (automatic), `IDENTITY_DEMO`, `STUDENT_STATUS_DEMO`. Student status expires after 12 months.

---

## 7. Safety report

```mermaid
stateDiagram-v2
  [*] --> SUBMITTED
  SUBMITTED --> ASSIGNED: T&S assigns
  ASSIGNED --> UNDER_REVIEW: assignee starts
  UNDER_REVIEW --> INFO_REQUESTED: ask reporter
  INFO_REQUESTED --> UNDER_REVIEW: reporter replies / 7 days pass
  UNDER_REVIEW --> ACTION_TAKEN: enforcement action recorded
  UNDER_REVIEW --> RESOLVED: no action needed (reason)
  ACTION_TAKEN --> RESOLVED
  RESOLVED --> CLOSED: 14 days / reporter acknowledges
  RESOLVED --> UNDER_REVIEW: reopen (T&S, reason)
```

Severity: `URGENT` (immediate risk — UI also shows 112 guidance), `HIGH`, `NORMAL`. Queue order: severity, then age. Only T&S permission holders and the reporter (status only) can read a report.

## 8. Trusted contact

```mermaid
stateDiagram-v2
  [*] --> INVITED: host creates link (7 days)
  INVITED --> INVITED: host renews link
  INVITED --> ACTIVE: contact signs up or accepts with a CONTACT account
  INVITED --> REVOKED: host removes
  ACTIVE --> REVOKED: host removes (conversation access ends at once)
  REVOKED --> [*]
```

Only the host changes permissions or removes a contact. An expired link stays `INVITED` until renewed or removed; using it returns `INVITATION_INVALID`. Every transition writes a `status_transition` row (ADR-0013).

## 9. Check-in

```mermaid
stateDiagram-v2
  [*] --> SCHEDULED: stay created (1 week, 1, 3, 6, 12 months after move-in)
  SCHEDULED --> SCHEDULED: stay dates change (due date moves)
  SCHEDULED --> DUE: due date reached
  DUE --> ANSWERED: good / fine
  DUE --> ANSWERED_PROBLEM: problem (opens a SUPPORT report, §7)
  SCHEDULED --> [*]: stay cancelled (unanswered ones removed)
  DUE --> [*]: stay cancelled or completed
```

`SCHEDULED` and `DUE` are both an unanswered `check_in` row; the difference is only the date. Unanswered more than 7 days after the due date counts as overdue in the coordinator console. Answers are never changed (ADR-0014).
