import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import net from 'node:net';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
for (const port of [4180, 4181]) {
  await new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', () => reject(new Error(`端口 ${port} 已被占用，请停止已有服务后重试。`)));
    server.listen(port, '127.0.0.1', () => server.close(resolve));
  });
}
const children = [
  spawn(process.execPath, [path.join(root, 'node_modules/tsx/dist/cli.mjs'), 'watch', 'server/index.ts'], { cwd: root, stdio: 'inherit', env: { ...process.env, PORT: '4181', HOST: '127.0.0.1' }, windowsHide: true }),
  spawn(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', '4180', '--strictPort'], { cwd: root, stdio: 'inherit', windowsHide: true })
];
let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill();
  process.exitCode = code;
}
children.forEach(c => { c.on('error', e => { console.error(e.message); stop(1); }); c.on('exit', code => { if (!stopping) stop(code ?? 1); }); });
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());
console.log('珞珈代码：本地入口 http://127.0.0.1:4180（Ctrl+C 停止）');
