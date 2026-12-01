import type { FastifyInstance, FastifyRequest } from 'fastify';
import { vsixSignalsApi, vsixSignalsConnect, type VsixPreflight, type VsixRadar, type VsixSignalsTarget } from '../shared/vsix-signals';
import type { Repository } from '../shared/contracts';
import { campusBody } from './campus-routes';
import { mapPull } from './collaboration';
import { missing, PortalError, validCommit, validPath, validRef, type Identity } from './domain';
import type { GiteaAdapter } from './gitea';
import { decisionContext, issueTaskContext, taskTarget } from './vsix-task-context';

export const vsixSignalsProfile = { api: vsixSignalsApi, connect: vsixSignalsConnect, device: 'vsd_', bearer: 'vsa_', errors: 'VSIX_SIGNALS', canRevoke: true } as const;
const repoRoutes = vsixSignalsApi + '/repos/:id/';
export function vsixSignalsRequestKind(method: string, route: string) {
  if (method === 'POST' && [vsixSignalsApi + '/device/start', vsixSignalsApi + '/device/token'].includes(route)) return 'device';
  if ((method === 'GET' && [repoRoutes + 'target', repoRoutes + 'radar'].includes(route)) || (method === 'POST' && ['preflight', 'decision', 'task', 'course'].some(name => route === repoRoutes + name))) return 'bearer';
}

