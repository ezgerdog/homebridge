-- HomeBridge — initial schema (R2)
--
-- Source of truth for the MVP data model. Written by hand because several invariants
-- cannot be expressed in schema.prisma: the stay exclusion constraints, partial unique
-- indexes, CHECK constraints, append-only tables and cross-table triggers.
-- See docs/DATA_MODEL.md and docs/adr/0004-data-layer.md.
--
-- Conventions: snake_case, singular table names, uuid primary keys (gen_random_uuid()),
-- timestamptz everywhere, money as whole currency units in integer columns.

CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- ---------------------------------------------------------------------------
-- Domains and enums
-- ---------------------------------------------------------------------------

CREATE DOMAIN likert AS smallint CHECK (VALUE BETWEEN 1 AND 5);

CREATE TYPE user_role AS ENUM ('STUDENT', 'HOST', 'ADMIN');
CREATE TYPE user_status AS ENUM ('PENDING_EMAIL', 'ACTIVE', 'SUSPENDED', 'DELETED');
CREATE TYPE locale AS ENUM ('en', 'tr');
CREATE TYPE token_purpose AS ENUM ('VERIFY_EMAIL', 'RESET_PASSWORD');

CREATE TYPE smoking_preference AS ENUM ('NEVER', 'OUTSIDE_OK', 'ANY');
CREATE TYPE pets_preference AS ENUM ('NONE', 'OK');
CREATE TYPE household_smoking AS ENUM ('NONE', 'OUTSIDE', 'INSIDE');

CREATE TYPE assistance_category AS ENUM (
  'COMPANIONSHIP', 'SHARED_MEALS', 'GROCERY_SHOPPING', 'ERRANDS', 'TECH_HELP', 'LIGHT_HOUSEHOLD', 'WALKS'
);
CREATE TYPE assistance_level AS ENUM ('COMPANIONSHIP_ONLY', 'HOURS_1_2', 'HOURS_3_4', 'HOURS_5_6');
CREATE TYPE house_rule AS ENUM (
  'QUIET_AFTER_22', 'NO_OVERNIGHT_GUESTS', 'GUESTS_WEEKENDS_ONLY', 'SHARED_CLEANING_ROTA', 'KITCHEN_HOURS', 'NO_SHOES_INDOORS'
);

CREATE TYPE room_type AS ENUM ('SINGLE_ROOM', 'DOUBLE_ROOM', 'ROOM_WITH_LIVING_AREA');
CREATE TYPE amenity AS ENUM (
  'WIFI', 'WASHING_MACHINE', 'DISHWASHER', 'HEATING', 'AIR_CONDITIONING', 'DESK', 'BALCONY', 'ELEVATOR'
);
CREATE TYPE accessibility_feature AS ENUM (
  'STEP_FREE_ENTRANCE', 'ELEVATOR_ACCESS', 'GROUND_FLOOR_ROOM', 'GRAB_RAILS', 'WIDE_DOORWAYS'
);
CREATE TYPE listing_status AS ENUM (
  'DRAFT', 'PENDING_REVIEW', 'PUBLISHED', 'PAUSED', 'RESERVED', 'OCCUPIED', 'ARCHIVED', 'REJECTED'
);

CREATE TYPE match_band AS ENUM ('STRONG', 'GOOD', 'MODERATE', 'LIMITED', 'INSUFFICIENT_INFORMATION');

CREATE TYPE application_status AS ENUM (
  'DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'INTERVIEW_REQUESTED', 'CONDITIONALLY_ACCEPTED',
  'ACCEPTED', 'REJECTED', 'WITHDRAWN', 'EXPIRED', 'CANCELLED'
);
CREATE TYPE meeting_status AS ENUM (
  'PROPOSED', 'CONFIRMED', 'DECLINED', 'CANCELLED', 'SUPERSEDED', 'COMPLETED', 'NOT_HELD'
);
CREATE TYPE meeting_format AS ENUM ('IN_PERSON', 'PHONE', 'VIDEO');

CREATE TYPE agreement_status AS ENUM (
  'DRAFT', 'PROPOSED', 'ACCEPTED', 'CHANGE_PROPOSED', 'DECLINED', 'WITHDRAWN', 'ENDED'
);
CREATE TYPE stay_status AS ENUM ('CONFIRMED', 'ACTIVE', 'ENDING', 'COMPLETED', 'CANCELLED');
CREATE TYPE stay_end_reason AS ENUM ('NATURAL', 'EARLY_MUTUAL', 'EARLY_UNILATERAL', 'PLATFORM_ACTION');
CREATE TYPE checklist_kind AS ENUM ('MOVE_IN', 'MOVE_OUT');

CREATE TYPE verification_type AS ENUM ('EMAIL', 'IDENTITY_DEMO', 'STUDENT_STATUS_DEMO');
CREATE TYPE verification_status AS ENUM (
  'PENDING', 'UNDER_REVIEW', 'VERIFIED', 'REJECTED', 'INFO_REQUIRED', 'EXPIRED'
);

