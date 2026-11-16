import { createHash } from 'node:crypto';
import type { WikiHistoricalBody, WikiRestoreResult } from '../shared/wiki-history-body';
import { missing, PortalError, type Identity } from './domain';
import { MetadataContext, metadataFlag } from './issue-metadata';
import { requireManagementGrant } from './management-auth';
import { wikiFlags, wikiName, wikiObject, wikiInvalid, wikiPage, wikiHistory } from './wiki';
import { readWikiHistoryGit, restoreWikiHistoryGit, wikiGitConfig, wikiHistoryChanged, wikiRestoreUncertain, type WikiGitReader, type WikiGitWriter } from './wiki-history-git';

const digest = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const actor = (i: Identity) => { requireManagementGrant(i, 'write:user'); if (!i.accessToken || !Number.isSafeInteger(i.user.id) || i.user.id <= 0 || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(i.user.login)) throw wikiInvalid(); return digest([i.user.id, i.user.login, i.accessToken, [...i.oauthScopes!].sort()]); };
export function wikiHistoryBodyFlags(env: NodeJS.ProcessEnv) {
  const base = wikiFlags(env), body = metadataFlag(env, 'WEB_WIKI_HISTORY_BODY_ENABLED'), restore = metadataFlag(env, 'WEB_WIKI_HISTORY_RESTORE_ENABLED');
  if (body && (!base.read || !base.history)) throw Error('WEB_WIKI_HISTORY_BODY_ENABLED requires Wiki read and history');
  if (restore && (!body || !base.write)) throw Error('WEB_WIKI_HISTORY_RESTORE_ENABLED requires history body and Wiki write');
  return { ...base, body, restore, git: wikiGitConfig(env) };
}
export function wikiHistoricalSha(v: unknown): string { if (typeof v !== 'string' || !/^(?!0{40}$)[a-f0-9]{40}$/.test(v)) throw wikiInvalid(); return v; }
async function authority(c: MetadataContext, write: boolean) {
  const initial = await c.refresh(write), identity = actor(initial.identity);
  const key = (v: typeof initial) => {
    const r = v.repo;
    if (r.wikiEnabled === false) throw new PortalError(422, 'WIKI_UNIT_DISABLED', '项目未开启原生Wiki。');
    if (r.externalWiki === true) throw new PortalError(422, 'UNSUPPORTED_EXTERNAL_WIKI', '门户不访问外部Wiki。');
    if (r.wikiEnabled !== true || r.externalWiki !== false || typeof r.createdAt !== 'string' || !Number.isFinite(Date.parse(r.createdAt)) || typeof r.archived !== 'boolean') throw new PortalError(502, 'INVALID_WIKI_RESPONSE', '项目Wiki身份信息不完整。');
    return digest([r.id, r.ownerId, r.owner, r.name, r.createdAt, r.visibility, r.archived, r.wikiEnabled, r.externalWiki, r.permissions]);
  };
  const project = key(initial);
  const fresh = async () => { const current = await c.refresh(write); if (actor(current.identity) !== identity || actor(c.identity) !== identity || key(current) !== project) throw wikiHistoryChanged(); };
  await fresh(); return { ...initial, fresh, binding: digest([c.adapter.config.giteaUrl, c.id, identity, project]) };
}
async function prepare(c: MetadataContext, name: string, selectedSha: string, unicode: boolean, config: { executable: string }, write: boolean, reader: WikiGitReader) {
  wikiName(name, unicode); wikiHistoricalSha(selectedSha); const ctx = await authority(c, write);
  const native = async () => {
    await ctx.fresh(); const current = await wikiPage(c, name, unicode); await ctx.fresh(); const history = await wikiHistory(c, name, unicode); await ctx.fresh();
    if (history.currentCommitSha !== current.page.commitSha) throw wikiHistoryChanged();
    if (!history.commits.some(row => row.sha === selectedSha)) throw missing(); return { current, history };
  };
  const before = await native(), input = { path: encodeURIComponent(name) + '.md', selectedSha, currentSha: before.current.page.commitSha, currentBody: before.current.page.body };
  const proof = await reader(c.adapter, c.identity, ctx.repo, input, ctx.fresh, async () => { if (digest(await native()) !== digest(before)) throw wikiHistoryChanged(); }, config); await ctx.fresh();
  const body: WikiHistoricalBody = { name, title: before.current.page.title, commitSha: selectedSha, body: proof.body, currentCommitSha: before.current.page.commitSha, wikiHeadSha: proof.headSha, revision: digest(['wiki-historical-body', ctx.binding, before, proof, input]), nonAtomic: true, historyRetained: true };
  return { ctx, before, input, proof, body };
}
export async function wikiHistoricalBody(c: MetadataContext, name: string, selectedSha: string, unicode: boolean, config: { executable: string }, reader: WikiGitReader = readWikiHistoryGit): Promise<WikiHistoricalBody> {
  return (await prepare(c, name, selectedSha, unicode, config, false, reader)).body;
}
export async function restoreWikiHistoricalBody(c: MetadataContext, name: string, raw: unknown, unicode: boolean, config: { executable: string }, reader: WikiGitReader = readWikiHistoryGit, writer: WikiGitWriter = restoreWikiHistoryGit): Promise<WikiRestoreResult> {
  const v = wikiObject(raw, ['commitSha', 'expectedRevision', 'confirm', 'nonAtomic', 'confirmHistoryRetained']);
  if (Object.keys(v).length !== 5 || typeof v.expectedRevision !== 'string' || !/^[a-f0-9]{64}$/.test(v.expectedRevision) || v.confirm !== true || v.nonAtomic !== true || v.confirmHistoryRetained !== true) throw wikiInvalid();
  const selected = wikiHistoricalSha(v.commitSha), p = await prepare(c, name, selected, unicode, config, true, reader);
  if (p.body.revision !== v.expectedRevision) throw wikiHistoryChanged();
  if (p.before.current.page.body === p.proof.body) throw new PortalError(422, 'WIKI_NO_CHANGE', '历史正文与当前正文相同，未派发恢复。');
  if (p.before.history.commits.length >= 100) throw new PortalError(413, 'WIKI_HISTORY_LIMIT', '恢复会超出当前页面历史读取预算，未派发写入。');
  let applied = false, attempted = p.proof.headSha;
  const detail = (child: string) => JSON.stringify({ nameHash: digest(name), baseSha: p.proof.headSha, selectedSha: selected, commitSha: child });
  try {
    const result = await writer(c.adapter, c.identity, p.ctx.repo, { ...p.input, ...p.proof }, p.ctx.fresh, async child => {
      const latest = await prepare(c, name, selected, unicode, config, true, reader); if (latest.body.revision !== p.body.revision) throw wikiHistoryChanged();
      await p.ctx.fresh(); attempted = child; c.recordWrite('wiki.restore.started', detail(child));
    }, config); applied = true; attempted = result.commitSha; await p.ctx.fresh();
    const after = await prepare(c, name, selected, unicode, config, true, reader);
    if (after.before.current.page.name !== name || after.before.current.page.title !== p.before.current.page.title || after.before.current.page.body !== p.proof.body || after.before.current.page.commitSha !== result.commitSha || after.proof.headSha !== result.commitSha || after.proof.treeSha !== result.treeSha || after.proof.currentBlob !== p.proof.selectedBlob || after.proof.mode !== p.proof.mode || after.proof.ref !== p.proof.ref) throw wikiRestoreUncertain();
    if (digest(after.before.history.commits.slice(1)) !== digest(p.before.history.commits) || after.before.history.commits[0]?.sha !== result.commitSha) throw wikiRestoreUncertain();
    await p.ctx.fresh(); c.recordWrite('wiki.restore.completed', detail(result.commitSha));
    return { name, restoredFrom: selected, baseSha: p.proof.headSha, commitSha: result.commitSha, treeSha: result.treeSha, nonAtomic: true, historyRetained: true };
  } catch (e) {
    if (applied || e instanceof PortalError && e.code === 'WIKI_RESTORE_UNCERTAIN') { try { c.recordWrite('wiki.restore.uncertain', detail(attempted)); } catch { /* No replay or compensating write. */ } throw wikiRestoreUncertain(); }
    throw e;
  }
}
