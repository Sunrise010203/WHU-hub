import { isAbsolute } from 'node:path';
import type { TemplateChange } from '../shared/issue-template-management';
import { PortalError, validCommit, type Identity } from './domain';
import type { GiteaAdapter } from './gitea';
import type { Repository } from '../shared/contracts';
import { classifyLeasePush, requireGitFilter } from './git-append';
import { withBareGit } from './git-process';
import { parseTemplateCandidate, templateManagementPath, validateTemplateCandidateSource } from './issue-template-candidate';
import { requireManagementGrant } from './management-auth';

export const templateWriteUncertain = () => new PortalError(503, 'TEMPLATE_MANAGEMENT_UNCERTAIN', '模板提交结果待核对，请检查当前分支，不要重试、回滚或更换目标重复提交。');
const unavailable = () => new PortalError(503, 'TEMPLATE_GIT_UNAVAILABLE', '当前环境不满足受控模板Git写入前提。');
export const templateWriteChanged = () => new PortalError(409, 'TEMPLATE_MANAGEMENT_CHANGED', '模板、分支或候选计划已变化，请重新读取和预览。');
export function templateGitConfig(env: NodeJS.ProcessEnv) {
  const executable = env.WEB_ISSUE_TEMPLATE_GIT_PATH;
  if (executable !== undefined && (!isAbsolute(executable) || /[\r\n\0]/.test(executable))) throw new Error('WEB_ISSUE_TEMPLATE_GIT_PATH must be an absolute executable path');
  return { executable: executable || 'git' };
}
export interface TemplateGitPlan { branch: string; baseSha: string; treeSha: string; change: TemplateChange; oldSha?: string; nativeProjection?: true }
export type TemplateGitWriter = (adapter: GiteaAdapter, identity: Identity, repo: Repository, plan: TemplateGitPlan, beforePush: (commitSha: string) => Promise<void>, config: { executable: string }) => Promise<{ commitSha: string; treeSha: string }>;
// Separate policy from auto-PR: only this caller's proved current default ref, one
// normal child commit, one lease update. No caller-selected ref/URL/author/message.
export const writeTemplateGit: TemplateGitWriter = async (adapter, identity, repo, plan, beforePush, config) => {
  requireManagementGrant(identity, 'write:user');
  if (!repo.permissions.write || repo.archived !== false || repo.issuesEnabled !== true || repo.empty || plan.branch !== repo.defaultBranch) throw unavailable();
  templateManagementPath(plan.change.path, plan.nativeProjection === true); if (plan.change.operation !== 'delete') { if (plan.nativeProjection) validateTemplateCandidateSource(plan.change.source); else parseTemplateCandidate(plan.change.path, plan.change.source); }
  if (!Number.isSafeInteger(identity.user.id) || identity.user.id <= 0 || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(identity.user.login)) throw unavailable();
  try { await requireGitFilter(adapter, identity, repo); } catch (e) { if (e instanceof PortalError && e.code === 'AUTO_PR_APPEND_UNAVAILABLE') throw unavailable(); throw e; }
  const author = (await adapter.request<any>('/api/v1/user', identity)).data;
  if (author?.id !== identity.user.id || author.login !== identity.user.login || typeof author.email !== 'string' || author.email.length > 254 || !/^[^\s<>\x00-\x1f\x7f]+@[^\s<>\x00-\x1f\x7f]+$/.test(author.email) || Buffer.from(author.email).toString('utf8') !== author.email) throw unavailable();
  const ref = 'refs/heads/' + plan.branch, remote = `${adapter.config.giteaUrl}/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}.git`;
  let dispatched = false, rejected = false;
  try {
    return await withBareGit({ origin: adapter.config.giteaUrl, token: identity.accessToken!, executable: config.executable }, async git => {
      const run = async (args: string[], input?: Buffer) => { const r = await git.run(args, input); if (r.code !== 0) throw unavailable(); return r.out; };
      await run(['config', 'core.ignoreCase', 'false']);
      await run(['check-ref-format', ref]);
      await run(['fetch', '--quiet', '--no-tags', '--no-recurse-submodules', '--depth=1', '--filter=blob:none', remote, ref]);
      if ((await run(['rev-parse', 'FETCH_HEAD'])).toString().trim() !== plan.baseSha) throw templateWriteChanged();
      if ((await run(['rev-parse', `${plan.baseSha}^{tree}`])).toString().trim() !== plan.treeSha) throw unavailable();
      const old = (await run(['ls-tree', '-z', plan.baseSha, '--', plan.change.path])).toString();
      let mode = '100644';
      if (plan.change.operation === 'create') { if (old) throw templateWriteChanged(); }
      else {
        const match = /^(100644|100755) blob ([a-f0-9]{40})\t([^\0]+)\0$/.exec(old);
        if (!match || match[2] !== plan.oldSha || match[3] !== plan.change.path) throw templateWriteChanged(); mode = match[1];
      }
      await run(['read-tree', plan.baseSha]);
      const blob = plan.change.operation === 'delete' ? '0'.repeat(40) : validCommit((await run(['hash-object', '-w', '--no-filters', '--stdin'], Buffer.from(plan.change.source))).toString().trim());
      await run(['update-index', '-z', '--index-info'], Buffer.from(`${plan.change.operation === 'delete' ? '0' : mode} ${blob}\t${plan.change.path}\0`));
      const treeSha = validCommit((await run(['write-tree'])).toString().trim());
      const commitSha = validCommit((await run(['-c', `user.name=${identity.user.login}`, '-c', `user.email=${author.email}`, 'commit-tree', treeSha, '-p', plan.baseSha], Buffer.from('Manage Issue template source\n'))).toString().trim());
      if ((await run(['rev-list', '--parents', '-n', '1', commitSha])).toString().trim() !== `${commitSha} ${plan.baseSha}` || !(await run(['diff-tree', '--no-commit-id', '--name-only', '-r', '-z', plan.baseSha, commitSha])).equals(Buffer.from(plan.change.path + '\0'))) throw unavailable();
      await beforePush(commitSha);
      dispatched = true;
      const result = await git.run(['push', '--porcelain', '--no-verify', '--no-thin', `--force-with-lease=${ref}:${plan.baseSha}`, remote, `${commitSha}:${ref}`]);
      const outcome = classifyLeasePush(result.code, result.out.toString(), commitSha, ref);
      if (outcome === 'stale' || outcome === 'rejected') { rejected = true; throw outcome === 'stale' ? templateWriteChanged() : new PortalError(409, 'TEMPLATE_GIT_REJECTED', '原生Git拒绝模板提交，请核对分支保护和当前权限。'); }
      if (outcome !== 'accepted') throw templateWriteUncertain();
      return { commitSha, treeSha };
    });
  } catch (e) { if (dispatched && !rejected) throw templateWriteUncertain(); throw e; }
};
