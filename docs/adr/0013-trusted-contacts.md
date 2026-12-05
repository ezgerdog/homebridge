# ADR-0013: Trusted contacts (R7)

- Status: Accepted
- Date: 2026-12-05

## Context

Many older hosts want a son, daughter, grandchild or friend to help them use the platform
(RESEARCH_HOMESHARE D4). Sharing the host's password is the usual workaround and it hides who
did what. The helper must be able to do the paperwork but never take the decisions: who moves
in, whether a room is offered and what the agreement says are the host's alone.

## Decisions

1. **A separate account with role `CONTACT`.** The helper signs up from an invitation link and
   has their own email and password. They never become a student or host. A host can have up
   to three active or invited contacts (`MAX_CONTACTS_PER_HOST`); a contact helps one host at a
   time (unique index on the active `contact_user_id`).
2. **Invitations are links, not emails.** The host types only a name and the relationship; the
   API returns a 32-byte random token once and stores its SHA-256 hash
   (`trusted_contact.invite_token_hash`). The link expires after seven days and can be renewed
   or revoked. Wrong, used or expired links all answer `410 INVITATION_INVALID`.
3. **Acting for the host.** When a contact with an active link signs in, the session guard sets
   `userId` to the host and `role` to `HOST`, and keeps the real person in `actorId`. All
   existing host endpoints therefore work unchanged and see only the host's data.
4. **Permissions are opt-in.** Viewing is always allowed. `EDIT` allows changes (profile,
   listings, meetings, agreement drafts); `MESSAGE` allows reading and writing conversations,
   where messages are labelled with the contact's name. Any non-GET without `EDIT` returns
   `403 CONTACT_PERMISSION`.
5. **Decisions are host-only.** Endpoints marked `@HostOnly()` refuse contacts with
   `403 HOST_ONLY`: declining or offering on applications, sending, accepting, withdrawing or
   rejecting agreement versions, removing a listing, changing the profile photo, managing
   contacts and settings. The UI hides these controls and explains why.
6. **Everything is attributed.** A global interceptor runs each contact request in an
   AsyncLocalStorage context; `AuditService` records the contact as actor with
   `metadata.onBehalfOf = host`, and every successful change also writes a `CONTACT_ACTION`
   row. The host's "My contacts" page shows the last 20 actions in plain language.
7. **Revoking is immediate.** Revoking sets `REVOKED`, removes the contact from conversations
   and the next request falls back to an account with no host.

## Consequences

- No password sharing; the host can see and end help at any time.
- Host endpoints added later are protected by default (non-GET needs `EDIT`); a decision
  endpoint must remember `@HostOnly()`. The contacts API tests cover the current list.
- Turkish copy avoids name-dependent suffixes ("{host}'a") because they change with the name.
