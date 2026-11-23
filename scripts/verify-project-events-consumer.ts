import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { consumeProjectEventPage } from '../server/project-event-consumer';
import { ProjectEventStore } from '../server/project-event-store';
import { verifyProjectEventsNative } from './verify-project-events-native';
import type { Repository } from '../shared/contracts';

export async function verifyProjectEventsConsumer(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, reader: Identity, passwords: Map<string, string>, work: string, restartNative: () => Promise<void>, startCoverage: () => string, automate?: (identity: Identity, repository: Repository) => Promise<void>) {
  const checks: string[] = []; let completed = false;
  try {
    const result = await verifyProjectEventsNative(adapter, service, owner, reader, passwords, work, restartNative, startCoverage, async (identity, repository) => {
      const file = path.join(work, 'event-inbox.sqlite'), db = new DatabaseSync(file); let store: ProjectEventStore | undefined;
      const access = async (id: number) => { const user = await adapter.currentUser(identity); assert.equal(user.id, reader.user.id); return { identity, repo: await adapter.repo(identity, id) }; };
      const root = `/api/v1/repos/${repository.owner}/${repository.name}`, fixture = async (suffix: string, method = 'GET', body?: unknown) => (await adapter.request<any>(root + suffix, owner, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })).data;
      const count = (table: 'project_event_baselines' | 'project_event_inbox') => Number(db.prepare(`SELECT count(*) AS n FROM ${table}`).get()!.n);
      const checkpoint = () => db.prepare('SELECT version,cursor,epoch,observed FROM project_event_streams').get();
      const run = () => consumeProjectEventPage(adapter, repository.id, access, store!);
      try {
        store = new ProjectEventStore(file);
        let receipt = await run(); for (let pages = 0; !receipt.caughtUp && pages < 20; pages++) receipt = await run(); assert.equal(receipt.caughtUp, true);
        const baselineCount = count('project_event_baselines'); assert.ok(baselineCount > 0); assert.ok(count('project_event_inbox') > 0); const epoch = checkpoint()!.epoch;
        checks.push('actual original four-scope readonly OAuth feed decoded and atomically stored with immutable scoped baseline');
        const issue = await fixture('/issues', 'POST', { title: 'Consumer occurrence', body: 'PRIVATE-CONSUMER-BODY' });
        await fixture('/issues/' + issue.number, 'PATCH', { state: 'closed' }); await fixture('/issues/' + issue.number, 'PATCH', { state: 'open' });
        const beforeCount = count('project_event_inbox'); await run(); const afterCount = count('project_event_inbox'); assert.ok(afterCount >= beforeCount + 3); await run(); assert.equal(count('project_event_inbox'), afterCount); assert.equal(count('project_event_baselines'), baselineCount);
        checks.push('real creation close reopen occurrences retained while later empty reads add no duplicate facts or baseline');
        await service.setMember(owner, repository, reader.user.login, null); const revoked = checkpoint(); await assert.rejects(run()); assert.deepEqual(checkpoint(), revoked);
        await service.setMember(owner, repository, reader.user.login, 'read'); await run();
        for (const unit of ['has_issues', 'has_pull_requests', 'has_projects']) { await fixture('', 'PATCH', { [unit]: false }); const before = checkpoint(); await assert.rejects(run()); assert.deepEqual(checkpoint(), before); await fixture('', 'PATCH', { [unit]: true }); await run(); }
        checks.push('real collaborator and all three unit revocations keep durable cursor untouched; restored authorization resumes');
        const saved = checkpoint(); store.close(); store = undefined; await restartNative(); assert.deepEqual(checkpoint(), saved);
        await fixture('/issues/' + issue.number, 'PATCH', { state: 'closed' });
        const moduleURL = (name: string) => JSON.stringify(pathToFileURL(path.resolve('server', name + '.ts')).href);
        const childSource = `import { readFileSync } from 'node:fs';
          import { GiteaAdapter } from ${moduleURL('gitea')};
          import { ProjectEventStore } from ${moduleURL('project-event-store')};
          import { consumeProjectEventPage } from ${moduleURL('project-event-consumer')};
          const input=JSON.parse(readFileSync(0,'utf8')), adapter=new GiteaAdapter(input.config), store=new ProjectEventStore(input.file);
          try { const receipt=await consumeProjectEventPage(adapter,input.id,async id=>{ const user=await adapter.currentUser(input.identity); if(user.id!==input.identity.user.id)throw Error('actor changed'); return {identity:input.identity,repo:await adapter.repo(input.identity,id)}; },store); process.stdout.write(JSON.stringify(receipt)); } finally { store.close(); }`;
        const child = JSON.parse(execFileSync(process.execPath, ['--import', 'tsx', '--input-type=module', '--eval', childSource], { input: JSON.stringify({ config: adapter.config, file, id: repository.id, identity }), encoding: 'utf8', timeout: 30000, windowsHide: true }));
        assert.equal(child.version, Number(saved!.version) + 1); assert.equal(child.caughtUp, true);
        store = new ProjectEventStore(file); assert.equal(checkpoint()!.epoch, epoch); assert.equal(count('project_event_baselines'), baselineCount); assert.ok(count('project_event_inbox') > afterCount); assert.equal((await fixture('/issues/' + issue.number)).body, 'PRIVATE-CONSUMER-BODY');
        checks.push('independent consumer process and real native restart resume old durable cursor and actual new fact; OAuth credential only on child stdin');
      } finally { store?.close(); db.close(); }
      await automate?.(identity, repository);
    });
    completed = true; return result + `; durable consumer ${checks.length} groups`;
  } finally {
    writeFileSync(path.join(work, 'project-events-consumer.json'), JSON.stringify({ completed, checks, realOAuth: true, actualNativeFeed: true, nativeBusinessRowsSeeded: false, rawSQLConsumerCheckpointFixture: false, scope: 'INTERNAL_AUTHORIZED_ONE_PAGE_CONSUMER_NOT_PUBLIC_HTTP_RULE_WORKER_OR_BURNDOWN', automaticRulesDispatched: false, portalProductionRoute: false, fullR02_4: false, deployed: false }, null, 2));
  }
}
