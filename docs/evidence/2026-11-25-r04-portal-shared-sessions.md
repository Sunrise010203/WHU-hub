# R04 门户共享会话接线检查点

2026-11-25。接续内核检查点`400ebdf`，门户计划Task2/Task3实现与受控上游回归；**不是A7/A8真实OAuth、完整R04.1或生产签收**。

## 候选行为

- `createApp`接入严格默认关闭的共享flag/路径/绑定门禁；已绑定目录不能关闭flag打开。未配置共享模式保留原单进程Map行为，没有修改真实环境配置。
- 每app启动生成独立随机bootId；OAuth exchange成功、原中间态仍有效后先登记真实SQLite再交付已认证cookie。匿名/PKCE不登记，失败不交付identity；logout/独立登录替换旧身份终结原行。等待exchange期间已logout的旧callback被拒绝，不复活旧Map。
- 每次`requireUser`在上游currentUser前后证明Map对象/身份主体/期限及目录五字段与终态。目录5xx不改401、不丢本地身份、不发替代cookie；已证明上游401才终结原行并清本地identity。关账户CRUD不绕过认证检查，目录不能恢复其它app/重启后的凭据。
- 原本人列表/DELETE/POST其它在共享模式改用目录；跨boot/分页事务选择、同事务最小审计、重复终态无新成功审计。Map清理仅优化，确定当前撤销后另清cookie；非共享模式的原路径/审计行为保留。
- 新本人GET管理ID状态返回active/revoked/expired及时间/current；他人/不存在统一404，private/no-store，不展示bootId/凭据。非共享模式返回`SHARED_SESSIONS_DISABLED`，不伪造持久终态。
- 契约在`docs/backend-account.md`、`shared/account.ts`。同事务审计在会话DB，不冒充SecurityStore跨库原子。未知结果不自动重试，仅用另一有效本人会话只读核对原ID。

## 有效RED、失败和更正

原件均在ignored `.runtime/r04-portal-session-auth-20261125`；旧内核runtime及894份原生制品未改。

| 记录 | 观察与处理 |
| --- | --- |
| pre-wiring-red | 已预建真实SQLite schema，7个行为失败/exit1：旧产品不登记、不查目录、logout不终结、登记ABORT仍发cookie、迟到callback仍成功等；不是缺模块/缺表RED |
| auth-wired-first | 首7项接线回归通过，exit0 |
| auth-wired-extended | 11项中10通过/1失败，exit1：测试错把原生503映射期望为门户503；已有GiteaAdapter契约实际502/UPSTREAM_ERROR。只纠正测试期望并断言固定code，未改生产映射；定向更正回归通过 |
| routes-red | 3个行为失败/exit1：列表仍只含本地Map、其它撤销没有选中共享分页、远端ID在本地Map误报404 |
| routes-wired-first | 3项中2通过/1失败，exit1：夹具将b节点bob cookie送到a节点，正确被CSRF403拒绝。将所有权DELETE送回持有凭据的b节点才验证404；未放宽跨节点凭据/CSRF |
| original-red-now-green | 冻结旧RED重跑仍exit1，实际是teardown先删正在打开的SQLite导致Windows EPERM，不称全绿。旧源码不改，在新runtime副本中先关闭app再清理，原两条业务断言均通过、exit0；旧失败临时目录核对canonical父路径/prefix后清理 |

## 最后本地门禁

| receipt前缀 | 结果与证明范围 |
| --- | --- |
| shared-auth-routes-final | 新共享接线/原账户HTTP与会话/账户模型/原scope管理35通过、0失败/skip，exit0 |
| full-service-first | 标准`npm test`：4471通过、0失败/skip，exit0；包含既有Projects/Issue/PR/文件/组织等共享链及新内核 |
| typecheck-final | `tsc --noEmit` exit0 |
| build-first | 标准`npm run build` exit0，含类型检查与Vite构建；不是部署 |
| browser-regression-first | 标准325项浏览器回归：311通过/9失败/5跳过，exit1，**非全绿** |
| browser-baseline-nine | 接线前基线首跑因归档漏掉构建所需`docs/help.md?raw`无法启动，exit1；不当成业务失败证据 |
| browser-candidate-nine / browser-baseline-nine-repaired | 补同一Git提交的help资产，隔离候选与接线前`400ebdf`分别重跑原9项：均1通过/8失败，exit1；8项名称和规范化失败断言逐项相同 |
| compare-browser-failures | 对照同一9项及失败断言，exit0；只证明上述相同失败，不把它记成浏览器通过 |

双app测试使用真实独立Map/boot及真实SQLite，但上游OAuth/currentUser为受控fixture，**不是两个真实门户进程、真实OAuth或完整认证仪式**。分页22条额外记录由内核登记测试证明产生，不冒称22次真实登录。数据库文件及sidecar对测试cookie/CSRF/accessToken字面值的无落盘断言通过，不把这称作实际Windows ACL验证。

真实SQLite审计ABORT覆盖logout与撤销HTTP的确定回滚。未知HTTP契约测试包装真实`revoke`返回：先真正提交后抛确认错误，验证不重试/不假成功、只读可见revoked；**不是冻结HTTP驱动内部COMMIT确认注入，也不是实际网络丢响应**。更细粒度COMMIT确认故障由已冻结内核测试证明，不能混同。

浏览器首跑使用独立5491端口/去除真实环境配置/隔离DB，但误为SecurityStore设置持久文件，导致既有“未配置持久审计”断言失败。诊断时恢复该用例要求的`:memory:`，它在候选与基线均通过；未改生产或测试断言。其余8项在接线前完整server/shared/src/tests/scripts/public等Git归档、相同依赖和独立5492端口复现，在候选5493亦复现：control-polish版本菜单/退出动画/减弱动画/排序层级4项、旧上传模式标签1项、readability明暗主题2项、refs-forks版本选择1项。保留为后续页面/契约回归缺口，**未修改A的UI或旧测试，不据此宣布最终A11通过**。

5项SVG像素覆盖按既有测试的实际engine能力条件跳过，要求已验证Edge157；非本批取消断言。首跑旧测试覆盖写了8张tracked截图，已将本次产物保存到ignored新runtime，再仅恢复这8个本次改动，原图未作为本批新交付。三个浏览器服务均终态，5491/5492/5493不监听。

日志、源码/基线归档、截图及断言比较见[制品索引](r04-portal-shared-sessions-20261125-artifacts.csv)；不收录SQLite、认证state或包含cookie的trace。源码hash在门禁前后相同，前894份原生及27份内核制品保全；原生仍clean `3ed5d29`，本批未改原生源码或binary。

## 仍需完成

- Task4：当前候选至少两个独立门户进程、真实原四scopeOAuth、跨进程单个/其它/当前撤销及分页外记录，鉴权等待/崩溃重启/真实目录故障与grant传播；补原生普通轮换产品消费者及完整PAT/TOTP/WebAuthn等A1–A11。
- 浏览器Demo/mock回归不替代上述真实链；最后完整候选仍须重跑A11。A12真实页面/私有状态清理及HTTPS/cookie/黏性路由/ACL/provider/灾备由A/C独立签收，不能作者代签。
- 本批查明的8项基线页面/旧断言失败及5项环境条件跳过仍须在对应页面契约/最终回归中处理，未用“基线也失败”抹掉全B范围。
- 45目标仍12 VERIFIED / 2 IN_PROGRESS / 31 TODO，全B active。本检查点不推main、不部署或启用生产；完整R04.1阶段验收后才按授权正常审查集成并同步main。
