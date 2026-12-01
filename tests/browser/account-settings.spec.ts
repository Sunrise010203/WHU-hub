import { createHash, generateKeyPairSync } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import type { AccountKey, AccountProfile } from '../../shared/account';
import { appearance } from './ui-helpers';

const giteaUrl = 'https://gitea.example.invalid';
const profile = (): AccountProfile => ({ fullName: '林同学', description: '', location: '武汉', website: '', hideEmail: true, hideActivity: false, revision: 'a'.repeat(64) });

async function useAccountFixture(page: Page, revoked = () => false) {
  await page.goto('/');
  await page.getByRole('button', { name: '进入示例工作台', exact: true }).click();
  await page.route('**/api/portal/v1/me', async route => {
    const me = await (await route.fetch()).json();
    await route.fulfill({ json: { ...me, user: revoked() ? null : me.user, mode: 'gitea', giteaUrl } });
  });
}

test('profile saves only changed fields and preserves edits across version conflicts', async ({ page }, info) => {
  await useAccountFixture(page);
  let current = profile();
  let patches = 0;
  await page.route('**/api/portal/v1/account/profile', async route => {
    const req = route.request();
    if (req.method() === 'GET') return route.fulfill({ json: current });
    const payload = req.postDataJSON();
    expect(req.headers()['x-csrf-token']).toBeTruthy();
    expect(payload).toEqual({ expectedRevision: current.revision, changes: { fullName: '林同学的草稿' }, confirm: true });
    if (++patches === 1) {
      current = { ...current, fullName: '原生页面修改', location: '珞珈山', revision: 'b'.repeat(64) };
      return route.fulfill({ status: 409, json: { error: { code: 'ACCOUNT_CONFLICT', message: '资料已经变化。' } } });
    }
    current = { ...current, ...payload.changes, revision: 'c'.repeat(64) };
    return route.fulfill({ json: current });
  });
  await page.goto('/');
  await page.locator('.user-row').getByRole('link', { name: '账户设置', exact: true }).click();
  const name = page.getByLabel('显示名称');
  const confirm = page.getByRole('checkbox', { name: '确认保存资料改动' });
  const save = page.getByRole('button', { name: '保存资料' });
  await name.fill('林同学的草稿');
  await confirm.check();
  await save.click();
  await expect(page.getByText('资料版本已变化，草稿已保留。')).toBeVisible();
  await expect(save).toBeDisabled();
  await page.getByRole('button', { name: '重新读取并核对' }).click();
  await expect(page.getByText('显示名称：原生页面修改')).toBeVisible();
  await expect(name).toHaveValue('林同学的草稿');
  await expect(page.getByLabel('所在地')).toHaveValue('珞珈山');
  await confirm.check();
  await save.click();
  await expect(page.getByText('个人资料已保存。')).toBeVisible();
  expect(patches).toBe(2);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath('account-profile-desktop.png'), fullPage: true, animations: 'disabled' });
  await page.setViewportSize({ width: 375, height: 844 });
  await appearance(page, 'dark');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await page.screenshot({ path: info.outputPath('account-profile-mobile.png'), fullPage: true, animations: 'disabled' });
});

test('unknown profile save remains read-only until explicitly reconciled', async ({ page }) => {
  await useAccountFixture(page);
  let writes = 0;
  await page.route('**/api/portal/v1/account/profile', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: profile() });
    writes++;
    return route.fulfill({ status: 503, json: { error: { code: 'WRITE_OUTCOME_UNKNOWN', message: '请核对。' } } });
  });
  await page.goto('/account');
  await page.getByLabel('显示名称').fill('待核对草稿');
  await page.getByRole('checkbox', { name: '确认保存资料改动' }).check();
  await page.getByRole('button', { name: '保存资料' }).click();
  await expect(page.getByRole('heading', { name: '上次资料保存结果待核对' })).toBeVisible();
  await expect(page.getByLabel('显示名称')).toHaveValue('待核对草稿');
  await expect(page.getByRole('button', { name: '保存资料' })).toBeDisabled();
  await page.getByRole('button', { name: '核对原目标' }).click();
  await expect(page.locator('.workflow-read-result')).toContainText('林同学');
  expect(writes).toBe(1);
});