CREATE TYPE report_subject AS ENUM ('USER', 'LISTING', 'MESSAGE', 'AGREEMENT', 'STAY');
CREATE TYPE report_category AS ENUM (
  'HARASSMENT', 'INAPPROPRIATE_ASSISTANCE_REQUEST', 'PRIVACY_VIOLATION', 'MISLEADING_LISTING',
  'PAYMENT_ISSUE', 'HOUSEHOLD_CONFLICT', 'AGREEMENT_DISPUTE', 'UNSAFE_CONDITIONS',
  'SUSPICIOUS_BEHAVIOR', 'SUPPORT', 'OTHER'
);
CREATE TYPE report_severity AS ENUM ('URGENT', 'HIGH', 'NORMAL');
CREATE TYPE report_status AS ENUM (
  'SUBMITTED', 'ASSIGNED', 'UNDER_REVIEW', 'INFO_REQUESTED', 'ACTION_TAKEN', 'RESOLVED', 'CLOSED'
);

-- ---------------------------------------------------------------------------
-- Shared trigger functions
-- ---------------------------------------------------------------------------

-- Append-only / immutable tables.
CREATE FUNCTION hb_forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'hb_immutable: % on % is not allowed', TG_OP, TG_TABLE_NAME
    USING ERRCODE = 'restrict_violation';
END;
$$;

-- ---------------------------------------------------------------------------
-- Identity and access
-- ---------------------------------------------------------------------------

CREATE TABLE app_user (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email             citext NOT NULL UNIQUE,
  password_hash     text,
  role              user_role NOT NULL,
  status            user_status NOT NULL DEFAULT 'PENDING_EMAIL',
  locale            locale NOT NULL DEFAULT 'en',
  -- 18+ is confirmed at registration; no date of birth is stored (data minimization).
  age_confirmed_at  timestamptz NOT NULL,
  email_verified_at timestamptz,
  is_demo           boolean NOT NULL DEFAULT false,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  deleted_at        timestamptz,
  CONSTRAINT app_user_email_format CHECK (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  CONSTRAINT app_user_deleted_consistent CHECK ((status = 'DELETED') = (deleted_at IS NOT NULL)),
  CONSTRAINT app_user_password_unless_deleted CHECK (status = 'DELETED' OR password_hash IS NOT NULL),
  CONSTRAINT app_user_active_needs_verified_email CHECK (status <> 'ACTIVE' OR email_verified_at IS NOT NULL)
);

CREATE TABLE session (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
  -- SHA-256 of the opaque token; the token itself is never stored.
  token_hash   char(64) NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  user_agent   varchar(256),
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  CHECK (expires_at > created_at)
);
CREATE INDEX session_user_idx ON session (user_id);

CREATE TABLE email_token (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
  purpose    token_purpose NOT NULL,
  token_hash char(64) NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  CHECK (expires_at > created_at)
);
CREATE INDEX email_token_user_idx ON email_token (user_id, purpose);

CREATE TABLE admin_role (
  key         varchar(40) PRIMARY KEY,
  description text NOT NULL
);

CREATE TABLE admin_permission (
  key         varchar(60) PRIMARY KEY,
  description text NOT NULL
);

CREATE TABLE admin_role_permission (
  role_key       varchar(40) NOT NULL REFERENCES admin_role (key) ON DELETE CASCADE,
  permission_key varchar(60) NOT NULL REFERENCES admin_permission (key) ON DELETE CASCADE,
  PRIMARY KEY (role_key, permission_key)
);

CREATE TABLE user_admin_role (
  user_id    uuid NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
  role_key   varchar(40) NOT NULL REFERENCES admin_role (key) ON DELETE RESTRICT,
  granted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, role_key)
);

-- A profile or admin role must match the user's role.
CREATE FUNCTION hb_check_user_role() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  expected user_role := TG_ARGV[0]::user_role;
  actual   user_role;
BEGIN
  SELECT role INTO actual FROM app_user WHERE id = NEW.user_id;
  IF actual IS DISTINCT FROM expected THEN
    RAISE EXCEPTION 'hb_role_mismatch: % requires role %, user has %', TG_TABLE_NAME, expected, actual
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER user_admin_role_requires_admin
  BEFORE INSERT OR UPDATE ON user_admin_role
  FOR EACH ROW EXECUTE FUNCTION hb_check_user_role('ADMIN');

-- ---------------------------------------------------------------------------
-- Reference data and profiles
-- ---------------------------------------------------------------------------

CREATE TABLE university (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name_en    varchar(160) NOT NULL,
  name_tr    varchar(160) NOT NULL,
  city       varchar(80) NOT NULL,
  lat        numeric(9, 6) NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng        numeric(9, 6) NOT NULL CHECK (lng BETWEEN -180 AND 180),
  is_demo    boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (name_en, city)
);

