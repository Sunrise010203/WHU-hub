import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createApp } from './app';
import { OAUTH_SCOPE_STRING } from './gitea';

test('anonymous public HTML bypasses the app and preserves correct cache and routing responses', async t => {
  const staticRoot = await mkdtemp(join(tmpdir(), 'luojia-public-'));
  t.after(() => rm(staticRoot, { recursive: true, force: true }));
  await mkdir(join(staticRoot, 'assets'));
  await writeFile(join(staticRoot, 'index.html'), '<main>workspace entry</main>');
  await writeFile(join(staticRoot, 'assets', 'index-K3LjD69t.js'), 'console.log("fixture");');
  await writeFile(join(staticRoot, 'assets', 'plain.js'), 'console.log("unversioned");');
  const app = await createApp({ staticRoot, env: {
    MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: 'http://127.0.0.1:4191',
    GITEA_URL: 'http://127.0.0.1:4192', GITEA_CLIENT_ID: 'test-client', GITEA_CLIENT_SECRET: 'test-secret',
  }, fetch: async input => {
    switch (new URL(String(input)).pathname) {
      case '/api/v1/version': return Response.json({ version: '28.2.0' });
      case '/login/oauth/access_token': return Response.json({ access_token: 'fixture', token_type: 'bearer', expires_in: 3600, scope: OAUTH_SCOPE_STRING });
      case '/api/v1/user': return Response.json({ id: 1, login: 'fixture-user', active: true });
      default: return Response.json({}, { status: 404 });
    }
  } });
  t.after(() => app.close());
  const home = await app.inject('/');
  assert.equal(home.statusCode, 200);
  assert.match(home.body, /登录协作平台/);
  assert.match(home.body, /文档协作/);
  assert.doesNotMatch(home.body, /<script|workspace entry/);
  assert.equal(home.headers['set-cookie'], undefined);
  assert.match(String(home.headers['vary']), /cookie/i);
  assert.doesNotMatch(String(home.headers['cache-control']), /immutable/);
  const help = await app.inject('/help?topic=access');
  assert.equal(help.statusCode, 200);
  assert.match(help.body, /<title>登录、权限与项目可见性 · 珞珈代码<\/title>/);
  assert.match(help.body, /rel="canonical" href="http:\/\/127\.0\.0\.1:4191\/help\?topic=access"/);
  assert.doesNotMatch(help.body, /<script/);
  assert.equal((await app.inject('/help?topic=absent')).statusCode, 404);
  assert.match((await app.inject('/help?q=冲突'.replace('冲突', encodeURIComponent('冲突')))).body, /搜索结果/);
  const robots = await app.inject('/robots.txt');
  assert.match(String(robots.headers['content-type']), /^text\/plain/);
  assert.match(robots.body, /Disallow: \//);
  const sitemap = await app.inject('/sitemap.xml');
  assert.match(String(sitemap.headers['content-type']), /^application\/xml/);
  assert.match(sitemap.body, /<urlset/);
  assert.doesNotMatch(sitemap.body, /<loc>[^<]*\/repo\//);
  for (const url of ['/', '/login', '/help?topic=access', '/robots.txt', '/sitemap.xml', '/testing', '/testing/feedback', '/repo/51/pulls/4']) {
    const head = await app.inject({ method: 'HEAD', url });
    assert.equal(head.statusCode, 200, url);
    assert.equal(head.body, '', url);
  }
  const fallback = await app.inject('/not-a-real-portal-route');
  assert.equal(fallback.statusCode, 404);
  assert.match(fallback.body, /页面未找到/);
  assert.equal((await app.inject({ method: 'HEAD', url: '/not-a-real-portal-route' })).statusCode, 404);
  assert.equal((await app.inject('/repo/51/pulls/4')).statusCode, 200);
  assert.equal((await app.inject('/repo/51/not-a-section')).statusCode, 404);
  assert.equal((await app.inject('/assets/missing.js')).statusCode, 404);
  assert.equal((await app.inject('/api/portal/v1/not-real')).statusCode, 404);
  const versioned = await app.inject({ method: 'HEAD', url: '/assets/index-K3LjD69t.js' });
  assert.equal(versioned.statusCode, 200);
  assert.equal(versioned.headers['cache-control'], 'public, max-age=31536000, immutable');
  const start = await app.inject('/auth/login');
  const state = new URL(String(start.headers.location)).searchParams.get('state');
  const cookie = (headers: Record<string, unknown>) => String(headers['set-cookie']).split(';')[0];
  const result = await app.inject({ url: '/auth/callback?code=test&state=' + state, headers: { cookie: cookie(start.headers) } });
  assert.equal(result.statusCode, 302, result.body);
  for (const url of ['/', '/help?topic=access', '/repo/51/pulls/4']) {
    const memberPage = await app.inject({ url, headers: { cookie: cookie(result.headers) } });
    assert.equal(memberPage.statusCode, 200, url);
    assert.match(memberPage.body, /workspace entry/, url);
    assert.match(String(memberPage.headers.vary), /cookie/i);
  }
  assert.doesNotMatch((await app.inject({ url: '/', headers: { cookie: cookie(start.headers) } })).body, /workspace entry/);
  const plain = await app.inject('/assets/plain.js');
  assert.doesNotMatch(String(plain.headers['cache-control']), /immutable/);
});
