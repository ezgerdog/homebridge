import { hash, verify } from '@node-rs/argon2';
import { createHash, randomBytes } from 'node:crypto';

/** Algorithm.Argon2id. @node-rs/argon2 exports it as a const enum, which isolatedModules cannot inline. */
const ARGON2ID = 2;

/**
 * argon2id with the library defaults (m = 19 MiB, t = 2, p = 1), which match the
 * OWASP Password Storage Cheat Sheet minimum recommendation.
 */
export function hashPassword(password: string): Promise<string> {
  return hash(password, { algorithm: ARGON2ID });
}

export function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  return verify(passwordHash, password).catch(() => false);
}

/**
 * A real hash of a random value, verified when the email is unknown so that response
 * time does not reveal whether an account exists.
 */
let dummyHash: Promise<string> | undefined;
export function verifyAgainstDummy(password: string): Promise<boolean> {
  dummyHash ??= hashPassword(randomBytes(32).toString('base64url'));
  return dummyHash.then((h) => verifyPassword(h, password)).then(() => false);
}

/** 32 random bytes as base64url (43 chars). Only the SHA-256 hash is stored. */
export function generateToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: sha256(token) };
}

export function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}
