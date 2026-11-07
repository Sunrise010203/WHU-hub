// Extract a canonical same-repository identifier; never fetch the supplied URL.
export function notificationSubjectNumber(origin: string, owner: string, repo: string, type: string, raw: unknown): number | null {
  if (typeof raw !== 'string' || raw.length > 2048 || !['Issue', 'Pull'].includes(type)) return null;
  try {
    const u = new URL(raw), root = `/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
    if (u.origin !== origin || u.username || u.password || u.search || u.hash || raw !== origin + u.pathname) return null;
    const kinds = type === 'Issue' ? ['issues'] : ['issues', 'pulls'];
    for (const prefix of [root, '/api/v1/repos' + root]) for (const kind of kinds) {
      const start = prefix + '/' + kind + '/'; if (!u.pathname.startsWith(start)) continue;
      const n = u.pathname.slice(start.length); if (/^[1-9]\d*$/.test(n) && Number.isSafeInteger(Number(n))) return Number(n);
    }
  } catch { /* Invalid observation, not a request target. */ }
  return null;
}
