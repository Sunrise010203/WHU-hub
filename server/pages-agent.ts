import { createHash, randomBytes } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { isPagesAgentProjectName, pagesAgentApi, pagesAgentConnect, type PagesAgentPairing, type PagesAgentScope, type PagesAgentTarget } from '../shared/pages-agent';
import { campusBody, campusRepoId } from './campus-routes';
import { missing, PortalError } from './domain';

const deviceTTL = 600_000, tokenTTL = 3_600_000, pollMs = 5_000;
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const secret = (prefix: string) => prefix + randomBytes(32).toString('base64url');
type Profile = { api: string; connect: string; device: string; bearer: string; errors: string; canRevoke?: true };
const pagesProfile: Profile = { api: pagesAgentApi, connect: pagesAgentConnect, device: 'pgd_', bearer: 'pga_', errors: 'PAGES_AGENT' };

export function pagesAgentRequestKind(method: string, route: string) {
  if (method === 'POST' && [pagesAgentApi + '/device/start', pagesAgentApi + '/device/token'].includes(route)) return 'device';
  if (method === 'POST' && ['html', 'zip'].some(format => route === `${pagesAgentApi}/projects/:name/upload/${format}`)) return 'new-project';
  if ((method === 'POST' && ['html', 'zip'].some(format => route === `${pagesAgentApi}/sites/:id/upload/${format}`)) ||
      (method === 'POST' && route === pagesAgentApi + '/sites/:id/repository') ||
      (method === 'GET' && route === pagesAgentApi + '/sites/:id')) return 'bearer';
}

type Owner = { sessionId: string; userId: number; expiresAt: number };
type Grant = Owner & { scope: PagesAgentScope };
type Pending = { code: string; key: string; scope: PagesAgentScope; expiresAt: number; nextPoll: number; owner?: Owner };

export function newPagesAgentProjectName(name: unknown) {
  if (!isPagesAgentProjectName(name)) throw new PortalError(400, 'INVALID_PAGES_PROJECT_NAME', '项目名须以小写字母或数字开头，可使用小写字母、数字、点、下划线和短横线，且不能以 .git 结尾。');
  return name;
}

