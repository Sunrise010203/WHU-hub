# 工作台聚合测量与安全优化计划

> 使用 brainstorming / writing-plans / executing-plans。承接用户要求“推送合并之后继续下个任务”；B候选已由PR7合并main `9e072fa1ce3b4c2e3d9990fe955227f5294c4d6b`。在独立 `codex/workspace-aggregation-20261111` 分支顺序实施，不委派、不操作旧服务/业务库。

**Goal:** 测量12/20项目、50/200ms原生读取延迟下的请求数与p50/p95，降低串行等待和重复身份读取，保留权限、会话、途中撤权及整页失败边界。

**Architecture:** 固定4个worker读取卡片、全体读完后再有界最终复核；失败停止领取新卡片、等待已派发读取收尾，不输出部分结果。工作台专用access使用本地有效会话前后检查及每库独立原生repo读取；原生/user在开始/结束重新验证，不改变其它路由的securityAccess，不跨请求缓存授权。保留适配器列表已做的每库核验。仅并发但不降冗余请求不够；无界Promise.all放大上游并发；跨请求许可缓存破坏撤权，均不采用。

**Tech Stack:** Fastify、TypeScript、Gitea适配器、Node test、协议级注入延迟基准、真实隔离OAuth及Playwright回归。

## Task 1：固定基线和失败测试

Files: `server/workspace-test-support.ts`、`server/workspace-performance.test.ts`、`scripts/benchmark-workspace.ts`。

1. 新建合成原生HTTP响应fixture，完整OAuth/会话流程但不声称真实OAuth；对/user、search、repo、topics、commits、collaborators、pulls计数并注入每GET延迟。无真实账号数据或凭据日志。
2. 基线代码隔离加载，12/20项目、50/200ms各5样本，p50/p95用nearest-rank（小样本p95为最大值，非生产SLA）；记录样本、总请求/分项数、最大并发和源码摘要。
3. 写失败测试：重复/user应降至2、卡片读取同时推进但有界4、最终检查在全体数据后、错误不返回items，logout/过期、原生身份/ownerID/权限变化、恶意topics及私有Fork来源拒绝，不以取消断言/加超时掩盖。

## Task 2：最小实现

Files: `server/workspace-routes.ts`、仅 `server/app.ts` 工作台注册部分。

1. 卡片和最终复核各使用固定4worker、有序结果、失败drain的本地小helper，不抽出通用并行框架，不增加配置开关。
2. 工作台access严格绑定会话对象/identity引用/id/login及有效期，repo await前后本地检查，repo仍每次实时读取。其它安全路由身份检查不改；工作台requireUser开始/结束必须仍原生读取，最终不可因共享identity对象变动漏检。
3. 原生topics畸形返回502，最终比较ownerID/名字/可见性/默认分支/读写admin及归档等相关元数据。保留PageResult、分页/排序、只读成员null/空库语义，不引入部分成功或假0。

## Task 3：复测与交接

1. 同一基准矩阵和样本数复测，报告明确是协议模拟+注入延迟，而非真实网络/生产容量；没有减少的list+repo检查和跨Fork额外授权读取照实记录。
2. 全新Gitea真正OAuth工作台验证，所有者/普通读者、实际撤权、错误及logout；没有新UI，不能把API访问称为新页面联合闭环。服务/构建后主浏览器与课程串行，保护历史证据/源码摘要。
3. 文档记录并发上界（列表自身已有fanout不在卡片池内）、身份和授权读取次数、故障策略、剩余风险，更新B台账。依赖3项moderate告警、固定SHA遍历、通知、实际同步/草稿隔离/Release等后续不被这项优化结项。

## 状态

- [x] Task1：基线矩阵和RED测试。旧固定源码独立矩阵4场景×5；原11测试8通过3失败（/user次数、并发、ownerID复核），日志保留。
- [x] Task2：有界卡片/复核和工作台会话检查。新增13项性能/安全测试，连既有4项共17通过；只修改工作台路由和其app注册。
- [x] Task3：矩阵复测、原生/OAuth、回归及交接。708服务/构建、最终新实例真正OAuth6组、主浏览器200后课程7全部通过；77份历史证据恢复摘要一致，可转交报告与契约已写入docs。

已完成本项作者验证，未将本分支新改动推送/合并或部署；上一批PR7已合并main。契约明确4是worker上限，不是已有列表/PR嵌套fanout的全局原生GET上限；底层已有Promise.all的early reject/cancellation语义不在本次改写范围内，不能将worker drain冒称所有子请求取消完成。细节见 `docs/evidence/2026-11-11-workspace-aggregation.md`；全B、F05/F06/F10及A/C独立闭环继续保留。
