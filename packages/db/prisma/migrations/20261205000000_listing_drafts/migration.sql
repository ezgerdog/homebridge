-- Porchlight — listing drafts (R8).
--
-- Hosts fill the listing form in short steps and may stop half way, so a DRAFT can exist
-- before the rent and the availability date are known. Once a listing leaves DRAFT these
-- values are required again. `form_step` lets the host resume where they stopped.

ALTER TABLE listing
  ALTER COLUMN rent_monthly DROP NOT NULL,
  ALTER COLUMN total_monthly_cost DROP NOT NULL,
  ALTER COLUMN available_from DROP NOT NULL,
  ADD COLUMN form_step smallint NOT NULL DEFAULT 0 CHECK (form_step BETWEEN 0 AND 20),
  ADD CONSTRAINT listing_total_cost_present CHECK ((rent_monthly IS NULL) = (total_monthly_cost IS NULL)),
  ADD CONSTRAINT listing_submitted_is_complete CHECK (
    status IN ('DRAFT', 'ARCHIVED') OR (rent_monthly IS NOT NULL AND available_from IS NOT NULL)
  );

CREATE INDEX listing_published_idx ON listing (published_at DESC) WHERE status = 'PUBLISHED';
