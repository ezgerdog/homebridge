-- Porchlight — gender and housemate gender preference (R6 follow-up).
--
-- Many hosts (and students) only want to share a home with someone of a particular gender,
-- and homeshare programmes routinely honour that. Gender is collected for this one purpose:
-- it is not shown on profiles, and the preference is applied as an eligibility filter in
-- matching (R8). Someone who chooses OTHER or UNDISCLOSED is only matched with people whose
-- preference is ANY.

CREATE TYPE gender AS ENUM ('FEMALE', 'MALE', 'OTHER', 'UNDISCLOSED');
CREATE TYPE housemate_gender_preference AS ENUM ('ANY', 'FEMALE', 'MALE');

ALTER TABLE student_profile
  ADD COLUMN gender gender,
  ADD COLUMN housemate_gender_preference housemate_gender_preference NOT NULL DEFAULT 'ANY';

ALTER TABLE host_profile
  ADD COLUMN gender gender,
  ADD COLUMN housemate_gender_preference housemate_gender_preference NOT NULL DEFAULT 'ANY';
