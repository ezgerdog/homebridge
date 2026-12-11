# ADR-0014: Coordinator console (R11)

- Status: Accepted
- Date: 2026-12-11

## Context

Homeshare schemes keep a human in the loop: a coordinator helps older people sign up, checks
in with both housemates and handles problems (RESEARCH_HOMESHARE D5 and D6). Reports from
messages (R9) already landed in the `report` table with no one to read them.

## Decisions

1. **Coordinators are ADMIN accounts with the `COORDINATOR` admin role.** The role and its
   permissions (`reports.manage`, `checkins.view`, `hosts.assist`) are seeded by migration
   `20261211000000_coordinator_console` in the existing `admin_role` tables. A new
   `@AdminRole('COORDINATOR')` decorator is checked by the session guard; an ADMIN without
   the role gets `403 FORBIDDEN_ROLE`. There is no public sign-up: accounts are created with
   `pnpm --filter @homebridge/api coordinator:create -- <email>`, which prints a one-time link.
2. **First-password links.** A new token purpose `SET_PASSWORD` (7 days, single use) lets a
   coordinator or an assisted host choose their own password on the existing reset page
   (`?welcome=1` shows a welcome text). Using it also confirms the email address, because the
   link went to that inbox. Until then the account has an unusable random password hash.
3. **Assisted onboarding with recorded consent.** The coordinator reads a fixed consent text
   (version `2026-12`) during a call or visit, ticks that the host agreed and opens the host
   account and profile. `assisted_onboarding` stores the method, the wording version, the
   coordinator and an optional note; the audit log records `HOST_ASSISTED_CREATED` with
   `onBehalfOf`. The coordinator never sets or sees a password. Demo deployments (no email)
   also return the link to the coordinator, labelled as a prototype.
4. **Check-ins are scheduled by the database.** A trigger on `stay` creates one `check_in` per
   person at 1 week and 1, 3, 6 and 12 months after move-in (only dates before the planned
   end), moves unanswered ones when the dates change and drops them when the stay is
   cancelled. Answers are never touched. People answer due check-ins from the dashboard
   (good / fine / problem, optional note); a trusted contact with EDIT can answer for the host.
   Unanswered for more than 7 days counts as overdue.
5. **"There is a problem" opens a report.** It creates a `SUPPORT` report about the stay in
   the same transaction and links it to the check-in.
6. **Report queue follows STATE_MACHINES §7.** Ordered by severity, then age. A coordinator
   takes a report (or takes it over) before changing its status; moves outside the state
   machine return `409 REPORT_TRANSITION_NOT_ALLOWED`. Questions to the reporter and the
   closing explanation are shared with the reporter; other notes stay internal unless marked.
   The reporter sees status, shared notes and the outcome under "My reports" and can answer a
   question, which moves the report back to review. Every change writes `status_transition`
   and audit rows.

## Consequences

- Coordinators see every report and stay; there are no partner organisations or regions yet.
- No notifications by email or push: people see waiting items in the menu counts.
- Not yet: closing reports automatically after 14 days, suspending accounts from the console,
  coordinator names (the console shows their email address).
