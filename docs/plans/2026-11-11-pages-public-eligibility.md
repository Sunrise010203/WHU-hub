# Pages 公开资格独立核验修复计划

> 使用 executing-plans；用户2026-11-11明确同意将 A 交接报告中的 Pages P1 提到 B 任务首位。保留未收尾 CODEOWNERS 和此前各批工作，不委派、不提交、不中断真实实例。

**Goal:** 暂停源同步、固定SHA手动发布及回滚都不能绕过源仓库的持续公开资格核验。

**Architecture:** 推荐在独立 Pages HTTP 输出前逐请求核验公开资格，不缓存许可，不依赖30秒部署轮询；网络/身份核验失败和维护期间fail closed。只补轮询会引入陈旧许可窗口且暂停/维护易再次遗漏；自建仓库副本/全局授权缓存会产生第二真相源，均不采用。所有者授权绑定保存于不可变部署JSON；旧记录缺绑定不静默补信任，保留历史但要求重新发布。

**Tech Stack:** Fastify、TypeScript、Gitea28.2、Campus SQLite JSON记录、Node test、Playwright OAuth/HTTP。

## Task 1：失败复现及边界

Files: 新 `server/pages-eligibility.test.ts`；`server/pages.test.ts`、`server/pages-branch.test.ts`。

1. 用真实 Pages HTTP 监听器复现暂停后转私有仍200；覆盖纯固定SHA、回滚、暂停、源配置不存在等状态，先运行记录失败，不只断言计数。
2. 公开资格对转私有、归档、课程作业分类、转移/改名、删除/撤权一律拒绝；读取失败、错误身份和维护503且不得输出站点任何文件/自定义404。
3. 并发重新发布/撤下时旧核验不能回传旧文件或撤下新active；旧SQLite重开缺所有者绑定不能继续公开。不得持久化个人OAuth或服务PAT。

## Task 2：最小修复

Files: `server/pages-service.ts`、`server/pages.ts`、`shared/campus.ts`，必要时`server/campus-store.ts`。

1. 将公开资格门禁与publisher部署工作独立；每次静态输出（HTML/资源/重定向/自定义404/HEAD）先证明当前active的repo ID、原所有者ID/名称、非私有/非归档/非课程政策。核验后同步读取同一active；有变化不自动重试。
2. 明确永久资格失效撤active并暂停源；临时失败保留历史/active但503且无正缓存，下次重新核验；维护503不沿用旧许可。检查停止不能继续提供旧内容。
3. Gitea的固定发布/非空激活也要求专用非站点admin读取身份可核验；不落库个人登录凭据。部署持久记录所有者ID；Demo显式名称绑定仅属模拟。
4. publisher新部署同样写绑定，回滚核验目标版本绑定；旧无绑定版本禁止直接激活/公开，需管理员按当前资格新发布。沿用expectedActive/sourceRevision并发保护，不做无关UI重构。
5. 原生仓库授权和分类在异步读取后再次核对，元数据错误不当成公开；跨服务最后一次检查与发送之间仍存在不可事务化窗口，文档明确不冒称原子撤权或撤回已下载内容。

## Task 3：验证及交接

Files: 新 `scripts/verify-pages-eligibility.ts`、harness分支、契约/证据、全量B台账。

1. 全服务/构建；全新虚构Gitea+真正OAuth发布、暂停/回滚/固定SHA，原生转私有/归档/转移/删除后实际HTTP拒绝，专用read scope与网络故障区分。重开SQLite及维护仍拒绝，无既有业务库操作。
2. 主浏览器和课程/Pages串行（均隐式重建dist），保留失败日志；恢复本批生成历史截图/报告，记录指纹，检查原实例状态但不擅自重置。
3. 给A/C明确返回状态、失效时机、老数据迁移/重新发布、只读服务账号依赖、网络失败及维护策略和运行资源限制。不把作者验证等同生产/非作者签收。

## 执行记录（2026-11-11）

- [x] Task 1：旧实际HTTP7项均200失败已记录；补充原生响应、服务账号及超大ID边界。
- [x] Task 2：独立门禁、owner绑定、legacy拒绝和404/503策略已实施；复查另用失败测试证明helper/route之间微任务切换active的问题，将比较移至路由最后await之后，保护新版本且不输出未经核验文件。
- [x] Task 3：最终Pages30项、服务695项、TypeScript/Vite及新原生/OAuth8组通过；主浏览器200（3.4m）后串行课程/Pages7（14.2s）通过。首轮199/200的旧URL断言失败已保留，仅修正测试pathname匹配后完整复跑。327项源码指纹一致，历史截图/报告逐文件恢复，A/C契约及证据完成。原4484/3180不可达但未重启；测试监听已关闭。

契约 `docs/backend-pages-public-eligibility.md`，证据 `docs/evidence/2026-11-11-pages-public-eligibility.md`。没有生产部署，不改变全B或全F20未完成状态。
