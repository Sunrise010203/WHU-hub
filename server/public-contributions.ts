import { existsSync, mkdirSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Discussion, Repository } from '../shared/contracts';
import type { PublicContributions } from '../shared/public-contributions';
import type { DemoAdapter } from './demo';
import { missing, PortalError, type Identity } from './domain';
import { GiteaAdapter } from './gitea';
import { metadataFlag } from './issue-metadata';
import { requireManagementGrant } from './management-auth';
import { socialInvalid, socialLogin, socialObject } from './social';

type Kind = 'issues' | 'pulls';
type Event = { event: number; repo: number; kind: Kind; target: number; time: number };
type StoredEvent = Event & { source: number };
const scopes = ['public-only', 'read:issue', 'read:repository', 'read:user'];
const dayMs = 86_400_000, offset = 8 * 3_600_000, pageSize = 50, maxPages = 4;
const maxEvents = 40;
const date = (time: number) => new Date(time + offset).toISOString().slice(0, 10);
const unavailable = () => new PortalError(503, 'PUBLIC_CONTRIBUTIONS_UNAVAILABLE', '公开贡献数据暂不可用。');
const positive = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
const sameEvent = (left: Event, right: Event) => left.repo === right.repo && left.kind === right.kind && left.target === right.target && left.time === right.time;
const timestamp = (value: unknown) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(value) ? Date.parse(value) : NaN;

function resolved(file: string): string {
  const absolute = path.resolve(file);
  return existsSync(absolute) ? realpathSync(absolute) : path.join(resolved(path.dirname(absolute)), path.basename(absolute));
}

