# ADR-0012: Shared Living Agreement v2 (R10)

- Status: Accepted
- Date: 2026-12-05

## Context

After an intro meeting the host can offer the room. Both people then need a written
agreement they can read, change and print; many hosts prefer paper. The data model already
had immutable, hashed versions and acceptances bound to a hash (ADR-0001, ADR-0004). R10 adds
the content, the flow and the screens.

## Decisions

1. **Draft on offer.** Offering the room creates the agreement in `DRAFT` in the same
   transaction, prefilled from the application and listing (dates, money, help, rules).
   While drafting, the editable terms live in `agreement.draft_terms` (migration
   `20261205010000_agreement_drafts`); the student does not see them.
2. **Content = terms + server facts + pinned clauses.** A version stores the editable terms
   (dates, money, help, house rules, shared spaces, notes), facts filled in by the server
   (parties, home, planned end, notice periods) and the list of fixed clauses with
   `clausesVersion`. Clause wording (privacy, absences, no care work, gifts and wills, money
   and cards, insurance, problems, reviews, changes, ending) lives in the translations under
   that version, so the hash pins which wording was accepted. Changing the wording requires a
   new `clausesVersion`.
3. **Acceptance is bound to what was read.** The client sends the version id and its content
   hash; a stale or wrong hash returns `VERSION_CHANGED` (and the FK on
   `agreement_acceptance` would refuse it anyway). Proposing counts as the proposer's
   acceptance. The student must tick "I have read the whole agreement" before accepting.
4. **First acceptance, one transaction:** application → `ACCEPTED`, listing → `RESERVED`, a
   `CONFIRMED` stay with the agreed dates (exclusion constraints prevent overlapping stays:
   `STAY_OVERLAP`), every other open application for the listing → `CANCELLED` with its
   meeting cancelled and conversation closed.
5. **Who walks away decides.** Student declines → application `WITHDRAWN`; host withdraws →
   application `REJECTED` (STATE_MACHINES §4 updated accordingly).
6. **Changes.** After acceptance either person proposes a new version; the other accepts (it
   comes into force, stay dates follow) or rejects (the previous version stays in force). The
   screen highlights changed terms (`changedTerms`). Identical proposals are refused
   (`NO_CHANGES`).
7. **Guards from the research (RESEARCH_HOMESHARE D2, D3, D9):** help hours ≤ the listing's
   request ≤ 6, only the non-care categories, deposit ≤ three months' rent (TBK art. 342),
   trial period 7/14/28/42 days with 7 days' notice during the trial and 30 after.
8. **Printable view** in large type with acceptances, timestamps, the SHA-256 fingerprint and
   blank signature lines; the browser's "Save as PDF" produces a file.
9. **Not legal advice.** Every screen and the printout say the document is a prototype that
   must be reviewed by a lawyer before real use.

## Not in this release

Move-in and move-out checklists, the trial-end review and check-ins (D6), ending a stay,
trusted contacts (R7) and coordinator sign-off (R11).
