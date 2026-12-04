import createMiddleware from 'next-intl/middleware';
import { routing } from './i18n/routing';

/**
 * Next.js 16 "proxy" (formerly middleware): picks the locale from the URL, then the
 * NEXT_LOCALE cookie, then Accept-Language (Turkish browsers land on /tr), and redirects.
 */
export default createMiddleware(routing);

export const config = {
  // Everything except API calls, Next internals and files with an extension.
  matcher: ['/((?!api|_next|_vercel|.*\\..*).*)'],
};
