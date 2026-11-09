import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const work = path.join(root, '.runtime/a04-local-20261107');
export const gitea = 'http://127.0.0.1:3180';
export const portal = 'http://127.0.0.1:4484';
export function credentials() {
  const value = JSON.parse(fs.readFileSync(path.join(root, '.runtime/native-gitea/local-credentials.json'), 'utf8'));
  if (!value.admin?.login || !value.admin.password || !value.users?.lin?.password || !value.users?.zhou?.password) throw Error('已有本机测试账号不完整；未重置账号。');
  return value;
}
export async function nativeApi(route, who, method = 'GET', body) {
  if (!route.startsWith('/') || route.includes('://') || route.includes('..')) throw Error('仅允许固定本机 Gitea API 路径。');
  const response = await fetch(`${gitea}/api/v1${route}`, {
    method, redirect: 'error', signal: AbortSignal.timeout(20000),
    headers: { Authorization: `Basic ${Buffer.from(`${who.login}:${who.password}`).toString('base64')}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  if (!response.ok) throw Error(`本机 Gitea ${method} ${route}: HTTP ${response.status}；未自动重试。`);
  const text = await response.text();
  return text.trim() ? JSON.parse(text) : undefined;
}
export function readProjects() {
  const result = JSON.parse(fs.readFileSync(path.join(work, 'projects.json'), 'utf8'));
  for (const key of ['upload', 'conflict']) {
    const repo = result[key];
    if (!repo || !Number.isSafeInteger(repo.id) || repo.id <= 0 || repo.owner !== 'lin' || !/^a04-(upload|conflict)-acceptance-\d{8}(?:-\d+)?$/.test(repo.name)) throw Error('验收项目清单无效；拒绝写入。');
  }
  return result;
}
