# R04 原生 grant 撤销真实联验

2026-11-25。门户候选 `8db68f8b1f0e4d46529a0a5bbdf07bf52e325d95`；原生 clean `3ed5d29ab19e0e4d3bd95b67caab8adb43781af2` / 43 补丁，复用冻结 binary SHA256 `aeb5074052bb454ab5f2a9e53c2f7a4dcae9c4f02356757d44c7229df494a586`。

本批证明已批准设计 **A9 的原生 grant 撤销传播**，不等于完整 R04.1、全 B 或生产签收。没有修改产品源码、原生补丁、生产配置或 scope，没有 push/部署/启生产。原始材料位于 ignored `.runtime/r04-grant-runtime-20261125`；索引见 [SHA256 清单](r04-native-grant-runtime-20261125-artifacts.csv)。

## 场景与结果

使用全新隔离原生 DB、普通非管理员双账号，两个独立 OS 门户进程共享新建私有目录。两门户同账号分别真实登录，原生实际签发同一 grant 的不同 token；另设另一账号同应用 grant、本人另一应用 grant 两个对照组。实际请求始终精确原四 scope `write:user write:repository write:issue read:organization`，授权码走 PKCE S256。

门户运行真实 `createApp`。验证器通过既有 `options.fetch` 扩展点透明转发到原生，仅 clone 成功 token 响应用于协议测试；不生成、改写或替换身份/响应，不 mock currentUser。测试 token 仅保存在本批 ignored `private/` 验证材料，不进入共享目录、产品源码或公开日志。

| 脚本 / 最后退出 | 权威结果 |
| --- | --- |
| prepare-native / 0；init-native / 0；create-client / 0 | 精确冻结构建/静态资源校验；新 DB、普通双账号及本人原生 Web OAuth 应用创建 |
| setup-grant / 0 | 两门户同 grant、无关账号 grant 与本人另一应用 grant；实际 REST `/user`，本人私有仓库真实 `git ls-remote` 均允许；最新 refresh 在撤销前实际成功且换得可用 access |
| verify-grant / **1** | 他人撤销 404、错误 Origin 403 且 grant/审计未变；随后“无 Origin 非浏览器 POST 必须 403”的旧机制预期错误，实际 200 并已提交撤销。保留脚本、日志、响应状态与失败时 DB 快照，**不称首轮全绿** |
| verify-grant-continued / 0 | 首先只读核对原 grant 消失及恰好一条本人原生撤销审计，**未重放撤销**；无 Origin 但 `Sec-Fetch-Site: cross-site` 的浏览器请求 403，另一 grant 和审计不变 |
| 同上 | 原两份 access 及刚 refresh 的 access 在实际 `/api/v1/user`、私有仓库 REST 和 Git HTTP `ls-remote` 全部拒绝；原两份及刚证明可用的 refresh 均 `400 invalid_grant` |
| 同上 | 两门户原 cookie 访问 protected profile/sessions 均 401；既有匿名 `/me` 契约仍为 200、`user:null` |
| 同上 | 本人及另一账号原生登录仍能打开本人设置；本人另一 grant 和另一账号的 REST/Git/refresh、另一账号门户均保持可用 |
| 同上 | 独立重新授权生成新 grant/门户管理 ID，新身份可用；旧 access 和两门户旧 cookie 仍拒绝，不算旧会话复活；撤销审计仍恰好一条 |
| verify-grant-restart / 0 | 原生实际停止并换 PID 重启；原旧 access/refresh/REST/Git 和两门户旧 cookie 仍拒绝，新登录、无关门户/原生身份及另一 grant 保持可用；不重复撤销 |

原生 `routers/web/web.go` 使用 Go `http.NewCrossOriginProtection`，而非旧 CSRF-token 中间件。非浏览器请求没有 Origin/Fetch Metadata 时可通过；实际浏览器跨域 Origin、cross-site Fetch Metadata 均拒绝。首轮错误是验证器套用旧机制，未更改产品或放宽浏览器拒绝断言。验收以实际已提交写入和后续协议拒绝为准，不以数据库删除单独替代撤销传播。

## 保全与范围

- 开工新基线及最终重核：15 份既有 R04 索引、1268 个唯一冻结制品摘要/长度不变；1096 个受版本控制产品文件摘要不变，原生工作树 clean。
- 42 个实际 cookie/token/refresh/CSRF/密码/client secret 等私有值，在 19 份本批公开日志及门户 DB/sidecar 中零命中；私有材料和隔离原生 DB/配置仅保存摘要清单，不入 Git。
- 自建监听 4860/4861/4862 均已停止，原生两次运行与门户进程有退出回执；未操作其它实例。
- 本批追加共享目录/path/HTTP 专项实际 31/31、exit0；仅保存流式输出后段及完整退出/计数回执。初次命令另含两个未匹配的旧猜测文件名，未执行、不计安全入口或旧账户覆盖；精确命令和实际三个文件在 `account-regression-receipt.json`。本批不冒称重跑了标准全量/浏览器最终门禁。
- 本批 Git 证明是**真实 HTTP 读认证**，不是 SSH、push 生命周期、所有协议或生产拓扑签收。PAT/key 实际协议仍随 A1/A2 完整验证。
- 原生 grant 审计沿用现有 best-effort 独立 INSERT；本批核对了实际成功事件，不宣称与 grant 删除事务原子，也不将其冒称原生会话族同事务审计。
- A8 活跃文件替换门禁、A1–A6 完整账户仪式/相应 provider 边界、A10 最后共享业务链、A11 最后候选全量及 A12 独立交接/签收继续保留。既有浏览器失败未因 A9 通过而消除。
- 45 目标仍 **12 VERIFIED / 2 IN_PROGRESS / 31 TODO**；R04.1 保持 IN_PROGRESS。完整阶段验收后才按已有授权审查集成并正常同步 main；生产部署/启用另行批准。

下一批从原生本人 PAT 最小 scope、再生/撤销与真实 REST/Git 认证继续，再核对 TOTP/恢复码和 WebAuthn 仪式；不得把安全入口链接或已有单测算作完整能力。
