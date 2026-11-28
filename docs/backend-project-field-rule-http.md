# 通用字段规则：公共配置、状态和只读确认

接续[当前授权 worker](backend-project-field-rule-worker.md)，不是新执行引擎。A 可消费 `shared/project-field-rules.ts` 中的请求/返回类型；本批不改 A UI。

## 开关与持久化

- 独立严格默认关闭 `WEB_PROJECTS_FIELD_RULES_CONFIG_ENABLED=false`，开启必须同时开启 `FIELD_RULES` 及其 READ/VIEW/VIEW_LOGIC/CUSTOM_FIELDS/MEMBERSHIP 依赖。旧 AUTOMATION_CONFIG 不控制新入口。
- 明确绝对、持久、不同的 `PROJECT_EVENT_DB_PATH` / `PROJECT_FIELDS_DB_PATH`，供 HTTP 与独立 worker 连接同一对库。拒绝 `:memory:`、缺失根、public/dist/指定静态目录（含真实 symlink/junction）及其它已配置 DB 别名；操作员仍需保证任意其它服务不公开私有目录。
- 配置接口不会启动 worker，不接受 token/scopes/凭据，不提供 tick、重放、强制覆盖或跨 actor 接管。启用旧引擎或其 applied/UNKNOWN 未解决时，原 SQLite trigger 阻止切换，新 HTTP 将精确引擎冲突报告为 409；不更改旧引擎/数据库门禁语义。

## 注册接口

根路径：`/api/portal/v1/repos/:id/projects/:projectId/field-rules`。

- `GET`：返回 `actorId, policy?, pending?, currentFieldRevision, workerManagedExternally:true`。需要当前仓库及 Projects 写身份；仓库 owner 不能借管理权限查看或接管其它 actor 的策略。GET/HEAD 不消费 feed、不写字段/策略/收据，不派发原生动作；不接受 query 或请求正文。状态观察不承诺跨库原子快照。
- `POST /configure`：仅 `revision,fieldRevision,actorId,confirm:true,rules,enabled`。`actorId` 必须是当前登录者；字段/策略双 CAS。规则 UUID、触发、Issue/PR 类型、typed 动作及总量复用已有内核。每请求最多 32KiB UTF-8，重复键/未知键/非法 UTF-8 拒绝，不截断。大于此 HTTP 容量的策略明确拒绝，不承诺全部内核组合都能装进单次请求。
- `POST /acknowledge`：仅 `eventKey,fieldRevision,ruleRevision,actorId,confirm:true`。完整当前授权只读核对后返回 `receipt,repeatsEffect:false,originalAuthorizationCertified:false`。可在规则暂停、Project 关闭和仓库归档下确认，保留原 status/事件/规则身份；不再派发效果，不证明原提交瞬间授权。

两个 POST 均受原同源 CSRF 和 `WEB_WRITE_ENABLED` 控制；全局关闭写时仍可读状态。新入口不增加 OAuth scope。响应沿原 no-store/private；错误不返回规则、原生事实或凭据。

## 一致性、暂停和未知结果

首次启用在原 worker 中完整追平两轮并从当时位置开始，不回填旧关闭/旧成员。恢复暂停保留原位置；旧成员行失效、状态 ABA、人工值/clear、typed/required/feature gates 和最终当前权限门禁沿原执行契约。HTTP 只是保存策略，外部 worker 才执行新事件。

配置/确认一旦已提交，后续权限/会话变化、版本竞争或审计失败返回 `409 PROJECT_FIELD_RULE_CONFIG_UNCERTAIN`，明确可能保存；当前授权重新 GET 核对。没有自动重试/补偿或 UNKNOWN 重放。提交前的字段/策略变化拒绝原请求；并发配置只有一个 CAS 赢家。

原生与 SQL 不是分布式事务；最终观察后仍存在变化窗口，不认证绝对实时权限、管理员不可篡改审计或生产容量。原生动作规则、actor 迁移治理、资源日历、全 R02.4/全 B 仍未由此签收。学校 SSO 排除；仅本地、不 push/合 main/部署/替换旧实例。

## 本批验收

19 新 HTTP 测试、96 专项和 3851 全服务测试通过，0 失败/跳过；类型和构建通过。最初 13 项可编译行为 RED 保留；首实现另有引擎冲突 500 和最终撤权预期错误（实际安全拒绝为 403 而非 409），分别最小修 API 错误映射和测试预期。保留中间 unsupported findLastIndex 类型失败，不调整编译目标。

最终第二全新原四 scope OAuth 实例 8 组通过：真实新旧引擎公共配置互斥、HTTP typed 配置/严格输入/旧 CAS、独立 Node worker 同库消费、实际加入及关闭/重开 1→2→1、人工 HTTP 7 保留、暂停积压/关闭归档停用、跨 actor 和最终权限请求撤权、配置提交后不确定、真实字段提交后 UNKNOWN 及公共只读确认、native+app 重启后新 OAuth 恢复。HTTP 原生业务写为 0，无直接写库造业务或消费位置。

同实例回归通用字段 worker 6、公共燃尽 6/core 5/history 3、旧配置 7/负责人 10/固定字段 6/consumer 4 和原生 feed 严格解码，各链通过。两实例各 8 次 native 重启并全部退出，5160/4960/4961/4962/4963 无监听。第一轮 7 组是中间结果；主 wrapper 的 `COMPLETE_INTEGRATION` 是旧通用标签，精确范围以独立 `project-field-rule-http.json` 和分类回执为准，不代表全 B。见[冻结索引](evidence/r02-project-field-rules-http-20261123-artifacts.csv)；未重跑 Go，原生/37patch/binary 及全部旧冻结保全。
