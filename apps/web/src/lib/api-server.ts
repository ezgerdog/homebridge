import 'server-only';
import { cookies, headers } from 'next/headers';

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

export async function getCurrentUser(): Promise<Me | undefined> {
  const res = await serverGet<{ user: Me }>('/auth/me');
  return res.data?.user;
}
