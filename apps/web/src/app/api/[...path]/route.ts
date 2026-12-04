import type { NextRequest } from 'next/server';

/**
 * Same-origin proxy to the NestJS API (ADR-0007).
 *
 * The browser only ever calls /api/* on the web app's own origin, so the session cookie
 * is first-party and no CORS preflight is needed. API_URL is read per request, so one
 * build can be deployed against any API.
 */
export const dynamic = 'force-dynamic';

// Hop-by-hop headers (RFC 9110 §7.6.1) plus headers fetch must compute itself.
const DROP_REQUEST = new Set([
  'connection',
  'keep-alive',
  'transfer-encoding',
  'upgrade',
  'host',
  'content-length',
  'expect',
  'te',
  'trailer',
  'proxy-connection',
]);
const DROP_RESPONSE = new Set([
  'connection',
  'keep-alive',
  'transfer-encoding',
  'upgrade',
  'content-encoding',
  'content-length',
  'trailer',
]);

function apiBase(): string {
  return (process.env['API_URL'] ?? 'http://localhost:3001').replace(/\/$/, '');
}

async function proxy(request: NextRequest): Promise<Response> {
  const incoming = new URL(request.url);
  const target = `${apiBase()}${incoming.pathname}${incoming.search}`;

  const headers = new Headers();
  request.headers.forEach((value, key) => {
    if (!DROP_REQUEST.has(key.toLowerCase())) headers.set(key, value);
  });
  // The API trusts X-Forwarded-For only from loopback (TRUST_PROXY), so per-IP rate
  // limits still see the real client. Append rather than replace an existing chain.
  const clientIp =
    request.headers.get('x-real-ip') ?? (request as NextRequest & { ip?: string }).ip;
  if (clientIp) {
    const prior = request.headers.get('x-forwarded-for');
    headers.set('x-forwarded-for', prior ? `${prior}, ${clientIp}` : clientIp);
  }
  headers.set('x-forwarded-host', incoming.host);
  headers.set('x-forwarded-proto', incoming.protocol.replace(':', ''));

  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
  let upstream: Response;
  try {
    upstream = await fetch(target, {
      method: request.method,
      headers,
      body: hasBody ? await request.arrayBuffer() : null,
      redirect: 'manual',
      cache: 'no-store',
    });
  } catch {
    return Response.json(
      { type: 'about:blank', title: 'API unavailable', status: 502, code: 'API_UNAVAILABLE' },
      { status: 502, headers: { 'content-type': 'application/problem+json' } },
    );
  }

  const out = new Headers();
  upstream.headers.forEach((value, key) => {
    const k = key.toLowerCase();
    if (!DROP_RESPONSE.has(k) && k !== 'set-cookie') out.set(key, value);
  });
  // Multiple Set-Cookie headers must survive as separate headers.
  for (const cookie of upstream.headers.getSetCookie()) out.append('set-cookie', cookie);

  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: out,
  });
}

export {
  proxy as DELETE,
  proxy as GET,
  proxy as HEAD,
  proxy as OPTIONS,
  proxy as PATCH,
  proxy as POST,
  proxy as PUT,
};