CREATE TABLE student_profile (
  user_id                   uuid PRIMARY KEY REFERENCES app_user (id) ON DELETE CASCADE,
  display_name              varchar(60) NOT NULL CHECK (char_length(btrim(display_name)) >= 1),
  bio                       varchar(600),
  photo_key                 text,
  university_id             uuid REFERENCES university (id) ON DELETE SET NULL,
  field_of_study            varchar(100),
  languages                 text[] NOT NULL DEFAULT '{}',
  budget_max                integer CHECK (budget_max >= 0),
  budget_mandatory          boolean NOT NULL DEFAULT false,
  move_in                   date,
  desired_months            smallint CHECK (desired_months BETWEEN 1 AND 36),
  sleep_schedule            likert,
  noise_level               likert,
  guest_frequency           likert,
  tidiness                  likert,
  interaction_level         likert,
  shared_meals              likert,
  assistance_max_hours      smallint CHECK (assistance_max_hours BETWEEN 0 AND 6),
  assistance_categories     assistance_category[] NOT NULL DEFAULT '{}',
  smoking_preference        smoking_preference NOT NULL DEFAULT 'NEVER',
  pets_preference           pets_preference NOT NULL DEFAULT 'OK',
  preferred_commute_minutes smallint CHECK (preferred_commute_minutes BETWEEN 1 AND 240),
  -- Incremented on every change that affects matching; part of the compatibility cache key.
  version                   integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  onboarding_step           smallint NOT NULL DEFAULT 0 CHECK (onboarding_step >= 0),
  onboarding_completed_at   timestamptz,
  created_at                timestamptz NOT NULL DEFAULT now(),
  updated_at                timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT student_budget_mandatory_needs_amount CHECK (NOT budget_mandatory OR budget_max IS NOT NULL),
  CONSTRAINT student_dates_together CHECK ((move_in IS NULL) = (desired_months IS NULL))
);

CREATE TRIGGER student_profile_requires_student
  BEFORE INSERT OR UPDATE OF user_id ON student_profile
  FOR EACH ROW EXECUTE FUNCTION hb_check_user_role('STUDENT');

CREATE TABLE student_rule_answer (
  student_id uuid NOT NULL REFERENCES student_profile (user_id) ON DELETE CASCADE,
  rule       house_rule NOT NULL,
  accepted   boolean NOT NULL,
  PRIMARY KEY (student_id, rule)
);

