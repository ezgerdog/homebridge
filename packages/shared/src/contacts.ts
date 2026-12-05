import { z } from 'zod';
import { DisplayNameSchema, EmailSchema, LOCALES, PasswordSchema } from './auth.js';

/** Trusted contacts ("yakın"), RESEARCH_HOMESHARE D4, ADR-0013. */
export const CONTACT_RELATIONSHIPS = [
  'CHILD',
  'GRANDCHILD',
  'SIBLING',
  'OTHER_RELATIVE',
  'FRIEND',
  'NEIGHBOUR',
  'OTHER',
] as const;
export type ContactRelationship = (typeof CONTACT_RELATIONSHIPS)[number];

/**
 * Seeing the host's listings, applications and agreements is always included. EDIT lets the
 * contact change the profile, listings, meetings and agreement drafts; MESSAGE lets them read
 * and write in conversations. Decisions are never delegated.
 */
export const CONTACT_PERMISSIONS = ['EDIT', 'MESSAGE'] as const;
export type ContactPermission = (typeof CONTACT_PERMISSIONS)[number];

export const MAX_CONTACTS_PER_HOST = 3;
export const CONTACT_INVITE_DAYS = 7;

const Permissions = z
  .array(z.enum(CONTACT_PERMISSIONS))
  .max(CONTACT_PERMISSIONS.length)
  .refine((p) => new Set(p).size === p.length, { error: 'DUPLICATE_PERMISSION' });

export const ContactInviteSchema = z
  .object({
    contactName: DisplayNameSchema,
    relationship: z.enum(CONTACT_RELATIONSHIPS),
    permissions: Permissions,
  })
  .strict();
export type ContactInvite = z.infer<typeof ContactInviteSchema>;

export const ContactPermissionsSchema = z.object({ permissions: Permissions }).strict();

/** Creating a CONTACT account from an invitation link. */
export const ContactRegisterSchema = z
  .object({
    displayName: DisplayNameSchema,
    email: EmailSchema,
    password: PasswordSchema,
    locale: z.enum(LOCALES).default('tr'),
    ageConfirmed: z.literal(true, { error: 'AGE_CONFIRMATION_REQUIRED' }),
  })
  .strict()
  .refine((v) => !v.password.toLowerCase().includes(v.email.split('@')[0] ?? '\u0000'), {
    path: ['password'],
    error: 'PASSWORD_CONTAINS_EMAIL',
  });
export type ContactRegister = z.infer<typeof ContactRegisterSchema>;
