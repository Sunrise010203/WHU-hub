import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { verifyProjectAutomationHTTP } from './verify-project-automation-http';

export async function verifyProjectFieldHistory(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, reader: Identity, passwords: Map<string, string>, work: string, restartNative: () => Promise<void>, startCoverage: () => string, afterHistory?: (fields: import('../server/project-custom-fields').ProjectCustomFields, scope: { key: string; projectId: number }, identity: Identity, repository: import('../shared/contracts').Repository) => Promise<void>) {
  const checks: string[] = []; let completed = false, facts: unknown;
  try {
    const result = await verifyProjectAutomationHTTP(adapter, service, owner, reader, passwords, work, restartNative, startCoverage, async (fields, scope, identity, repository) => {
      const h = fields.history(scope); assert.deepEqual(h.state, fields.get(scope)); assert.equal(h.coverage.fromRevision, 0); assert.equal(h.coverage.prehistoryCertified, false); assert.deepEqual(h.baseline.state.cards, {});
      assert.equal(h.events.filter(e => e.operation === 'field.create').length, 1); assert.equal(h.events.filter(e => e.operation === 'default').length, 1);
      assert.ok(h.events.filter(e => e.operation === 'automation.values').length >= 3); assert.equal(h.events.length, h.head.revision);
      assert.deepEqual(fields.history(scope), h);
      checks.push('actual original four-scope browser HTTP field creation/default and independent worker changes replay from installation baseline into the exact current document; reads add no events');
      const file = path.join(work, 'http-fields.sqlite'), db = new DatabaseSync(file);
      try {
        let acknowledged = 0;
        for (const event of h.events.filter(e => e.operation === 'automation.values')) {
          assert.ok(event.source); const receipt = JSON.parse(String(db.prepare('SELECT data FROM project_field_automation_receipts WHERE scope=? AND project=? AND key=?').get(scope.key, scope.projectId, event.source!.eventKey)!.data));
          assert.equal(receipt.fieldRevision, event.revision); assert.equal(receipt.ordinal, event.source!.eventOrdinal); assert.equal(receipt.nativeRevision, event.source!.nativeRevision); assert.equal(receipt.ruleRevision, event.source!.ruleRevision);
          assert.equal(event.source!.actor, fields.automation(scope)!.actor); assert.equal(event.delta.cards.length, 1); assert.equal(event.delta.cards[0].before, null);
          if (receipt.status === 'acknowledged') { acknowledged++; assert.equal(receipt.resolution.priorStatus, 'unknown'); assert.equal(receipt.resolution.originalAuthorizationCertified, false); }
          else assert.equal(receipt.status, 'verified');
        }
        assert.equal(acknowledged, 1);
      } finally { db.close(); }
      checks.push('each real automatic delta binds the committed native cause and rule actor/revision to the same durable receipt; lost native response retains its single field fact even after read-only UNKNOWN acknowledgement');
      const module = JSON.stringify(pathToFileURL(path.resolve('server/project-custom-fields.ts')).href);
      const code = `import {readFileSync} from 'node:fs';import {ProjectCustomFields} from ${module};const i=JSON.parse(readFileSync(0,'utf8')),f=new ProjectCustomFields(i.file,i.origin);try{const h=f.history(i.scope);process.stdout.write(JSON.stringify({epoch:h.epoch,coverage:h.coverage,head:h.head,events:h.events.length,stateMatches:JSON.stringify(h.state)===JSON.stringify(f.get(i.scope))}));}finally{f.close();}`;
      const restarted = JSON.parse(execFileSync(process.execPath, ['--import', 'tsx', '--input-type=module', '--eval', code], { input: JSON.stringify({ file, origin: adapter.config.giteaUrl, scope }), encoding: 'utf8', timeout: 30000, windowsHide: true }));
      assert.deepEqual(restarted, { epoch: h.epoch, coverage: h.coverage, head: h.head, events: h.events.length, stateMatches: true });
      checks.push('independent credential-free Node process opens the same real SQL file and verifies unchanged epoch, baseline, complete hash-chain head and current state after the OAuth/worker/restart chain');
      facts = { epoch: h.epoch, coverage: h.coverage, head: h.head, eventCount: h.events.length, automaticEventCount: h.events.filter(e => e.operation === 'automation.values').length };
      await afterHistory?.(fields, scope, identity, repository);
    });
    completed = true; return result + `; internal SQL field history ${checks.length} groups`;
  } finally {
    writeFileSync(path.join(work, 'project-field-history.json'), JSON.stringify({ completed, checks, facts, realOAuth: true, actualBrowserHTTP: true, actualIndependentWorker: true, historyReadIsInternal: true, publicHistoryHTTP: false, burndown: false, crossDatabaseAtomicity: false, prehistoryCertified: false, fullR02_4: false, deployed: false }, null, 2));
  }
}