export function createPagesAgent(origin: string, ownerIsLive: (owner: Owner) => boolean, profile = pagesProfile) {
  const byCode = new Map<string, Pending>(), byDevice = new Map<string, Pending>(), grants = new Map<string, Grant>();
  const requests = new WeakMap<FastifyRequest, Grant>();
  let startWindow = 0, starts = 0, tokenWindow = 0, polls = 0;
  const noCredentials = () => new PortalError(401, `${profile.errors}_LOGIN_REQUIRED`, '请先连接当前项目的 WHU-hub 账号。');
  const invalidCode = () => new PortalError(400, `${profile.errors}_CODE_INVALID`, '连接码无效、已使用或已过期。');
  const devicePattern = new RegExp(`^${profile.device}[\\w-]{43}$`), bearerPattern = new RegExp(`^Bearer ${profile.bearer}[\\w-]{43}$`);
  function remove(pending: Pending) { byCode.delete(pending.code); byDevice.delete(pending.key); }
  function sweep() {
    const now = Date.now();
    for (const pending of byCode.values()) if (pending.expiresAt <= now) remove(pending);
    for (const [key, grant] of grants) if (!live(grant)) grants.delete(key);
  }
  const live = (owner: Owner) => owner.expiresAt > Date.now() && ownerIsLive(owner);
  const lookup = (body: unknown) => {
    const { userCode } = campusBody(body, ['userCode']);
    if (typeof userCode !== 'string' || !/^[a-f0-9]{12}$/i.test(userCode)) throw invalidCode();
    const pending = byCode.get(digest(userCode.toUpperCase()));
    if (!pending || pending.owner || pending.expiresAt <= Date.now()) throw invalidCode();
    return pending;
  };
  function register(app: FastifyInstance, ownerOf: (request: FastifyRequest) => Owner, target: (request: FastifyRequest, repo: number) => Promise<Pick<PagesAgentTarget, 'repositoryId' | 'repositoryName'>>,
    verifyNewProject?: (request: FastifyRequest) => Promise<unknown>) {
    const path = profile.api + '/device/';
    app.post(path + 'start', { bodyLimit: 1024 }, (request, reply) => {
      const { repositoryId, projectName } = campusBody(request.body, verifyNewProject ? ['repositoryId', 'projectName'] : ['repositoryId']);
      if (repositoryId !== undefined && projectName !== undefined) throw invalidCode();
      const scope = projectName === undefined ? campusRepoId(repositoryId) : newPagesAgentProjectName(projectName), now = Date.now();
      if (now - startWindow >= 60_000) { startWindow = now; starts = 0; }
      if (starts >= 30) return reply.header('Retry-After', '60').code(429).send({ error: { code: `${profile.errors}_BUSY`, message: '连接请求较多，请稍后重试。' } });
      starts++; sweep();
      if (byCode.size >= 200) throw new PortalError(429, `${profile.errors}_BUSY`, '连接请求较多，请稍后重试。');
      let userCode: string;
      do { userCode = randomBytes(6).toString('hex').toUpperCase(); } while (byCode.has(digest(userCode)));
      const deviceCode = secret(profile.device), key = digest(deviceCode), code = digest(userCode);
      const pending = { code, key, scope, expiresAt: now + deviceTTL, nextPoll: 0 };
      byCode.set(code, pending); byDevice.set(key, pending);
      return reply.code(201).send({ userCode, deviceCode, verificationUri: origin + profile.connect, expiresIn: deviceTTL / 1000, interval: pollMs / 1000 });
    });
    for (const action of ['preview', 'bind'] as const) app.post(path + action, { bodyLimit: 1024 }, async request => {
      const owner = ownerOf(request), pending = lookup(request.body);
      let info: PagesAgentPairing;
      if (typeof pending.scope === 'string') {
        if (!verifyNewProject) throw invalidCode();
        await verifyNewProject(request);
        info = { projectName: pending.scope };
      } else {
        const value = await target(request, pending.scope);
        info = { repositoryId: value.repositoryId, repositoryName: value.repositoryName };
      }
      if (!live(owner) || ownerOf(request).sessionId !== owner.sessionId) throw noCredentials();
      if (lookup(request.body) !== pending) throw invalidCode();
      if (action === 'bind') pending.owner = owner;
      return info;
    });
    if (profile.canRevoke) app.post(path + 'revoke', { bodyLimit: 1024 }, request => {
      const owner = ownerOf(request), repoId = campusRepoId(campusBody(request.body, ['repositoryId']).repositoryId);
      if (!live(owner)) throw noCredentials();
      for (const pending of byCode.values()) if (pending.scope === repoId && pending.owner?.sessionId === owner.sessionId) remove(pending);
      for (const [key, grant] of grants) if (grant.scope === repoId && grant.sessionId === owner.sessionId) grants.delete(key);
      return { revoked: true };
    });
    app.post(path + 'token', { bodyLimit: 1024 }, (request, reply) => {
      const now = Date.now();
      if (now - tokenWindow >= 1000) { tokenWindow = now; polls = 0; }
      if (++polls > 80) return reply.header('Retry-After', '5').code(429).send({ status: 'slow_down' });
      const { deviceCode } = campusBody(request.body, ['deviceCode']);
      if (typeof deviceCode !== 'string' || !devicePattern.test(deviceCode)) throw invalidCode();
      const pending = byDevice.get(digest(deviceCode));
      if (!pending || pending.expiresAt <= now) throw invalidCode();
      if (pending.nextPoll > now) return reply.header('Retry-After', '5').code(429).send({ status: 'slow_down' });
      pending.nextPoll = now + pollMs;
      if (!pending.owner) return { status: 'pending' };
      if (!live(pending.owner)) { remove(pending); throw noCredentials(); }
      sweep();
      if (grants.size >= 500) throw new PortalError(429, `${profile.errors}_BUSY`, '连接请求较多，请稍后重试。');
      remove(pending);
      const accessToken = secret(profile.bearer), expiresAt = Math.min(pending.owner.expiresAt, now + tokenTTL);
      grants.set(digest(accessToken), { ...pending.owner, scope: pending.scope, expiresAt });
      return { status: 'connected', accessToken, expiresAt };
    });
  }
  function authorize(request: FastifyRequest, scope: PagesAgentScope) {
    const value = request.headers.authorization;
    if (request.headers.cookie || request.headers.origin || typeof value !== 'string' || !bearerPattern.test(value)) throw noCredentials();
    const key = digest(value.slice(7)), grant = grants.get(key);
    if (!grant || !live(grant)) throw noCredentials();
    if (grant.scope !== scope) throw new PortalError(403, `${profile.errors}_PROJECT_MISMATCH`, '此连接不适用于该项目。');
    requests.set(request, grant);
    return grant.sessionId;
  }
  function assert(request: FastifyRequest, scope: PagesAgentScope) {
    const grant = requests.get(request);
    const value = request.headers.authorization;
    if (!grant || typeof value !== 'string' || grants.get(digest(value.slice(7))) !== grant || grant.scope !== scope || !live(grant)) throw noCredentials();
  }
  return { register, authorize, assert, close: () => { byCode.clear(); byDevice.clear(); grants.clear(); } };
}

export function requireDeviceRequest(request: FastifyRequest) {
  if (request.headers.cookie || request.headers.authorization || request.headers.origin) throw missing();
  if (!/^application\/json(?:;|$)/i.test(request.headers['content-type'] || '')) throw new PortalError(415, 'INVALID_REQUEST', '请使用 JSON 请求。');
}