const repoPath = ({ owner, name }: Repository) => `/api/v1/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
export function vsixSignalsTarget(repo: Repository, giteaOrigin: string): VsixSignalsTarget {
  const url = repo.htmlUrl + '.git', checked = new URL(url);
  if (!repo.permissions.read || checked.protocol !== 'https:' || checked.origin !== giteaOrigin || checked.href !== url || checked.username || checked.password || checked.search || checked.hash) throw missing();
  return { repositoryId: repo.id, repositoryName: `${repo.owner}/${repo.name}`, cloneUrl: url };
}

async function readRadar(adapter: GiteaAdapter, identity: Identity, repo: Repository): Promise<VsixRadar> {
  const observedAt = Date.now(), pulls: VsixRadar['pulls'] = [];
  const result = (complete: boolean) => ({ repositoryId: repo.id, observedAt, complete, pulls });
  if (repo.pullsEnabled === false) return result(false);
  const path = repoPath(repo) + '/pulls', limit = 12, fileLimit = 50;
  const { data, headers } = await adapter.request<unknown>(`${path}?state=open&page=1&limit=${limit}`, identity);
  if (!Array.isArray(data)) return result(false);
  let complete = data.length < limit && !headers.get('link')?.includes('rel="next"');
  const seen = new Set<number>();
  async function readPull(raw: unknown) {
    const pull = mapPull(raw);
    if (seen.has(pull.number) || pull.baseRepoId !== repo.id || pull.state !== 'open' || pull.merged) { complete = false; return; }
    seen.add(pull.number);
    if (pull.author.id === identity.user.id) return;
    const checkSource = async () => {
      if (pull.headRepoId === repo.id) return;
      const source = await adapter.repo(identity, pull.headRepoId);
      if (source.id !== pull.headRepoId || !source.permissions.read) throw missing();
      return source.htmlUrl;
    };
    const source = await checkSource();
    const list = await adapter.request<unknown>(`${path}/${pull.number}/files?page=1&limit=${fileLimit}`, identity);
    const current = mapPull((await adapter.request<unknown>(`${path}/${pull.number}`, identity)).data);
    if (current.number !== pull.number || current.baseRepoId !== repo.id || current.state !== 'open' || current.merged || current.headRepoId !== pull.headRepoId || current.headSha !== pull.headSha || current.baseSha !== pull.baseSha || current.author.id !== pull.author.id || source !== await checkSource()) { complete = false; return; }
    if (!Array.isArray(list.data)) { complete = false; return; }
    if (list.data.length >= fileLimit || list.headers.get('link')?.includes('rel="next"')) complete = false;
    const paths = new Set<string>();
    for (const rawFile of list.data.slice(0, fileLimit)) {
      try {
        if (!rawFile || typeof rawFile !== 'object' || typeof rawFile.status !== 'string') throw missing();
        const name = validPath(rawFile.filename, false);
        if (name.length > 240) throw missing();
        paths.add(name);
        if (rawFile.previous_filename || rawFile.status === 'renamed') {
          const previous = validPath(rawFile.previous_filename, false);
          if (previous.length > 240) throw missing();
          paths.add(previous);
        }
      } catch { complete = false; }
    }
    if (paths.size) pulls.push({ number: pull.number, headSha: pull.headSha, paths: [...paths].sort() });
  }
  for (let index = 0; index < Math.min(data.length, limit); index += 3) {
    await Promise.all(data.slice(index, Math.min(index + 3, limit)).map(value => readPull(value).catch(() => { complete = false; })));
  }
  pulls.sort((a, b) => a.number - b.number);
  return result(!!complete);
}

type Check = VsixPreflight['checks'][number];
type CampusContext = (request: FastifyRequest, target: { kind: 'campus'; taskId: string; repoId: number }) => Promise<unknown>;
const taskIdPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
async function preflight(adapter: GiteaAdapter, identity: Identity, repo: Repository, request: FastifyRequest, campus: CampusContext): Promise<VsixPreflight> {
  const data = campusBody(request.body, ['branch', 'candidate', 'base', 'expectedBase', 'taskId']);
  const branch = validRef(data.branch), candidate = data.candidate === undefined ? null : validCommit(data.candidate);
  const base = data.base === undefined ? undefined : validRef(data.base), expected = data.expectedBase === undefined ? undefined : validCommit(data.expectedBase);
  const task = data.taskId;
  if (!!base !== !!expected || task !== undefined && (typeof task !== 'string' || !taskIdPattern.test(task) || !!base)) throw new PortalError(400, 'VSIX_PREFLIGHT_TARGET', '交付目标格式无效。');
  const checks: Check[] = [];
  const add = (id: string, state: Check['state'], message: string, sha?: string) => checks.push({ id, state, message, ...(sha && { sha }) });
  const path = repoPath(repo) + '/branches/';
  const branchInfo = async (name: string) => {
    try {
      const { data: row } = await adapter.request<{ name?: string; commit?: { id?: string }; protected?: boolean; user_can_push?: boolean }>(path + encodeURIComponent(name), identity);
      return row?.name === name ? { raw: row, sha: validCommit(row.commit?.id) } : undefined;
    } catch { return undefined; }
  };
  const [head, target] = await Promise.all([branchInfo(branch), base && branch !== base ? branchInfo(base) : undefined]);
  const baseInfo = base === branch ? head : target;
  add('repository-write', repo.archived || !repo.permissions.write ? 'blocked' : 'verified', repo.archived || !repo.permissions.write ? '当前账号不能写入此项目。' : '门户已确认当前项目写入资格。');
  if (base) {
    if (base === branch) add('target-branch', 'blocked', 'Issue 交付不能直接写入目标分支。');
    if (repo.pullsEnabled === false) add('target-pull', 'blocked', '当前项目未启用 PR。');
    add('target-sha', !baseInfo ? 'unknown' : baseInfo.sha === expected ? 'verified' : 'blocked', !baseInfo ? '无法读取目标分支版本。' : baseInfo.sha === expected ? '目标分支仍是交接时的版本。' : '目标分支版本已经变化，请从网站重新打开 Issue。', baseInfo?.sha);
  }
  add('branch-push', head?.raw.protected === true && head.raw.user_can_push === false ? 'blocked' : 'unknown', head?.raw.protected === true && head.raw.user_can_push === false ? '原生 Git 服务确认当前账号不能直接推送此受保护分支。' : '编辑器不能预先保证原生 Git 服务接受推送。', head?.sha);
  add('candidate-policy', 'unknown', '未核验候选版本的 CI、签名和审核要求；以 Gitea 最终判定为准。', candidate || undefined);
  if (typeof task === 'string') {
    try { await campus(request, { kind: 'campus', taskId: task, repoId: repo.id }); add('campus-task', 'verified', '门户已核验任务与当前仓库的交付资格。'); }
    catch (error) {
      if (error instanceof PortalError && [403, 404, 409].includes(error.status)) add('campus-task', 'blocked', '当前任务或仓库不满足交付资格，请在门户核对。');
      else add('campus-task', 'unknown', '暂时无法核验任务交付资格。');
    }
  }
  return { repositoryId: repo.id, observedAt: Date.now(), branch, candidate, checks };
}

export function vsixSignalsRoutes(app: FastifyInstance, adapter: GiteaAdapter, options: { access(request: FastifyRequest, id: number): Promise<{ identity: Identity; repo: Repository }>; campus: CampusContext; task?: CampusContext; course?(request: FastifyRequest, id: number): Promise<unknown> }) {
  for (const operation of ['target', 'radar', 'preflight', 'decision', 'task', 'course'] as const) app.route<{ Params: { id: string } }>({ method: operation === 'target' || operation === 'radar' ? 'GET' : 'POST', url: repoRoutes + operation, bodyLimit: 2048, async handler(request) {
    if (Object.keys(request.query as object).length) throw new PortalError(400, 'VSIX_SIGNALS_QUERY', '不支持额外查询参数。');
    const id = Number(request.params.id), first = await options.access(request, id), repo = first.repo;
    const target = vsixSignalsTarget(repo, adapter.config.giteaUrl);
    if (target.repositoryId !== id) throw missing();
    if (operation === 'target') return target;
    let data: unknown;
    if (operation === 'radar') data = await readRadar(adapter, first.identity, repo);
    else if (operation === 'preflight') data = await preflight(adapter, first.identity, repo, request, options.campus);
    else if (operation === 'decision') data = await decisionContext(adapter, first.identity, repo, request.body);
    else if (operation === 'course') { if (!options.course) throw missing(); data = await options.course(request, id); }
    else {
      const work = taskTarget(request, id);
      if (work.kind === 'issue') data = await issueTaskContext(adapter, first.identity, repo, work.number);
      else { if (!options.task) throw missing(); data = await options.task(request, work); }
    }
    const latest = await options.access(request, id);
    if (latest.identity !== first.identity || latest.repo.id !== id || latest.repo.htmlUrl !== repo.htmlUrl || latest.repo.visibility !== repo.visibility || latest.repo.permissions.write !== repo.permissions.write || latest.repo.archived !== repo.archived || latest.repo.pullsEnabled !== repo.pullsEnabled) throw missing();
    return data;
  } });
}
