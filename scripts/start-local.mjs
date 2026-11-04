import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const url = 'http://127.0.0.1:4180';
async function ready() {
  try {
    const response = await fetch('http://127.0.0.1:4181/health', { signal: AbortSignal.timeout(1500) });
    const health = await response.json();
    if (!response.ok || health.service !== 'luojia-forge') return false;
    const page = await fetch(url, { signal: AbortSignal.timeout(1500) });
    return page.ok;
  } catch { return false; }
}
function openBrowser() {
  if (process.argv.includes('--no-browser')) return;
  const browser = spawn('rundll32.exe', ['url.dll,FileProtocolHandler', url], { windowsHide: true, stdio: 'ignore' });
  browser.on('error', () => console.log(`请在浏览器打开：${url}`));
}
if (await ready()) {
  console.log(`网站已经在运行，无需重复启动。地址：${url}`);
  openBrowser();
} else {
  console.log('正在启动网站，请保留这个窗口；关闭窗口会停止网站。');
  const child = spawn(process.execPath, [path.join(root, 'scripts/dev.mjs')], { cwd: root, stdio: 'inherit', windowsHide: true });
  let ended = false;
  child.on('error', error => { ended = true; console.error(error.message); process.exitCode = 1; });
  child.on('exit', code => { ended = true; process.exitCode = code ?? 1; });
  process.on('SIGINT', () => child.kill());
  process.on('SIGTERM', () => child.kill());
  const deadline = Date.now() + 30000;
  while (!ended && Date.now() < deadline) {
    if (await ready()) {
      console.log(`网站已打开。请保留启动窗口：${url}`);
      openBrowser();
      break;
    }
    await new Promise(resolve => setTimeout(resolve, 500));
  }
}
