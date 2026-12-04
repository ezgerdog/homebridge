# ADR-0007: Web app foundation

- Status: Accepted
- Date: 2026-12-04
- Phase: R5

## Context

R5 turns the design system (3.1) and the R4 auth API into a real, bilingual web app: landing, registration, email verification, sign-in, password reset and a signed-in dashboard. The decisions below were made while building and testing it.

## Decisions

### D1. Next.js 16 App Router, locale in the URL

`apps/web` uses Next.js 16.5 (Turbopack) and React 19. Routing is `/[locale]/…` with next-intl 4 and `localePrefix: 'always'` (`/en`, `/tr`). The root path picks a locale from `Accept-Language`. In Next 16 the middleware file is `src/proxy.ts`; it only negotiates locale and never touches `/api`.

The locale lives in the URL rather than a cookie so every page is linkable and cacheable per language, and `<html lang>` is always correct on the first byte (ADR-0002).

Links in emails have no locale prefix (`/verify-email?token=…`). The proxy redirects them to a locale and keeps the query string; an e2e test covers this.

### D2. Same-origin API proxy as a runtime route handler

The browser only calls `/api/*` on the web app's own origin. `src/app/api/[...path]/route.ts` forwards the request to `API_URL`:

- The session cookie is first-party, `SameSite=Lax` works, and there is no CORS preflight.
- `API_URL` is read per request. Next.js `rewrites()` were tried first, but they are resolved at build time, so one build could not run against another API. The e2e suite found this.
- Hop-by-hop headers are dropped and multiple `Set-Cookie` headers are preserved.
- `X-Forwarded-For` is appended. The API trusts it only from loopback (`TRUST_PROXY=loopback`), so per-IP rate limits still see the real client.
- If the API is unreachable, the proxy returns an RFC 9457 problem with the code `API_UNAVAILABLE`.

Server components call the API directly (`src/lib/api-server.ts`) and forward only the session cookie.

### D3. One validation schema for client and server

Forms validate with the same Zod schemas as the API (`@homebridge/shared`). Errors are stable codes, translated by the web app (`fieldErrors.*`, `errors.*`), so the API never sends user-facing prose. Cross-field rules (for example "the password must not contain the email name") run once every field is individually valid; this is Zod's behaviour and is acceptable for now.

Forms use `method="post"`. If someone submits before JavaScript loads, the password is never placed in a URL or a server log.

### D4. Styling: design-system CSS first, Tailwind for layout

The tokens (`design/tokens/tokens.css`) and component CSS from 3.1 are imported as they are, so the prototype and the app cannot drift apart. Tailwind 4 is available for layout utilities through `@theme inline` mapped to the same tokens. shadcn/ui is deferred until a component (dialog, combobox) actually needs its behaviour.

Fonts are self-hosted through Fontsource (latin-ext covers Turkish letters). There is no request to Google Fonts, which is also blocked in the build workspace.

### D5. Accessibility behaviour

- Form errors render in a focusable `role="alert"` region. It receives focus after React commits, and is remounted on each submit so a repeated error is announced again.
- The language switcher is a button group with `aria-pressed`, and each button carries its own `lang`.
- There is a skip link, `main` is focusable, the demo banner is shown on every page, and nothing overflows horizontally at 390 px.
- axe (WCAG 2.2 AA tags) runs in the e2e suite on the landing page (EN, TR, mobile), the registration errors and the dashboard: 0 violations.

### D6. End-to-end tests against production builds

Playwright with `@axe-core/playwright`. Global setup:

1. Creates a throwaway PostgreSQL database and migrates it.
2. Starts the built API and `next start` on ports 3101 and 3100, so a running dev server is untouched.
3. Reads verification and reset links from the API's log mailer.

Teardown stops both processes and drops the database. `CHROME_PATH` selects a system Chrome; otherwise Playwright's bundled Chromium is used.

E2E is a separate command (`pnpm test:e2e`, after `pnpm build`). It stays out of `pnpm check` because it needs a browser.

## Consequences

- One web build runs against any API URL; the proxy adds one in-process hop.
- Translations live in `apps/web/messages/*.json` (UI) and `design/i18n/*.json` (prototype). Merging them is a later clean-up.
- No React-specific lint rules yet (`eslint-plugin-react-hooks`); add them when the app grows beyond the auth screens.
