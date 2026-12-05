-- Porchlight — agreement drafts (R10, ADR-0012).
--
-- Agreement versions are immutable once proposed. While the host prepares the next version,
-- the editable terms live here. Proposing copies them into a new agreement_version.

ALTER TABLE agreement ADD COLUMN draft_terms jsonb;
ALTER TABLE agreement ADD CONSTRAINT agreement_draft_is_object
  CHECK (draft_terms IS NULL OR jsonb_typeof(draft_terms) = 'object');
