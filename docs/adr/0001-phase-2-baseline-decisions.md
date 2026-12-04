# ADR-0001: Phase 2 Baseline Product Decisions

- **Status:** Accepted as reversible defaults — pending explicit owner review
- **Date:** 2026-12-01
- **Context:** The discovery report (Phase 1) listed eight decisions requiring owner approval. The owner asked to proceed step by step without answering them individually, so the recommended options were adopted as defaults. Each can be reversed before the related implementation phase starts.

| ID | Decision | Rationale | Reversal cost before Phase 6 |
|---|---|---|---|
| D1 | **Rent is decoupled from assistance.** Listing price is a fixed monthly amount. No discount formula, hourly rate, or price-per-assistance-hour exists anywhere in the product. Assistance is a mutually declared expectation only. | Tying rent reductions to work hours may be interpreted as in-kind payment for domestic work (Turkey: Law 5510, additional article 9). Requires legal review before any change. | Low |
| D2 | **Narrowed MVP scope** (see `MVP_SPEC.md`). Map view, reviews, saved searches, real-time WebSocket messaging, email notifications and full dark mode move to Version 1. Theme tokens exist from day one. *(Turkish translation was originally deferred here; **amended by ADR-0002**: Turkish and English both ship in the MVP.)* | One coherent end-to-end journey beats many partial features. | Low |
| D3 | _(Superseded by ADR-0008.)_ **Gender-based household preference is not available in the MVP.** Household eligibility rules are modeled as a generic `HouseholdConstraint` type so a lawful, opt-in constraint can be added after legal and ethical review. Gender never enters scoring. | Real safety need for some hosts vs. discrimination risk. Defer, but do not block it architecturally. | Low |
| D4 | **Compatibility Model v0** weights and bands as defined in `MATCHING_ENGINE_SPEC_v0.md`. Listing cards show the band label in the ring, not a percentage. | Avoid false precision; budget/availability are mostly handled by eligibility. | Low (config) |
| D5 | **The Shared Living Agreement is a structured expectations summary, not a lease.** Any tenancy contract is out of scope for the prototype and requires jurisdiction-specific legal review. | Avoid presenting prototype content as a validated legal contract. | Low |
| D6 | **Technical refinements:** single Next.js app with route groups; shared Zod schemas; database-backed opaque sessions in httpOnly cookies; PostgreSQL exclusion constraint via raw SQL migration; REST polling for messages in MVP; no Redis/BullMQ/Socket.IO until required. | Simplicity, shared contracts, security. | Medium after Phase 5 |
| D7 | **Body font:** Atkinson Hyperlegible Next (fallback: Inter). **Honey `#F4A94E` is an accent/background color only**, never text or a sole UI indicator on white (contrast 1.98:1). A darker `honey-700` token will be derived in Phase 3. | Measured WCAG contrast. | Low |
| D8 | **All users must be 18+.** Hosts have no minimum age gate; the product is positioned for older adults, but age is optional, private by default, and never scored. | Legal capacity; avoid age-based discrimination. | Low |

## Additional defaults introduced while writing the requirements

| ID | Decision |
|---|---|
| D9 | Messaging opens only when a student submits an application. Hosts cannot initiate conversations with students who have not applied. |
| D10 | A student may hold at most **5 active applications**. An application with no host action for **14 days** becomes `EXPIRED`. |
| D11 | At most **one `CONDITIONALLY_ACCEPTED` application per listing** at a time (partial unique index). |
| D12 | A completed introductory meeting is required before conditional acceptance. Safety guidance recommends a first meeting in a public place or with a trusted person present. |
| D13 | The exact address is revealed to the student only when the agreement reaches `ACCEPTED`. Before that, only an approximate area (snapped to a ~500 m grid) and a distance bucket are shown. |
| D14 | MVP: one listing = one room = at most one confirmed/active stay at a time. |
| D15 | Simulated verification is labeled "Demo verification" in every UI surface. No real identity documents are collected. |

## Consequences

Requirements documents in `docs/` assume these defaults. If the owner changes one, the affected sections are listed in `STATUS.md` → "Decision impact map".
