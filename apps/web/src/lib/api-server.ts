import 'server-only';
import { cookies, headers } from 'next/headers';
import { cache } from 'react';

const API_URL = process.env['API_URL'] ?? 'http://localhost:3001';

/**
 * Server-side GET to the API on behalf of the current visitor. Forwards only the session
 * cookie (nothing else from the browser), and the client IP for rate limiting.
 */
export async function serverGet<T>(path: string): Promise<{ status: number; data?: T }> {
  const jar = await cookies();
  const session = jar.get('__Host-hb_session') ?? jar.get('hb_session');
  const forwardedFor = (await headers()).get('x-forwarded-for');
  try {
    const res = await fetch(`${API_URL}/api/v1${path}`, {
      headers: {
        ...(session ? { cookie: `${session.name}=${session.value}` } : {}),
        ...(forwardedFor ? { 'x-forwarded-for': forwardedFor } : {}),
      },
      cache: 'no-store',
    });
    return { status: res.status, ...(res.ok ? { data: (await res.json()) as T } : {}) };
  } catch {
    return { status: 503 };
  }
}

export interface Me {
  id: string;
  email: string;
  role: 'STUDENT' | 'HOST' | 'ADMIN';
  status: string;
  locale: 'en' | 'tr';
  emailVerified: boolean;
}

/** Cached per request, so the layout and the page share one /auth/me call. */
export const getCurrentUser = cache(async (): Promise<Me | undefined> => {
  const res = await serverGet<{ user: Me }>('/auth/me');
  return res.data?.user;
});

/** Saved text-size choice; hosts get larger text until they choose otherwise (RESEARCH_HOMESHARE D8). */
export async function getTextSize(): Promise<'normal' | 'large'> {
  const saved = (await cookies()).get('hb_text')?.value;
  if (saved === 'normal' || saved === 'large') return saved;
  return (await getCurrentUser())?.role === 'HOST' ? 'large' : 'normal';
}

export interface ProfileSummary {
  displayName: string;
  photoUrl: string | null;
  onboardingCompletedAt: string | null;
}

/** Name and photo for the header; cached per request like getCurrentUser. */
export const getProfileSummary = cache(async (): Promise<ProfileSummary | undefined> => {
  const res = await serverGet<ProfileSummary>('/profiles/me');
  return res.data;
});
