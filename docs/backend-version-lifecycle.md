# 第二批 B 后端：二进制、refs 管理与个人转组织

2026-11-10，延续首批账户工作区。仅为受限能力的作者验证和 A/C 交接，不是全 B/F02/F03/F04 完成或生产部署。学校统一登录不变。

## 开关与通用约束

```dotenv
WEB_BINARY_WRITE_ENABLED=false
WEB_REF_MANAGEMENT_ENABLED=false
WEB_ORGANIZATION_TRANSFER_ENABLED=false
```

- 严格接受 `true/false`，默认全部关闭。二进制依赖 `WEB_WRITE_ENABLED=true`；组织转移依赖 `WEB_REPOSITORY_LIFECYCLE_ENABLED=true` 和既有持久 `REPOSITORY_LIFECYCLE_DB_PATH`。refs 管理独立于创建开关 `WEB_REFS_ENABLED`，既有 typed refs 读取不变。
- 仅 Gitea；Demo 不模拟成功。所有新 POST 要实时登录、同源 Origin/CSRF、维护模式许可、无 query。二进制和版本命令均不接受作者/token/URL/force参数；资料与学校身份不在本批范围。
- 响应私有不缓存。沿用精确4 scopes `write:user write:repository write:issue read:organization`，支持既有组织/通知已核实 profile 变体；**不为转入本人组织扩申请 write:organization/admin/sudo**。创建夹具组织的额外 token 仅用在隔离测试准备，不在产品授权链。
- 未启用时返回503；尚未登录401/CSRF拒绝403；格式错误400；不可见404；冲突409。上游派发后异常保守标为待核对，不回传原生错误正文或凭据。

以下均省略 `/api/portal/v1`。

## 1. 原子二进制文件提交

`POST /repos/:id/binary-changes` → `201 WebChangeResult`，与现有文本提交返回形状一致：`{branch,baseSha,commitSha,files:[{operation,path}]}`。

```json
{
  "baseBranch":"main","baseSha":"完整40位提交SHA","newBranch":"upload/data",
  "message":"添加数据文件","confirm":true,
  "files":[
    {"operation":"create","path":"data/sample.bin","contentBase64":"AP+ADQo="},
    {"operation":"update","path":"data/existing.bin","contentBase64":"/wAB"},
    {"operation":"delete","path":"data/old.bin"}
  ]
}
```

`create/update` 只接受规范标准 base64（允许空串=零字节）；不接受data URL、空白、URL-safe、无正确padding或非规范尾位。`delete` 不带内容。单个文件及一次二进制提交的新内容合计均不超过 **100 MB（100,000,000 字节）**，最多 8 文件；被改/删的旧文件按固定基线树的大小单独计算同样预算，无需下载旧 blob。恰好等于上限允许，超过返回 413。

仅开启的二进制路由放宽 JSON 请求体（134,381,912 字节，包含 Base64 和元数据）；Gitea 写响应使用同一有界预算和 120 秒超时。若经反向代理，必须单独核对该路由的请求体/超时及门户和 Gitea 的峰值内存；没有生产并发或容量签收。文本 `/changes`、Auto PR、浏览器文本上传界面及文件预览限额不变。轻量报告界面接入方可用 `BINARY_CHANGE_MAX_BYTES` 在读取选中文件前提示超限。

复用文本提交器：固定 base SHA 创建一个**全新分支**，一次原生批量 contents POST，读回完整提交树/父提交/每个Git blob SHA及mode，并检查目标HEAD。任意字节（NUL/非UTF-8/CRLF/BOM/空文件）均按字节处理；不传客户端作者/committer，不直写或强推原分支，不自动PR/合并。目录完整性、大小写/NFC别名、保留路径、symlink/submodule、`.gitmodules` 和工作流路径限制保持原规则，新文件为普通100644，既有100755 mode保留。

旧 `/changes` 和 Auto PR 仍为文本流程，继续拒绝NUL/非UTF-8旧文件及二进制参数；本批没有把新的二进制能力带进自主 Agent/Auto PR。源身份固定为不可变actor id/login，晚到身份变化不再因对象被更新而漏检。

旧基线409 `STALE_BASE`、目标分支占用409 `BRANCH_EXISTS`、无变化422 `NO_CHANGES`、超限413 `CHANGE_TOO_LARGE`。创建分支/内容调用出现无法证明的结果为503 `WRITE_OUTCOME_UNKNOWN`；不重发、改名重试或自动删分支。若分支已确定创建且在发送内容前撤权，可能仅留下已知的基线分支，不能声称事务回滚。现有新分支内容提交并非跨客户端分布式锁，异常父/tree/HEAD会检测并标为待核对，不承诺无原生并发窗口。

文件作为普通 Git 内容提交；不是 Git LFS、磁盘配额、压缩包解包、附件托管或可执行内容运行服务；不会读取内容中的URL或启动仓库代码。

## 2. 分支/标签管理

`POST /repos/:id/refs/manage` → `{action,kind,name,newName?}`。

先使用既有 `/refs/resolve?kind=branch|tag&name=...` 取得 `objectSha` 和 `commitSha`。annotated tag 的 object SHA **不等于** peeled commit SHA，不能混用。