export function publicContributionRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: {
  env: NodeJS.ProcessEnv; staticRoot: string | false; current(request: FastifyRequest): Promise<Identity>;
}) {
  const enabled = metadataFlag(options.env, 'WEB_PUBLIC_CONTRIBUTIONS_ENABLED');
  const route = '/api/portal/v1/social/users/:login/contributions';
  if (!enabled) {
    app.get(route, async request => { await options.current(request); throw new PortalError(503, 'PUBLIC_CONTRIBUTIONS_DISABLED', '当前环境未开放公开贡献图。'); });
    return undefined;
  }
  if (options.env.NODE_ENV === 'production') throw Error('Public contributions are not approved for production');
  if (!(adapter instanceof GiteaAdapter)) throw Error('Public contributions require Gitea');
  const token = options.env.PUBLIC_CONTRIBUTIONS_READ_TOKEN, file = options.env.PUBLIC_CONTRIBUTIONS_DB_PATH;
  if (!token || !/^[a-f0-9]{40}$/.test(token) || !file || !path.isAbsolute(file)) throw Error('Public contributions require a public-only read token and an absolute PUBLIC_CONTRIBUTIONS_DB_PATH');
  const target = resolved(file);
  for (const root of ['dist', 'public', ...(options.staticRoot ? [options.staticRoot] : [])]) {
    const relative = path.relative(resolved(root), target);
    if (!relative || relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative)) throw Error('Public contribution storage must not be served as static content');
  }
  for (const [name, value] of Object.entries(options.env)) {
    if (name !== 'PUBLIC_CONTRIBUTIONS_DB_PATH' && name.endsWith('_DB_PATH') && value && value !== ':memory:' && path.relative(resolved(value), target) === '') throw Error('Public contributions require a dedicated database');
  }
  mkdirSync(path.dirname(target), { recursive: true });
  const db = new DatabaseSync(target);
  try {
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all();
    if (tables.length && (tables.length !== 2 || !tables.some(item => item.name === 'contribution_origins') || !tables.some(item => item.name === 'contribution_events'))) throw Error('Public contributions require a dedicated database');
    db.exec(`CREATE TABLE IF NOT EXISTS contribution_origins (id INTEGER PRIMARY KEY CHECK (id=1), origin TEXT NOT NULL, started INTEGER NOT NULL) STRICT;
      CREATE TABLE IF NOT EXISTS contribution_events (event INTEGER PRIMARY KEY, source INTEGER NOT NULL, repo INTEGER NOT NULL, kind TEXT NOT NULL, target INTEGER NOT NULL, time INTEGER NOT NULL, UNIQUE(repo,kind,target)) STRICT;
      CREATE INDEX IF NOT EXISTS contribution_source_time ON contribution_events(source,time);
      CREATE INDEX IF NOT EXISTS contribution_time ON contribution_events(time);`);
    db.prepare('INSERT OR IGNORE INTO contribution_origins VALUES(1,?,?)').run(adapter.config.giteaUrl, Date.now());
    const metadata = db.prepare('SELECT origin, started FROM contribution_origins WHERE id=1').get();
    if (metadata?.origin !== adapter.config.giteaUrl || !positive(metadata.started)) throw Error('Public contribution database belongs to a different Gitea origin');
  } catch (error) { db.close(); throw error; }
  app.addHook('onClose', async () => db.close());

  const reader: Identity = { user: { id: 0, login: '', name: '' }, accessToken: token };
  const read = async <T>(suffix: string, identity = reader) => {
    const response = await adapter.request<Buffer>('/api/v1' + suffix, identity, {}, 'bytes');
    let data: T;
    try { data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(response.data)) as T; } catch { throw unavailable(); }
    if (response.status !== 200) throw unavailable();
    return { ...response, data };
  };
  const verifyReader = async () => {
    const { data } = await read<{ scopes?: string[] }>('/token');
    if (!Array.isArray(data?.scopes) || data.scopes.length !== scopes.length || !scopes.every(scope => data.scopes!.includes(scope))) throw unavailable();
  };
  const profile = async (login: string) => {
    const { data } = await read<{ id?: number; login?: string; visibility?: string; type?: string }>('/users/' + encodeURIComponent(login));
    if (!positive(data?.id) || typeof data.login !== 'string' || data.login.toLowerCase() !== login.toLowerCase() || !['public', 'limited', 'private'].includes(data.visibility ?? '')) throw unavailable();
    if (data.visibility !== 'public' || data.type !== 'User') throw missing();
    return { id: data.id, login: socialLogin(data.login) };
  };
  const feed = async (source: Awaited<ReturnType<typeof profile>>, limit = maxPages) => {
    const found = new Map<number, Event>(), ids = new Set<number>();
    let total: number | undefined;
    for (let page = 1; page <= limit; page++) {
      const query = new URLSearchParams({ 'only-performed-by': 'true', page: String(page), limit: String(pageSize) });
      const { data, headers } = await read<Array<Record<string, unknown>>>(`/users/${encodeURIComponent(source.login)}/activities/feeds?${query}`);
      const count = headers.get('x-total-count');
      if (!count || !/^(0|[1-9]\d*)$/.test(count) || !Number.isSafeInteger(Number(count)) || total !== undefined && total !== Number(count) || !Array.isArray(data) || data.length !== Math.min(pageSize, Math.max(0, Number(count) - (page - 1) * pageSize))) throw unavailable();
      total = Number(count);
      for (const row of data) {
        if (!row || !positive(row.id) || ids.has(row.id) || row.user_id !== source.id || row.act_user_id !== source.id || row.is_private !== false) throw unavailable();
        ids.add(row.id);
        if (row.op_type !== 'create_issue' && row.op_type !== 'create_pull_request') continue;
        const repo = row.repo as { id?: number; private?: boolean } | null;
        if (repo === null || repo?.private === true) continue;
        const target = typeof row.content === 'string' ? Number(row.content.match(/^([1-9]\d*)\|/)?.[1]) : NaN;
        const time = timestamp(row.created);
        if (!positive(row.repo_id) || repo?.id !== row.repo_id || repo.private !== false || !positive(target) || !Number.isFinite(time)) throw unavailable();
        found.set(row.id, { event: row.id, repo: row.repo_id, kind: row.op_type === 'create_issue' ? 'issues' : 'pulls', target, time });
      }
      if (ids.size === total) break;
    }
    return { found, complete: ids.size === total };
  };
  const eligible = async (event: Event, source: number) => {
    try {
      const repo = await adapter.repo(reader, event.repo);
      const enabled = event.kind === 'issues' ? repo.issuesEnabled : repo.pullsEnabled;
      if (repo.id !== event.repo || typeof enabled !== 'boolean') throw unavailable();
      if (repo.visibility !== 'campus' || !repo.permissions.read || !enabled) return false;
      const ref = `/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}/${event.kind}/${event.target}`;
      const { data } = await read<{ number?: number; user?: { id?: number }; created_at?: string; pull_request?: unknown }>(ref);
      const created = timestamp(data?.created_at);
      if (data?.number !== event.target || !positive(data.user?.id) || !Number.isFinite(created)) throw unavailable();
      return data.user.id === source && Math.abs(created - event.time) <= 5000 && (event.kind === 'pulls' || !data.pull_request);
    } catch (error) { if (error instanceof PortalError && error.status === 404) return false; throw error; }
  };
  const visibleActor = async (identity: Identity) => (await read<{ hide_activity?: boolean }>('/user/settings', identity)).data?.hide_activity === false;

  app.get(route, async (request): Promise<PublicContributions> => {
    const identity = await options.current(request);
    requireManagementGrant(identity, 'write:user');
    const actor = { id: identity.user.id, login: identity.user.login, token: identity.accessToken };
    socialObject(request.query, []);
    if (request.body !== undefined || Number(request.headers['content-length'] || 0) > 0 || request.headers['transfer-encoding'] !== undefined) throw socialInvalid();
    const login = socialLogin((request.params as { login: string }).login), now = Date.now();
    const start = Math.floor((now + offset) / dayMs) * dayMs - offset - 29 * dayMs;
    await verifyReader().catch(() => { throw unavailable(); });
    const source = await profile(login);
    const trackingStarted = Number(db.prepare('SELECT started FROM contribution_origins WHERE id=1').get()?.started);
    if (!positive(trackingStarted)) throw unavailable();
    const rows = db.prepare('SELECT * FROM contribution_events WHERE source=? AND time>=? AND time<=? ORDER BY event LIMIT ?').all(source.id, start, now, maxEvents + 1) as StoredEvent[];
    if (rows.length > maxEvents) throw unavailable();
    const observe = async () => {
      const window = await feed(source);
      if (!window.complete) throw unavailable();
      const qualifying: Event[] = [];
      for (const row of rows) {
        const match = window.found.get(row.event);
        if (!match) continue;
        if (!sameEvent(match, row)) throw unavailable();
        if (await eligible(row, source.id)) qualifying.push(row);
      }
      return qualifying;
    };
    const checked = await (async () => {
      const first = await observe(), second = await observe();
      if (JSON.stringify(first) !== JSON.stringify(second) || (await profile(login)).id !== source.id) throw unavailable();
      await verifyReader();
      return second;
    })().catch(() => { throw unavailable(); });
    const latest = await options.current(request);
    requireManagementGrant(latest, 'write:user');
    if (latest !== identity || latest.user.id !== actor.id || latest.user.login !== actor.login || latest.accessToken !== actor.token) throw new PortalError(401, 'SESSION_EXPIRED', '登录已失效，请重新登录。');
    const counts = new Map<string, number>();
    for (const item of checked) counts.set(date(item.time), (counts.get(date(item.time)) ?? 0) + 1);
    return { scope: 'confirmed-portal-issue-pr-creations', timezone: 'Asia/Shanghai', from: date(start), through: date(now), days: Array.from({ length: 30 }, (_, index) => { const key = date(start + index * dayMs); return { date: key, count: key < date(trackingStarted) ? null : counts.get(key) ?? 0 }; }) };
  });

  return async (kind: Kind, repo: Repository, identity: Identity): Promise<((item: Discussion) => Promise<void>) | undefined> => {
    try {
      if (repo.visibility !== 'campus' || !identity.accessToken) return;
      await verifyReader();
      const source = await profile(identity.user.login);
      if (source.id !== identity.user.id || !await visibleActor(identity)) return;
      const before = (await feed(source, 1)).found;
      return async item => {
        try {
          if (item.author.id !== source.id || !positive(item.number) || !await visibleActor(identity)) return;
          const after = await feed(source, 1);
          const matches = [...after.found.values()].filter(event => !before.has(event.event) && event.repo === repo.id && event.kind === kind && event.target === item.number && Math.abs(Date.parse(item.createdAt) - event.time) <= 5000);
          if (matches.length !== 1 || (await profile(source.login)).id !== source.id || !await eligible(matches[0], source.id)) return;
          const { event, target, time } = matches[0];
          db.prepare('DELETE FROM contribution_events WHERE time < ?').run(Date.now() - 31 * dayMs);
          db.prepare('INSERT OR IGNORE INTO contribution_events VALUES(?,?,?,?,?,?)').run(event, source.id, repo.id, kind, target, time);
        } catch { return; }
      };
    } catch { return; }
  };
}
