import { createApp } from './app';
import { OAUTH_SCOPE_STRING } from './gitea';

export const accountOrigin = 'http://127.0.0.1:4781', accountRoot = '/api/portal/v1/account';
export async function accountHttpFixture(overrides: NodeJS.ProcessEnv = {}) {
  let serial = 0, writes = 0;
  const state = new Map<string, any>(), calls: string[] = [];
  const controls: { userRead?: () => Promise<void>; userStatus?: number; profileRead?: () => Promise<void>; write?: () => Promise<void> } = {};
  const app = await createApp({ staticRoot: false, pagesListen: false, env: { MODE: 'gitea', NODE_ENV: 'test', PORT: '4781', PORTAL_ORIGIN: accountOrigin, GITEA_URL: 'http://localhost:4780', GITEA_CLIENT_ID: 'fixture', GITEA_CLIENT_SECRET: 'fixture', WEB_ACCOUNT_ENABLED: 'true', WEB_ACCOUNT_WRITE_ENABLED: 'true', ...overrides }, fetch: async (url, init) => {
    const p = new URL(String(url)).pathname, method = init?.method || 'GET'; calls.push(method + ' ' + p);
    if (p === '/login/oauth/access_token') return Response.json({ access_token: (init!.body as URLSearchParams).get('code'), expires_in: 3600, token_type: 'Bearer', scope: OAUTH_SCOPE_STRING });
    const token = new Headers(init?.headers).get('Authorization')!.slice(7), login = token.split('-')[0], id = login === 'alice' ? 1 : 2;
    if (p === '/api/v1/user') { await controls.userRead?.(); return Response.json({ id, login, full_name: login }, { status: controls.userStatus ?? 200 }); }
    const profile = state.get(login) || { full_name: login, description: '', location: '', website: '', hide_email: true, hide_activity: false, email: 'never-return@example.invalid', is_admin: true };
    if (p === '/api/v1/user/settings') {
      if (method === 'PATCH') { writes++; await controls.write?.(); Object.assign(profile, JSON.parse(String(init?.body))); state.set(login, profile); }
      else await controls.profileRead?.();
      return Response.json(profile);
    }
    return Response.json([], { status: 200 });
  } });
  const login = async (actor = 'alice') => {
    const start = await app.inject('/auth/login'), target = new URL(String(start.headers.location));
    const callback = await app.inject({ url: '/auth/callback?code=' + actor + '-' + ++serial + '&state=' + target.searchParams.get('state'), headers: { cookie: String(start.headers['set-cookie']).split(';')[0] } });
    if (callback.statusCode !== 302) throw Error(callback.body);
    const cookie = String(callback.headers['set-cookie']).split(';')[0], me = (await app.inject({ url: '/api/portal/v1/me', headers: { cookie } })).json();
    return { cookie, origin: accountOrigin, 'x-csrf-token': me.csrfToken };
  };
  return { app, login, controls, calls, get writes() { return writes; } };
}
export function deferred() {
  let resolve!: () => void; const promise = new Promise<void>(r => { resolve = r; }); return { promise, resolve };
}
