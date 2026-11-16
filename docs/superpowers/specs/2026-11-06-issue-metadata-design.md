# B 下一批设计：Issue标签、负责人、基础里程碑可用闭环

日期：2026-11-06。状态：**IMPLEMENTED / ISOLATED_VERIFIED；A/C REVIEW PENDING**。本批是总计划F08的基础元数据子集，不是整个F08或B全部任务完成。

## 1. 问题与推荐选择

前两批调查已经确认：Issue标签不原生分页、归档仓库仍可原生创建标签、组织共享标签来源不同、原生Issue标签路径可修改PR、标签名称不唯一。继续要求原生Issue分页会重复得到NO_GO，不能产生可用产品。

比较三个方向：

1. **推荐：有界快照＋原生分页混合契约。** 对原生不分页的集合明确返回完整快照，严格限制字节/数量，超限报错；原生支持分页的仓库标签/里程碑继续分页。
2. 持久化标签缓存后分页：会引入第二套派生数据、撤权/失效/对账，本批无需承担。
3. 继续等待或修改原生分页：阻塞用户价值，且原生改造不是已有批准范围。

一次批准本设计后，顺序完成以下三个模块、测试、隔离联调和文档；不每完成一个端点就停下请求确认。涉及权限扩大、不可逆删除、新外部服务或突破已声明范围时仍需另行确认。

## 2. 共用架构与安全边界

- Gitea为唯一权威数据源；不新增数据库，不改变旧Discussion/PR响应，不修改UI或部署。
- 独立标签、负责人、里程碑服务/路由/测试，复用当前用户请求适配和现有CSRF、即时仓库授权、最后会话检查。
- 读取要求当前可读；写入要求当前仓库write且明确非归档。Issue作者身份不提升元数据写权限。原生继续执行最终权限检查。
- 所有Issue接口先读取并确认普通Issue，遇`pull_request`拒绝；不向原生PR复用路径透传写入。
- 不扩展产品OAuth scope，不使用管理员令牌。组织共享标签管理、组织供应身份不进入产品。
- 写入前最后复核会话/仓库状态；读响应输出前复核。多个HTTP请求不构成原子事务，不能保证消除所有权限、改名或管理员修改标记的竞态。
- 不自动重试写入。原生可能已经执行但响应失败/验后不一致时，明确结果不确定、要求重新读取核对，不承诺自动回滚或零副作用。
- 新模块默认关闭，分别使用`WEB_ISSUE_LABELS_ENABLED=false`、`WEB_ISSUE_ASSIGNEES_ENABLED=false`、`WEB_ISSUE_MILESTONES_ENABLED=false`；demo不伪装真实持久化。

## 3. 集合/输入契约：这次明确接受原生非分页集合

`BoundedList<T> = { items: T[]; complete: true }`：不接受page/limit，不返回hasMore，不截断后声称完整。适用Issue标签（最多200）、仓库可分配用户（最多500）、Issue负责人（最多50）。

所有响应仍受现有4MiB解码字节预算约束。超出数量或字节预算返回明确超限错误，不返回部分数据、不全量无限遍历。不依赖原生Link存在。仓库标签与里程碑使用每页20的现有PageResult协议，满页可保守标hasMore并允许下一页为空，不能漏数据或假造总数。

URL中的ID/页码必须是规范十进制正整数字符串；JSON中的ID必须是安全正整数，拒绝隐式类型转换、重复query数组、未知字段及不安全整数。页面范围1–10000；写请求体最多16KiB。文本trim后校验UTF-8字节上限与控制字符；颜色六位hex规范为小写。

标签名称最多50字节、描述200字节；初版不创建含`/`或`::`的作用域名称，不接受exclusive/archived等高级创建字段。里程碑标题最多100字节，描述2000字节。名称不作为稳定身份，不承诺并发唯一性。

## 4. 模块一：标签，5接口

前缀`/api/portal/v1/repos/:id`：

| 方法/路径 | 请求 | 响应 |
|---|---|---|
| GET `/labels?page=1` | 页码 | `PageResult<IssueLabel>` |
| POST `/labels` | `{name,color,description?}` | 201，`IssueLabel` |
| GET `/issues/:number/labels` | 无查询字段 | `BoundedList<IssueLabel>`，不是旧候选的分页协议 |
| POST `/issues/:number/labels` | `{labelId}` | `{ok:true}` |
| DELETE `/issues/:number/labels/:labelId` | 无正文 | `{ok:true}` |

