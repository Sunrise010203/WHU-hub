# Projects多卡片字段值批量事务

## 范围与开关

WEB_PROJECTS_BULK_FIELDS_ENABLED=false，独立严格true/false，开启要求WEB_PROJECTS_CUSTOM_FIELDS_ENABLED=true及WEB_PROJECTS_MEMBERSHIP_ENABLED=true与原链依赖。关闭只禁新批量入口，旧schema/单卡/查询行为不变；不回滚历史值。原四scope及已支持授权档不变，仅Gitea；无新表/数据库/关系缓存/原生产品写/UI，不执行公式以外的代码或远端资源。学校SSO排除，仅本地提交不push/main/部署/启用。

一次修改同一真实仓库Project的1..20个当前Issue/PR成员的各自patch；不是原生列/成员/负责人批量、跨Project/跨仓事务或自动化。完整成员中的真实无列状态沿既有读取支持；本次真实链没有构造无列状态，不替代[无列管理剩余](backend-project-unassigned.md)。

## HTTP

POST /api/portal/v1/repos/:id/projects/:projectId/custom-fields/bulk-values

```json
{"revision":4,"confirm":true,"changes":[{"number":12,"values":{"<字段UUID>":3}},{"number":19,"values":{"<字段UUID>":5}}]}
```

无query，正文32KiB。revision规范非负safe整数，confirm必须true；changes为1..20唯一规范正整数讨论number（不是全局Issue id/PR表id），每项仅number/values，每卡1..20个稳定字段UUID；拒绝重复/字符串编号、未知属性、客户端id/kind/仓库/全量projects/过滤器。每项values复用单卡严格类型校验。不得根据过滤器自动选择一批用户未明确指定的目标。

只需当前非归档write，无需admin；当前登录/固定及独立刷新actor-token-精确grant、本地会话、当前仓库Project与Projects/Issue/PR全部单元要求沿完整成员链。归档可沿旧接口读取，写拒绝；closed讨论是当前成员时可修改字段，不自动改变原生状态。整批先完整未筛读取并定位全部目标，任一非成员/隐藏/缺失404且不改较早目标。非成员在其它Project不授权本Project值。

成功200：

```ts
{revision:number,cards:Array<{card:{id:number,number:number,kind:'issue'|'pull'},values:Record<string,string|number|string[]>,requiredMissing?:string[]}>,atomic:'local-field-document',nonAtomic:true}
```

cards按请求顺序，只返回所选目标的当前活动值（含实际推导公式），不返回其它成员、正文/作者/URL、原生成员数组或凭据。私有no-store；Origin/CSRF和维护/会话保护沿全局现有写守卫。

## 一次本地事务，不是平台全局事务

全部目标来自未筛完整Project成员的真实alias id/number/kind；新接口不按客户端id写值。复用现有字段document及同步SQLite BEGIN IMMEDIATE：同一revision校验后，对所有卡片应用patch并检查原身份、当前字段、归档/选项/日期/迭代/循环/必填/公式只读；完整候选投影与公式计算/256KiB预算检查全部成功才一次COMMIT，revision仅+1。

最后一个值无效、必填清空、未知/归档字段或选项、候选公式错误/预算失败、CAS冲突，都整批ROLLBACK，不存在前几张卡片已提交。单卡/字段schema/批量共享同一CAS，两个独立连接不能同时消费一个旧revision。并非逐张调用单卡API。重复提交相同值且使用新revision仍是一次新事务，不提供持久操作幂等。

null显式清空，multi_select的[]也清空；不得清空当前必填值。没有自动补默认、自动初始化或清除其它卡片。公式仅从当前输入推导，直接赋值/清空均400。其它活动类型flag关闭时，不能通过批量绕过已有类型guard。字段值按原生当前成员休眠/恢复，不新增或删除原生关系，保存查询/视图/路线图实时读同一库而非批量结果缓存。

事务提交后审计一次projects.custom-field.bulk-values，只含Project、revision、讨论number和字段ID，不含值。之后完整成员/权限/单元再读，所有目标原身份仍匹配且字段revision未变才返回整批当前值；末段SQL证明仍同步跟在原生await后。

**atomic:'local-field-document'只描述本地字段文档。** 原生成员、OAuth/会话、撤权、审计不在SQLite同一事务，nonAtomic:true不能省略。任何提交后失败统一409 PROJECT_FIELD_WRITE_UNCERTAIN，整批可能已提交或已有后续写者，不返回部分成功/私有值，不回滚、补偿、重试。仍获授权时通过schema和每卡/完整view只读核对；撤权/退出后由当前获授权者核对。旧revision拒绝不等于前次未执行，不能据此自动重放。

## 容量、错误及剩余

沿完整成员100个、全仓目录1000行、完整未筛Project投影256KiB；body32KiB独立，合法小请求仍可能因完整候选过大而在事务内413回滚。沿原库20字段（含归档）、1000历史卡片身份及4MiB document上限，全部卡片仍在同一个事务末尾检查，不截断或按批分多次COMMIT。

非法输入400，未登录401（旧CSRF写可先403）、当前write不足403，隐藏目标404，旧revision/成员变化/归档/必填409，容量413，关闭单元422，畸形原生502，关闭flag503 PROJECT_BULK_FIELDS_DISABLED；提交后统一409未知。旧单卡错误协议和响应形状不变。

无新UI、原生成员/列/排序批量、跨仓事务、可靠事件/自动初始化/自动分配/燃尽或通用自动化。不能消除原生ABA/最后观察后窗口/原子撤权；无整体deadline/限流和生产并发容量承诺，完整扫描与写后重读有请求放大，C须独立运行验收。非作者/A-C/生产PENDING，F09与全B未完成。
