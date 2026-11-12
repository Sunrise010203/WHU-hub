import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const source = process.env.TRIAL_PORTAL_SOURCE || path.resolve('.runtime/online-test-20261106/site/cloud/portal.ts');

class MemoryDB {
  row: any;
  prepare(sql: string) {
    let args: any[] = []; const db = this;
    return {
      bind(...value: any[]) { args = value; return this; },
      async first() {
        if (sql.startsWith('SELECT * FROM test_workspaces')) return db.row?.id === args[0] && db.row.expires_at > args[1] ? structuredClone(db.row) : null;
        throw Error('Unexpected read in isolated fixture');
      },
      async run() {
        if (sql.startsWith('INSERT INTO test_workspaces')) {
          db.row = { id: args[0], csrf: args[1], user: args[2], snapshot: args[3], revision: 0, writes: 0, expires_at: args[5] };
          return { meta: { changes: 1 } };
        }
        if (sql.startsWith('UPDATE test_workspaces SET user=')) {
          if (db.row.id !== args[2] || db.row.revision !== args[3]) return { meta: { changes: 0 } };
          Object.assign(db.row, { user: args[0], csrf: args[1], revision: db.row.revision + 1 });
          return { meta: { changes: 1 } };
        }
        throw Error('Unexpected write in isolated fixture');
      }
    };
  }
}

test('actual trial portal accepts empty logout, keeps origin/CSRF gates and rotates identity safely', { skip: !existsSync(source) ? 'Provide a local trial candidate using TRIAL_PORTAL_SOURCE' : false }, async () => {
  const { portal } = await import(pathToFileURL(source).href);
  const db = new MemoryDB(), origin = 'https://trial.example';
  const initial = await portal(new Request(origin + '/api/portal/v1/me'), db as never);
  assert.equal(initial.status, 200);
  let me = await initial.json() as any;
  const cookie = initial.headers.get('set-cookie')!.split(';')[0];
  const call = (path: string, body?: string, csrf = me.csrfToken, suppliedOrigin = origin) => portal(new Request(origin + path, { method: 'POST', headers: { cookie, origin: suppliedOrigin, 'x-csrf-token': csrf, ...(body === undefined ? {} : {'content-type':'application/json'}) }, ...(body === undefined ? {} : {body}) }), db as never);
  const login = await call('/auth/demo', JSON.stringify({login:'lin'})); assert.equal(login.status,200); me=await login.json();
  assert.equal(me.user.login,'lin');
  assert.equal((await call('/auth/logout',undefined,'wrong')).status,403); assert.equal(db.row.user,'lin');
  assert.equal((await call('/auth/logout',undefined,me.csrfToken,'https://other.example')).status,403); assert.equal(db.row.user,'lin');
  assert.equal((await call('/auth/logout','{')).status,400); assert.equal(db.row.user,'lin');
  assert.equal((await call('/auth/demo')).status,400); assert.equal(db.row.user,'lin');
  const previous=me.csrfToken, snapshot=db.row.snapshot;
  const logout=await call('/auth/logout'); assert.equal(logout.status,200); me=await logout.json();
  assert.equal(me.user,null); assert.notEqual(me.csrfToken,previous); assert.equal(db.row.snapshot,snapshot);
  assert.equal((await call('/auth/demo',JSON.stringify({login:'zhou'}),previous)).status,403);
  const next=await call('/auth/demo',JSON.stringify({login:'zhou'})); assert.equal(next.status,200); const teacher=await next.json() as any; assert.equal(teacher.user.login,'zhou');
});
