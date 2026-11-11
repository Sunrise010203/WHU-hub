# 普通仓库标签定义编辑与删除（B F08 子项）

日期：2026-11-11。延续[三批计划](plans/2026-11-11-b-multi-batch.md)。仅Gitea原生仓库普通标签；原标签创建/绑定增删接口不变，不新增本地标签真相源。不是全部Issue/Projects能力结项。

## 默认关闭与接口

`WEB_LABEL_LIFECYCLE_ENABLED=false`，开启必须同时`WEB_ISSUE_LABELS_ENABLED=true`；非法值/依赖错误启动失败。原OAuth scope不因标签能力扩大，普通write即可（无需admin）；所有接口需登录及实时仓库read，写另需write、非归档、CSRF与非维护模式。Demo不伪造真实写入，响应no-store/private。

前缀`/api/portal/v1/repos/:id`：

| 方法与路径 | 输入 | 成功响应 |
|---|---|---|
| GET `/labels/:labelId` | 无查询/正文 | `{label:IssueLabel,revision,nonAtomic:true,deletionDetachesAll:true}` |
| PATCH `/labels/:labelId` | `{expectedRevision,confirm:true,nonAtomic:true,name,color,description}` | 更新后的同形快照 |
| POST `/labels/:labelId/delete` | `{expectedRevision,confirm:true,nonAtomic:true,confirmDetach:true}` | `{id,deleted:true,nonAtomic:true}` |

labelId规范正整数；写字段严格白名单，name非空≤50UTF-8字节、description允许空≤200字节，两者trim，拒绝控制字符/不合法Unicode；color严格六位十六进制（不含#），规范为小写。只传name/color/description给原生PATCH，不写exclusive/archived/id。名字含`/`或`::`、互斥/归档标签均不支持，组织共享/跨仓库标签必须先通过本仓库详情归属证明，不能仅凭原生DELETE状态确认归属。

## revision与不可逆副作用

revision是`[repoId,label.id,name,color,description,exclusive,archived]`规范投影SHA256。写前两次读取同标签并复核身份/仓库/权限；不匹配409 `LABEL_CONTEXT_CHANGED`。这只是预检，**不是原生CAS、跨服务事务或原子授权快照**，原生忽略错误If-Match。最后预检之后仍可能并发变化，调用方必须明确接受nonAtomic，不能声称防止一切覆盖。

删除的是**标签定义**，不是单个Issue的绑定；原生会移除该标签在当前仓库全部Issue和PR上的绑定。`confirmDetach:true`确认这一影响，包括确认之后新产生的绑定；revision不包含绑定集合，也不承诺枚举总数/锁住绑定/可恢复。编辑名称颜色也会反映在已有绑定上。需要撤销或恢复的场景应由用户重新决策，门户不自动重建标签或恢复绑定。

只派发一次原生PATCH/DELETE。PATCH响应与随后详情均须匹配预期、未改变高级flags；DELETE204后须读到标签404并独立再证明仓库身份及write资格。派发后的任何状态、格式错误、超时/网络错误、重新授权失败、审计写入失败均503 `LABEL_WRITE_UNCERTAIN`，不返回部分快照，不重试/补偿。404只有仍有仓库授权时才可用于缺失证明，不能把被撤权后的404当成功删除。

成功审计为`issue_label.updated`/`issue_label.deleted`，仅记录label ID及删除全绑定标志，不存正文/标签描述。客户端未知结果必须只读核对同仓库/编号，禁止自动重发；本批无新前端入口或持久回执UI，不冒称端到端标签UI完成。

## 实测与边界

Gitea 28.2.0原生门禁五组：read拒绝写、非admin write编辑/删除、错误If-Match仍200、两个Issue和一个PR绑定随定义删除移除、无关标签/正文保留。外库GET/PATCH404，DELETE204为无效果确认，外库标签仍完整；不能以204推断跨库删除成功。原生归档后竟仍可PATCH200/DELETE204，门户继续自行409阻止归档写，不声称原生替门户保证。

首轮门禁错误假设外库DELETE必404而失败；失败日志/部分报告保留。修订观察契约为记录204/404且**必须断言外库原始标签状态未改变**，最终完整门禁通过；没有绕过归属或放宽产品授权。12项新测试先11项因缺路由失败，后新增删除404/仓库撤权组合测试；55项受影响/751项完整服务及构建通过。初次logout写请求实际先遭CSRF403，改为同时证明旧会话GET401/写403且零派发，未改变生产认证逻辑。

真实OAuth整合与最终浏览器回归、原始报告和失败证据见[三批合并回执](evidence/2026-11-11-b-multi-batch.md)。全部仍是作者验证，A/C签收与生产启用另列；模板/子任务/批量/里程碑完整管理等F08缺口仍保留。
