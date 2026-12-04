# ADR-0009: Profile photos stored in PostgreSQL, re-encoded on upload

- Status: Accepted
- Date: 2026-12-04

## Context

Hosts and students want to see who they are talking to, and a face photo is the
most common trust signal on homeshare platforms. Photos straight from a phone carry
EXIF metadata, including GPS coordinates of the user's home, and image files are a
classic attack surface (polyglots, decompression bombs).

The demo runs on free tiers (Render, Vercel, Supabase) with no object storage set up.

## Decision

- Upload is a raw image body (`PUT /profiles/me/photo`, `image/jpeg|png|webp`, ≤ 6 MB),
  not multipart.
- Every upload is decoded with sharp (`limitInputPixels` 40 MP), auto-rotated, cropped
  to a 320×320 square and re-encoded as JPEG. Re-encoding drops all metadata, so
  EXIF/GPS never reaches storage. Anything sharp cannot decode is rejected with
  `UNSUPPORTED_IMAGE`.
- The resulting JPEG (~15–40 KB) is stored in `profile_photo` (bytea, one row per user,
  size and dimension CHECKs). `photo_key` on the profile holds its SHA-256 and versions
  the URL for cache busting.
- Photos are served only to their owner for now (`GET /profiles/me/photo`,
  `Cache-Control: private`). Showing photos to matched users comes with R8 and will
  go through an explicit visibility check.
- Photos are optional and are not used in matching.

## Consequences

- No extra infrastructure; backups and account deletion (`ON DELETE CASCADE`) cover photos.
- Database rows grow by a few dozen KB per user; fine for a demo, and the table can be
  moved to object storage later without changing the API.
- No face detection or verification: the hint asks for a clear photo of the user,
  and moderation is a later concern (R10).
