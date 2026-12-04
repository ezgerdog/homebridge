# Porchlight — Product Requirements Document

- **Version:** 0.1 (Phase 2 draft)
- **Date:** 2026-12-01
- **Status:** Draft for owner review
- **Related:** `MVP_SPEC.md`, `STATE_MACHINES.md`, `MATCHING_ENGINE_SPEC_v0.md`, `adr/0001-phase-2-baseline-decisions.md`

> Porchlight is currently a portfolio prototype. Nothing in this document describes real users, customers, partners, funding or measured outcomes.

---

## 1. Summary

Porchlight connects university students seeking affordable accommodation with older homeowners who have a spare room and would value companionship and light, non-medical, mutually agreed everyday help.

The product is not a listing board. Its core is a **structured trust process**:

```
Eligibility → Explainable compatibility → Application → Introductory meeting
→ Shared Living Agreement (versioned, mutually accepted) → Stay management → Safety & support
```

## 2. Problem

| Students | Older homeowners |
|---|---|
| High rent, limited affordable supply near universities | Loneliness and limited daily social contact |
| Difficulty judging whether a room/host is trustworthy | Unused spare rooms |
| Hidden costs and unclear house expectations | Concern about letting a stranger into their home |
| Little social support when moving to a new city | Difficulty with technology and some everyday errands |

Existing comparable models (Nesterly in the US, Homeshare UK, European associations such as 1Toit2Ages and ensemble2générations) validate the concept in other markets. No established platform-based student–older-adult homeshare service was found in Turkey during discovery research. This indicates a gap, not proven demand.

## 3. Product principles

1. **Dignity and independence.** Older users are capable adults; no patronizing "senior mode".
2. **Nothing changes silently.** Prices, rules and assistance expectations change only through mutual acceptance.
3. **Explain, don't assert.** Every match score comes with reasons, differences and missing information.
4. **Honest trust signals.** Badges state exactly what was checked. Verification is never presented as a safety guarantee.
5. **Minimum data.** Collect only what a feature needs. No health data. No exact address in public.
6. **Not a care marketplace.** Medical, personal-care, financial-management and continuous-supervision tasks are excluded by design.
7. **Accessible by default.** WCAG 2.2 AA is a requirement, not a polish task.

## 4. Users

| Role | Description | MVP |
|---|---|---|
| Student | University student, 18+, seeking a room | ✓ |
| Host | Homeowner/resident with a spare room, 18+ (product positioned for older adults) | ✓ |
| Administrator | Operator with scoped permissions (Moderator, Trust & Safety, Super Admin) | ✓ |
| Trusted contact | Family member/trusted person helping a host, without access to private data | Future |

Personas: see discovery report §4 (fictional, to be validated with user research).

## 5. Goals and non-goals

### Goals (prototype)

- G1. A portfolio reviewer can complete the full journey (match → apply → meet → agree → live → report → resolve) using demo accounts in under 15 minutes.
- G2. The compatibility engine is deterministic, versioned, explainable and covered by automated tests.
- G3. Authorization is enforced on the backend for every resource, with automated tests for each role.
- G4. Core flows meet WCAG 2.2 AA (automated axe checks plus manual keyboard and screen-reader passes).
- G5. Documentation clearly separates implemented from planned functionality.

### Non-goals (prototype)

- Real payments, real identity/student verification, real legal contracts.
- Care services of any kind.
- Native mobile apps.
- Production launch or real user acquisition.

## 6. Assistance model

| Allowed (examples) | Excluded |
|---|---|
| Companionship, shared meals, conversation | Medical treatment, medication administration |
| Grocery shopping, small errands | Personal hygiene assistance, lifting/transferring |
| Basic technology and digital-task help | Professional nursing, emergency medical responsibility |
| Small household assistance | Financial account management, banking credentials |
| Accompanying ordinary walks | Continuous supervision, unrestricted household labor |

Rules:

- Host selects an expectation level: `COMPANIONSHIP_ONLY`, `HOURS_1_2`, `HOURS_3_4`, `HOURS_5_6` per week.
- Student declares the categories and maximum weekly hours they are comfortable with (0–6).
- The platform-wide maximum is **6 hours/week**. This is a product rule, not a legally validated threshold.
- Rent is **not** linked to assistance (ADR-0001 D1).
- Excluded categories cannot be selected, typed as free text in structured fields, or added to an agreement.

## 7. Feature overview

| Domain | Summary | Release |
|---|---|---|
| Auth & accounts | Registration, email verification, login, password reset, sessions, account deletion | MVP |
| Onboarding | Role-specific, save-and-resume, progress indicator | MVP |
| Profiles | Student and host profiles with public/private separation | MVP |
| Verification | Simulated email/identity/student verification with admin review | MVP |
| Listings | CRUD, photos with alt text, preview, moderation, status lifecycle | MVP |
| Discovery | Search by city/university, filters, sorting, list view, favorites | MVP |
| Map view, saved searches | | V1 |
| Compatibility | Two-stage engine, bands, explanations, versioning | MVP |
| Applications | State machine, host review, limits, expiry | MVP |
| Meetings | Propose/confirm/complete; no video integration | MVP (minimal) |
| Messaging | Application-gated conversations, REST + polling, blocking, reporting | MVP |
| Real-time messaging | WebSocket delivery | V1 |
| Agreements | Versioned, hashed, mutually accepted, change proposals | MVP |
| Stays | Confirmed/active/completed, move-in & move-out checklists | MVP (basic) |
| Trust & Safety | Reports, blocking, triage, admin actions, audit log | MVP |
| Notifications | In-app with deep links | MVP |
| Email notifications, preferences | | V1 |
| Reviews | Double-blind, eligibility-based | V1 |
| Localization | English and Turkish, user-selectable, complete in both (ADR-0002) | MVP |
| Payments | Displayed costs only; no processing | Future |

## 8. Success metrics

Real metrics cannot be measured in the prototype. These are **instrumented demonstration metrics** that the product can compute from seed and test data; they must be labeled "demo data" in any UI or screenshot.

| Metric | Definition |
|---|---|
| Journey completion | Share of demo applications reaching `ACCEPTED` agreements |
| Time to first match | Time from onboarding completion to first Strong/Good match view |
| Explanation coverage | Share of compatibility results with ≥3 reasons and all missing fields listed |
| Safety response | Time from report submission to first admin action (demo) |
| Estimated savings | Listing total monthly cost vs. a configurable city reference rent (clearly labeled as estimate) |

Future research metrics (post-launch, with consent and ethical review): satisfaction, stay completion rate, self-reported social connection. No clinical loneliness claims.

## 9. Risks

| Risk | Severity | Mitigation |
|---|---|---|
| Arrangement classified as domestic employment | High | D1; legal review before launch; assistance cap; excluded tasks |
| Exact address disclosure | High | D13; grid-snapped public location; distance buckets; EXIF stripping |
| Exploitation of vulnerable hosts (fraud, pressure) | High | In-message warnings for payment/IBAN requests; reporting; T&S queue |
| Over-trust in badges or scores | Medium | Exact badge wording; score disclaimers |
| Discriminatory filtering | Medium | No protected attributes in filters or scoring (D3, D8) |
| Scope creep in a solo project | High | Narrowed MVP (D2); phase gates |

## 10. Open questions (require external input)

1. Legal classification of assistance in Turkey (employment, tax, social security).
2. Whether the agreement should sit alongside a standard lease and how deposits are held.
3. Host rental-income tax obligations.
4. Safeguarding referral paths for suspected elder abuse.
5. Trademark and domain availability for "Porchlight".
