# Project 燃尽完整历史与计算内核

本批只提供内部完整读取及纯计算，不注册公共 HTTP，不改 A UI。R02.4 仍 IN_PROGRESS / NOT_DEPLOYED。

## 持久完整历史

`ProjectEventStore.history(stream, expectedVersion)` 在单 SQLite 读快照内要求已追平、指定当前 version、完整 manifest。首次消费将原生不可变原始基线及逐本地 ordinal 的原始事件 hash 链与 inbox/cursor 同事务提交。基线 hash 绑定 stream/actor/repository/binding、原生 epoch/覆盖及全部原始行；checkpoint hash 绑定消费位置和 caught-up 状态。

读取严格解码、核对基线关联/数量、连续 ordinal、事件 key、全部 payload hash 及 checkpoint。缺行、改行、缺 manifest 或残留 head 均拒绝，不自动重基线或修复。已有无 manifest 的旧 stream 可继续原消费，但不能追认为完整历史；后续产品使用独立燃尽消费库，从原生原始基线取全历史，不能从当前状态倒推。

最多 10000 条基线、10000 条事件、16MiB 完整输入/结果，超限整体拒绝。hash 是损坏/缺口检测，不是管理员不可篡改审计，也不是生产容量或保留期验收。

## 计算契约

`calculateProjectBurndown(history, projectId, request, fields?, now?)`：

- `request` 明确 `from`、`to`（含首尾 UTC 日期，最多 366 日，不可未来）及 `metric`。
- `count` 每个实际成员权重 1；`native-estimate` 使用原生 signed-int64 秒 token，BigInt 精确计算，输出十进制字符串，不经 JS 浮点舍入。
- `field` 指定真实 number/formula 字段 ID，按每一天当时的 SQL 定义和实际输入派生。缺值、显式清空、仅 default、负估算、缺定义均整体拒绝；不猜 0，不套今天默认值/公式。自定义 number 以其实际存储的 JS 数值为起点，用十进制 BigInt 标尺相加，不再引入求和舍入。
- 每日点是各独立源按真实本地顺序推进到 UTC 日末的观察快照，不是跨库原子快照或单事件总序。覆盖起点取所需源的最大覆盖，首日/今日明确 `partialStart` / `partialEnd`。不认证覆盖前历史，不提供无法认证的跨源单事件流量归因。源观察时间倒退/越界/未来拒绝，不通过排序改写历史。
- 完成以原生 `is_closed` 为准，包括关闭但未合并 PR，不将 closed 冒称 merged。成员加入/移出/重加、Issue 关闭/重开、真实估算变化实际重放，历史结果不是当前状态的反向投影。
- 成员载荷复制的 closed/estimate 不代替 Issue 权威。未合并 PR 的 `merged_unix` 在原生为 `xorm:"updated"`，会随其它写变化，不是合并事实；仅此非合并时间不作 before 比较，原始载荷仍保留。已合并时间、实际状态、估算、身份、负责人不放宽。
- 原生 before/after、连续事件、成员稳定身份/Project 关联、重复/缺 Issue 拒绝。SQL 差量按真实 revision 重放并核对最终字段状态；最多 1000 个成员、256KiB 图表，不截断。
- 返回 `{ chart, current, fieldRevision? }`。`current` 仅供后续产品做当前成员/状态/估算终检，当前纯函数并不证明现时授权或原生读实时性。不得将内部返回直接当作已授权公共产品响应。

主要拒绝码：`PROJECT_EVENT_HISTORY_UNAVAILABLE` / `PROJECT_EVENT_HISTORY_LIMIT`、`PROJECT_BURNDOWN_HISTORY_UNAVAILABLE`、`PROJECT_BURNDOWN_TIME_UNCERTAIN`、`PROJECT_BURNDOWN_ESTIMATE_UNAVAILABLE`、`PROJECT_BURNDOWN_LIMIT`；非法请求拒绝，不静默缩短范围。

## 验收与保留的失败

初始可编译 history 7 个行为 RED、snapshot-only engine 5 个行为 RED、残留 head 重基线 RED、未合并 PR 时间戳 RED 全部保留。中间 SQL row 类型、验证器 response 类型及删除成员 role 类型检查失败保留，修正后才运行最终真实实例。

首真实实例在完整原生重放时失败：未合并 PR 的 before `merged_unix` 与基线不同。原始 mismatch 与原生模型声明保留；补行为 RED 后仅豁免未合并时的非合并时间，额外测试确保不放宽其它事实。第二实例前三组通过，随后验证器错误寻找旧式 `_csrf` 隐藏输入超时；当前原生使用 Go CrossOriginProtection，同源浏览器 fetch/FormData 才是实际页面协议。失败实例不重用，不禁用同源保护、不写库造估算、不扩大产品 timeout。

最终测试、真实原四 scope OAuth 及冻结索引见 R02 唯一阶段摘要和本批 CSV。保留旧 Windows Go 失败/外网 skip 声明；本批不改原生源码、37 patch 或 binary，未重跑 Go。

## 下一步仍必需

独立默认关闭的当前授权燃尽公共 HTTP、当前原生成员/状态/估算终检、字段 feature gates、真实撤权及竞争仍未签收。之后通用自动规则、actor 迁移治理、资源日历/其它高级规划和原目标矩阵联验继续；内部组数、接口数或测试数不增加业务完成数。45 目标仍 12 VERIFIED / 1 IN_PROGRESS / 32 TODO，学校 SSO 排除。仅本地开发/提交，不 push、合 main、部署、替换旧实例。