```json
{"action":"delete","kind":"tag","name":"v1","objectSha":"完整标签对象SHA","commitSha":"完整提交SHA","nonAtomic":true,"confirm":true}
```

| action | kind / 额外必需字段 | 权限与效果 |
| --- | --- | --- |
| `delete` | branch或tag，无额外字段 | 当前write；阻止删除当前默认分支；只删除明确命名空间 |
| `rename` | 仅branch，`newName` | 当前admin；原生单次PATCH rename，不使用创建后删除模拟，不覆盖现有目标 |
| `default` | 仅branch，`expectedDefault` | 当前admin；只PATCH `default_branch`，禁止无变化操作；核对原默认分支与目标SHA |

不接受 force、tag rename、tag/branch直接移到另一个commit或额外字段；允许已有规则内的NFC/Unicode/斜杠安全名。空/归档仓库422，已知受保护branch的delete/rename提前403 `PROTECTED_REF`；不更改保护规则。标签保护仍由原生按当前用户判断，拒绝发生在派发后时返回未知结果，不能把它包装成已成功或自行解除保护。

**必须展示并确认非原子语义**：`nonAtomic:true` 不是开锁令牌或 CAS。真实28.2实测：DELETE收到错误 `If-Match` 仍204。SHA/默认状态双读只提供预检，不能保证原生并发窗口内未见的新提交不会被删除、名称不会变化或默认设置不会覆盖别人的并发设置。需要lease级零竞态删除的消费者应继续使用受审查的Git客户端流程，而非本REST入口。批量/队列/自动清理不在本功能中。

成功204/200后读回集合/目标和授权；“不存在”必须来自**成功的分页集合读取**，不能把403/404端点错误当目标已消失。集合最多100页×20条，超出 `422 REF_COLLECTION_LIMIT`（派发后为UNKNOWN），不是稳定分页快照。最后再次核对当前会话/权限；异常503 `WRITE_OUTCOME_UNKNOWN`，不重发、不反向rename、不自动重建tag。

删除引用不保证擦除Git对象、备份、Release附件，也不迁移消费者配置；rename/default对PR、Pages源、外部克隆/流水线的影响由原生与消费者各自处理，不宣称全部引用都同步更新。A须在明确影响范围后提供人工确认与未知结果核对。

## 3. 个人仓库转入本人拥有的组织

新独立接口 `POST /repos/:id/transfer-organization`；旧 `/transfer` 的个人接收/accept/reject协议**不改变**。

```json
{
  "operationId":"客户端新建的小写UUIDv4","owner":"当前个人owner","name":"项目名",
  "organization":"目标组织账号","organizationId":9,"expectedPrivate":true,"confirm":true
}
```

返回既有 `RepositoryOperation`，新增 `kind:"transfer-organization"`。当前个人所有者+admin；本接口沿用普通生命周期，不额外禁止空库，但禁止归档、回收和待转移。目标组织login+ID匹配且当前用户经原生 `is_owner:true` 证明为组织owner。普通成员、团队admin或仅可建库者不够。拒绝同名目标，核对 `expectedPrivate`，不自动改变可见性。真实转移夹具为非空仓库，不把它当空库专项验收。

原生对本人组织为立即转移，而不是个人待接收；保留同一仓库ID、名称、Git历史及Issue/协作记录，源/目标授权与名称按原生变化。**private=true仍可能按目标组织的团队/继承规则扩大可访问成员集合**；保持private不等于保持原ACL，确认界面必须说明。不承诺URL/外部集成/团队绑定和私密分支策略全部无变化，不自动回转。

复用原SQLite操作日志与 `repo:ID` 锁，无新表/第二仓库真相源。参数、actor、编号绑定，不会自动发送第二次。发送前失败记录failed；派发后包括原生500/403、断连/晚到身份变化均503 `REPOSITORY_LIFECYCLE_OUTCOME_UNKNOWN`，原日志保留uncertain。转移后原owner/name不再匹配，重发可能提前409而非返回旧200，但**不会再次发送**；按原编号GET查状态。

`POST /repository-operations/:operationId/reconcile {confirm:true}` 只读同一ID、目标组织ID/login、名称/可见性/admin和实时组织owner资格。确认后completed，否则不解锁、不重试。若Windows原生文件占用导致目录rename失败，可能无法满足后置状态；日志保持待核对，需要运维检查，不可凭500断言未执行后重发。

新增子开关关闭但基础生命周期仍开时可继续查询/核对旧操作；持久库必须保持原路径。新kind以TEXT存储，不改既有数据库表；跨连接/重启仍保留未知操作和资源锁。降级到不认识该kind的旧后端前须完成或独立处理本批日志，**不要把新日志交给旧reconcile代码**。本批仅为已有回执增加kind识别/中文label，没有添加前端转移按钮。

## 剩余范围与验收

仍未完成：组织自有仓库向外转移/组织回收治理、通用仓库设置与可见性完整策略、SSH/LFS/各协议撤权和生产配额、签名/大对象策略、A功能入口及C运行独立签收。新功能默认关闭，4484/3180原部署未改；不把这三项当作F02–F04或全B结项。

真实原生4组/真实OAuth6组及模拟故障、完整回归分开见 [本批证据](evidence/2026-11-10-b-version-lifecycle.md)；学校SSO仍按用户要求暂缓。
