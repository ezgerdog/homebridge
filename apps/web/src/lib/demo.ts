import 'server-only';

/**
 * Public demo deployments (DEMO_MODE=true) send no email. Read per request on the server,
 * so the same build works for demo and real deployments. Pairs with the API's
 * DEMO_AUTO_VERIFY_EMAIL.
 */
export function isDemo(): boolean {
  return process.env['DEMO_MODE'] === 'true';
}
