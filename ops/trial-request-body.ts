/** The trial adapter accepts the portal's intentionally bodyless logout request. */
export function parseTrialRequestBody(path: string, raw: string): unknown {
  if (path === '/auth/logout' && raw.length === 0) return undefined;
  return JSON.parse(raw);
}
