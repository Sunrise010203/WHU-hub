# R04 门户共享会话撤销实施计划

> **For Codex:** 使用 @executing-plans；单代理在当前worktree继续已批准的R04设计，不创建其它聊天，不push中间内核。保留普通原生轮换消费者/完整账户仪式等未验收项，不替代A1–A12。

**Goal:** 多个门户进程以独立私有SQLite目录证明本人会话终态，撤销跨进程立即生效，不持久化或跨节点恢复OAuth凭据。

**Architecture:** 认证材料继续只在各进程Map。新`PortalSessionStore`仅保存随机管理ID、userId、bootId、createdAt/expiresAt/revokedAt及最小同事务撤销审计；绑定规范Gitea origin、clientId、格式版本和单调启用标记。每次上游身份检查前后证明Map与目录；无行、终态、文件替换/故障均失败关闭，不收养、不缓存、不盲重试。沿用P0路径算法，不放宽其检查；本机SQLite不宣称NFS/跨主机能力。

**Tech Stack:** TypeScript、现有Node内置SQLite、Fastify、当前OAuth四scope；不新增依赖或执行资源。

---

## Task1：独立持久目录内核（当前小批）

**Create:** `server/account-session-store.ts`、`server/account-session-store.test.ts`、`server/account-session-path.ts`、`server/account-session-path.test.ts`。
**Modify:** `server/project-scheduling-config-path.ts`仅提取现有私有DB路径算法为第二调用者可用的函数，原入口与P0规则保持；所有既有路径回归必须原样通过。

1. 先跑现有账户会话和P0路径基线，原命令/退出码及失败保存在新ignored `.runtime/r04-portal-session-store-20261125`，不改原runtime。
2. 先用现有两个独立app的Map行为建立有效RED：配置同一DB仍无法互相列出会话，且共享flag/路径尚未强制。随后用真实SQLite双连接的内核断言验证跨连接登记/撤销及重启终态。保留RED源码及输出，不以模块找不到当行为RED；app接线RED在Task2完成前仍应失败。
3. 新共享flag严格true/false、默认false；启用要求Gitea模式和显式绝对`PORTAL_SESSION_DB_PATH`。沿用现有public/dist/static/其它DB及-wal/-shm、链接/hardlink身份检查；添加journal sidecar及自身最终文件路径安全检查时只能收紧新会话边界，不放宽P0。
4. SQLite独立schema/version/规范origin/clientId/store随机身份；未知/其它DB、缺表/绑定冲突、关闭配置打开已绑定目录一律拒绝且不覆盖。创建私有文件/目录；Windows实际ACL由C签收，不以mode参数冒充。
5. 登记只接受指定五个证明字段，不存cookie/摘要、CSRF、token、PKCE或资料；不upsert终态。每次读取/写入检查文件身份、绑定和支持格式，不自动重建丢失目录/记录。
6. 本人列表每页20、状态读取保留revoked/expired记录；撤销事务`BEGIN IMMEDIATE`内再次证明当前actor，跨boot/分页选择本人目标、更新终态及写最小审计。无关账号不受影响；重复已终态目标不新增成功审计。
7. 故障测试覆盖实际SQLite审计ABORT回滚、忙/损坏/格式与文件身份变化、actor已撤销、跨连接可见性和重启。COMMIT抛错后能证明确已回滚则确定失败，否则UNKNOWN，绝不重放；真实底层提交后注入确认错误的测试必须区分模型与HTTP。
8. 内核专项、原账户/P0路径回归、TypeScript检查通过后只作本地检查点。此时尚未接入OAuth/鉴权，默认不启用，不称R04.1或A7/A8通过。

核心断言示例：
```ts
const a = new PortalSessionStore(file, binding), b = new PortalSessionStore(file, binding);
a.register(actor); b.register(target);
assert.equal(a.list(actor.userId, 1).items.length, 2);
a.revoke(actor, { id: target.managementId });
assert.throws(() => b.assertActive(target), { code: 'SESSION_EXPIRED' });
assert.equal(b.get(actor.userId, target.managementId).revokedAt !== null, true);
```

## Task2：OAuth与每请求证明接线

**Modify:** `server/app.ts`、`server/account-test-support.ts`；**Create:** `server/account-shared-session.test.ts`。

