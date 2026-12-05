# ADR-0011: Applications, intro meetings and messaging (R9)

- Status: Accepted
- Date: 2026-12-05

## Context

R9 lets a student apply, a host respond and both get to know each other before any
agreement (R10). Most of the people on the host side are older adults, and the classic
homeshare scam is "send a deposit to reserve the room". Design choices lean toward
fewer, safer interactions.

## Decisions

1. **Apply = submit.** A student sends an application in one step (no saved drafts), with
   move-in date, length of stay, weekly hours offered and a 50–1000 character introduction.
   Guards from STATE_MACHINES §2: listing published, profile complete, at most five active
   applications (rows locked per student), one open application per listing (unique index),
   eligibility re-checked at submission (incl. housemate gender preference, ADR-0008).
2. **No messaging before the host chooses to meet.** The conversation opens only when the host
   proposes the first intro meeting (application → `INTERVIEW_REQUESTED`). Until then the host
   cannot be messaged at all. This protects hosts from unsolicited contact.
3. **Meetings.** One active meeting per application (partial unique index). Either party can
   propose a new time once meetings have started, which supersedes the active one in the same
   transaction. After the start time each side says whether it took place; both "yes" →
   `COMPLETED`, either "no" → `NOT_HELD`. The host can offer the room
   (`CONDITIONALLY_ACCEPTED`) only after a completed meeting, and to one student at a time.
4. **Safety notices, not blocking.** Messages are scanned for payment requests, phone numbers,
   links and attempts to move off the platform (`detectSafetyFlags`). Flags are stored with the
   message and shown as a notice to both people; sending is never blocked, because sharing a
   phone number after meeting is legitimate. A permanent banner warns against paying before an
   agreement. Payment and harassment reports are queued with HIGH severity.
5. **Photos between participants only.** The host sees an applicant's photo; the student sees
   the host's photo once invited to meet (`GET /applications/:id/photo`).
6. **Ending.** Withdraw (student) or decline (host, with an optional note) cancels any active
   meeting and makes the conversation read-only (the database trigger also refuses writes).
7. **Polling.** The thread polls every 8 seconds; no websockets in the demo.

## Not in this release

Expiry after 14 days without host action (needs a scheduled job), blocking a user from the UI,
the trusted-contact role (R7) and the written agreement (R10).
