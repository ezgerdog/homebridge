import type { AppConfig } from '../config/env.js';

/**
 * In production the `__Host-` prefix makes browsers reject the cookie unless it is
 * Secure, has Path=/ and no Domain, which prevents subdomain cookie injection.
 */
export function sessionCookieName(config: Pick<AppConfig, 'secureCookies'>): string {
  return config.secureCookies ? '__Host-hb_session' : 'hb_session';
}

export function serializeSessionCookie(
  config: Pick<AppConfig, 'secureCookies'>,
  value: string,
  maxAgeSeconds: number,
): string {
  const parts = [
    `${sessionCookieName(config)}=${value}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`,
  ];
  if (config.secureCookies) parts.push('Secure');
  return parts.join('; ');
}

/** Minimal Cookie header parser; ignores malformed pairs. */
export function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const pair of header.split(';')) {
    const index = pair.indexOf('=');
    if (index === -1) continue;
    if (pair.slice(0, index).trim() === name) return pair.slice(index + 1).trim();
  }
  return undefined;
}
