# ADR-0010: Listings, search and matching in the first release (R8)

- Status: Accepted
- Date: 2026-12-05

## Context

R8 makes the product usable end to end: hosts describe a room, students see suitable
homes with the reasons they fit. The compatibility engine (`packages/matching`) already
existed; R8 connects it to real data. Several product decisions had to be made.

## Decisions

1. **Drafts.** Hosts fill the listing in five short steps and may stop at any point, so a
   `DRAFT` may lack rent and an availability date (migration `20261205000000_listing_drafts`).
   Leaving `DRAFT` requires both again (CHECK `listing_submitted_is_complete`). Derived columns
   (total monthly cost, assistance level, public location) are computed in the same `UPDATE`
   so the schema's CHECKs always see consistent values.
2. **Location without addresses.** A listing stores its Istanbul district. Its public
   location is the district's approximate centre (`ISTANBUL_DISTRICTS` in `packages/shared`),
   which is enough to estimate the distance to a student's university for the commute score.
   No street address is collected in R8; `listing_private_location` stays unused until
   stays are arranged.
3. **Review.** Submitting moves a listing to `PENDING_REVIEW`, as `STATE_MACHINES.md` says.
   There is no moderator console yet (R11), so public demo deployments set
   `DEMO_AUTO_APPROVE_LISTINGS=true`, which approves at once and records the system
   transition with reason `DEMO_AUTO_APPROVED`. Editing a published listing sends it back
   through review.
4. **Housemate gender preference** (ADR-0008) is applied in the API, in both directions,
   before the engine runs. The engine still has no gender input. Students never see a host's
   gender; a listing excluded this way returns 404 on direct access.
5. **Ineligible listings are hidden, but counted.** Search lists only eligible listings and
   reports how many others matched the filters but conflict with a must-have, grouped by
   reason ("3 hidden: smoking, help hours"). This keeps the list honest without showing homes
   the student cannot take.
6. **Ranking.** "Best match" uses `rankByBestMatch` (band, then score). Students can sort by
   price or newest instead. Without a completed profile no score is computed and listings are
   shown newest first with a prompt to finish the profile.
7. **Demo content.** `packages/db/seed/demo-listings.sql` adds six fictional listings with
   hosts who cannot sign in. All rows are `is_demo = true` and labelled "Example listing".

## Consequences

- Students can browse and compare; applying and messaging come with R9 (the button is shown
  disabled with an explanation).
- Results are computed per request (no use of `compatibility_result` yet). With the demo's
  data volume this is cheap; caching is a later optimisation.
- Listing photos are not part of R8.
