# Pages 公开资格 P1 作者验证（2026-11-11）

## 授权与范围

用户确认优先处理 A 交接中的F01/P1（审查编号；对应总计划Pages F20），继续在独立 `b-backlog-completion` 工作区完成。不把本修复当全B完成，不覆盖未收尾的CODEOWNERS批次。不提交/推送/部署，不重置旧实例；只使用新虚构Gitea仓库和新SQLite。

根因：旧公开监听器只读发布包，资格检测仅在启用分支源的publisher内执行。暂停源、纯固定SHA与回滚可能持续输出旧包。初始7个真实HTTP回归在 `.runtime/b-completion/pages-eligibility-red.log` 均实际收到200而失败，**不是已证实真实私有仓库内容泄漏**。

## 实现和专项

- `PagesPublicAccess`独立门禁；输出前逐请求检查，不缓存许可。明确失格404且仅撤被检查active，暂时故障/维护503且无包内容。所有者ID绑定新部署，旧绑定缺失不静默迁移授权。
- 新增17项测试：`server/pages-eligibility.test.ts` 9项（真实HTTP）及 `server/pages-eligibility-native.test.ts` 8项（原生响应注入/SQLite重开）。含暂停、无源、回滚、私有/归档/课程/转移/删除、HEAD/custom404/redirect、临时失败恢复、维护、并发active变化、legacy、畸形元数据、服务读取身份及超大数字路径。
- `pages-eligibility-unit-final.log`：Pages全部 **30/30**。
- `pages-full-tests-final.log`：最终服务端 **695/695**（包括此前CODEOWNERS的19项；不等于该批已交付）。
- `pages-build-final.log`：TypeScript/Vite构建通过。

## 全新原生 / 真正 OAuth / 匿名 HTTP

最终入口：`node node_modules/tsx/dist/cli.mjs scripts/verify-collaboration.ts --pages-eligibility-portal`，原生4812、harness4813，实际门户/Pages自动选空闲端口。使用新非管理员读取账号，明确PAT scope为 `read:user read:repository`，拥有者使用真实浏览器OAuth。

最终异步边界修正后新实例报告：`.runtime/phase2-isolated-1794372592457/pages-public-eligibility-report.json`，`complete:true`，8组全部通过；总报告同目录 `report.json`；日志 `.runtime/b-completion/pages-eligibility-oauth-final.log`。此前通过的 `.runtime/phase2-isolated-1794372264230/` 和 `pages-eligibility-oauth-before-microtask.log` 仍保留，不代替最终源码证据。

1. 分支发布→暂停同步→原生转私有→匿名HTTP404，active清空、源保持暂停。
2. 纯固定SHA/无源→原生归档→资源404，历史仍保留。
3. 两个版本回滚→原生课程作业topic→404。
4. 原生个人转移并由接收方接受，同repoID但新ownerID→404，旧绑定保持原ownerID。
5. 实际原生删除及改名分别→404。
6. 服务读取故障注入→HTML/JS503且保留active，恢复后必须新核验才能200。**这是注入故障，不是实测真实断网**。
7. SQLite旧部署缺owner字段→404；合法UUID的旧版本activate明确403 `SITE_AUTHORIZATION_REQUIRED`；显式新发布后200。
8. 关闭/重开SQLite与维护重启：维护503且无服务读取；随后原生转私有再普通重启仍404，未持久复用许可。

服务流量均为GET；个人管理/发布请求另有必要写入，不冒称整个验证只读。Campus DB/WAL未包含配置的三个夹具PAT值；这不是穷举所有运行时OAuth值的令牌扫描。日志/报告不记录凭据，原生夹具配置和数据库含凭据，不能公开或复制至生产。

前轮 `.runtime/phase2-isolated-1794372069465/` 已通过8组，但legacy激活当时只触发UUID语法400，不足以证明绑定门禁。已修正夹具为合法UUID/403并在全新实例完整复跑；保留前轮证据，不以旧结果冒充最终结果。

### 复查发现的本地微任务竞态

权限helper内部在await核验后比较active仍不足：helper返回与route恢复之间可有另一次发布微任务。新增确定性双 `queueMicrotask` 用例，原实现实际返回200（日志 `pages-eligibility-microtask-red.log`），证明可能读取未核验的新active。已改为helper返回被核验版本ID，route在最后一次await恢复后同步比较active再取文件/重定向，不引入自动重试；覆盖入口与补斜杠两路。此本地竞态可消除，但不冒称解决跨服务原生撤权TOCTOU。

## 回归与交接

- `pages-browser-final.log`：最终主浏览器 **200/200（3.4m）**；4802专用Demo门户。
- 主浏览器退出后才启动 `pages-campus-final.log`：课程/Pages **7/7（14.2s）**；4803/4804专用门户/Pages。两套隐式重建dist，未并发构建或提前启动课程套件。
- 最终TypeScript/Vite构建及测试helper修正后的 `tsc --noEmit` 均通过。服务端695、原生/OAuth8组均在最终产品异步边界修正后执行。
- `pages-fingerprints.json` 的327个源码/配置指纹在最终回归后全部一致，见 `pages-fingerprints-verification.json`。历史跟踪截图/浏览器JSON先保存至 `pages-browser-evidence/`，再从运行前逐文件恢复并核对SHA256；见 `pages-evidence-restoration.json`。课程截图另存 `pages-campus-evidence/`，首轮失败证据仍保留。
- 只读检查原4484 `/health`、3180 `/api/healthz` 均不可达（连接拒绝），没有启动、停止或重置它们。原工作区有原有未跟踪收敛计划及另一个未跟踪 `docs/project-progress-and-ac-handoff-20261111.md`，均未改动；状态记录 `pages-original-state.json`。验证结束4802/4803/4804/4812/4813均无监听残留。

首轮主浏览器 **199/200（4.5m）**：`next-step.spec.ts` 的创建helper在创建成功后等待 `/repo/数字$`，trace证明项目16已创建、API均200且页面显示正确项目，但URL已自动变为 `/repo/16?ref=<sha>&branch=main&path=README.md`，正则错过短暂裸路径而超时。仅将helper改为匹配URL的pathname，不更改产品行为、引导断言或扩大超时。失败日志 `pages-browser-first.log`、JSON `pages-browser-first-tests.json`、trace/截图/context `pages-browser-first-failure/` 均保留；最终完整回归不以单项重试代替。

运行契约及未解决风险见 [Pages持续公开资格契约](../backend-pages-public-eligibility.md)。逐请求核验不是后台30秒撤下SLA，不是跨服务原子撤权；依赖原生可用性/读取负载，C须独立验收生产代理、缓存、容量和恢复。A后续Pages管理收敛仍需自行联调。
