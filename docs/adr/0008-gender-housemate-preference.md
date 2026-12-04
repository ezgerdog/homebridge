# ADR-0008: Gender and an opt-in housemate gender preference

- Status: Accepted (supersedes ADR-0001 D3)
- Date: 2026-12-04

## Context

ADR-0001 D3 left gender out of the MVP, but designed the model so that a lawful, opt-in household constraint could be added later. During R6 the product owner asked for gender to be collected. Comparable homeshare programmes routinely let a householder say they would only share with, for example, a woman. For many older women living alone, that is a precondition for considering homeshare at all (docs/RESEARCH_HOMESHARE.md).

## Decision

- Students and hosts state their gender: female, male, other, or prefer not to say. Onboarding requires an answer, and "prefer not to say" is a full answer.
- Each side can state a housemate gender preference: any (the default), female or male.
- Gender is **never shown** on a profile, never used in scoring, and never available as a search filter.
- In matching (R8), the preference is an **eligibility filter in both directions**: a pair is eligible only if each person's preference accepts the other's stated gender. "Other" and "prefer not to say" match only people whose preference is "any". Ineligible pairs are hidden; nobody is told it was because of gender.
- The schema invariant test now allows exactly these two columns on the two profile tables and still rejects date of birth, religion, ethnicity, nationality and health data.

## Consequences

- This is personal data processed for a specific purpose. The privacy notice must say so, and a real launch needs legal review (KVKK and anti-discrimination rules on housing).
- Strict preferences shrink the pool, especially for people who choose "prefer not to say". The matching screen should explain "fewer results because of your housemate preference" to the person who set it.
