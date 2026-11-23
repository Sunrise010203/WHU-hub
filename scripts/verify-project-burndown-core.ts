import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { ProjectEventStore } from '../server/project-event-store';
import { consumeProjectEventPage, projectEventStream } from '../server/project-event-consumer';
import { calculateProjectBurndown } from '../server/project-burndown';
import { verifyProjectFieldHistory } from './verify-project-field-history';

export async function verifyProjectBurndownCore(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, reader: Identity, passwords: Map<string, string>, work: string, restartNative: () => Promise<void>, startCoverage: () => string, afterCore?: (fields: import('../server/project-custom-fields').ProjectCustomFields, scope: { key: string; projectId: number }, identity: Identity, repository: import('../shared/contracts').Repository) => Promise<void>) {
  const checks: string[] = []; let completed = false, phase = 'prior SQL history chain';
  try {
    const prior = await verifyProjectFieldHistory(adapter, service, owner, reader, passwords, work, restartNative, startCoverage, async (fields, scope, identity, repository) => {
      const root = `/api/v1/repos/${repository.owner}/${repository.name}`, file = path.join(work, 'burndown-events.sqlite'), events = new ProjectEventStore(file);
      const fixture = async (suffix: string, method = 'GET', body?: unknown) => (await adapter.request<any>(root + suffix, owner, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })).data;
      const access = async (id: number) => { assert.equal((await adapter.currentUser(identity)).id, identity.user.id); return { identity, repo: await adapter.repo(identity, id) }; };
      const stream = projectEventStream(adapter.config.giteaUrl, await adapter.repo(identity, repository.id), identity.user.id);
      const date = new Date().toISOString().slice(0, 10), request = { from: date, to: date, metric: { type: 'count' as const } };
      const read = async () => {
        for (let i = 0; i < 200; i++) { await consumeProjectEventPage(adapter, repository.id, access, events); if (events.checkpoint(stream)!.caughtUp) return events.history(stream, events.checkpoint(stream)!.version); }
        throw Error('Synthetic complete history did not catch up');
      };
      const plot = async () => { const h = await read(); return { h, calculated: calculateProjectBurndown(h, scope.projectId, request) }; };
      const editMember = async (target: number, operation: 'attach' | 'detach', project = scope.projectId) => { const before = await fixture(`/projects/${project}/membership/reliable?target_id=${target}`); await fixture(`/projects/${project}/membership/reliable`, 'POST', { operation, target_id: target, ...(operation === 'attach' ? { position: { unassigned: true } } : {}), expected_revision: before.revision }); };
      try {
        phase = 'full native history and actual SQL weights'; let result = await plot(); const original = result.calculated.current, first = original.issues[0]; assert.equal(original.issues.length, 3); assert.equal(result.calculated.chart.points[0].remaining, '3');
        const points = fields.get(scope).fields[0].id, metric = { type: 'field' as const, fieldId: points };
        assert.equal(calculateProjectBurndown(result.h, scope.projectId, { ...request, metric }, fields.history(scope)).chart.points[0].remaining, '15');
        checks.push('actual original four-scope OAuth drains a separate complete native history from the immutable original baseline; native count and real browser/worker SQL weights yield 3 and 15 with explicit partial first UTC day');
        phase = 'actual close reopen and migration'; await fixture('/issues/' + first.index, 'PATCH', { state: 'closed' }); result = await plot(); assert.equal(result.calculated.chart.points[0].remaining, '2'); assert.equal(calculateProjectBurndown(result.h, scope.projectId, { ...request, metric }, fields.history(scope)).chart.points[0].remaining, '10');
        await fixture('/issues/' + first.index, 'PATCH', { state: 'open' }); assert.equal((await plot()).calculated.chart.points[0].remaining, '3');
        const peer = await fixture('/projects', 'POST', { title: 'Actual burndown migration', template_type: 'none', card_type: 'text_only' }); await editMember(first.id, 'detach'); await editMember(first.id, 'attach', peer.id); result = await plot(); assert.equal(result.calculated.chart.points[0].remaining, '2'); assert.equal(calculateProjectBurndown(result.h, peer.id, request).chart.points[0].remaining, '1');
        await editMember(first.id, 'detach', peer.id); await editMember(first.id, 'attach'); assert.equal((await plot()).calculated.chart.points[0].remaining, '3');
        checks.push('actual Issue close/reopen and cross-Project detach/attach alter native counts and SQL-weighted remaining without losing dormant values or inventing installation-prehistory');
        phase = 'actual merged PR and absent custom estimate'; const pulls = await fixture('/pulls?state=all&limit=50'), pr = pulls.find((p: any) => p.merged === true); assert.ok(pr); await editMember(pr.id, 'attach'); result = await plot(); assert.equal(result.calculated.chart.points[0].total, '4'); assert.equal(result.calculated.chart.points[0].remaining, '3');
        assert.throws(() => calculateProjectBurndown(result.h, scope.projectId, { ...request, metric }, fields.history(scope)), (e: any) => e.code === 'PROJECT_BURNDOWN_ESTIMATE_UNAVAILABLE'); await editMember(pr.id, 'detach');
        checks.push('actual merged PR is a closed member in native count; its absent SQL value explicitly refuses a full custom-weight chart instead of assigning the current default');
        phase = 'actual native web estimate writes'; const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
        try {
          const page = await browser.newPage(); await page.goto(adapter.config.giteaUrl + '/user/login'); await page.locator('input[name="user_name"]').fill(owner.user.login); await page.locator('input[name="password"]').fill(passwords.get(owner.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click(); await page.waitForURL(url => !url.pathname.startsWith('/user/login'));
          await page.goto(`${adapter.config.giteaUrl}/${repository.owner}/${repository.name}/issues/${first.index}`);
          for (const [input, seconds] of [['1h', '3600'], ['2h', '7200']] as const) {
            const response = await page.evaluate(async value => {
              const form = document.querySelector<HTMLFormElement>('#issue-time-set-estimate-modal form'); if (!form) throw Error('Native estimate form is missing');
              const data = new FormData(form); data.set('time_estimate', value);
              const result = await fetch(form.action, { method: 'POST', body: data }); return { status: result.status, body: await result.text() };
            }, input); assert.equal(response.status, 200, response.body);
            result = await plot(); assert.equal(result.calculated.current.issues.find(i => i.id === first.id)!.time_estimate, seconds); assert.equal(calculateProjectBurndown(result.h, scope.projectId, { ...request, metric: { type: 'native-estimate' } }).chart.points[0].remaining, seconds);
          }
        } finally { await browser.close(); }
        checks.push('real native browser/session same-origin protected form changes estimate from zero to one and two hours; OAuth journal replay and exact native-seconds burndown show 3600 and 7200 without database seeding');
        phase = 'revocation and stable durable restart'; const before = events.checkpoint(stream); await service.setMember(owner, repository, reader.user.login, null); await assert.rejects(consumeProjectEventPage(adapter, repository.id, access, events)); assert.deepEqual(events.checkpoint(stream), before); await service.setMember(owner, repository, reader.user.login, 'write');
        result = await plot(); const savedHead = result.h.head; await restartNative(); const after = await plot(); assert.deepEqual(after.h.head, savedHead); assert.deepEqual(after.calculated.chart.points.map(p => [p.total, p.remaining]), result.calculated.chart.points.map(p => [p.total, p.remaining]));
        const module = (name: string) => JSON.stringify(pathToFileURL(path.resolve('server', name + '.ts')).href), code = `import {readFileSync} from 'node:fs';import {ProjectEventStore} from ${module('project-event-store')};import {calculateProjectBurndown} from ${module('project-burndown')};const i=JSON.parse(readFileSync(0,'utf8')),e=new ProjectEventStore(i.file);try{const h=e.history(i.stream,e.checkpoint(i.stream).version),r=calculateProjectBurndown(h,i.project,i.request);process.stdout.write(JSON.stringify({head:h.head,remaining:r.chart.points[0].remaining}));}finally{e.close();}`;
        const child = JSON.parse(execFileSync(process.execPath, ['--import', 'tsx', '--input-type=module', '--eval', code], { input: JSON.stringify({ file, stream, project: scope.projectId, request }), encoding: 'utf8', windowsHide: true, timeout: 30000 })); assert.deepEqual(child, { head: savedHead, remaining: '3' });
        checks.push('actual read revocation cannot advance complete history; restored OAuth and real native restart preserve the full head; a credential-free independent process replays the same durable count chart without consuming or writing business facts');
        await afterCore?.(fields, scope, identity, repository);
      } finally { events.close(); }
    });
    completed = true; return prior + `; internal actual burndown ${checks.length} groups`;
  } finally { writeFileSync(path.join(work, 'project-burndown-core.json'), JSON.stringify({ completed, phase, checks, realOAuth: true, currentScope: 'INTERNAL_COMPLETE_HISTORY_AND_BURNDOWN_CALCULATION_NOT_PUBLIC_HTTP', nativeBusinessRowsSeeded: false, SQLBusinessRowsSeeded: false, nativeAndSQLAtomic: false, prehistoryCertified: false, publicBurndownHTTP: false, fullR02_4: false, deployed: false }, null, 2)); }
}
