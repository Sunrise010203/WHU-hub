# R04.1 账户现状核查（2026-11-24）

## 结论与边界

本轮只复用现有测试和只读源码核查，未实现新账户能力、部署或启用生产。
R04.1 保持 TODO，不将既有子集或本轮测试通过计为完整目标完成。
全量矩阵仍为 12 VERIFIED / 1 IN_PROGRESS / 32 TODO；R02.4 仍 IN_PROGRESS。
P0 已在 main `4bf649c085255eaaa9392a625c9f3d15bfc4b4e2`；本轮 ls-remote 再次核对一致。
用户已另行授权每个阶段验收完成后正常同步 GitHub main；未授权生产部署或放宽 scope。

## 本轮执行与保留的失败

| 运行 | 最后退出 | 实际结论 |
| --- | --- | --- |
| 现有账户单元/HTTP/会话测试 | 0，19/19 | 已有子集通过；不是跨进程撤权或 MFA/PAT 验收 |
| 现有 verify-collaboration native-thread selector | 1 | 原生源码身份预检失败，未启动新服务；保留失败，不放宽断言 |
| 当前冻结 native-runner：account-portal | 0 | 当前原生4组、真实OAuth6组；完整输出和限制保留 |

旧 selector 期望 `cc923bbb55d63489c850cd31a930add2cbfd1a57`，但旧目录实际为
`bdc1f40a1d09eea2b48adcbdaf1c809394083117`。不修改该旧目录或其断言以绕过失败。
正确当前候选执行命令（仅隔离端口）：

```powershell
$env:ISOLATED_GITEA_PORT='4886'
$env:ISOLATED_PORTAL_PORT='4786'
npx tsx .runtime/r02-project-scheduling-config-api-20261124/native-runner.ts --native-thread-candidate --account-portal
```

当前运行 `.runtime/phase2-isolated-1795506275041` 的 candidate 记录 stopped=true，
执行句柄最终 exit=0；本轮复核4886/4786均无监听。未启动/修改4484真实服务。
原生 source clean，commit `a8bf87ad67498fe2950969b0a0cbb335796582c1`；binary SHA256：
`335001209abd2e674a1bb6fb8d9620b9ae7b37728ea704de45ce67cabbbb920a`。
未修改冻结 runner、原生候选、P0日志或其索引。

## 当前能力矩阵（不能扩读结论）

| 项目 | 当前可证明 | 剩余缺口 |
| --- | --- | --- |
| 本人资料 | 六字段、读回、旧revision、越权字段/CSRF拒绝 | 不是全部账户设置 |
| SSH/GPG | 本人集合生命周期；他人GPG删除提前拒绝 | 原生SSH忽略read_only=true，不宣称只读key；GPG key ID不是完整指纹 |
| PAT | scoped PAT Bearer与真实OAuth的list/create均401 | 尚未通过可信原生自助流程完成创建/限制/再生/撤销和实际协议验证 |
| MFA/WebAuthn | Swagger无相应REST路径 | 原生web有实现；本轮未做TOTP/恢复码或WebAuthn仪式，不能据Swagger宣称原生没有MFA |
| 门户会话 | 单进程Map本人单个/其他/当前撤销 | 没有共享撤销目录、多实例或持久化证明；原生登录不受影响 |
| 原生OAuth grant | 源码中有本人web撤销与认证时查grant | 尚无真实撤销、多门户实例、旧access/refresh token或Git/API结果证明 |
| 原生登录会话 | 本轮明确未撤销 | 不以门户注销或grant撤销冒充原生浏览器会话注销 |

OAuth联验仍为精确四scope：`write:user write:repository write:issue read:organization`。
不接收真实用户密码、admin/sudo凭据或新增scope绕过401。

## 只读源码发现（非真实功能签收）

相对原生source根 `.runtime/native-gitea-source/r02-project-assignee-conditional`：

- `routers/api/v1/api.go`：PAT tokens路由要求本人/管理员及Basic或可信反向代理身份；现有OAuth Bearer不满足。
- `routers/web/web.go`、`templates/user/settings/applications.tmpl`、`templates/user/settings/security/`：PAT、TOTP、WebAuthn原生自助入口存在。
- `routers/web/user/setting/oauth2_common.go`：RevokeGrant检查本人owner；`services/auth/oauth2.go`每次认证检查grant存在性。
- 当前`/login/oauth`没有RFC7009 revoke路由；introspect只查询，不是撤销接口。
- `models/auth/access_token.go`缓存命中仍比对数据库hash；实际PAT撤销/再生传播仍待真实验证。
- `modules/auth/webauthn/webauthn.go`绑定AppDomain/AppURL，并要求用户验证；虚拟authenticator通过不等于硬件/生产签收。

门户 `server/app.ts`、`server/account-session-routes.ts` 仍使用进程内Map。
共享撤销目录、跨节点凭据迁移、原生自助与门户敏感代理是不同设计，不静默选择或扩大范围。
下一步先提交账户安全设计供用户确认，再写有效失败测试与最小实现。

## 证据索引

[r04-account-discovery-20261124-artifacts.csv](r04-account-discovery-20261124-artifacts.csv)
收录11个日志/退出码/报告/冻结runner的路径、长度及SHA256。原件保留于ignored `.runtime/`，
不将数据库、环境、cookie、OAuth token、密码、原始trace或测试凭据纳入Git。
本文件不代签A/C，也不将本轮未重跑的全服务/构建/生产结果写成通过。
