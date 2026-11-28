import { createHash } from 'node:crypto';
import type { IssueBatchChange, IssueBatchPreview, IssueBatchResult, IssueBatchPlanChange, IssueBatchPlanPreview, IssueBatchPlanResult } from '../shared/issue-batch';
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
function command(raw: unknown, plan: boolean): IssueBatchPlanChange {
  const c = metadataInput(raw, ['kind', 'state', 'action', 'id', ...(plan ? ['title', 'body'] : [])]); let change: IssueBatchPlanChange;
  if (c.kind === 'state') { metadataInput(c, ['kind', 'state']); if (c.state !== 'open' && c.state !== 'closed') throw metadataInvalid(); change = { kind: c.kind, state: c.state }; }
  else if (c.kind === 'label' || c.kind === 'assignee') { metadataInput(c, ['kind', 'action', 'id']); if (c.action !== 'add' && c.action !== 'remove') throw metadataInvalid(); change = { kind: c.kind, action: c.action, id: metadataBodyId(c.id) }; }
  else if (c.kind === 'milestone') { metadataInput(c, ['kind', 'id']); change = { kind: c.kind, id: c.id === null ? null : metadataBodyId(c.id) }; }
  else if (plan && c.kind === 'content') {
    metadataInput(c, ['kind', 'title', 'body']); if (!Object.hasOwn(c, 'title') && !Object.hasOwn(c, 'body')) throw metadataInvalid(); change = { kind: 'content' };
    for (const key of ['title', 'body'] as const) if (Object.hasOwn(c, key)) {
      if (typeof c[key] !== 'string') throw metadataInvalid(); const value = key === 'title' ? c[key].trim() : c[key];
      if (Buffer.byteLength(value) > (key === 'title' ? 1024 : 65536)) throw limit();
      if (Buffer.from(value).toString('utf8') !== value || (key === 'title' ? /[\x00-\x1f\x7f-\x9f]/ : /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/).test(value) || key === 'title' && (!value || [...value].length > 200)) throw metadataInvalid();
      change[key] = value;
    }
  } else throw metadataInvalid();
  return change;
}
function input(raw: unknown, apply: boolean, plan = false) {
  const v = metadataInput(raw, [...(plan ? ['edits'] : ['numbers', 'change']), ...(apply ? ['expectedRevision', 'confirm', 'nonAtomic'] : [])]);
  const change = plan ? undefined : command(v.change, false) as IssueBatchChange;
  const selections = plan ? v.edits : v.numbers;
  if (!Array.isArray(selections) || !selections.length || selections.length > 20) throw metadataInvalid();
  const edits: { number: number; changes: IssueBatchPlanChange[] }[] = plan ? selections.map((raw: unknown) => {
    const edit = metadataInput(raw, ['number', 'changes']); if (!Array.isArray(edit.changes) || !edit.changes.length || edit.changes.length > 8) throw metadataInvalid();
    const changes = edit.changes.map((c: unknown) => command(c, true)), keys = changes.map((c: IssueBatchPlanChange) => c.kind === 'label' || c.kind === 'assignee' ? c.kind + ':' + c.id : c.kind);
    if (new Set(keys).size !== keys.length) throw metadataInvalid(); return { number: metadataBodyId(edit.number), changes };
  }) : selections.map((n: unknown) => ({ number: metadataBodyId(n), changes: [change!] }));
  const numbers = edits.map(e => e.number), steps = edits.flatMap(e => e.changes.map((change, index) => ({ number: e.number, index, change })));
  if (new Set(numbers).size !== numbers.length || plan && steps.length > 40) throw metadataInvalid();
  if (apply && (typeof v.expectedRevision !== 'string' || !/^[a-f0-9]{64}$/.test(v.expectedRevision) || v.confirm !== true || v.nonAtomic !== true)) throw metadataInvalid();
  return { numbers, change, steps, edits, plan, expectedRevision: v.expectedRevision };
}

