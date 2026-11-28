# R02.4 当前授权真实燃尽公共消费

承接5228dcd，按总计划任务4直接执行，不另开设计审批、不派子代理。仅本地，不push/合main/部署/替换旧实例/改A UI。

1. 新独立默认关闭 `WEB_PROJECTS_BURNDOWN_ENABLED`，依赖原READ/VIEW/VIEW_LOGIC/CUSTOM_FIELDS/MEMBERSHIP。独立绝对持久 `PROJECT_BURNDOWN_DB_PATH` 与原字段库/全部其它DB路径区分，真实路径不得在static/public/dist，缺盘根明确拒绝。只读预览 POST `/api/portal/v1/repos/:id/projects/:projectId/burndown/preview`，使用原CSRF；不依赖WEB_WRITE，不提供GET/HEAD消费副作用，不启动规则/worker或原生POST。
2. 先可编译HTTP行为RED，严格4KiB字节JSON与明确日期/metric，不接受client events、actor、凭据、cursor或展示筛选。当前会话/actor/token/grants/origin/仓库身份及三单元逐次复核，使用完整真实原始基线，不复用自动规则stream库。
3. 源码证据：原生 `ReadRepositoryEventPage` 在 `After==Through` 时以当前head打开新固定上界。先完整追平旧上界，再至少一次新上界完整追平，计算后再从caught-up游标读新上界；若完整本地head改变、未追平或消费CAS竞争，拒绝旧图表。这是原生estimate真实journal的当前观察证明，不用不公开estimate的普通REST猜测，且无须新原生扩展。完整当前guarded membership独立核对Project/全部成员/Issue身份与closed；最后权限await后同步终检field revision及checkpoint，无多余user-only await。
4. SQL字段metric完整history各实际定义状态复用multi/iteration/recurring/formula/required gates，按过去定义/输入计算；定义/值在异步期间变化整拒。count/native不读取或暴露SQL历史。公共响应仅图表/明确非原子观察证明，不暴露current原生事实、历史载荷、cursor/token或数据库路径。
5. 专项含状态/估算/成员/字段竞争、logout/撤权/关闭单元、坏feed/coverage/过早日期/容量/持久恢复；全服务/类型构建。新真实原四scopeOAuth注册HTTP验证实际close/reopen/迁移/PR/web估算/SQL变更，撤权和估算终检竞争、原生与门户重启；保留失败历史，逐hash保全旧120/全部冻结及原生/37patch/binary，独立冻结/本地提交。

本批仅签公共燃尽消费，不签通用自动规则、actor治理、资源日历/其它高级规划或全R02.4。45目标12 VERIFIED / 1 IN_PROGRESS / 32 TODO与全B active不变，学校SSO排除。

## 本批结果

已实现公共只读预览及当前完整授权/新feed上界/guarded membership/SQL revision终检，不新增原生补丁。25新HTTP测试、200专项通过，3769全服务、最终类型及构建通过，0失败/skip。先10可编译RED，另补primitive metric实际500 RED后严格拒绝数组/对象；历史feature gates、native ABA/估算/成员和SQL竞争、双HTTP消费CAS/最终权限await、缺manifest/路径容量等覆盖。

最终第二全新原四scope实例6组公共验收通过：实际native/SQL/count、原门户实际字段与formula、真实close/reopen/跨Project双方/merged PR、实际原生web估算最终上界竞争、feed撤权位置不推进/最后repo await撤权、native及portal app重启后重新OAuth恢复。旧core5/history3/HTTP7/负责人10/字段6/consumer4/nativefeed6组10成功页重跑，6次native重启；第一5组仅中间结果，全部失败/类型/夹具工具历史保留。982其余旧源、前120/全部旧冻结及原生源码/37patch/binary逐hash保全。

见[契约](../backend-project-burndown-http.md)、[唯一摘要](../evidence/2026-11-20-r02.md)及[独立索引](../evidence/r02-project-burndown-http-20261123-artifacts.csv)。两实例及嵌套app退出，5140/4940/4941/4942无监听；仅本地提交，不push/合main/部署/替换旧实例/A UI。继续通用自动规则、actor迁移/治理、资源日历/其它原高级规划与最终原目标联验；不以本步签全R02.4或全B。
