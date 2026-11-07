import fs from 'node:fs';
import path from 'node:path';
import { credentials, nativeApi, work, portal, readProjects } from './a04-local-common.mjs';

const local = credentials();
const action = process.argv[2] || 'prepare';
if (action === 'conflict') {
  const { conflict } = readProjects();
  const repo = await nativeApi(`/repos/lin/${conflict.name}`, local.users.zhou);
  if (repo.id !== conflict.id || repo.owner.login !== 'lin' || !repo.private || !repo.permissions.push) throw Error('专用冲突仓库或第二身份权限不符，拒绝写入。');
  const file = await nativeApi(`/repos/lin/${conflict.name}/contents/conflict.txt?ref=main`, local.users.zhou);
  const content = Buffer.from(file.content, 'base64').toString('utf8');
  if (Buffer.byteLength(content) > 40000) throw Error('验收文件过大，请另建验收项目；未截断内容。');
  const result = await nativeApi(`/repos/lin/${conflict.name}/contents/conflict.txt`, local.users.zhou, 'PUT', { branch: 'main', sha: file.sha, message: 'test: teammate advances conflict fixture', content: Buffer.from(`${content.replace(/\n?$/, '\n')}teammate-edit=${new Date().toISOString()}\n`).toString('base64') });
  console.log(`已用周同学账号在专用冲突仓库提交真实改动：${result.commit?.sha || '请查看提交历史'}\n返回 ${portal}/repo/${conflict.id}/upload，提交已核对的旧版本，将收到 409；再读取最新版本处理差异。`);
} else if (action === 'prepare') {
  fs.mkdirSync(work, { recursive: true }); const manifest = path.join(work, 'projects.json');
  if (fs.existsSync(manifest)) { const saved = readProjects(); console.log(`复用验收项目，未重置：\n上传：${portal}/repo/${saved.upload.id}\n冲突：${portal}/repo/${saved.conflict.id}`); }
  else {
    if (fs.existsSync(path.join(work, 'preparing-projects.json'))) throw Error('上次项目准备中断，请先核对 preparing-projects.json 与真实仓库；不会重建、删除或覆盖。');
    const date = new Date().toISOString().slice(0, 10).replaceAll('-', '');
    const owner = local.users.lin, result = {};
    for (const kind of ['upload', 'conflict']) {
      const repo = await nativeApi('/user/repos', owner, 'POST', { name: `a04-${kind}-acceptance-${date}`, description: `本机 A-04 ${kind === 'upload' ? '上传和自动 PR' : '旧 SHA 与内容冲突'}真实验收专用；可反复测试。`, private: true, auto_init: true, default_branch: 'main', readme: 'Default' });
      result[kind] = { id: repo.id, owner: 'lin', name: repo.name };
      // Save after every creation; a partial preparation must not blindly repeat.
      fs.writeFileSync(path.join(work, 'preparing-projects.json'), JSON.stringify(result, null, 2));
      for (const [filename, text] of Object.entries(kind === 'upload' ? { 'example.py': 'print("本机真实验收")\n', 'remove-me.txt': '删除操作验收文件\n' } : { 'conflict.txt': 'project=a04-conflict-test\nvalue=original\n' })) await nativeApi(`/repos/lin/${repo.name}/contents/${filename}`, owner, 'POST', { branch: 'main', message: `test: seed ${filename}`, content: Buffer.from(text).toString('base64') });
      await nativeApi(`/repos/lin/${repo.name}/collaborators/zhou`, owner, 'PUT', { permission: 'write' });
      await nativeApi(`/repos/lin/${repo.name}/collaborators/chen`, owner, 'PUT', { permission: 'read' });
    }
    fs.writeFileSync(manifest, JSON.stringify(result, null, 2));
    console.log(`专用私有仓库已准备：\n上传：${portal}/repo/${result.upload.id}\n冲突：${portal}/repo/${result.conflict.id}\n林同学拥有、周同学写入、陈老师只读。`);
  }
} else throw Error('仅支持 prepare 或 conflict。');