CREATE TABLE host_profile (
  user_id                 uuid PRIMARY KEY REFERENCES app_user (id) ON DELETE CASCADE,
  display_name            varchar(60) NOT NULL CHECK (char_length(btrim(display_name)) >= 1),
  bio                     varchar(600),
  photo_key               text,
  general_area            varchar(120),
  languages               text[] NOT NULL DEFAULT '{}',
  household_description   varchar(600),
  version                 integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  onboarding_step         smallint NOT NULL DEFAULT 0 CHECK (onboarding_step >= 0),
  onboarding_completed_at timestamptz,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER host_profile_requires_host
  BEFORE INSERT OR UPDATE OF user_id ON host_profile
  FOR EACH ROW EXECUTE FUNCTION hb_check_user_role('HOST');

-- ---------------------------------------------------------------------------
-- Listings
-- ---------------------------------------------------------------------------

CREATE TABLE listing (
  id                          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  host_id                     uuid NOT NULL REFERENCES host_profile (user_id) ON DELETE RESTRICT,
  status                      listing_status NOT NULL DEFAULT 'DRAFT',
  suspended                   boolean NOT NULL DEFAULT false,
  title                       varchar(120) NOT NULL,
  description                 varchar(4000),
  city                        varchar(80) NOT NULL,
  district                    varchar(80),
  room_type                   room_type NOT NULL DEFAULT 'SINGLE_ROOM',
  furnished                   boolean NOT NULL DEFAULT true,
  private_bathroom            boolean NOT NULL DEFAULT false,
  kitchen_access              boolean NOT NULL DEFAULT true,
  amenities                   amenity[] NOT NULL DEFAULT '{}',
  accessibility_features      accessibility_feature[] NOT NULL DEFAULT '{}',
  currency                    char(3) NOT NULL DEFAULT 'TRY' CHECK (currency ~ '^[A-Z]{3}$'),
  rent_monthly                integer NOT NULL CHECK (rent_monthly >= 0),
  utilities_included          boolean NOT NULL DEFAULT false,
  utilities_estimate          integer NOT NULL DEFAULT 0 CHECK (utilities_estimate >= 0),
  other_monthly_charges       integer NOT NULL DEFAULT 0 CHECK (other_monthly_charges >= 0),
  -- Stored for indexing/sorting; must always equal the sum of its parts.
  total_monthly_cost          integer NOT NULL,
  deposit_amount              integer NOT NULL DEFAULT 0 CHECK (deposit_amount >= 0),
  smoking_in_household        household_smoking NOT NULL DEFAULT 'NONE',
  pets_in_household           boolean NOT NULL DEFAULT false,
  household_sleep_schedule    likert,
  household_noise_level       likert,
  household_guest_frequency   likert,
  household_tidiness          likert,
  household_interaction_level likert,
  household_shared_meals      likert,
  requested_assistance_level  assistance_level NOT NULL DEFAULT 'COMPANIONSHIP_ONLY',
  requested_hours             smallint NOT NULL DEFAULT 0,
  requested_categories        assistance_category[] NOT NULL DEFAULT '{}',
  available_from              date NOT NULL,
  available_to                date,
  min_months                  smallint NOT NULL DEFAULT 1 CHECK (min_months >= 0),
  max_months                  smallint,
  -- Grid-snapped public location (~500 m). The exact location lives in listing_private_location.
  public_lat                  numeric(8, 5) CHECK (public_lat BETWEEN -90 AND 90),
  public_lng                  numeric(8, 5) CHECK (public_lng BETWEEN -180 AND 180),
  version                     integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  published_at                timestamptz,
  is_demo                     boolean NOT NULL DEFAULT false,
  created_at                  timestamptz NOT NULL DEFAULT now(),
  updated_at                  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT listing_total_cost_consistent CHECK (
    total_monthly_cost = rent_monthly + other_monthly_charges
      + CASE WHEN utilities_included THEN 0 ELSE utilities_estimate END
  ),
  CONSTRAINT listing_assistance_hours_match_level CHECK (
    (requested_assistance_level = 'COMPANIONSHIP_ONLY' AND requested_hours = 0)
    OR (requested_assistance_level = 'HOURS_1_2' AND requested_hours BETWEEN 1 AND 2)
    OR (requested_assistance_level = 'HOURS_3_4' AND requested_hours BETWEEN 3 AND 4)
    OR (requested_assistance_level = 'HOURS_5_6' AND requested_hours BETWEEN 5 AND 6)
  ),
  CONSTRAINT listing_assistance_categories_match_hours CHECK (
    (requested_hours = 0) = (cardinality(requested_categories) = 0)
  ),
  CONSTRAINT listing_availability_order CHECK (available_to IS NULL OR available_to >= available_from),
  CONSTRAINT listing_max_months_valid CHECK (max_months IS NULL OR max_months >= GREATEST(1, min_months)),
  CONSTRAINT listing_public_location_together CHECK ((public_lat IS NULL) = (public_lng IS NULL)),
  CONSTRAINT listing_published_has_timestamp CHECK (status <> 'PUBLISHED' OR published_at IS NOT NULL),
  CONSTRAINT listing_published_has_location CHECK (status <> 'PUBLISHED' OR public_lat IS NOT NULL),
  CONSTRAINT listing_suspended_not_visible CHECK (NOT suspended OR status IN ('PAUSED', 'ARCHIVED'))
);
CREATE INDEX listing_host_idx ON listing (host_id);
CREATE INDEX listing_search_idx ON listing (city, total_monthly_cost) WHERE status = 'PUBLISHED';

CREATE TABLE listing_private_location (
  listing_id         uuid PRIMARY KEY REFERENCES listing (id) ON DELETE CASCADE,
  -- Encrypted in the application (AES-256-GCM) before it reaches the database.
  address_ciphertext text NOT NULL,
  exact_lat          numeric(9, 6) NOT NULL CHECK (exact_lat BETWEEN -90 AND 90),
  exact_lng          numeric(9, 6) NOT NULL CHECK (exact_lng BETWEEN -180 AND 180),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE listing_photo (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id  uuid NOT NULL REFERENCES listing (id) ON DELETE CASCADE,
  storage_key text NOT NULL UNIQUE,
  alt_text    varchar(250) NOT NULL CHECK (char_length(btrim(alt_text)) >= 10),
  position    smallint NOT NULL CHECK (position >= 0),
  width       integer CHECK (width > 0),
  height      integer CHECK (height > 0),
  created_at  timestamptz NOT NULL DEFAULT now(),
  -- Deferrable so photos can be reordered inside one transaction.
  CONSTRAINT listing_photo_position_unique UNIQUE (listing_id, position) DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE listing_rule (
  listing_id uuid NOT NULL REFERENCES listing (id) ON DELETE CASCADE,
  rule       house_rule NOT NULL,
  mandatory  boolean NOT NULL DEFAULT false,
  PRIMARY KEY (listing_id, rule)
);

CREATE TABLE favorite (
  student_id uuid NOT NULL REFERENCES student_profile (user_id) ON DELETE CASCADE,
  listing_id uuid NOT NULL REFERENCES listing (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (student_id, listing_id)
);

-- ---------------------------------------------------------------------------
-- Compatibility (cache of packages/matching results)
-- ---------------------------------------------------------------------------

CREATE TABLE compatibility_model_version (
  version    varchar(40) PRIMARY KEY,
  config     jsonb NOT NULL,
  is_active  boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX compatibility_model_single_active ON compatibility_model_version (is_active) WHERE is_active;

CREATE TABLE compatibility_result (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id              uuid NOT NULL REFERENCES student_profile (user_id) ON DELETE CASCADE,
  listing_id              uuid NOT NULL REFERENCES listing (id) ON DELETE CASCADE,
  student_profile_version integer NOT NULL,
  listing_version         integer NOT NULL,
  model_version           varchar(40) NOT NULL REFERENCES compatibility_model_version (version),
  distance_bucket         smallint,
  eligible                boolean NOT NULL,
  band                    match_band,
  score                   numeric(5, 4) CHECK (score BETWEEN 0 AND 1),
  confidence              numeric(5, 4) CHECK (confidence BETWEEN 0 AND 1),
  result                  jsonb NOT NULL,
  computed_at             timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT compatibility_ineligible_unscored CHECK (eligible OR (score IS NULL AND band IS NULL)),
  CONSTRAINT compatibility_result_cache_key UNIQUE NULLS NOT DISTINCT (
    student_id, listing_id, student_profile_version, listing_version, model_version, distance_bucket
  )
);

-- ---------------------------------------------------------------------------
-- Applications, meetings, status history
-- ---------------------------------------------------------------------------

CREATE TABLE application (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id          uuid NOT NULL REFERENCES listing (id) ON DELETE RESTRICT,
  student_id          uuid NOT NULL REFERENCES student_profile (user_id) ON DELETE RESTRICT,
  status              application_status NOT NULL DEFAULT 'DRAFT',
  move_in             date,
  desired_months      smallint CHECK (desired_months BETWEEN 1 AND 36),
  intro_message       varchar(1000),
  offered_hours       smallint CHECK (offered_hours BETWEEN 0 AND 6),
  submitted_at        timestamptz,
  last_host_action_at timestamptz,
  decided_at          timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT application_submitted_complete CHECK (
    status = 'DRAFT' OR (
      submitted_at IS NOT NULL AND move_in IS NOT NULL AND desired_months IS NOT NULL
      AND offered_hours IS NOT NULL AND char_length(btrim(intro_message)) BETWEEN 50 AND 1000
    )
  )
);
-- One open application per student per listing.
CREATE UNIQUE INDEX application_one_open_per_listing ON application (student_id, listing_id)
  WHERE status IN ('DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'INTERVIEW_REQUESTED', 'CONDITIONALLY_ACCEPTED');
-- At most one conditional acceptance per listing (STATE_MACHINES §2, ADR-0001 D11).
CREATE UNIQUE INDEX application_one_conditional_per_listing ON application (listing_id)
  WHERE status = 'CONDITIONALLY_ACCEPTED';
CREATE INDEX application_listing_status_idx ON application (listing_id, status);
CREATE INDEX application_student_status_idx ON application (student_id, status);

-- Polymorphic, append-only history for every state machine (listing, application, meeting,
-- agreement, stay, verification, report). Trade-off: no FK to the entity, in exchange for one
-- consistent audit trail; see ADR-0004.
CREATE TABLE status_transition (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  entity_type varchar(20) NOT NULL CHECK (
    entity_type IN ('LISTING', 'APPLICATION', 'MEETING', 'AGREEMENT', 'STAY', 'VERIFICATION', 'REPORT')
  ),
  entity_id   uuid NOT NULL,
  from_status varchar(30),
  to_status   varchar(30) NOT NULL,
  actor_id    uuid REFERENCES app_user (id) ON DELETE SET NULL,
  reason      varchar(500),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX status_transition_entity_idx ON status_transition (entity_type, entity_id, created_at);
CREATE TRIGGER status_transition_append_only
  BEFORE UPDATE OR DELETE ON status_transition
  FOR EACH ROW EXECUTE FUNCTION hb_forbid_change();

CREATE TABLE meeting (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id         uuid NOT NULL REFERENCES application (id) ON DELETE CASCADE,
  proposed_by            uuid NOT NULL REFERENCES app_user (id),
  starts_at              timestamptz NOT NULL,
  format                 meeting_format NOT NULL,
  location_text          varchar(300),
  status                 meeting_status NOT NULL DEFAULT 'PROPOSED',
  -- Deferred so a reschedule can point the old meeting at the new one inside one transaction.
  superseded_by          uuid REFERENCES meeting (id) DEFERRABLE INITIALLY DEFERRED,
  student_confirmed_held boolean,
  host_confirmed_held    boolean,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT meeting_completed_confirmed_by_both CHECK (
    status <> 'COMPLETED' OR (student_confirmed_held IS TRUE AND host_confirmed_held IS TRUE)
  ),
  CONSTRAINT meeting_superseded_has_successor CHECK (status <> 'SUPERSEDED' OR superseded_by IS NOT NULL)
);
CREATE UNIQUE INDEX meeting_one_active_per_application ON meeting (application_id)
  WHERE status IN ('PROPOSED', 'CONFIRMED');

-- ---------------------------------------------------------------------------
-- Messaging and blocking
-- ---------------------------------------------------------------------------

CREATE TABLE user_block (
  blocker_id uuid NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
  blocked_id uuid NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);
CREATE INDEX user_block_blocked_idx ON user_block (blocked_id);

-- Messaging opens only when a student applies (ADR-0001 D9): one conversation per application.
CREATE TABLE conversation (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL UNIQUE REFERENCES application (id) ON DELETE CASCADE,
  created_at     timestamptz NOT NULL DEFAULT now(),
  closed_at      timestamptz
);

CREATE TABLE conversation_participant (
  conversation_id uuid NOT NULL REFERENCES conversation (id) ON DELETE CASCADE,
  user_id         uuid NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
  last_read_at    timestamptz,
  PRIMARY KEY (conversation_id, user_id)
);

CREATE TABLE message (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES conversation (id) ON DELETE CASCADE,
  sender_id       uuid NOT NULL REFERENCES app_user (id),
  body            varchar(2000) NOT NULL CHECK (char_length(btrim(body)) >= 1),
  -- e.g. {PAYMENT_REQUEST, PHONE_NUMBER}; drives the in-conversation safety notice.
  safety_flags    text[] NOT NULL DEFAULT '{}',
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX message_conversation_idx ON message (conversation_id, created_at, id);

-- Defense in depth for messaging: sender must be a participant, the conversation must be open,
-- and no block may exist between the sender and any other participant.
CREATE FUNCTION hb_check_message_allowed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM conversation_participant
    WHERE conversation_id = NEW.conversation_id AND user_id = NEW.sender_id
  ) THEN
    RAISE EXCEPTION 'hb_not_participant: sender is not part of this conversation'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF EXISTS (SELECT 1 FROM conversation WHERE id = NEW.conversation_id AND closed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'hb_conversation_closed: conversation is read-only'
      USING ERRCODE = 'restrict_violation';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM conversation_participant p
    JOIN user_block b
      ON (b.blocker_id = NEW.sender_id AND b.blocked_id = p.user_id)
      OR (b.blocker_id = p.user_id AND b.blocked_id = NEW.sender_id)
    WHERE p.conversation_id = NEW.conversation_id AND p.user_id <> NEW.sender_id
  ) THEN
    RAISE EXCEPTION 'hb_blocked: a block exists between the participants'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER message_allowed
  BEFORE INSERT ON message
  FOR EACH ROW EXECUTE FUNCTION hb_check_message_allowed();

CREATE TRIGGER message_immutable
  BEFORE UPDATE ON message
  FOR EACH ROW EXECUTE FUNCTION hb_forbid_change();

-- ---------------------------------------------------------------------------
-- Shared Living Agreement
-- ---------------------------------------------------------------------------

CREATE TABLE agreement (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id      uuid NOT NULL UNIQUE REFERENCES application (id) ON DELETE RESTRICT,
  listing_id          uuid NOT NULL REFERENCES listing (id) ON DELETE RESTRICT,
  student_id          uuid NOT NULL REFERENCES student_profile (user_id) ON DELETE RESTRICT,
  host_id             uuid NOT NULL REFERENCES host_profile (user_id) ON DELETE RESTRICT,
  status              agreement_status NOT NULL DEFAULT 'DRAFT',
  in_force_version_id uuid,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT agreement_accepted_has_version CHECK (
    status NOT IN ('ACCEPTED', 'CHANGE_PROPOSED', 'ENDED') OR in_force_version_id IS NOT NULL
  )
);

CREATE TABLE agreement_version (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agreement_id   uuid NOT NULL REFERENCES agreement (id) ON DELETE RESTRICT,
  version_number integer NOT NULL CHECK (version_number >= 1),
  content        jsonb NOT NULL,
  -- Computed by trigger from the stored jsonb; clients cannot supply their own hash.
  content_hash   char(64) NOT NULL CHECK (content_hash ~ '^[0-9a-f]{64}$'),
  proposed_by    uuid NOT NULL REFERENCES app_user (id),
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (agreement_id, version_number),
  -- Target for the acceptance FK, which binds an acceptance to the exact content.
  UNIQUE (id, content_hash),
  CONSTRAINT agreement_version_assistance_cap CHECK (
    NOT (content ? 'agreedAssistanceHours') OR (content ->> 'agreedAssistanceHours')::numeric BETWEEN 0 AND 6
  )
);

ALTER TABLE agreement
  ADD CONSTRAINT agreement_in_force_version_fk
  FOREIGN KEY (in_force_version_id) REFERENCES agreement_version (id) DEFERRABLE INITIALLY DEFERRED;

CREATE FUNCTION hb_agreement_version_hash() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.content_hash := encode(sha256(convert_to(NEW.content::text, 'UTF8')), 'hex');
  RETURN NEW;
END;
$$;

CREATE TRIGGER agreement_version_hash
  BEFORE INSERT ON agreement_version
  FOR EACH ROW EXECUTE FUNCTION hb_agreement_version_hash();

CREATE TRIGGER agreement_version_immutable
  BEFORE UPDATE OR DELETE ON agreement_version
  FOR EACH ROW EXECUTE FUNCTION hb_forbid_change();

CREATE TABLE agreement_acceptance (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version_id   uuid NOT NULL,
  content_hash char(64) NOT NULL,
  user_id      uuid NOT NULL REFERENCES app_user (id),
  accepted_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (version_id, user_id),
  -- An acceptance can only reference the hash the version actually has.
  FOREIGN KEY (version_id, content_hash) REFERENCES agreement_version (id, content_hash)
);

CREATE FUNCTION hb_check_acceptance_party() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM agreement_version v JOIN agreement a ON a.id = v.agreement_id
    WHERE v.id = NEW.version_id AND NEW.user_id IN (a.student_id, a.host_id)
  ) THEN
    RAISE EXCEPTION 'hb_not_party: only the student and host can accept an agreement'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER agreement_acceptance_party
  BEFORE INSERT ON agreement_acceptance
  FOR EACH ROW EXECUTE FUNCTION hb_check_acceptance_party();

CREATE TRIGGER agreement_acceptance_immutable
  BEFORE UPDATE OR DELETE ON agreement_acceptance
  FOR EACH ROW EXECUTE FUNCTION hb_forbid_change();

-- No one can silently change what is in force: the in-force version must belong to this
-- agreement and be accepted by both parties.
CREATE FUNCTION hb_check_in_force_version() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  accepted_count integer;
BEGIN
  IF NEW.in_force_version_id IS NULL OR NEW.in_force_version_id IS NOT DISTINCT FROM OLD.in_force_version_id THEN
    RETURN NEW;
  END IF;
  SELECT count(DISTINCT acc.user_id) INTO accepted_count
  FROM agreement_version v
  JOIN agreement_acceptance acc ON acc.version_id = v.id
  WHERE v.id = NEW.in_force_version_id
    AND v.agreement_id = NEW.id
    AND acc.user_id IN (NEW.student_id, NEW.host_id);
  IF accepted_count < 2 THEN
    RAISE EXCEPTION 'hb_not_mutually_accepted: version % lacks acceptance from both parties', NEW.in_force_version_id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER agreement_in_force_version
  BEFORE UPDATE ON agreement
  FOR EACH ROW EXECUTE FUNCTION hb_check_in_force_version();

-- ---------------------------------------------------------------------------
-- Stays
-- ---------------------------------------------------------------------------

CREATE TABLE stay (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agreement_id     uuid NOT NULL UNIQUE REFERENCES agreement (id) ON DELETE RESTRICT,
  listing_id       uuid NOT NULL REFERENCES listing (id) ON DELETE RESTRICT,
  student_id       uuid NOT NULL REFERENCES student_profile (user_id) ON DELETE RESTRICT,
  host_id          uuid NOT NULL REFERENCES host_profile (user_id) ON DELETE RESTRICT,
  status           stay_status NOT NULL DEFAULT 'CONFIRMED',
  move_in_date     date NOT NULL,
  -- Exclusive end: a stay ending on 1 July and one starting on 1 July do not overlap.
  planned_end_date date NOT NULL,
  ended_on         date,
  end_reason       stay_end_reason,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT stay_dates_order CHECK (planned_end_date > move_in_date),
  CONSTRAINT stay_completed_has_reason CHECK (status <> 'COMPLETED' OR (end_reason IS NOT NULL AND ended_on IS NOT NULL)),
  -- One room cannot have overlapping confirmed or active stays (ADR-0001 D14).
  CONSTRAINT stay_no_overlap_per_listing EXCLUDE USING gist (
    listing_id WITH =,
    daterange(move_in_date, planned_end_date, '[)') WITH &&
  ) WHERE (status IN ('CONFIRMED', 'ACTIVE', 'ENDING')),
  -- A student cannot be committed to two rooms at the same time.
  CONSTRAINT stay_no_overlap_per_student EXCLUDE USING gist (
    student_id WITH =,
    daterange(move_in_date, planned_end_date, '[)') WITH &&
  ) WHERE (status IN ('CONFIRMED', 'ACTIVE', 'ENDING'))
);

CREATE TABLE stay_checklist_item (
  stay_id         uuid NOT NULL REFERENCES stay (id) ON DELETE CASCADE,
  kind            checklist_kind NOT NULL,
  item_key        varchar(60) NOT NULL,
  student_done_at timestamptz,
  host_done_at    timestamptz,
  PRIMARY KEY (stay_id, kind, item_key)
);

-- ---------------------------------------------------------------------------
-- Trust and safety
-- ---------------------------------------------------------------------------

CREATE TABLE verification_request (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
  type           verification_type NOT NULL,
  status         verification_status NOT NULL DEFAULT 'PENDING',
  reference_code varchar(40) NOT NULL UNIQUE,
  reviewer_id    uuid REFERENCES app_user (id) ON DELETE SET NULL,
  reason_code    varchar(60),
  submitted_at   timestamptz NOT NULL DEFAULT now(),
  decided_at     timestamptz,
  expires_at     timestamptz,
  -- Prototype guard: identity and student checks are simulated. No real documents exist.
  is_demo        boolean NOT NULL DEFAULT true,
  CONSTRAINT verification_non_email_is_demo CHECK (type = 'EMAIL' OR is_demo),
  CONSTRAINT verification_decision_recorded CHECK (
    status NOT IN ('VERIFIED', 'REJECTED') OR decided_at IS NOT NULL
  ),
  CONSTRAINT verification_rejection_reason CHECK (status <> 'REJECTED' OR reason_code IS NOT NULL)
);
CREATE UNIQUE INDEX verification_one_open_per_type ON verification_request (user_id, type)
  WHERE status IN ('PENDING', 'UNDER_REVIEW', 'INFO_REQUIRED');

CREATE TABLE report (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id     uuid NOT NULL REFERENCES app_user (id) ON DELETE RESTRICT,
  subject_type    report_subject NOT NULL,
  subject_user_id uuid REFERENCES app_user (id) ON DELETE SET NULL,
  listing_id      uuid REFERENCES listing (id) ON DELETE SET NULL,
  message_id      uuid REFERENCES message (id) ON DELETE SET NULL,
  agreement_id    uuid REFERENCES agreement (id) ON DELETE SET NULL,
  stay_id         uuid REFERENCES stay (id) ON DELETE SET NULL,
  category        report_category NOT NULL,
  severity        report_severity NOT NULL DEFAULT 'NORMAL',
  status          report_status NOT NULL DEFAULT 'SUBMITTED',
  description     varchar(4000) NOT NULL CHECK (char_length(btrim(description)) >= 1),
  assignee_id     uuid REFERENCES app_user (id) ON DELETE SET NULL,
  resolution_code varchar(60),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  resolved_at     timestamptz,
  -- The column for the chosen subject type must be set when the report is created.
  CONSTRAINT report_subject_present CHECK (
    CASE subject_type
      WHEN 'USER' THEN subject_user_id IS NOT NULL
      WHEN 'LISTING' THEN listing_id IS NOT NULL
      WHEN 'MESSAGE' THEN message_id IS NOT NULL
      WHEN 'AGREEMENT' THEN agreement_id IS NOT NULL
      WHEN 'STAY' THEN stay_id IS NOT NULL
    END
    OR status IN ('RESOLVED', 'CLOSED')
  ),
  CONSTRAINT report_not_self CHECK (subject_user_id IS NULL OR subject_user_id <> reporter_id),
  CONSTRAINT report_assigned_has_assignee CHECK (status NOT IN ('ASSIGNED', 'UNDER_REVIEW') OR assignee_id IS NOT NULL),
  CONSTRAINT report_resolution_recorded CHECK (
    status NOT IN ('RESOLVED', 'CLOSED') OR (resolution_code IS NOT NULL AND resolved_at IS NOT NULL)
  )
);
CREATE INDEX report_queue_idx ON report (status, severity, created_at);
CREATE INDEX report_reporter_idx ON report (reporter_id);

CREATE TABLE report_note (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id           uuid NOT NULL REFERENCES report (id) ON DELETE CASCADE,
  author_id           uuid REFERENCES app_user (id) ON DELETE SET NULL,
  body                varchar(4000) NOT NULL CHECK (char_length(btrim(body)) >= 1),
  visible_to_reporter boolean NOT NULL DEFAULT false,
  created_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX report_note_report_idx ON report_note (report_id, created_at);

-- ---------------------------------------------------------------------------
-- Notifications and audit
-- ---------------------------------------------------------------------------

CREATE TABLE notification (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
  -- i18n key such as APPLICATION_SUBMITTED; text is rendered in the user's locale at read time.
  type       varchar(60) NOT NULL,
  params     jsonb NOT NULL DEFAULT '{}',
  link       varchar(300),
  read_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notification_user_idx ON notification (user_id, created_at DESC);
CREATE INDEX notification_unread_idx ON notification (user_id) WHERE read_at IS NULL;

CREATE TABLE audit_log (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id    uuid REFERENCES app_user (id) ON DELETE SET NULL,
  action      varchar(80) NOT NULL,
  target_type varchar(40),
  target_id   varchar(64),
  reason      varchar(500),
  metadata    jsonb NOT NULL DEFAULT '{}',
  request_id  varchar(64),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_actor_idx ON audit_log (actor_id, created_at);
CREATE INDEX audit_log_target_idx ON audit_log (target_type, target_id, created_at);
CREATE TRIGGER audit_log_append_only
  BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION hb_forbid_change();