1. 先两个独立app/真实SQLite+受控上游建立跨进程撤销RED；测试fixture不是A7真实OAuth签收。
2. 随机bootId仅在进程内。匿名/PKCE中间态不登记；exchange成功后在交付已认证cookie之前登记，新行失败不交付identity。旧session身份失效/普通logout在目录终结当前行，不能只删除Map。
3. requireUser上游currentUser前后同时校验Map对象、identity主体、期限和目录五字段/终态；不按Map缺失从目录恢复凭据。不把目录5xx改401后自动创建已登录会话。关闭账户CRUD仍强制目录检查。
4. 持久目录故障、上游等待时跨进程撤销、重启无凭据、其它boot/账号保持、OAuth登记失败和token不落盘均有回归。保留disabled旧行为；路径未配旧版本进程必须由C排空，不能由DB自证。

## Task3：本人会话路由与契约

**Modify:** `server/account-session-routes.ts`、`shared/account.ts`、对应账户路由测试及账户契约文档。

1. 现有列表/DELETE单个/POST其它路径、确认/CSRF/维护/feature/最小scope维持；共享模式列表来自目录、不是当前Map。
2. 新GET本人管理ID状态：active/revoked/expired、时间及current；他人/不存在统一404，no-store；不展示bootId/凭据，保留当前AccountSession旧列表字段兼容。
3. 撤销调用同事务目录核对，Map清理只是优化；当前撤销后清客户端状态，UNKNOWN只读核对不重试。外围SecurityStore审计不能冒充与目录原子。
4. 专项、既有账户/当前身份/Projects等共享链、最后全服务`npm test`、`npx tsc --noEmit`、`npm run build`通过并保留失败。

## Task4：完整真实联验与阶段出口

1. 新隔离两门户进程共享私有DB，分别真实OAuth登录（精确原四scope），覆盖A7/A8、原生grant传播A9、原生剩余A1–A6和共享链A10；不能用fixture替代真实scope、API/Git/refresh或WebAuthn/TOTP仪式。
2. 文档冻结候选提交、DB/binary/补丁、脚本/退出码/私有材料hash、确定/未知结果与失败。A11最后候选全量门禁，A12交接且不代签。
3. 全R04.1本地B出口成立前维持IN_PROGRESS；完整验收阶段才按用户授权审查远端、正常集成并push main，不force。生产部署/启用及C运行拓扑另批。

## 执行状态

- Task4 A9 已补真实原生 grant 撤销传播：全新普通双账号、双门户同 grant，旧 access/refresh/REST/Git HTTP 读和门户 cookie 拒绝，另 grant/账号及原生登录不受影响；原生实际重启后保持。首轮非浏览器无 Origin 的旧 CSRF 预期错误 exit1 保留，已提交撤销仅只读核对、不重放；浏览器跨域/Fetch Metadata 拒绝通过。见 `docs/evidence/2026-11-25-r04-native-grant-runtime.md`。仍继续完整原生账户仪式、A8 剩余边界及 A10–A12，不签完整 R04.1 或 push 中间检查点。
- Task1内核本地检查点`400ebdf`已验证，见`docs/evidence/2026-11-25-r04-portal-session-store.md`。
- Task2/Task3实现与受控上游/真实SQLite服务回归通过：35相关、标准4471全服务、类型/build均exit0。标准浏览器311通过/9失败/5跳过，非全绿；审计DB夹具更正后原9项在候选及接线前`400ebdf`均1通过/8失败，名称/失败断言相同，保留页面契约/最终回归缺口，不改A UI。见`docs/evidence/2026-11-25-r04-portal-shared-sessions.md`，不是A7/A8真实OAuth或最终A11签收。
- 当前出口仍为Task4完整真实联验；未修改真实功能开关、生产或目标VERIFIED计数，不push中间接线。
- 原生剩余门禁完整保留在`2026-11-25-r04-native-session-enforcement.md`及R04设计A1–A12；45目标仍12 VERIFIED / 2 IN_PROGRESS / 31 TODO，全B active。

- Task4真实运行局部检查点：同一4e08c31/原生3ed5d29，全新隔离DB、双门户进程/普通双账号原四scope OAuth，A7单个/其它/当前/真实22条分页通过；A8审计ABORT/忙/元数据故障、实际丢确认、真实身份响应屏障/新登录顺序及双崩溃重启通过。Windows活跃文件rename EBUSY、首轮匿名me期望与屏障读回失败均保留，故障schema已精确恢复/reopen通过；不签A8全项。14旧索引/1135制品保全、147实际私有值零命中、自己的监听全停。见`docs/evidence/2026-11-25-r04-portal-session-runtime.md`；继续A9 grant/API/Git/refresh、原生完整账户仪式及最后A11/A12，不push中间检查点。
