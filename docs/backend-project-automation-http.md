# R02.4 自动规则配置、状态与只读确认HTTP

本地候选，供A接线，不含A新界面；不push/合main/部署/开启生产。承接[自动规则](backend-project-automation.md)及[负责人持久意图](backend-project-assignee-automation.md)，不增加新的自动业务触发器或通用规则引擎。学校SSO排除。

## 开关和存储

- 独立默认关闭`WEB_PROJECTS_AUTOMATION_CONFIG_ENABLED`，依赖`WEB_PROJECTS_AUTOMATION_ENABLED`及原READ/VIEW/VIEW_LOGIC/CUSTOM_FIELDS/MEMBERSHIP。全局`WEB_WRITE_ENABLED=false`仍可GET状态，但拒绝两个POST。配置HTTP开关关闭时不打开事件库，也不自动执行恢复。
- 必须明确两个不同的绝对私有持久路径`PROJECT_EVENT_DB_PATH`、`PROJECT_FIELDS_DB_PATH`，不能使用`:memory:`；字段路径与门户现有字段功能、操作员worker使用同一文件。拒绝与其它配置数据库相同的解析后路径，以及public/dist/自定义静态目录及其符号链接别名；先检查两条路径，再创建数据库。
- 门户为配置/观察打开独立SQLite连接，与外部worker共用事务CAS；不保存OAuth token、不接受客户端凭据、不创建服务actor、不托管/启动worker。操作员需另外安全注入原四scope执行凭据并运行原worker，当前HTTP登录身份必须与策略actor相同。不能跨actor接管，仓库owner/admin也不例外；actor迁移治理仍未完成。

## A共享类型和端点

共享源码`shared/project-automation.ts`导出配置、状态、确认输入/输出，以及策略、收据和负责人意图/结果类型。原server类型导入路径保留type重导出，不改变旧CLI配置格式。

共同前缀：`/api/portal/v1/repos/:id/projects/:projectId/automation`。

| 方法/后缀 | 请求/结果 | 业务副作用 |
| --- | --- | --- |
| GET或HEAD，无后缀 | `ProjectAutomationStatus`：actorId、可选policy/pending、currentFieldRevision、workerManagedExternally:true | 只读完整当前原生授权；不拉取/推进feed、不写字段/规则/成员、不触发worker |
| POST `/configure` | `ProjectAutomationConfiguration`；返回当前`ProjectAutomationStatus` | 完整替换当前actor策略；第一次enabled:true先追平已授权feed并固定启用检查点，不回填基线；保留当前消费位置 |
| POST `/acknowledge` | `ProjectAutomationAcknowledgementInput`；返回`ProjectAutomationAcknowledgement` | 当前完整只读业务核对后，只CAS写入确认收据；不重放效果、不改字段、不POST原生 |

配置请求必须包含`revision`、`fieldRevision`、`actorId`、`confirm:true`、`defaults`、`iterations`、`enabled`。actorId只能等于当前登录者稳定ID；不是任意执行身份选择器。revision及fieldRevision必须来自当前状态，规则和字段竞争拒绝。可选`assignee:{id,login}`沿用原生稳定ID+精确login及当前可分配校验；完整替换时省略即移除负责人，暂停时需带上要保留的配置。

仅负责人规则可用defaults:false及空iterations；全部效果为空则拒绝。默认值/迭代仍沿原类型开关、当前定义及字段CAS。首次建立规则必须启用；已有规则可暂停，关闭Project/归档仓库仍可明确停用。

确认请求必须包含`eventKey`、`fieldRevision`、`ruleRevision`、`actorId`和`confirm:true`；返回完整原收据（包括已有intent/proof和resolution）、`repeatsEffect:false`、`originalAuthorizationCertified:false`。解除阻塞不代表原提交成功或原授权已认证。原目标/身份/当前权限无法完整核对时拒绝，不凭404猜空集合。

两类POST沿用现有同源Origin、Cookie和`X-CSRF-Token`；所有端点拒绝query，GET/HEAD拒绝body。POST只接受至多4096字节的严格UTF-8 JSON，不接受重复键、尾随文档、未知字段、unsafe整数、其它actor、token/worker启动/重放参数。认证、当前仓库和全部单元/Projects写证明、原scope/会话/凭据绑定持续复核，不仅检查一次cookie。

## 并发、错误和恢复

- 配置前先核对策略actor及两类revision，跨actor拒绝不提前消费其feed。最终SQLite配置事务再次做字段revision CAS，不能用前检代替提交检查。worker推进的after位置不会被旧表单回退。
- 配置/确认提交后重新检查当前身份、权限及配置版本；失败返回409 `PROJECT_AUTOMATION_CONFIG_UNCERTAIN`，明确可能已经保存。客户端应先GET观察实际版本，不盲重试/补偿、自动改actor或重新建立基线。原生事件消费和配置/字段库仍非分布式原子。
- 状态必须有当前Projects及字段写权限；撤权时只返回通用错误，不暴露policy/pending、正文或凭据。配置当前权限与worker未来执行权限分别验证，不以配置成功证明未来可派发。
- 审计只记录动作、repo/Project/actor、版本/启用状态或opaque事件键，不记录正文或凭据。审计与配置并非跨库原子；审计/后验失败同样不补偿已保存配置。
- 不提供HTTP tick、手动派发、重试、重放、凭据托管或worker生命周期端点。用户注销中在途观察不能返回成功；配置已提交时注销返回可能保存，不回滚已提交策略。

## 验证和剩余范围

行为测试、最终真实OAuth和保全回执见本批独立冻结索引；源码/文档本身不是验收证据。真实验收必须用注册HTTP配置、不同OAuth身份/实际撤权、共享持久库外部worker，以及实际未知提交后的HTTP只读确认；mock仅用于确定性故障/输入测试。

通用自动化、actor迁移/托管执行治理、门户SQL完整事实历史/实际燃尽、其它高级规划及原目标联验仍需继续。45目标保持12 VERIFIED / 1 IN_PROGRESS / 32 TODO，全B active；本步不以端点或检查组计业务完成数。
