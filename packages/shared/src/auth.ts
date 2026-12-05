import { z } from 'zod';

export const LOCALES = ['en', 'tr'] as const;
export type Locale = (typeof LOCALES)[number];

/** Roles a person can register as. ADMIN accounts are never created through public registration. */
export const PUBLIC_ROLES = ['STUDENT', 'HOST'] as const;
export type PublicRole = (typeof PUBLIC_ROLES)[number];

export const PASSWORD_MIN = 12;
export const PASSWORD_MAX = 128;

/**
 * A short deny-list of the most common passwords that still pass the length rule.
 * Production should check a breached-password service (e.g. k-anonymity range queries)
 * instead; that requires an external call and is out of scope for the prototype.
 */
const COMMON_PASSWORDS = new Set([
  '123456789012',
  '1234567890123',
  'qwertyuiopas',
  'passwordpassword',
  'password1234',
  'password12345',
  'iloveyou1234',
  'aaaaaaaaaaaa',
  '111111111111',
  'qwerty123456',
  'abc123456789',
  'homebridge123',
  'homebridge1234',
  'sifresifre12',
  'parola123456',
]);

export const EmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email({ error: 'EMAIL_INVALID' }));

export const PasswordSchema = z
  .string()
  .min(PASSWORD_MIN, { error: 'PASSWORD_TOO_SHORT' })
  .max(PASSWORD_MAX, { error: 'PASSWORD_TOO_LONG' })
  .refine((p) => !COMMON_PASSWORDS.has(p.toLowerCase()), { error: 'PASSWORD_TOO_COMMON' })
  .refine((p) => new Set(p).size >= 5, { error: 'PASSWORD_TOO_SIMPLE' });

export const DisplayNameSchema = z.string().trim().min(1).max(60);

export const RegisterSchema = z
  .object({
    email: EmailSchema,
    password: PasswordSchema,
    role: z.enum(PUBLIC_ROLES),
    displayName: DisplayNameSchema,
    locale: z.enum(LOCALES).default('en'),
    /** Porchlight is for adults only (ADR-0001 D8). No date of birth is collected. */
    ageConfirmed: z.literal(true, { error: 'AGE_CONFIRMATION_REQUIRED' }),
  })
  .strict()
  .refine((v) => !v.password.toLowerCase().includes(v.email.split('@')[0] ?? '\u0000'), {
    path: ['password'],
    error: 'PASSWORD_CONTAINS_EMAIL',
  });
export type RegisterInput = z.infer<typeof RegisterSchema>;

export const LoginSchema = z
  .object({
    email: EmailSchema,
    // Login only bounds the length; policy rules apply when a password is set.
    password: z.string().min(1).max(PASSWORD_MAX),
  })
  .strict();
export type LoginInput = z.infer<typeof LoginSchema>;

/** Tokens are 32 random bytes encoded as base64url (43 characters). */
export const TokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/, { error: 'TOKEN_INVALID' });

export const VerifyEmailSchema = z.object({ token: TokenSchema }).strict();
export const EmailOnlySchema = z.object({ email: EmailSchema }).strict();
export const PasswordResetConfirmSchema = z
  .object({ token: TokenSchema, newPassword: PasswordSchema })
  .strict();

export interface PublicUser {
  id: string;
  email: string;
  role: 'STUDENT' | 'HOST' | 'ADMIN' | 'CONTACT';
  status: 'PENDING_EMAIL' | 'ACTIVE' | 'SUSPENDED' | 'DELETED';
  locale: Locale;
  emailVerified: boolean;
  isDemo: boolean;
}