type Input = ReturnType<typeof input>;
type Row = ReturnType<IssueBatch['parse']>;
type Candidate = ReturnType<typeof labels>[number] | ReturnType<typeof milestone> | { id: number; login: string } | null;
type Observation = { rows: Row[]; candidates: Candidate[] };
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
    return { id: metadataNumber(raw.id), number, title, body, state: raw.state as 'open' | 'closed', updatedAt, labels: labels(raw.labels), assignees: users(raw.assignees === null ? [] : raw.assignees), milestone: raw.milestone === null ? null : milestone(raw.milestone), retained: hash(canonical([author, createdAt, ref, raw.is_locked, raw.assets, raw.projects])) };
  }
  private async observe(v: Input, previous: Candidate[] = []): Promise<Observation> {
    const numbers = v.numbers;
    const rows: Row[] = []; for (const n of numbers) rows.push(this.parse(await this.read('/issues/' + n), n));
    if (new Set(rows.map(r => r.id)).size !== rows.length) throw metadataBad();
    for (const values of [rows.flatMap(r => r.labels), rows.flatMap(r => r.assignees), rows.flatMap(r => r.milestone ? [r.milestone] : [])]) {
      const byId = new Map<number, unknown>();
      for (const value of values) { if (byId.has(value.id) && !same(byId.get(value.id), value)) throw metadataBad(); byId.set(value.id, value); }
    }
    const allUsers = rows.flatMap(r => r.assignees);
    for (const u of allUsers) if (allUsers.some(other => other.id !== u.id && other.login.toLowerCase() === u.login.toLowerCase())) throw metadataBad();
    const candidates: Candidate[] = [], cache = new Map<string, any>();
    const source = async (suffix: string) => { if (!cache.has(suffix)) cache.set(suffix, await this.read(suffix)); return cache.get(suffix); };
    for (const [index, { change }] of v.steps.entries()) {
      let candidate: Candidate = null;
      if (change.kind === 'label') {
        candidate = labels([await source('/labels/' + change.id)])[0]; if (candidate.id !== change.id) throw metadataBad();
        if (candidate.exclusive || candidate.archived || /\/|::/.test(candidate.name)) throw new PortalError(422, 'UNSUPPORTED_ISSUE_LABEL', '批量修改仅支持本仓库普通非归档、非互斥标签。');
      } else if (change.kind === 'milestone' && change.id !== null) { candidate = milestone(await source('/milestones/' + change.id)); if (candidate.id !== change.id) throw metadataBad(); }
      else if (change.kind === 'assignee') {
        if (change.action === 'add') { candidate = users(await source('/assignees'), 500).find(u => u.id === change.id) ?? null; if (!candidate) throw missing(); }
        else {
          const bound = rows.flatMap(r => r.assignees).filter(u => u.id === change.id); if (new Set(bound.map(u => u.login)).size > 1) throw metadataBad();
          candidate = bound[0] ?? previous[index] ?? null;
        }
      }
      if (candidate) {
        const bound = change.kind === 'label' ? rows.flatMap(r => r.labels) : change.kind === 'assignee' ? rows.flatMap(r => r.assignees) : rows.flatMap(r => r.milestone ? [r.milestone] : []);
        if (bound.some(value => value.id === candidate!.id && !same(value, candidate))) throw metadataBad();
      }
      candidates.push(candidate);
    }
    await this.access(); return { rows, candidates };
  }
  private expected(row: Row, change: IssueBatchPlanChange, candidate: Candidate): Row {
    if (change.kind === 'content') return { ...row, ...(change.title === undefined ? {} : { title: change.title }), ...(change.body === undefined ? {} : { body: change.body }) };
    if (change.kind === 'state') return { ...row, state: change.state };
    if (change.kind === 'milestone') return { ...row, milestone: candidate as Row['milestone'] };
    if (change.kind === 'label') return { ...row, labels: (change.action === 'add' ? row.labels.some(l => l.id === change.id) ? row.labels : [...row.labels, candidate as Row['labels'][number]] : row.labels.filter(l => l.id !== change.id)).sort((a, b) => a.id - b.id) };
    return { ...row, assignees: (change.action === 'add' ? row.assignees.some(u => u.id === change.id) ? row.assignees : [...row.assignees, candidate as Row['assignees'][number]] : row.assignees.filter(u => u.id !== change.id)).sort((a, b) => a.id - b.id) };
  }
  private view(o: Observation, v: Input): IssueBatchPreview | IssueBatchPlanPreview {
    const target = (c: Candidate) => c === null ? null : { id: c.id, display: 'login' in c ? c.login : 'name' in c ? c.name : c.title };
    const items = o.rows.map(r => {
      let projected = r; const changes = v.steps.flatMap((step, index) => { if (step.number !== r.number) return []; const next = this.expected(projected, step.change, o.candidates[index]), willChange = !same(projected, next); projected = next; return [{ change: step.change, target: target(o.candidates[index]), willChange }]; });
      return { id: r.id, number: r.number, title: r.title, state: r.state, updatedAt: r.updatedAt, labels: r.labels.map(({ id, name }) => ({ id, name })), assignees: r.assignees, milestone: r.milestone === null ? null : { id: r.milestone.id, title: r.milestone.title, state: r.milestone.state }, willChange: changes.some(s => s.willChange), ...(v.plan ? { changes, ...(changes.some(s => s.change.kind === 'content') ? { body: r.body } : {}) } : {}) };
    });
    return this.bounded({ ...(v.plan ? {} : { change: v.change!, target: target(o.candidates[0]) }), items, revision: hash(canonical([this.key, this.context, this.c.id, this.c.root, v.plan ? v.edits : v.change, o])), complete: true, nonAtomic: true }) as IssueBatchPreview | IssueBatchPlanPreview;
  }
  private bounded<T>(v: T): T { if (Buffer.byteLength(JSON.stringify(v)) > 262144) throw limit(); return v; }
  private async snapshot(v: Input) {
    const a = await this.observe(v), b = await this.observe(v); if (!same(a, b)) throw changed(); await this.access(); return b;
  }
  async preview(raw: unknown): Promise<IssueBatchPreview> { const v = input(raw, false); return this.view(await this.snapshot(v), v) as IssueBatchPreview; }
  async previewPlan(raw: unknown): Promise<IssueBatchPlanPreview> { const v = input(raw, false, true), o = await this.snapshot(v); this.planBudget(o, v); return this.view(o, v) as IssueBatchPlanPreview; }
  async apply(raw: unknown): Promise<IssueBatchResult> { return await this.execute(input(raw, true)) as IssueBatchResult; }
  async applyPlan(raw: unknown): Promise<IssueBatchPlanResult> { return await this.execute(input(raw, true, true)) as IssueBatchPlanResult; }
  private planBudget(o: Observation, v: Input) {
    const rows = [...o.rows];
    for (const [index, step] of v.steps.entries()) {
      const i = v.numbers.indexOf(step.number), next = this.expected(rows[i], step.change, o.candidates[index]);
      if (next.labels.length > 200 || next.assignees.length > 50) throw limit(); rows[i] = next;
    }
    // Native updatedAt may grow after dispatch; reserve its entire accepted size.
    this.bounded({ results: v.steps.map(s => ({ number: s.number, index: s.index, status: 'unchanged' })), snapshot: this.view({ ...o, rows: rows.map(r => ({ ...r, updatedAt: 'x'.repeat(64) })) }, v) });
  }
  private async execute(v: Input): Promise<IssueBatchResult | IssueBatchPlanResult> {
    const initial = await this.snapshot(v), preview = this.view(initial, v);
    if (preview.revision !== v.expectedRevision) throw changed();
    if (preview.items.every(r => !r.willChange)) throw new PortalError(422, 'ISSUE_BATCH_NO_CHANGES', '所有选中Issue已满足目标状态，没有派发任何操作。');
    if (v.plan) this.planBudget(initial, v);
    let working = initial, dispatched = false; const results: { number: number; index?: number; status: 'changed' | 'unchanged' }[] = [];
    try {
      for (const [stepIndex, step] of v.steps.entries()) {
        const current = await this.observe(v, initial.candidates); if (!same(current, working)) throw changed();
        const index = v.numbers.indexOf(step.number), row = working.rows[index], change = step.change, expected = this.expected(row, change, working.candidates[stepIndex]), number = row.number, result = { number, ...(v.plan ? { index: step.index } : {}) };
        if (same(row, expected)) { results.push({ ...result, status: 'unchanged' }); continue; }
        let suffix = '/issues/' + number, method = 'PATCH', body: unknown, status = 201;
        if (change.kind === 'state') body = { state: change.state };
        else if (change.kind === 'milestone') body = { milestone: change.id ?? 0 };
        else if (change.kind === 'content') { const { kind, ...patch } = change; body = patch; }
        else if (change.kind === 'label') { suffix += '/labels' + (change.action === 'remove' ? '/' + change.id : ''); method = change.action === 'add' ? 'POST' : 'DELETE'; body = change.action === 'add' ? { labels: [change.id] } : undefined; status = change.action === 'add' ? 200 : 204; }
        else { suffix += '/assignees'; method = change.action === 'add' ? 'POST' : 'DELETE'; body = { assignees: [(working.candidates[stepIndex] as { login: string }).login] }; status = change.action === 'add' ? 201 : 200; }
        await this.access(); dispatched = true;
        const event = v.plan ? 'issue_batch_plan' : 'issue_batch', detail = `issue:${number}:${change.kind}${v.plan ? ':' + step.index : ''}:non-atomic`;
        if (!results.some(r => r.status === 'changed')) this.c.recordWrite(event + '.started', `issues:${v.numbers.join(',')}:non-atomic`);
        this.c.recordWrite(event + '.item.started', detail);
        await this.access();
        const r = await this.c.adapter.request<Uint8Array>(this.c.root + suffix, this.c.identity, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) }, 'bytes'); await this.access();
        if (r.status !== status) throw metadataBad();
        if (status === 204) { if (!(r.data instanceof Uint8Array) || r.data.length) throw metadataBad(); }
        else if (change.kind === 'label') { if (!same(labels(this.decode(r.data)), expected.labels)) throw metadataBad(); }
        else { const returned = this.parse(this.decode(r.data), number); if (!same({ ...returned, updatedAt: row.updatedAt }, expected)) throw metadataBad(); }
        const after = await this.observe(v, initial.candidates), wanted = { ...working, rows: working.rows.map((r, i) => i === index ? { ...expected, updatedAt: after.rows[i].updatedAt } : r) };
        if (!same(after, wanted)) throw metadataBad(); working = after; results.push({ ...result, status: 'changed' }); this.c.recordWrite(event + '.item.completed', detail);
      }
      for (let i = 0; i < 2; i++) if (!same(await this.observe(v, initial.candidates), working)) throw changed();
      this.c.recordWrite((v.plan ? 'issue_batch_plan' : 'issue_batch') + '.completed', `issues:${v.numbers.join(',')}:non-atomic`); await this.access(); return this.bounded({ results, snapshot: this.view(working, v) }) as IssueBatchResult | IssueBatchPlanResult;
    } catch (e) { if (dispatched) throw uncertain(); throw e; }
  }
}
