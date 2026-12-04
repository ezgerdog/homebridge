import { createHash } from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type pg from 'pg';
import sharp from 'sharp';
import { AuditService } from '../audit/audit.service.js';
import { ProblemException } from '../common/problem.js';
import { DB_POOL } from '../database/database.module.js';
import { withTransaction } from '../database/transaction.js';

/** Content types accepted for upload; everything is re-encoded to JPEG. */
export const PHOTO_UPLOAD_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const PHOTO_MAX_UPLOAD_BYTES = 6 * 1024 * 1024;
const OUTPUT_SIZE = 320;
/** Rejects decompression bombs before sharp allocates memory for them. */
const MAX_INPUT_PIXELS = 40_000_000;

export interface StoredPhoto {
  content: Buffer;
  sha256: string;
}

const unsupported = () =>
  new ProblemException(
    HttpStatus.BAD_REQUEST,
    'UNSUPPORTED_IMAGE',
    'Upload a JPEG, PNG or WebP photo',
  );

/**
 * Profile photos (ADR-0009). Every upload is decoded and re-encoded: rotated upright,
 * cropped to a square, resized, saved as JPEG without EXIF/GPS or other metadata.
 */
@Injectable()
export class PhotoService {
  constructor(
    @Inject(DB_POOL) private readonly pool: pg.Pool,
    private readonly audit: AuditService,
  ) {}

  async process(input: Buffer): Promise<{ content: Buffer; width: number; height: number }> {
    if (!Buffer.isBuffer(input) || input.length === 0) throw unsupported();
    try {
      const meta = await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS }).metadata();
      if (!meta.format || !['jpeg', 'png', 'webp'].includes(meta.format)) throw unsupported();
      const { data, info } = await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS })
        .rotate()
        .resize(OUTPUT_SIZE, OUTPUT_SIZE, { fit: 'cover', position: 'attention' })
        .flatten({ background: '#ffffff' })
        .jpeg({ quality: 82, mozjpeg: true })
        .toBuffer({ resolveWithObject: true });
      return { content: data, width: info.width, height: info.height };
    } catch (error) {
      if (error instanceof ProblemException) throw error;
      throw unsupported();
    }
  }

  async save(userId: string, role: 'STUDENT' | 'HOST', input: Buffer, requestId?: string) {
    const photo = await this.process(input);
    const sha256 = createHash('sha256').update(photo.content).digest('hex');
    const table = role === 'STUDENT' ? 'student_profile' : 'host_profile';
    await withTransaction(this.pool, async (db) => {
      await db.query(
        `INSERT INTO profile_photo (user_id, content, mime_type, width, height, sha256)
         VALUES ($1, $2, 'image/jpeg', $3, $4, $5)
         ON CONFLICT (user_id) DO UPDATE SET content = EXCLUDED.content, width = EXCLUDED.width,
           height = EXCLUDED.height, sha256 = EXCLUDED.sha256, created_at = now()`,
        [userId, photo.content, photo.width, photo.height, sha256],
      );
      await db.query(`UPDATE ${table} SET photo_key = $2, updated_at = now() WHERE user_id = $1`, [
        userId,
        sha256,
      ]);
      await this.audit.record(
        {
          action: 'PROFILE_PHOTO_UPDATED',
          actorId: userId,
          targetType: 'USER',
          targetId: userId,
          metadata: { bytes: photo.content.length },
          ...(requestId ? { requestId } : {}),
        },
        db,
      );
    });
  }

  async get(userId: string): Promise<StoredPhoto | undefined> {
    const { rows } = await this.pool.query<{ content: Buffer; sha256: string }>(
      `SELECT content, sha256 FROM profile_photo WHERE user_id = $1`,
      [userId],
    );
    return rows[0];
  }

  async remove(userId: string, role: 'STUDENT' | 'HOST', requestId?: string): Promise<void> {
    const table = role === 'STUDENT' ? 'student_profile' : 'host_profile';
    await withTransaction(this.pool, async (db) => {
      await db.query(`DELETE FROM profile_photo WHERE user_id = $1`, [userId]);
      await db.query(
        `UPDATE ${table} SET photo_key = NULL, updated_at = now() WHERE user_id = $1`,
        [userId],
      );
      await this.audit.record(
        {
          action: 'PROFILE_PHOTO_REMOVED',
          actorId: userId,
          targetType: 'USER',
          targetId: userId,
          ...(requestId ? { requestId } : {}),
        },
        db,
      );
    });
  }
}
