-- Porchlight — coordinator console (R11, ADR-0014, RESEARCH_HOMESHARE D5 and D6).
--
-- Coordinators are ADMIN accounts with the COORDINATOR admin role. They run the report
-- queue, watch check-ins and can open a host account during a phone call or visit with the
-- host's recorded consent; the host then sets their own password from an emailed link.

-- A one-time link that lets a person choose their first password (assisted accounts and
-- coordinator accounts). Using it also confirms the email address.
ALTER TYPE token_purpose ADD VALUE IF NOT EXISTS 'SET_PASSWORD';

INSERT INTO admin_role (key, description) VALUES
  ('COORDINATOR', 'Partner coordinator: report queue, check-ins, assisted onboarding')
ON CONFLICT (key) DO NOTHING;
INSERT INTO admin_permission (key, description) VALUES
  ('reports.manage', 'Read and handle safety and support reports'),
  ('checkins.view', 'See check-in answers and alerts for all stays'),
  ('hosts.assist', 'Open host accounts with the host''s recorded consent')
ON CONFLICT (key) DO NOTHING;
INSERT INTO admin_role_permission (role_key, permission_key) VALUES
  ('COORDINATOR', 'reports.manage'),
  ('COORDINATOR', 'checkins.view'),
  ('COORDINATOR', 'hosts.assist')
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------------
-- Check-ins: "How is it going?" at 1 week, 1, 3, 6 and 12 months after move-in.
-- ---------------------------------------------------------------------------

CREATE TYPE check_in_milestone AS ENUM ('WEEK_1', 'MONTH_1', 'MONTH_3', 'MONTH_6', 'MONTH_12');
CREATE TYPE check_in_answer AS ENUM ('GOOD', 'OK', 'PROBLEM');

CREATE TABLE check_in (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  stay_id     uuid NOT NULL REFERENCES stay (id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
  milestone   check_in_milestone NOT NULL,
  due_on      date NOT NULL,
  answer      check_in_answer,
  note        varchar(1000),
  answered_at timestamptz,
  -- Who pressed the button: the person themselves or their trusted contact.
  answered_by uuid REFERENCES app_user (id) ON DELETE SET NULL,
  report_id   uuid REFERENCES report (id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (stay_id, user_id, milestone),
  CONSTRAINT check_in_answer_complete CHECK ((answer IS NULL) = (answered_at IS NULL)),
  CONSTRAINT check_in_note_needs_answer CHECK (note IS NULL OR answer IS NOT NULL),
  CONSTRAINT check_in_report_only_for_problem CHECK (report_id IS NULL OR answer = 'PROBLEM')
);
CREATE INDEX check_in_due_idx ON check_in (due_on) WHERE answer IS NULL;
CREATE INDEX check_in_user_idx ON check_in (user_id, due_on);

-- Keeps the schedule in step with the stay: created with the stay, moved when the dates
-- change, and unanswered ones dropped when the stay is cancelled. Answers are never touched.
CREATE FUNCTION hb_schedule_check_ins() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM check_in WHERE stay_id = NEW.id AND answer IS NULL;
  IF NEW.status IN ('CONFIRMED', 'ACTIVE', 'ENDING') THEN
    INSERT INTO check_in (stay_id, user_id, milestone, due_on)
    SELECT NEW.id, who.user_id, m.milestone, m.due_on
    FROM (VALUES (NEW.student_id), (NEW.host_id)) AS who (user_id)
    CROSS JOIN (VALUES
      ('WEEK_1'::check_in_milestone, NEW.move_in_date + 7),
      ('MONTH_1'::check_in_milestone, (NEW.move_in_date + interval '1 month')::date),
      ('MONTH_3'::check_in_milestone, (NEW.move_in_date + interval '3 months')::date),
      ('MONTH_6'::check_in_milestone, (NEW.move_in_date + interval '6 months')::date),
      ('MONTH_12'::check_in_milestone, (NEW.move_in_date + interval '12 months')::date)
    ) AS m (milestone, due_on)
    WHERE m.due_on < NEW.planned_end_date
    ON CONFLICT (stay_id, user_id, milestone) DO NOTHING;
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER stay_schedules_check_ins
  AFTER INSERT OR UPDATE OF move_in_date, planned_end_date, status ON stay
  FOR EACH ROW EXECUTE FUNCTION hb_schedule_check_ins();

-- Stays that already exist get their schedule now.
UPDATE stay SET status = status WHERE status IN ('CONFIRMED', 'ACTIVE', 'ENDING');

-- ---------------------------------------------------------------------------
-- Assisted onboarding: the record of the host's consent.
-- ---------------------------------------------------------------------------

CREATE TYPE assisted_consent_method AS ENUM ('PHONE', 'VISIT');

CREATE TABLE assisted_onboarding (
  host_id        uuid PRIMARY KEY REFERENCES host_profile (user_id) ON DELETE CASCADE,
  coordinator_id uuid REFERENCES app_user (id) ON DELETE SET NULL,
  consent_method assisted_consent_method NOT NULL,
  -- Version of the consent wording the coordinator read out (translations, ADR-0014).
  consent_version varchar(20) NOT NULL,
  note           varchar(600),
  recorded_at    timestamptz NOT NULL DEFAULT now()
);
