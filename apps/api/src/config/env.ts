import { z } from 'zod';

const csv = z
  .string()
  .transform((s) =>
    s
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean),
  )
  .pipe(z.array(z.url()));

/**
 * Every environment variable the API reads. The process refuses to start if any value
 * is missing or malformed, so misconfiguration fails at boot rather than at first use.
 */
export const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3001),
  DATABASE_URL: z.url().refine((u) => /^postgres(ql)?:\/\//.test(u), 'must be a postgres:// URL'),
  /** Comma-separated list of browser origins allowed to call the API. */
  CORS_ORIGINS: csv.default([]),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  /** Requests per minute per client IP for the default rate limit. */
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).default(120),
  /** Stricter per-IP limit for registration, login and password-reset endpoints. */
  AUTH_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).default(10),
  /** Base URL of the web app, used to build links in emails. */
  WEB_BASE_URL: z.url().default('http://localhost:3000'),
  SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(14),
  /**
   * Express "trust proxy" setting: which upstream addresses may set X-Forwarded-For.
   * Default `loopback`: only a proxy on the same machine (the Next.js web app) is trusted,
   * so clients cannot spoof their IP to bypass rate limits. Behind a load balancer, set
   * this to its address range or hop count (a number, e.g. `2`).
   */
  TRUST_PROXY: z
    .string()
    .min(1)
    .default('loopback')
    .transform((v) => (/^\d+$/.test(v) ? Number(v) : v)),
  /**
   * Public demo deployments only: new accounts are marked email-verified at registration,
   * because no email is actually sent. Never enable this for real users.
   */
  DEMO_AUTO_VERIFY_EMAIL: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  /**
   * Public demo deployments only: listings submitted for review are approved at once,
   * because there is no moderator yet (the coordinator console comes in R11).
   */
  DEMO_AUTO_APPROVE_LISTINGS: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  /** Serve OpenAPI docs at /api/docs. Defaults to off in production. */
  API_DOCS_ENABLED: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
});

export type Env = z.infer<typeof EnvSchema>;

export interface AppConfig {
  nodeEnv: Env['NODE_ENV'];
  port: number;
  databaseUrl: string;
  corsOrigins: string[];
  logLevel: Env['LOG_LEVEL'];
  rateLimitPerMinute: number;
  authRateLimitPerMinute: number;
  webBaseUrl: string;
  sessionTtlDays: number;
  trustProxy: string | number;
  /** See DEMO_AUTO_VERIFY_EMAIL. */
  demoAutoVerifyEmail: boolean;
  /** See DEMO_AUTO_APPROVE_LISTINGS. */
  demoAutoApproveListings: boolean;
  /** Secure cookies (HTTPS only, `__Host-` prefix) in production. */
  secureCookies: boolean;
  apiDocsEnabled: boolean;
}

export class ConfigError extends Error {
  constructor(readonly issues: string[]) {
    super(`Invalid environment configuration:\n${issues.map((i) => `  - ${i}`).join('\n')}`);
    this.name = 'ConfigError';
  }
}

/**
 * Parses raw environment variables. Error messages name the variable and the problem,
 * never the value, so secrets such as DATABASE_URL are not written to logs.
 */
export function loadConfig(source: Record<string, string | undefined> = process.env): AppConfig {
  const result = EnvSchema.safeParse(source);
  if (!result.success) {
    throw new ConfigError(
      result.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`),
    );
  }
  const env = result.data;
  return {
    nodeEnv: env.NODE_ENV,
    port: env.PORT,
    databaseUrl: env.DATABASE_URL,
    corsOrigins: env.CORS_ORIGINS,
    logLevel: env.LOG_LEVEL,
    rateLimitPerMinute: env.RATE_LIMIT_PER_MINUTE,
    authRateLimitPerMinute: env.AUTH_RATE_LIMIT_PER_MINUTE,
    webBaseUrl: env.WEB_BASE_URL.replace(/\/$/, ''),
    sessionTtlDays: env.SESSION_TTL_DAYS,
    trustProxy: env.TRUST_PROXY,
    demoAutoVerifyEmail: env.DEMO_AUTO_VERIFY_EMAIL,
    demoAutoApproveListings: env.DEMO_AUTO_APPROVE_LISTINGS,
    secureCookies: env.NODE_ENV === 'production',
    apiDocsEnabled: env.API_DOCS_ENABLED ?? env.NODE_ENV !== 'production',
  };
}

export const APP_CONFIG = Symbol('APP_CONFIG');
