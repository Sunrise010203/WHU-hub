# A工作区合并后的B后端对接与改进

日期：2026-11-06。A提交：`4d2eec7188246326776f8832d21d8a5b373313b2`。本批仅后端兼容、已有契约纠错和交接；不是F08/F10或B全量完成。

## 1. A的现状与本批修复

A交付工作区布局、导航、站内协作入口与AI面板布局；`src/Collaboration.tsx`沿用原来的仓库与Issue/PR接口。当前没有标签、负责人、里程碑或本人订阅控件，不能把合并成功说成这些功能已经接入。

本批复现6个元数据读取路径在Fastify忽略GET正文时仍返回200的问题，按既有无正文契约修复：GET及自动HEAD、DELETE检查解析正文、非空Content-Length及Transfer-Encoding，非法请求返回400 `INVALID_ISSUE_METADATA`，不访问目标仓库/元数据。不改动A布局、共享入口、权限或模块默认值。

## 2. A可直接依赖的后端契约

| 页面数据 | 独立接口，前缀`/api/portal/v1/repos/:id` | 集合/身份边界 |
|---|---|---|
| Issue标签 | `/issues/:number/labels`及`/labels` | Issue标签完整快照最多200；仓库标签每页20；不能按名称绑定 |
| Issue负责人 | `/issues/:number/assignees`及`/assignees` | Issue最多50、候选用户最多500；稳定userId，不提交login |
| Issue里程碑 | `/issues/:number/milestone`及`/milestones` | 当前里程碑可为null；候选分页；清除用`{milestoneId:null}` |
| 仓库本人关注 | `/subscription` | 仅none/watching；不代表全部通知静默，不支持ignored |
| Issue本人订阅 | `/issues/:number/subscription` | 仅当前登录本人boolean；不支持PR编号或替别人订阅 |

旧Issue详情仍为`Discussion`，不追加上述集合或订阅字段。读取子资源失败不能回退为空数组/null/未订阅；完整快照`complete:true`和分页`hasMore`不能互换。

完整方法、状态码和类型见[元数据契约](backend-issue-metadata.md)、[订阅契约](backend-subscriptions-v2.md)和`shared/contracts.ts`；合成示例见`docs/contracts/issue-metadata.examples.json`、`docs/contracts/subscriptions-v2.examples.json`。

## 3. 使用A现有请求方式时的注意事项

- GET不发送body；订阅Issue的PUT/DELETE、仓库取消关注及元数据DELETE均不发送`{}`。仓库关注PUT才发送`{state:'watching'}`，元数据写入按各自契约发送JSON。
- 写入沿用当前会话和`X-CSRF-Token`，不新增浏览器令牌或OAuth scope。四个独立开关继续默认false；503表示模块未开放，不能当空态。开启后的demo为422，不能在demo伪造真实状态。
- 元数据写入要求write且非归档；本人订阅只需read，归档也可用。不能把所有控件统一按write开关；作者也不能绕过元数据权限。
- 元数据/订阅只支持普通Issue，不能在PR详情复用对应Issue编号请求；跨Fork相关NO_GO边界不变。
- A现有`src/api.ts`的`ApiFailure`只保留status/message，未保留服务器error.code。现阶段应显示服务端说明；后续若要按错误码自动分支，应单独确认前端改动，不在本批偷改共享请求层。
- 409可能代表结果不确定。`METADATA_WRITE_UNCERTAIN`和`SUBSCRIPTION_WRITE_UNCERTAIN`需要重新GET核对，禁止自动重发或假称回滚；现有写请求`retry:false`应保留。只读重新核对的结果也可能失败，不能伪造成功。
- 后续接UI时，成功写入要刷新相关子资源；切换用户/项目后不可复用他人缓存。旧Issue详情不包含这些字段，仅刷新详情不能替代重新读取子资源。

## 4. 本次验证与边界

新增12项回归：6个读取路径的正文/HEAD矩阵、开关打开/关闭两态的20接口兼容、只读/归档组合、真实本机HTTP正文检查、DELETE绑定保留。真实本机HTTP指本机测试服务器连接，Gitea与OAuth上游仍为合成夹具。

限定模块测试76/76、全服务350/350、辅助探测28/28、浏览器62/62、类型检查和隔离构建通过。浏览器计数包含其他任务已增加的5项Agent回归，本批未新增或修改浏览器测试。结果及指纹见[本批证据](evidence/backend-a-integration-20261106.json)；浏览器使用A现有页面和demo/mock，不等于新增20接口已有UI验收。

日志、构建和新截图位于`E:/WHU-hub/review-20261106-b-after-a-c8a425d6`，不覆盖历史报告/截图。原真实Gitea/OAuth26组联调本批NOT_RUN；未调用真实模型/OSV/Runner、未执行项目代码、未部署或打开生产开关。A/C非作者评审仍PENDING。

## 5. 后续分工

- A：按上述契约另行完成元数据/订阅控件、成功/禁用/失败/不确定状态和缓存刷新，再做真实页面验收；本批未代做UI。
- B：继续维护已有20接口的边界与真实联调；按总计划推进Release等独立业务切片时，先冻结其新设计，不借本批纠错扩大功能范围。
- C：复核授权、审计及环境启用条件；新业务未验收前保持默认关闭，真实运行和生产批准不由本批测试替代。

## 6. 随后补齐的真实联调

上文“26组NOT_RUN”仅记录本文件原批次。随后已用全新实例`.runtime/phase2-isolated-1793969778911`重跑完整26组并通过，新增真实OAuth GET/HEAD正文拒绝及元数据/订阅变更后的A原Issue页面检查；元数据OAuth10组、订阅OAuth7组是26组内的子分组。本次没有新增元数据/订阅控件，不代表这些控件已验收。

该后续批次服务350、辅助28、浏览器64项和隔离构建均通过；真实模型/OSV/验证器仍未验收。详见[新证据](evidence/backend-real-oauth-handoff-20261106.json)与[集中A/C对接清单](backend-ac-handoff.md)，原批次证据和NOT_RUN记录不追溯覆盖。
