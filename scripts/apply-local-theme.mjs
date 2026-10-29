import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = JSON.parse(fs.readFileSync(path.join(root, '.runtime/native-gitea/local-credentials.json'), 'utf8'));
for (const user of Object.values(data.users)) {
  const response = await fetch('http://127.0.0.1:3180/api/v1/user/settings', { method: 'PATCH', headers: { Authorization: `Basic ${Buffer.from(`${user.login}:${user.password}`).toString('base64')}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ theme: 'luojia' }) });
  if (!response.ok) throw new Error(`本地示例账号主题设置失败：HTTP ${response.status}`);
  const settings = await response.json();
  if (settings.theme !== 'luojia') throw new Error('代码服务没有接受校园主题设置。');
}
console.log('已为本任务的三个虚构测试账号选择珞珈主题。');
