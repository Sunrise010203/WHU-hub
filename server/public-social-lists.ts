import type { PublicSocialList } from '../shared/social';
import { PortalError, type Identity } from './domain';
import type { GiteaAdapter } from './gitea';
import { requireManagementGrant } from './management-auth';
import { SocialContext } from './social';

export async function publicSocialList(adapter: GiteaAdapter, current: () => Promise<Identity>, login: string, kind: 'following' | 'followers', page: number): Promise<PublicSocialList> {
  const key = (i: Identity) => { requireManagementGrant(i, 'write:user'); return JSON.stringify([i.user.id, i.user.login, i.accessToken, [...i.oauthScopes!].sort()]); };
  const actor = key(await current()), check = async () => { const i = await current(); if (key(i) !== actor) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份或凭据已变化，请重新登录。'); return i; };
  const changed = () => new PortalError(409, 'SOCIAL_CHANGED', '目标、身份或关系已变化，请重新读取核对。');
  const c = await SocialContext.open(adapter, check, () => {}), source = await c.target(login, true), window = await c.list(kind, page, undefined, source);
  for (const candidate of window.users) { const now = await c.target(candidate.login, false, true); if (JSON.stringify(now.value) !== JSON.stringify(candidate)) throw changed(); }
  const final = await c.target(source.value.login, true); if (final.key !== source.key) throw changed(); await check();
  return { user: final.value, ...window };
}
