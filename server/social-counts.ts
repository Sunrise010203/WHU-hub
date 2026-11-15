import type { SocialCounts, PublicSocialCounts, SocialUser } from '../shared/social';
import { PortalError, type Identity } from './domain';
import type { GiteaAdapter } from './gitea';
import { requireManagementGrant } from './management-auth';
import { SocialContext, type SocialListObservation } from './social';

const changed = () => new PortalError(409, 'SOCIAL_CHANGED', '目标、身份或关系已变化，请重新读取核对。');
const limit = () => new PortalError(413, 'SOCIAL_COUNT_LIMIT', '关系计数超过每方向100条原生账号预算，不返回部分数量。');
export function socialCounts(adapter: GiteaAdapter, current: () => Promise<Identity>): Promise<SocialCounts>;
export function socialCounts(adapter: GiteaAdapter, current: () => Promise<Identity>, login: string): Promise<PublicSocialCounts>;
export async function socialCounts(adapter: GiteaAdapter, current: () => Promise<Identity>, login?: string): Promise<SocialCounts | PublicSocialCounts> {
  const key = (i: Identity) => { requireManagementGrant(i, 'write:user'); return JSON.stringify([i.user.id, i.user.login, i.accessToken, [...i.oauthScopes!].sort()]); };
  const actor = key(await current());
  const check = async () => { const i = await current(); if (key(i) !== actor) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份或凭据已变化，请重新登录。'); return i; };
  const c = await SocialContext.open(adapter, check, () => {}), source = login === undefined ? undefined : await c.target(login, true);
  const scan = async (kind: 'following' | 'followers') => {
    const ids = new Set<number>(), logins = new Set<string>(), windows: SocialListObservation[] = [], users: SocialUser[] = [];
    for (let page = 1; page <= 6; page++) {
      let observation!: SocialListObservation;
      const result = await c.list(kind, page, value => { observation = value; }, source);
      for (const member of observation.members) {
        const login = member.login.toLowerCase(); if (ids.has(member.id) || logins.has(login)) throw changed(); ids.add(member.id); logins.add(login);
      }
      if (ids.size > 100) throw limit();
      windows.push(observation); users.push(...result.users);
      if (!observation.members.length) return { windows, users };
    }
    throw limit();
  };
  const round = async () => ({ following: await scan('following'), followers: await scan('followers') });
  const before = await round(), after = await round(); if (JSON.stringify(before) !== JSON.stringify(after)) throw changed();
  for (const item of [...after.following.users, ...after.followers.users]) {
    const latest = await c.target(item.login, !source, !!source); if (JSON.stringify(latest.value) !== JSON.stringify(item)) throw changed();
  }
  const final = source ? await c.target(source.value.login, true) : undefined;
  if (source && final!.key !== source.key) throw changed();
  await check();
  const result: SocialCounts = { followingCount: after.following.users.length, followersCount: after.followers.users.length, coverage: { scope: 'visible-public-users', complete: true }, nonAtomic: true };
  return final ? { user: final.value, ...result } : result;
}
