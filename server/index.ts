import 'dotenv/config';
import { createApp, loadConfig } from './app';

const config = loadConfig();
const app = await createApp();
await app.listen({ host: config.host, port: config.port });
console.log(`珞珈代码服务已启动：http://${config.host}:${config.port}（${config.mode === 'demo' ? '本地演示模式' : 'Gitea 接入模式'}）`);
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, async () => { await app.close(); process.exit(0); });
}