`IssueLabel`保留`id/name/color/description/exclusive/archived`，不透传原生URL。列表不静默过滤高级/组织标签。写入只支持当前仓库来源已验证的普通非归档、非互斥标签；允许上表创建标签，但不支持标签编辑、标签资源删除及整集合替换。

普通标签名可重复，绑定只用ID。添加后检查原生结果确实包含目标ID，不能仅凭200判断绑定成功。已有绑定的重复添加和不存在绑定的移除按实际原生幂等语义处理，不承诺业务请求全局幂等键。

## 5. 模块二：负责人，4接口

| 方法/路径 | 请求 | 响应 |
|---|---|---|
| GET `/assignees` | 无查询字段 | `BoundedList<User>`，最多500 |
| GET `/issues/:number/assignees` | 无查询字段 | `BoundedList<User>`，最多50 |
| POST `/issues/:number/assignees` | `{userId}` | `{ok:true}` |
| DELETE `/issues/:number/assignees/:userId` | 无正文 | `{ok:true}` |

添加先从当前仓库可分配集合按稳定ID找到当前login，再调用原生单人增量接口；移除从当前Issue负责人集合按ID定位，不因成员后来不可分配就要求重新添加权限。未知/不匹配来源拒绝，不接受任意login或管理员越权代办。

原生按login写入而不是原子按用户ID写入；必要的前后核对必须保留，发现改名/集合不一致时报告不确定结果，不声称提供原生不具备的身份事务。使用单人增删，验证其它负责人未被普通串行操作清空。

## 6. 模块三：基础里程碑，5接口

| 方法/路径 | 请求 | 响应 |
|---|---|---|
| GET `/milestones?state=open&page=1` | state为open/closed/all | `PageResult<IssueMilestone>` |
| POST `/milestones` | `{title,description?}`，默认open | 201，`IssueMilestone` |
| PATCH `/milestones/:milestoneId` | `{state:'open'|'closed'}` | `IssueMilestone` |
| GET `/issues/:number/milestone` | 无查询字段 | `{milestone:IssueMilestone|null}` |
| PUT `/issues/:number/milestone` | `{milestoneId:正整数|null}` | `{ok:true}` |

`IssueMilestone`为id/title/description/state及非负openIssues/closedIssues计数。设置前通过当前仓库路径验证里程碑来源；null明确清除，不把缺失、无权或解析错误误解为清空。契约允许分配closed里程碑，不自动reopen；若原生门禁确认不支持，则明确报告该能力受限，不私自改变里程碑状态使请求成功。

不含里程碑删除、期限/标题编辑、路线图或批量更新；这些仍记录为后续差距。单里程碑替换是原生的最后写入者生效语义，不声称乐观锁；写入只发送milestone字段，不覆盖标题、正文、状态、标签或负责人。

## 7. 验证与交付标准

1. 保留所有旧证据与NO_GO结论，记录当前源码基线。针对负责人/里程碑补足最小必要的原生契约验证，不重复已经充分调查的标签样本。
2. 各模块先写失败测试，再做最小实现；覆盖关闭开关、demo、登录/CSRF、只读作者、归档、PR、跨库/错误身份、高级标签、畸形响应、超限、最后会话失效、单次写入及不确定结果。
3. 先完成标签模块，再完成负责人，再完成里程碑；同一批内连续推进。单个模块出现真实权限/副作用阻断时隔离该模块，不把其它独立模块的全部工作无限延后，不使用模糊GO放行。
4. 在全新实例与真实OAuth门户会话验证三个模块；运行服务测试、构建和保留旧分组的完整隔离联调。记录实际范围与计数，不以PAT、mock或原生API替代门户验收。
5. 交付共享类型、API说明、示例、测试证据和限制；非作者A/C评审与生产批准仍PENDING。

## 8. 范围与自检

本批不修复Fork同步或审核NO_GO，不实现F08模板/子任务/关联等其它能力，不代替通知、Projects、组织、Release或全部GitHub功能。

- [x] 对照原始B职责、现有契约与已观察的标签语义。
- [x] 明确非分页集合预算、稳定ID、归档/PR/共享来源及并发限制。
- [x] 已分解为三个模块、14个接口的单一Issue元数据工作包，没有生产或不可逆删除操作。
- [x] 用户回复“开始”，批准批量设计与有界快照契约调整。
- [x] 14接口已实现；最终服务244项、辅助21项、完整隔离联调24组及构建通过，见[交付证据](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/backend-issue-metadata-20261106.json)。三个开关仍默认关闭，未部署、未完成A/C独立评审。
