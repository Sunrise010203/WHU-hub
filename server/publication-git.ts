import type { Repository } from '../shared/contracts';
import { PortalError, validCommit } from './domain';
import { withBareGit, type BareGit } from './git-process';

const changed = () => new PortalError(409, 'PUBLICATION_GIT_HISTORY_CHANGED', '候选必须基于当前已发布版本，请同步历史后重新申请。');
const uncertain = () => new PortalError(503, 'PUBLICATION_GIT_OUTCOME_UNKNOWN', '代码服务尚未确认更新结果，请通过审核工作台核对。');
const remote = (origin: string, repo: Repository) => `${origin}/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}.git`;

export async function withPublicationUpdate(
  origin: string, token: string, source: Repository, target: Repository, candidate: string, base: string,
  consume: (push: () => Promise<void>) => Promise<void>,
) {
  return withBareGit({ origin: new URL(origin).origin, token }, async git => {
    await consume(await preparePublicationPush(git, origin, source, target, candidate, base));
  });
}

export async function preparePublicationPush(
  git: Pick<BareGit, 'run'>, origin: string, source: Repository, target: Repository, candidate: string, base: string,
) {
  const sourceRef = 'refs/heads/' + source.defaultBranch, targetRef = 'refs/heads/' + target.defaultBranch;
  if ((await git.run(['check-ref-format', sourceRef])).code || (await git.run(['check-ref-format', targetRef])).code) throw changed();
  const fetched = await git.run(['fetch', '--no-tags', '--no-recurse-submodules', '--no-write-fetch-head', remote(origin, source), `${sourceRef}:refs/heads/candidate`]);
  if (fetched.code) throw uncertain();
  const head = await git.run(['rev-parse', '--verify', 'refs/heads/candidate^{commit}']);
  if (head.code || validCommit(head.out.toString().trim()) !== candidate || candidate === base) throw changed();
  const ancestry = await git.run(['merge-base', '--is-ancestor', base, candidate]);
  if (ancestry.code !== 0) throw changed();
  return async () => {
    const result = await git.run(['push', '--porcelain', '--no-verify', '--no-thin', `--force-with-lease=${targetRef}:${base}`, remote(origin, target), `${candidate}:${targetRef}`]);
    if (result.code !== 0) throw uncertain();
  };
}
