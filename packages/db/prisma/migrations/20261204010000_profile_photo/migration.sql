-- Porchlight — profile photos.
--
-- One small photo per user, stored in the database for this prototype (a 320×320 JPEG is
-- about 20–40 KB). The API re-encodes every upload, which drops EXIF/GPS metadata and any
-- payload hidden in the original file. Object storage replaces this table when listings
-- with several photos arrive (ADR-0009).

CREATE TABLE profile_photo (
  user_id    uuid PRIMARY KEY REFERENCES app_user (id) ON DELETE CASCADE,
  content    bytea NOT NULL CHECK (octet_length(content) BETWEEN 100 AND 300000),
  mime_type  varchar(20) NOT NULL CHECK (mime_type = 'image/jpeg'),
  width      smallint NOT NULL CHECK (width BETWEEN 64 AND 1024),
  height     smallint NOT NULL CHECK (height BETWEEN 64 AND 1024),
  sha256     char(64) NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now()
);