test('manages SSH and GPG public keys and rejects private-key input', async ({ page }, info) => {
  await useAccountFixture(page);
  const key = generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'der' }).subarray(-32);
  const ssh = Buffer.concat([Buffer.from([0, 0, 0, 11]), Buffer.from('ssh-ed25519'), Buffer.from([0, 0, 0, 32]), key]);
  const sshKey = `ssh-ed25519 ${ssh.toString('base64')}`;
  const fingerprint = 'SHA256:' + createHash('sha256').update(ssh).digest('base64').replace(/=+$/, '');
  const packet = Buffer.from([0xc6, 4, 4, 0, 1, 2]);
  const gpgKey = `-----BEGIN PGP PUBLIC KEY BLOCK-----\n\n${packet.toString('base64')}\n-----END PGP PUBLIC KEY BLOCK-----`;
  const keyId = createHash('sha1').update(Buffer.from([0x99, 0, 4])).update(packet.subarray(2)).digest('hex').slice(-16).toUpperCase();
  const keys: Record<string, AccountKey[]> = { ssh: [], gpg: [] };
  let writes = 0;
  await page.route('**/api/portal/v1/account/keys/**', async route => {
    const req = route.request();
    const [kind, id] = new URL(req.url()).pathname.split('/keys/')[1].split('/') as ['ssh' | 'gpg', string?];
    if (req.method() === 'GET') return route.fulfill({ json: { items: keys[kind], page: 1, hasMore: false } });
    expect(req.headers()['x-csrf-token']).toBeTruthy();
    writes++;
    if (req.method() === 'POST') {
      expect(req.postDataJSON()).toEqual(kind === 'ssh' ? { title: '测试电脑', publicKey: sshKey, access: 'account', confirm: true } : { publicKey: gpgKey, confirm: true });
      const item: AccountKey = { id: 3, kind, title: kind === 'ssh' ? '测试电脑' : '', publicKey: kind === 'ssh' ? sshKey : '', revision: 'd'.repeat(64), ...(kind === 'ssh' ? { sshFingerprint: fingerprint } : { keyId }) };
      keys[kind] = [item];
      return route.fulfill({ status: 201, json: item });
    }
    expect(id).toBe('3');
    expect(req.postDataJSON()).toEqual({ expectedRevision: 'd'.repeat(64), confirm: true });
    keys[kind] = [];
    return route.fulfill({ json: { removed: true } });
  });
  await page.goto('/account?section=keys');
  await page.getByRole('button', { name: '添加公钥' }).click();
  await page.getByLabel('名称', { exact: true }).fill('测试电脑');
  await page.getByLabel('公钥正文').fill('-----BEGIN OPENSSH PRIVATE KEY-----');
  const sshConfirm = page.getByRole('checkbox', { name: /确认将此 SSH 公钥/ });
  await sshConfirm.check();
  await page.getByRole('button', { name: '保存公钥' }).click();
  await expect(page.getByText('无法识别公钥格式。')).toBeVisible();
  expect(writes).toBe(0);
  await page.getByLabel('公钥正文').fill(sshKey);
  await sshConfirm.check();
  await page.getByRole('button', { name: '保存公钥' }).click();
  await expect(page.getByText(fingerprint)).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath('account-keys-desktop.png'), fullPage: true, animations: 'disabled' });
  await page.getByRole('button', { name: '移除', exact: true }).click();
  await page.getByRole('checkbox', { name: '确认移除此公钥' }).check();
  await page.getByRole('button', { name: '移除公钥' }).click();
  await expect(page.getByText(fingerprint)).toHaveCount(0);
  await page.getByRole('button', { name: 'GPG', exact: true }).click();
  await page.getByRole('button', { name: '添加公钥' }).click();
  await page.getByLabel('公钥正文').fill(gpgKey);
  await page.getByRole('checkbox', { name: '确认添加此 GPG 公钥' }).check();
  await page.getByRole('button', { name: '保存公钥' }).click();
  await expect(page.getByText(keyId)).toBeVisible();
  await page.getByRole('button', { name: '移除', exact: true }).click();
  await page.getByRole('checkbox', { name: '确认移除此公钥' }).check();
  await page.getByRole('button', { name: '移除公钥' }).click();
  await expect(page.getByText(keyId)).toHaveCount(0);
  expect(writes).toBe(4);
});

test('revokes other and current portal sessions, with native links restricted to Gitea', async ({ page }, info) => {
  let currentRevoked = false;
  let otherRevoked = false;
  await useAccountFixture(page, () => currentRevoked);
  const who = await (await page.request.get('/api/portal/v1/me')).json();
  const current = { id: 'a'.repeat(32), current: true, createdAt: '2026-11-30T12:00:00.000Z', expiresAt: '2026-12-01T12:00:00.000Z' };
  const other = { ...current, id: 'b'.repeat(32), current: false };
  await page.route('**/api/portal/v1/account/security', route => route.fulfill({ json: { account: { id: who.user.id, login: who.user.login }, authentication: 'native-session', native: {
    applicationsUrl: 'https://not-gitea.example.invalid/user/settings/applications', securityUrl: giteaUrl + '/user/settings/security', sessionsUrl: giteaUrl + '/user/settings/security/sessions',
  } } }));
  await page.route('**/api/portal/v1/account/sessions**', async route => {
    const req = route.request();
    if (req.method() === 'GET') return route.fulfill({ json: { items: [current, ...(otherRevoked ? [] : [other])], page: 1, hasMore: false } });
    expect(req.postDataJSON()).toEqual({ confirm: true });
    if (req.method() === 'POST') {
      expect(req.url()).toContain('/sessions/revoke-others');
      otherRevoked = true;
      return route.fulfill({ json: { revoked: 1, currentRevoked: false } });
    }
    expect(req.url()).toContain('/sessions/' + current.id);
    currentRevoked = true;
    return route.fulfill({ json: { revoked: 1, currentRevoked: true } });
  });
  await page.goto('/account?section=sessions');
  await expect(page.getByRole('link', { name: '密码与双因素认证' })).toHaveAttribute('href', giteaUrl + '/user/settings/security');
  await expect(page.getByRole('link', { name: '访问令牌与应用' })).toHaveCount(0);
  await page.setViewportSize({ width: 375, height: 844 });
  await appearance(page, 'dark');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await page.screenshot({ path: info.outputPath('account-sessions-mobile.png'), fullPage: true, animations: 'disabled' });
  await page.getByRole('button', { name: '结束其他会话' }).click();
  await page.getByRole('checkbox', { name: '确认结束除当前外的其他门户会话' }).check();
  await page.getByRole('button', { name: '确认结束', exact: true }).click();
  await expect(page.getByText('已结束 1 个门户会话。')).toBeVisible();
  await expect(page.getByText('其他会话', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '结束当前会话' }).click();
  await page.getByRole('checkbox', { name: /确认结束当前门户会话/ }).check();
  await page.getByRole('button', { name: '确认结束', exact: true }).click();
  await expect(page.locator('.login-page')).toBeVisible();
  await expect(page.getByRole('heading', { name: '账户设置', exact: true })).toHaveCount(0);
});
