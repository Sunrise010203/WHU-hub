import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const filename = fileURLToPath(new URL('../.runtime/native-gitea/local-credentials.json', import.meta.url));
if (!fs.existsSync(filename)) {
  console.log('请先双击“启动真实协作”的文件，等待首次准备完成。');
  process.exitCode = 1;
} else {
  const data = JSON.parse(fs.readFileSync(filename, 'utf8'));
  console.log('以下仅为本机生成的虚构测试账号，不是学校账号。请勿公开截图或上传凭据。\n');
  for (const login of ['lin', 'zhou', 'chen']) {
    const user = data.users?.[login];
    if (user) console.log(`用户名：${user.login}\n密码：${user.password}\n`);
  }
  console.log(`登录入口：http://127.0.0.1:${process.argv.includes('--a04') ? '4484' : '4280'}\n本窗口不会显示管理员密码或接口密钥。`);
}
