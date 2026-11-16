import assert from 'node:assert/strict';
import { issueEditingFixture } from './issue-editing.test-fixture';

export const batchFlags = { WEB_ISSUE_BATCH_ENABLED: 'true' }, batchRoute = '/issues/batch';
export const batchLabel = (id = 8): any => ({ id, name: id === 8 ? 'target' : 'preserved', color: 'ff0000', description: '', exclusive: false, is_archived: false });
export const batchUser = (id = 2): any => ({ id, login: id === 2 ? 'member' : 'owner', full_name: 'Fixture', email: 'PRIVATE-EMAIL' });
export const batchMilestone = (): any => ({ id: 4, title: 'Target', description: 'Fixture', state: 'closed', open_issues: 0, closed_issues: 0, due_on: null });
export const commands = [
  { kind: 'state', state: 'closed' }, { kind: 'state', state: 'open' },
  { kind: 'label', action: 'add', id: 8 }, { kind: 'label', action: 'remove', id: 8 },
  { kind: 'assignee', action: 'add', id: 2 }, { kind: 'assignee', action: 'remove', id: 2 },
  { kind: 'milestone', id: 4 }, { kind: 'milestone', id: null },
];
export async function issueBatchFixture(t: { after(fn: () => Promise<void>): void }, env: NodeJS.ProcessEnv = batchFlags) {
  const f = await issueEditingFixture(t, env);
  const row = (n: number): any => ({ id: 20 + n, number: n, title: 'Title ' + n, body: 'PRIVATE-BODY-' + n, state: 'open', user: batchUser(1), labels: [batchLabel(7)], assignees: [batchUser(1)], milestone: null, ref: '', is_locked: false, pull_request: null, created_at: '2026-11-14T00:00:00Z', updated_at: '2026-11-14T00:00:00Z', assets: [], projects: null, repository: { id: 10, owner: 'owner', name: 'target' } });
  const state = { rows: [row(1), row(2), row(3)], label: batchLabel(), users: [batchUser(1), batchUser()], milestone: batchMilestone(), edits: 0, hook: undefined as undefined | ((p: string, m: string) => Response | void | Promise<Response | void>), after: undefined as undefined | (() => void | Promise<void>) };
  f.state.hook = async (p, m) => {
    const override = await state.hook?.(p, m); if (override) return override; if (f.state.denied) return;
    if (p.endsWith('/labels/8') && m === 'GET') return Response.json(state.label);
    if (p.endsWith('/assignees') && !p.includes('/issues/')) return Response.json(state.users);
    if (p.endsWith('/milestones/4')) return Response.json(state.milestone);
    const match = p.match(/\/issues\/(\d+)(.*)$/); if (!match) return;
    const row = state.rows.find(r => r.number === Number(match[1])); if (!row) return new Response(null, { status: 404 });
    if (m === 'GET') return Response.json(row);
    const body = f.calls.at(-1)!.body, suffix = match[2]; let status = 201, output: any;
    if (suffix === '/labels') { if (!row.labels.some((l: any) => l.id === 8)) row.labels.push(state.label); status = 200; output = row.labels; }
    else if (suffix === '/labels/8') { row.labels = row.labels.filter((l: any) => l.id !== 8); status = 204; }
    else if (suffix === '/assignees') { if (m === 'POST') { if (!row.assignees.some((u: any) => u.id === 2)) row.assignees.push(batchUser()); } else { row.assignees = row.assignees.filter((u: any) => u.id !== 2); status = 200; } output = row; }
    else { if (Object.hasOwn(body, 'title')) row.title = body.title; if (Object.hasOwn(body, 'body')) row.body = body.body; if (body.state) row.state = body.state; if (Object.hasOwn(body, 'milestone')) row.milestone = body.milestone === 0 ? null : state.milestone; output = row; }
    row.updated_at = new Date(Date.UTC(2026, 10, 14, 0, 0, ++state.edits)).toISOString(); const result = output === undefined ? undefined : structuredClone(output); await state.after?.();
    return status === 204 ? new Response(null, { status }) : Response.json(result, { status });
  };
  const preview = async (change: any = commands[0], numbers = [1, 2]) => { const r = await f.send('POST', batchRoute + '/preview', { numbers, change }); assert.equal(r.statusCode, 200, r.body); return r.json(); };
  const input = async (change: any = commands[0], numbers = [1, 2]) => ({ numbers, change, expectedRevision: (await preview(change, numbers)).revision, confirm: true, nonAtomic: true });
  return { ...f, batch: state, preview, input, apply: (v: any) => f.send('POST', batchRoute + '/apply', v) };
}
