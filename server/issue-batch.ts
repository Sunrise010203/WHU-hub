import { createHash } from 'node:crypto';
import type { IssueBatchChange, IssueBatchPreview, IssueBatchResult } from '../shared/issue-batch';
import { missing, PortalError, type Identity } from './domain';
import { MetadataContext, metadataBad, metadataBodyId, metadataInput, metadataInvalid, metadataNumber, metadataRows, metadataUsers } from './issue-metadata';
import { parseLabel } from './issue-labels';
import { parseMilestone } from './issue-milestones';
import { requireManagementGrant } from './management-auth';

const hash = (v: unknown): string => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const canonical = (v: any): any => Array.isArray(v) ? v.map(canonical) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canonical(v[k])])) : v;
const same = (a: unknown, b: unknown) => hash(canonical(a)) === hash(canonical(b));
const limit = () => new PortalError(413, 'ISSUE_BATCH_LIMIT', '选择、元数据或回包超过批量编辑容量限制，不会截断或部分应用。');
const changed = () => new PortalError(409, 'ISSUE_BATCH_CHANGED', '选择中的Issue、目标元数据或授权已变化，请重新预览。');
const uncertain = () => new PortalError(503, 'ISSUE_BATCH_UNCERTAIN', '批次可能已有部分或全部操作执行，已停止继续派发；请在仍获授权时逐项只读核对，不要重试、续跑、回滚或补偿。');
function actor(i: Identity) { requireManagementGrant(i, 'write:user'); return hash([i.user.id, i.user.login, i.accessToken, [...i.oauthScopes!].sort()]); }
function text(v: unknown, max: number, multiline = false) {
  if (typeof v !== 'string') throw metadataBad(); if (Buffer.byteLength(v) > max) throw limit();
  if (Buffer.from(v).toString('utf8') !== v || (multiline ? /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/ : /[\x00-\x1f\x7f-\x9f]/).test(v)) throw metadataBad(); return v;
}
function date(v: unknown) { const value = text(v, 64); if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?(?:Z|[+-]\d\d:\d\d)$/.test(value) || !Number.isFinite(Date.parse(value))) throw metadataBad(); return value; }
function labels(v: unknown) {
  if (Array.isArray(v) && v.length > 200) throw limit();
  return metadataRows(v, 200, parseLabel).map(l => ({ ...l, name: text(l.name, 1024), description: text(l.description, 16384, true) })).sort((a, b) => a.id - b.id);
}
function users(v: unknown, max = 50) {
  if (Array.isArray(v) && v.length > max) throw limit();
  return metadataUsers(v, max).map(u => { text(u.name, 1000); return { id: u.id, login: u.login }; }).sort((a, b) => a.id - b.id);
}
function milestone(v: any) {
  const m = parseMilestone(v); return { id: m.id, title: text(m.title, 2048), description: text(m.description, 16384, true), state: m.state, dueOn: v.due_on === null ? null : date(v.due_on) };
}
function input(raw: unknown, apply: boolean) {
  const v = metadataInput(raw, ['numbers', 'change', ...(apply ? ['expectedRevision', 'confirm', 'nonAtomic'] : [])]);
  if (!Array.isArray(v.numbers) || !v.numbers.length || v.numbers.length > 20 || new Set(v.numbers).size !== v.numbers.length) throw metadataInvalid();
  const numbers = v.numbers.map(metadataBodyId), c = metadataInput(v.change, ['kind', 'state', 'action', 'id']); let change: IssueBatchChange;
  if (c.kind === 'state') { metadataInput(c, ['kind', 'state']); if (c.state !== 'open' && c.state !== 'closed') throw metadataInvalid(); change = { kind: c.kind, state: c.state }; }
  else if (c.kind === 'label' || c.kind === 'assignee') { metadataInput(c, ['kind', 'action', 'id']); if (c.action !== 'add' && c.action !== 'remove') throw metadataInvalid(); change = { kind: c.kind, action: c.action, id: metadataBodyId(c.id) }; }
  else if (c.kind === 'milestone') { metadataInput(c, ['kind', 'id']); change = { kind: c.kind, id: c.id === null ? null : metadataBodyId(c.id) }; }
  else throw metadataInvalid();
  if (apply && (typeof v.expectedRevision !== 'string' || !/^[a-f0-9]{64}$/.test(v.expectedRevision) || v.confirm !== true || v.nonAtomic !== true)) throw metadataInvalid();
  return { numbers, change, expectedRevision: v.expectedRevision };
}
type Row = ReturnType<IssueBatch['parse']>;
type Candidate = ReturnType<typeof labels>[number] | ReturnType<typeof milestone> | { id: number; login: string } | null;
type Observation = { rows: Row[]; candidate: Candidate };
export class IssueBatch {
  private readonly key: string;
  private context: string | undefined;
  constructor(private readonly c: MetadataContext) { this.key = actor(c.identity); }
  private async access() {
    const current = await this.c.refresh(true);
    if (actor(this.c.identity) !== this.key || actor(current.identity) !== this.key) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份或凭据已变化，请重新登录。');
    if (current.repo.issuesEnabled === false) throw new PortalError(422, 'ISSUE_UNIT_DISABLED', '项目未开启Issue单元。');
    if (current.repo.issuesEnabled !== true) throw metadataBad();
    const repo = current.repo, context = hash([repo.id, repo.ownerId, repo.owner, repo.name, repo.visibility, repo.archived, repo.issuesEnabled]);
    if (this.context !== undefined && this.context !== context) throw changed(); this.context = context;
  }
  private decode(raw: unknown) {
    if (!(raw instanceof Uint8Array)) throw metadataBad(); const bytes = Buffer.from(raw); if (bytes.length > 1048576) throw limit(); const body = bytes.toString('utf8');
    if (!Buffer.from(body).equals(bytes)) throw metadataBad(); try { return JSON.parse(body); } catch { throw metadataBad(); }
  }
  private async read(suffix: string) {
    await this.access(); const r = await this.c.adapter.request<Uint8Array>(this.c.root + suffix, this.c.identity, {}, 'bytes'); await this.access();
    if (r.status !== 200) throw metadataBad(); return this.decode(r.data);
  }
  parse(raw: any, number: number) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || raw.number !== number) throw metadataBad();
    if (raw.pull_request !== null) throw missing();
    if (raw.repository?.id !== this.c.id || this.c.root !== `/api/v1/repos/${encodeURIComponent(raw.repository.owner)}/${encodeURIComponent(raw.repository.name)}` || !['open', 'closed'].includes(raw.state) || typeof raw.is_locked !== 'boolean') throw metadataBad();
    if (!Array.isArray(raw.assets) || raw.assets.length > 100 || raw.projects !== null && !Array.isArray(raw.projects)) throw metadataBad();
    const author = users([raw.user], 1)[0], title = text(raw.title, 1024), body = text(raw.body, 65536, true), createdAt = date(raw.created_at), updatedAt = date(raw.updated_at), ref = text(raw.ref, 512);
    return { id: metadataNumber(raw.id), number, title, state: raw.state as 'open' | 'closed', updatedAt, labels: labels(raw.labels), assignees: users(raw.assignees === null ? [] : raw.assignees), milestone: raw.milestone === null ? null : milestone(raw.milestone), retained: hash(canonical([body, author, createdAt, ref, raw.is_locked, raw.assets, raw.projects])) };
  }
  private async observe(numbers: number[], change: IssueBatchChange, previous: Candidate = null): Promise<Observation> {
    const rows: Row[] = []; for (const n of numbers) rows.push(this.parse(await this.read('/issues/' + n), n));
    if (new Set(rows.map(r => r.id)).size !== rows.length) throw metadataBad();
    for (const values of [rows.flatMap(r => r.labels), rows.flatMap(r => r.assignees), rows.flatMap(r => r.milestone ? [r.milestone] : [])]) {
      const byId = new Map<number, unknown>();
      for (const value of values) { if (byId.has(value.id) && !same(byId.get(value.id), value)) throw metadataBad(); byId.set(value.id, value); }
    }
    const allUsers = rows.flatMap(r => r.assignees);
    for (const u of allUsers) if (allUsers.some(other => other.id !== u.id && other.login.toLowerCase() === u.login.toLowerCase())) throw metadataBad();
    let candidate: Candidate = null;
    if (change.kind === 'label') {
      candidate = labels([await this.read('/labels/' + change.id)])[0]; if (candidate.id !== change.id) throw metadataBad();
      if (candidate.exclusive || candidate.archived || /\/|::/.test(candidate.name)) throw new PortalError(422, 'UNSUPPORTED_ISSUE_LABEL', '批量修改仅支持本仓库普通非归档、非互斥标签。');
    } else if (change.kind === 'milestone' && change.id !== null) { candidate = milestone(await this.read('/milestones/' + change.id)); if (candidate.id !== change.id) throw metadataBad(); }
    else if (change.kind === 'assignee') {
      if (change.action === 'add') { candidate = users(await this.read('/assignees'), 500).find(u => u.id === change.id) ?? null; if (!candidate) throw missing(); }
      else {
        const bound = rows.flatMap(r => r.assignees).filter(u => u.id === change.id); if (new Set(bound.map(u => u.login)).size > 1) throw metadataBad();
        candidate = bound[0] ?? previous;
      }
    }
    if (candidate) {
      const bound = change.kind === 'label' ? rows.flatMap(r => r.labels) : change.kind === 'assignee' ? rows.flatMap(r => r.assignees) : rows.flatMap(r => r.milestone ? [r.milestone] : []);
      if (bound.some(value => value.id === candidate!.id && !same(value, candidate))) throw metadataBad();
    }
    await this.access(); return { rows, candidate };
  }
  private expected(row: Row, change: IssueBatchChange, candidate: Candidate): Row {
    if (change.kind === 'state') return { ...row, state: change.state };
    if (change.kind === 'milestone') return { ...row, milestone: candidate as Row['milestone'] };
    if (change.kind === 'label') return { ...row, labels: (change.action === 'add' ? row.labels.some(l => l.id === change.id) ? row.labels : [...row.labels, candidate as Row['labels'][number]] : row.labels.filter(l => l.id !== change.id)).sort((a, b) => a.id - b.id) };
    return { ...row, assignees: (change.action === 'add' ? row.assignees.some(u => u.id === change.id) ? row.assignees : [...row.assignees, candidate as Row['assignees'][number]] : row.assignees.filter(u => u.id !== change.id)).sort((a, b) => a.id - b.id) };
  }
  private view(o: Observation, change: IssueBatchChange): IssueBatchPreview {
    const target = o.candidate === null ? null : { id: o.candidate.id, display: 'login' in o.candidate ? o.candidate.login : 'name' in o.candidate ? o.candidate.name : o.candidate.title };
    return this.bounded({ change, target, items: o.rows.map(r => ({ id: r.id, number: r.number, title: r.title, state: r.state, updatedAt: r.updatedAt, labels: r.labels.map(({ id, name }) => ({ id, name })), assignees: r.assignees, milestone: r.milestone === null ? null : { id: r.milestone.id, title: r.milestone.title, state: r.milestone.state }, willChange: !same(r, this.expected(r, change, o.candidate)) })), revision: hash(canonical([this.key, this.context, this.c.id, this.c.root, change, o])), complete: true, nonAtomic: true });
  }
  private bounded<T>(v: T): T { if (Buffer.byteLength(JSON.stringify(v)) > 262144) throw limit(); return v; }
  private async snapshot(numbers: number[], change: IssueBatchChange) {
    const a = await this.observe(numbers, change), b = await this.observe(numbers, change); if (!same(a, b)) throw changed(); await this.access(); return b;
  }
  async preview(raw: unknown): Promise<IssueBatchPreview> { const v = input(raw, false); return this.view(await this.snapshot(v.numbers, v.change), v.change); }
  async apply(raw: unknown): Promise<IssueBatchResult> {
    const v = input(raw, true), initial = await this.snapshot(v.numbers, v.change), preview = this.view(initial, v.change);
    if (preview.revision !== v.expectedRevision) throw changed();
    if (preview.items.every(r => !r.willChange)) throw new PortalError(422, 'ISSUE_BATCH_NO_CHANGES', '所有选中Issue已满足目标状态，没有派发任何操作。');
    let working = initial, dispatched = false; const results: IssueBatchResult['results'] = [];
    try {
      for (let index = 0; index < v.numbers.length; index++) {
        const current = await this.observe(v.numbers, v.change, initial.candidate); if (!same(current, working)) throw changed();
        const row = working.rows[index], expected = this.expected(row, v.change, working.candidate), number = row.number;
        if (same(row, expected)) { results.push({ number, status: 'unchanged' }); continue; }
        const change = v.change; let suffix = '/issues/' + number, method = 'PATCH', body: unknown, status = 201;
        if (change.kind === 'state') body = { state: change.state };
        else if (change.kind === 'milestone') body = { milestone: change.id ?? 0 };
        else if (change.kind === 'label') { suffix += '/labels' + (change.action === 'remove' ? '/' + change.id : ''); method = change.action === 'add' ? 'POST' : 'DELETE'; body = change.action === 'add' ? { labels: [change.id] } : undefined; status = change.action === 'add' ? 200 : 204; }
        else { suffix += '/assignees'; method = change.action === 'add' ? 'POST' : 'DELETE'; body = { assignees: [(working.candidate as { login: string }).login] }; status = change.action === 'add' ? 201 : 200; }
        await this.access(); dispatched = true;
        if (!results.some(r => r.status === 'changed')) this.c.recordWrite('issue_batch.started', `issues:${v.numbers.join(',')}:non-atomic`);
        this.c.recordWrite('issue_batch.item.started', `issue:${number}:${change.kind}:non-atomic`);
        await this.access();
        const r = await this.c.adapter.request<Uint8Array>(this.c.root + suffix, this.c.identity, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) }, 'bytes'); await this.access();
        if (r.status !== status) throw metadataBad();
        if (status === 204) { if (!(r.data instanceof Uint8Array) || r.data.length) throw metadataBad(); }
        else if (change.kind === 'label') { if (!same(labels(this.decode(r.data)), expected.labels)) throw metadataBad(); }
        else { const returned = this.parse(this.decode(r.data), number); if (!same({ ...returned, updatedAt: row.updatedAt }, expected)) throw metadataBad(); }
        const after = await this.observe(v.numbers, v.change, initial.candidate), wanted = { ...working, rows: working.rows.map((r, i) => i === index ? { ...expected, updatedAt: after.rows[i].updatedAt } : r) };
        if (!same(after, wanted)) throw metadataBad(); working = after; results.push({ number, status: 'changed' }); this.c.recordWrite('issue_batch.item.completed', `issue:${number}:${change.kind}:non-atomic`);
      }
      for (let i = 0; i < 2; i++) if (!same(await this.observe(v.numbers, v.change, initial.candidate), working)) throw changed();
      this.c.recordWrite('issue_batch.completed', `issues:${v.numbers.join(',')}:non-atomic`); await this.access(); return this.bounded({ results, snapshot: this.view(working, v.change) });
    } catch (e) { if (dispatched) throw uncertain(); throw e; }
  }
}
