import { createHash, randomBytes } from 'node:crypto';
import { PortalError } from './domain';

export const vsixApi = '/api/portal/v1/vsix';
export type IssueHandoff = { kind: 'issue'; repoId: number; issue: number };
export type CampusHandoff = { kind: 'campus'; repoId: number; taskId: string };
const lifetime = 120_000;
const digest = (code: string) => createHash('sha256').update(code).digest('hex');
const invalid = () => new PortalError(404, 'VSIX_HANDOFF_EXPIRED', '交接链接无效、过期或已使用，请从网站重新打开。');

export function createVsixHandoffs<T = IssueHandoff>(origin: string, now = Date.now) {
  const grants = new Map<string, { session: string; target: T; expiresAt: number }>();
  return {
    issue(session: string, target: T) {
      const time = now();
      let active = 0;
      for (const [key, grant] of grants) {
        if (grant.expiresAt <= time) grants.delete(key);
        else if (grant.session === session) active++;
      }
      if (active >= 5 || grants.size >= 1000) throw new PortalError(429, 'VSIX_HANDOFF_LIMIT', '未使用的交接链接较多，请稍后重试。');
      const code = randomBytes(32).toString('base64url'), expiresAt = time + lifetime;
      grants.set(digest(code), { session, target, expiresAt });
      const uri = 'vscode://whuhub-local.whuhub-local-agent/workbench?' + new URLSearchParams({ origin, code });
      return { uri, expiresAt };
    },
    async redeem<R>(code: unknown, requestOrigin: unknown, resolve: (session: string, target: T) => Promise<R>): Promise<R> {
      if (requestOrigin !== origin || typeof code !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(code)) throw invalid();
      const key = digest(code), grant = grants.get(key);
      grants.delete(key);
      if (!grant || grant.expiresAt <= now()) throw invalid();
      const value = await resolve(grant.session, grant.target);
      if (grant.expiresAt <= now()) throw invalid();
      return value;
    },
  };
}
