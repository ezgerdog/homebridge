-- Porchlight — trusted contacts ("yakın", R7, ADR-0013, RESEARCH_HOMESHARE D4).
--
-- A family member or friend helps an older host. They sign in with their own CONTACT
-- account and act on the host's behalf within the permissions the host gave. Decisions
-- (accepting or declining an application, offering the room, any agreement acceptance)
-- stay with the host; the API enforces this and the audit log records who acted.

ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'CONTACT';

CREATE TYPE trusted_contact_status AS ENUM ('INVITED', 'ACTIVE', 'REVOKED');
CREATE TYPE contact_permission AS ENUM ('EDIT', 'MESSAGE');
CREATE TYPE contact_relationship AS ENUM (
  'CHILD', 'GRANDCHILD', 'SIBLING', 'OTHER_RELATIVE', 'FRIEND', 'NEIGHBOUR', 'OTHER'
);

CREATE TABLE trusted_contact (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  host_id           uuid NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
  contact_user_id   uuid REFERENCES app_user (id) ON DELETE CASCADE,
  contact_name      varchar(60) NOT NULL CHECK (length(btrim(contact_name)) > 0),
  relationship      contact_relationship NOT NULL,
  permissions       contact_permission[] NOT NULL DEFAULT '{}',
  status            trusted_contact_status NOT NULL DEFAULT 'INVITED',
  -- Only the SHA-256 of the invitation token is stored; the link is shown to the host once.
  invite_token_hash char(64) UNIQUE CHECK (invite_token_hash ~ '^[0-9a-f]{64}$'),
  invite_expires_at timestamptz,
  invited_at        timestamptz NOT NULL DEFAULT now(),
  accepted_at       timestamptz,
  revoked_at        timestamptz,
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT trusted_contact_not_self CHECK (host_id IS DISTINCT FROM contact_user_id),
  CONSTRAINT trusted_contact_active_has_user CHECK (status <> 'ACTIVE' OR contact_user_id IS NOT NULL),
  CONSTRAINT trusted_contact_invite_complete CHECK (
    status <> 'INVITED' OR (invite_token_hash IS NOT NULL AND invite_expires_at IS NOT NULL)
  )
);

-- In this version a contact helps one host at a time.
CREATE UNIQUE INDEX trusted_contact_one_active_per_contact
  ON trusted_contact (contact_user_id) WHERE status = 'ACTIVE';
CREATE INDEX trusted_contact_host_idx ON trusted_contact (host_id);
