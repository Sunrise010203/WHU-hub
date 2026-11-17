import { createHash } from 'node:crypto';
import type { User } from '../shared/contracts';
import type { ReviewerTeam, ReviewerManagementSnapshot, ReviewerManagementCandidates } from '../shared/reviewer-management';
import { PortalError, type Identity } from './domain';
import type { GiteaAdapter } from './gitea';
import { openReviewerContext, validateReviewerQuery, type ReviewerAudit } from './pr-reviewer-requests';
import { metadataInput, metadataNumber, type MetadataAccess } from './issue-metadata';

const invalid = () => new PortalError(400, 'INVALID_REVIEWER_MANAGEMENT', '请核对完整PR上下文、审核人种类/身份和明确确认。');
const bad = () => new PortalError(502, 'INVALID_REVIEWER_MANAGEMENT', '代码服务未返回完整有效的审核人资料。');
const changed = () => new PortalError(409, 'REVIEWER_MANAGEMENT_CHANGED', 'PR、团队资格或审核人请求已变化，请重新读取。');
const limit = () => new PortalError(413, 'REVIEWER_MANAGEMENT_LIMIT', '完整审核人资料超过门户预算，不会截断或忽略。');
const unsupported = () => new PortalError(422, 'INELIGIBLE_REVIEWER', '目标不是当前可请求的个人或组织仓库审核团队。');
const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const login = (v: unknown): v is string => typeof v === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,99}$/.test(v);
function text(v: unknown, max: number, trimmed = true) { if (typeof v !== 'string' || !v || trimmed && v.trim() !== v || Buffer.byteLength(v) > max || Buffer.from(v).toString('utf8') !== v || /[\x00-\x1f\x7f-\x9f]/.test(v)) throw bad(); return v; }
function people(raw: any, max: number): User[] {
  if (!Array.isArray(raw)) throw bad(); if (raw.length > max) throw limit();
  const rows = raw.map(u => { if (!u || typeof u !== 'object' || Array.isArray(u) || !login(u.login)) throw bad(); const name = u.full_name == null || u.full_name === '' ? u.login : text(u.full_name, 1000, false); return { id: metadataNumber(u.id), login: u.login, name }; });
  if (new Set(rows.map(u => u.id)).size !== rows.length || new Set(rows.map(u => u.login.toLowerCase())).size !== rows.length) throw bad(); return rows;
}
function team(raw: any, org: { id: number; login: string }, scoped: boolean) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw bad();
  const value: ReviewerTeam = { id: metadataNumber(raw.id), name: text(raw.name, 100), organization: org };
  if (!(scoped && raw.organization === null) && (!raw.organization || raw.organization.id !== org.id || raw.organization.name !== org.login)) throw bad();
  const permissions = ['none', 'read', 'write', 'admin', 'owner'];
  if (!permissions.includes(raw.permission) || typeof raw.includes_all_repositories !== 'boolean' || !['private', 'public', 'limited'].includes(raw.visibility) || !Array.isArray(raw.units) || raw.units.length > 30 || new Set(raw.units).size !== raw.units.length || !raw.units_map || typeof raw.units_map !== 'object' || Array.isArray(raw.units_map)) throw bad();
  const units: Record<string, string> = {};
  for (const k of [...raw.units].sort()) { text(k, 100); if (!permissions.includes(raw.units_map[k])) throw bad(); units[k] = raw.units_map[k]; }
  if (Object.keys(raw.units_map).some(k => !Object.hasOwn(units, k))) throw bad();
  return { value, proof: [value, raw.permission, raw.includes_all_repositories, raw.visibility, units], eligible: units['repo.code'] !== undefined && units['repo.code'] !== 'none' && units['repo.pulls'] !== undefined && units['repo.pulls'] !== 'none' };
}
function teams(raw: any, org: { id: number; login: string }, scoped: boolean) {
  if (!Array.isArray(raw)) throw bad(); if (raw.length > 100) throw limit(); const rows = raw.map(r => team(r, org, scoped));
  if (new Set(rows.map(r => r.value.id)).size !== rows.length || new Set(rows.map(r => r.value.name.toLowerCase())).size !== rows.length) throw bad(); return rows.sort((a, b) => a.value.id - b.value.id);
}
const userKey = (users: User[]) => users.map(u => [u.id, u.login]).sort((a, b) => Number(a[0]) - Number(b[0]));
async function open(adapter: GiteaAdapter, id: number, number: number, query: ReturnType<typeof validateReviewerQuery>, rawAccess: MetadataAccess, write = false) {
  const access: MetadataAccess = async rid => { const c = await rawAccess(rid); if (rid === id && c.repo.ownerType !== 'organization' || rid === query.headRepoId && rid !== id && c.repo.ownerType !== 'individual') throw unsupported(); return c; };
  const c = await openReviewerContext(adapter, id, number, query, access, write, true), org = { id: c.initial.target.ownerId!, login: c.initial.target.owner }, root = `/api/v1/repos/${encodeURIComponent(org.login)}/${encodeURIComponent(c.initial.target.name)}`;
  const actor = hash([c.identity.user.id, c.identity.user.login, c.identity.accessToken, [...c.identity.oauthScopes!].sort()]);
  const observe = async () => {
    const current = await c.load(), catalog = teams(await c.send(root + '/teams'), org, true), users = people(current.raw.requested_reviewers, 100), requested = teams(current.raw.requested_reviewers_teams, org, false);
    const latest = await c.load();
    if (hash(userKey(people(latest.raw.requested_reviewers, 100))) !== hash(userKey(users)) || hash(teams(latest.raw.requested_reviewers_teams, org, false).map(t => t.proof)) !== hash(requested.map(t => t.proof))) throw changed();
    const snapshot: ReviewerManagementSnapshot = { context: current.context, users, teams: requested.map(t => t.value), revision: hash([actor, c.binding(), current.raw.id, current.context, userKey(users), requested.map(t => t.proof), catalog.map(t => t.proof)]), nonAtomic: true };
    return { snapshot, catalog, requested };
  };
  const stable = async () => { const a = await observe(), b = await observe(); if (a.snapshot.revision !== b.snapshot.revision) throw changed(); return b; };
  const candidates = async () => {
    const all: User[] = []; let ended = false;
    for (let page = 1; page <= 20; page++) { const raw = await c.send<unknown>(root + `/reviewers?page=${page}&limit=50`), rows = people(raw, 50); all.push(...rows); if (rows.length < 50) { ended = true; break; } }
    if (!ended) throw limit(); const users = people(all.map(u => ({ id: u.id, login: u.login, full_name: u.name })), 1000); return users.filter(u => u.id !== c.initial.pr.author.id);
  };
  return { c, root, stable, candidates };
}
function envelope<T>(value: T): T { if (Buffer.byteLength(JSON.stringify(value)) > 262144) throw limit(); return value; }
export async function readReviewerManagement(adapter: GiteaAdapter, id: number, number: number, raw: unknown, access: MetadataAccess): Promise<ReviewerManagementSnapshot> { const c = await open(adapter, id, number, validateReviewerQuery(raw), access); return envelope((await c.stable()).snapshot); }
export async function reviewerManagementCandidates(adapter: GiteaAdapter, id: number, number: number, raw: unknown, access: MetadataAccess): Promise<ReviewerManagementCandidates> {
  const c = await open(adapter, id, number, validateReviewerQuery(raw), access), a = await c.stable(), users = await c.candidates(), b = await c.stable(); if (a.snapshot.revision !== b.snapshot.revision) throw changed();
  return envelope({ context: b.snapshot.context, users, teams: b.catalog.filter(t => t.eligible).map(t => t.value), complete: true, nonAtomic: true });
}
export async function changeReviewerManagement(adapter: GiteaAdapter, id: number, number: number, raw: unknown, access: MetadataAccess, audit: ReviewerAudit) {
  const v = metadataInput(raw, ['headRepoId', 'base', 'head', 'kind', 'action', 'targetId', 'targetName', 'expectedRevision', 'nonAtomic', 'confirm']);
  if (Object.keys(v).length !== 10 || typeof v.kind !== 'string' || !['user', 'team'].includes(v.kind) || typeof v.action !== 'string' || !['add', 'remove'].includes(v.action) || typeof v.headRepoId !== 'number' || !Number.isSafeInteger(v.headRepoId) || v.headRepoId <= 0 || typeof v.targetId !== 'number' || !Number.isSafeInteger(v.targetId) || v.targetId <= 0 || typeof v.targetName !== 'string' || typeof v.expectedRevision !== 'string' || !/^[a-f0-9]{64}$/.test(v.expectedRevision) || v.nonAtomic !== true || v.confirm !== true) throw invalid();
  try { text(v.targetName, 100); if (v.kind === 'user' && !login(v.targetName)) throw invalid(); } catch { throw invalid(); }
  const query = validateReviewerQuery({ headRepoId: String(v.headRepoId), base: v.base, head: v.head }), c = await open(adapter, id, number, query, access, true), before = await c.stable(), matches = (t: ReviewerTeam | User) => t.id === v.targetId && ('login' in t ? t.login : t.name) === v.targetName;
  if (before.snapshot.revision !== v.expectedRevision) throw changed(); const collection = v.kind === 'team' ? before.snapshot.teams : before.snapshot.users;
  if ((v.action === 'add') === collection.some(matches)) throw changed(); if (v.action === 'add' && collection.length >= 100) throw limit();
  let selected: ReviewerTeam | User;
  if (v.kind === 'team') { const target = (v.action === 'add' ? before.catalog.filter(t => t.eligible).map(t => t.value) : before.snapshot.teams).find(matches); if (!target) throw unsupported(); selected = target; }
  else { if (v.targetId === c.c.initial.pr.author.id) throw unsupported(); if (v.action === 'add' && !(await c.candidates()).some(matches)) throw unsupported(); const account = people([await c.c.send('/api/v1/users/' + encodeURIComponent(v.targetName))], 1)[0]; if (!matches(account)) throw changed(); selected = account; }
  if ((await c.stable()).snapshot.revision !== before.snapshot.revision) throw changed();
  const note = (state: string) => audit(`reviewer_management.${v.kind}.${v.action}.${state}`, id, c.c.actorId, query.head, `${number}:${v.targetId}`); note('started');
  if ((await c.stable()).snapshot.revision !== before.snapshot.revision) throw changed();
  try {
    const r = await adapter.request<Buffer>(c.root + `/pulls/${number}/requested_reviewers`, c.c.identity, { method: v.action === 'add' ? 'POST' : 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ [v.kind === 'team' ? 'team_reviewers' : 'reviewers']: [v.targetName] }) }, 'bytes');
    if (r.status !== (v.action === 'add' ? 201 : 204)) throw bad();
    if (v.action === 'add') { let returned: any; try { returned = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(r.data)); } catch { throw bad(); } if (!Array.isArray(returned) || returned.length !== 1 || returned[0]?.state !== 'REQUEST_REVIEW' || (v.kind === 'team' ? returned[0]?.team?.id : returned[0]?.user?.id) !== selected.id) throw bad(); }
    else if (r.data.length !== 0) throw bad();
    const after = await c.stable(), expectedUsers = v.kind === 'user' ? v.action === 'add' ? [...before.snapshot.users, selected as User] : before.snapshot.users.filter(t => !matches(t)) : before.snapshot.users, expectedTeams = v.kind === 'team' ? v.action === 'add' ? [...before.snapshot.teams, selected as ReviewerTeam] : before.snapshot.teams.filter(t => !matches(t)) : before.snapshot.teams;
    if (hash(userKey(after.snapshot.users)) !== hash(userKey(expectedUsers)) || hash(after.snapshot.teams) !== hash([...expectedTeams].sort((a, b) => a.id - b.id)) || hash(after.catalog.map(t => t.proof)) !== hash(before.catalog.map(t => t.proof))) throw changed();
    note('completed'); if ((await c.stable()).snapshot.revision !== after.snapshot.revision) throw changed(); return envelope(after.snapshot);
  } catch { try { note('uncertain'); } catch { /* Preserve the unknown outcome. */ } throw new PortalError(503, 'WRITE_OUTCOME_UNKNOWN', '审核人请求可能已经改变，请只读核对；不要自动重发、回滚或补偿。'); }
}
