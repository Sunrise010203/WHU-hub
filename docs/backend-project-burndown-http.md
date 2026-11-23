# 当前授权 Project 燃尽预览

独立 `WEB_PROJECTS_BURNDOWN_ENABLED=false`，依赖 READ/VIEW/VIEW_LOGIC/CUSTOM_FIELDS/MEMBERSHIP。不改 A UI，不启动自动规则/worker，不新增原生补丁。R02.4 及全 B 仍未完成。

## 公共接口

`POST /api/portal/v1/repos/:id/projects/:projectId/burndown/preview`

只读预览使用原会话、同源 Origin 和 CSRF。`WEB_WRITE_ENABLED=false` 仍可预览；没有原生 POST、字段/规则效果、默认初始化或收据确认。只会持久化有当前授权的原始事实读取缓存和游标。GET/HEAD 不提供此能力，不推进消费。

正文最多 4KiB 严格 UTF-8 JSON，拒绝重复属性和额外键：

```json
{"from":"2026-11-23","to":"2026-11-23","metric":{"type":"count"}}
```

metric 可选 `count`、`native-estimate` 或 `{"type":"field","fieldId":"实际字段ID"}`。日期含首尾 UTC 日、最多366日、不得未来。类型必须是原始字符串枚举，不隐式转换数组/对象。不能接受客户端事件、actor、凭据、cursor、scope 或展示筛选缩小历史。

返回共享 `ProjectBurndownPreview`：仅 `chart` 与 `currentObservation`。chart 的全部金额为精确十进制字符串，覆盖、partial 日、closed 包括未合并 PR 的语义见[内核契约](backend-project-burndown-core.md)。不返回内部 current Issue/成员事实、原始历史、inbox keys、凭据、消费 cursor 或 DB 路径。响应 no-store/private、Vary Cookie，不缓存授权结果。

## 当前估算的依据

普通 Gitea REST 不公开原生 estimate，不能凭当前 closed/member 证明估算。已有可靠 feed 的 `ReadRepositoryEventPage` 在输入 cursor `After==Through` 时，用同一读事务的当前 journal head 打开新固定上界；基线/完整事件有事务覆盖和严格 decoder。此能力已经存在，不新增或改写原生：

1. 先追平可能尚在分页的旧上界，再从 caught-up 游标至少读取并追平一次新上界。
2. 完整读取指定本地 version 的 manifest/全部历史，计算真实 UTC 观察日结果。
3. 独立 guarded membership 多轮读取核对当前 Project、完整成员稳定行/原存储列/排序，以及全部 Issue/PR ID、编号、类型和 closed 状态。
4. 从 caught-up 游标再读新上界并完整追平。任一本仓原生事实（包括仅估算变化、关闭后重开 ABA）使 head 变化就拒绝旧图表，不自动悄悄重算；其它仓原始扫描分页仍必须完整追平。
5. 最后一次完整当前授权 await 后，同步核对字段 revision、指定 cursor version 的完整历史 head，再返回图表；没有后续 user-only await。消费 CAS 竞争也拒绝，不盲重试。

最多每次追平100个原始页，未追平返回413并保留此前有授权的读取缓存，绝不返回部分图或从当前值重基线。完整历史的10000事件/16MiB等上限沿用内核。源 epoch/cursor/capability 坏掉拒绝，不初读 fallback。

这是多次当前观察，不是分布式事务、原子授权、无限期实时保证或原生写后的锁定承诺。最后观察后的外部变化窗口仍存在；原生与 SQL 没有原子总序，不能据此认证跨源单事件流量归因或覆盖前历史。

## 字段功能开关与持久化

- 字段 metric 读取完整真实 SQL history。基线及每次定义变动都复用 multi-select/iteration/recurring/formula/required gates，不能因为今天归档了字段就绕过历史功能关闭。禁用拒绝，不抹除历史或以今天公式替代。
- count/native metric 不读取或暴露 SQL 历史。缺估算、clear、仅默认或负数仍按内核整拒，不补0。异步期间字段定义/值变化拒绝旧 revision。
- 独立明确绝对持久 `PROJECT_BURNDOWN_DB_PATH`，字段库仍为 `PROJECT_FIELDS_DB_PATH`。两路径及全部其它 `*_DB_PATH` 必须区分；禁止 memory/相对路径、public/dist/实际 static-root 及 junction 别名，缺失 Windows 盘根明确失败，不无限向上解析。
- 新燃尽库从原生原始不可变基线读取，不能接管旧自动化库位置或把无 manifest 的旧 stream 追认为完整历史。当前 OAuth actor/token/grants/origin/仓库身份与三单元逐次及末段复核；本地缓存不包含用于重放的身份凭据。恢复后仍需重新当前授权。

拒绝码包括 `PROJECT_BURNDOWN_DISABLED`、`PROJECT_BURNDOWN_CHANGED`、`PROJECT_BURNDOWN_CATCHUP_LIMIT`，以及内核/字段/原生 decoder 和权限错误。任何拒绝不返回部分图或敏感历史。

## 验收边界

初始10个可编译HTTP行为RED全部失败；追加 primitive metric 实际500的行为RED后修为严格枚举。夹具 feed 计数用了可选调用而未执行递增、multi-select 测试缺实际 options 的失败保留，只修自有夹具，不放宽产品。首真实5组仅为中间结果；最终第二全新原四scope实例6组公共验收通过，补齐PR/跨Project双方/实际公式及最终代码重跑。25新HTTP测试、200专项、3769全服务、最终类型及构建通过，0失败/skip；两实例各6次native重启，旧完整链同实例重新验证。见唯一阶段摘要及独立制品索引。

通用自动规则、actor迁移治理、资源日历/其它高级规划与原目标联验继续；公共预览通过不等于全R02.4、A消费或生产容量验收。学校SSO排除；不push、合main、部署或替换旧实例。
