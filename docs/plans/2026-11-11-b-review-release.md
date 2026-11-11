# B 连续批次：审核安全收口与 Release 管理

使用 executing-plans；延续用户连续多批后报告的授权，不逐小批次等待。学校SSO除外；只本地提交，不推送/部署，不动真实.env、数据库、旧服务或他人文件。不委派。

## 设计与边界

- 审核：原生 create review 可能把已有 PENDING 和未展示行草稿一同提交。同仓入口必须与跨Fork入口一致封堵；先查无草稿再提交仍有竞态，不能视作解决方案。保留 Demo 审核、普通讨论、读取审核、审核人请求和已提交行评论处理。安全审核提交继续 NO_GO，不冒称已完成。
- Release：新增独立默认关闭 WEB_RELEASE_MANAGE_ENABLED，依赖 WEB_RELEASES_ENABLED。新增管理快照、PATCH name/body/prerelease 和 POST /delete，不允许修改tag、author、draft；不借编辑隐式发布。快照revision包含标签精确object/commit及附件元数据，不向客户端泄漏下载URL。
- 原生无CAS：预检不能保证并发隔离。写入要求expectedRevision、confirm:true、nonAtomic:true；删除另要求confirmDeleteAssets:true，明确连同所有附件删除（包括并发新增附件）的不可撤回副作用，但只删除Release，绝不发送删除tag/ref请求。不能用伪回滚、自动重试或本地副本掩盖未知。
- 选择独立管理快照而不是修改旧GET投影或复用发布端点，保持旧读/创建/发布契约不变。附件上传下载、发布隔离及实际Fork同步等不在本批完成范围。

## Batch 1：原生门禁与审核封堵

1. 新虚构Gitea同仓PR实测PENDING复用、隐藏行评论，记录NO_GO；Release实测非admin write/read、外库ID、错误If-Match、附件删除、轻量/附注tag与refs保持。
2. 失败测试先行；Gitea服务层拒绝全部审核提交事件且不派发上游POST，UI说明原因并移除提交表单，Demo不受影响。
3. 专项服务与浏览器验证，无需接受危险发布语义才能修复。

## Batch 2：Release 编辑与删除后端

1. 新测试先失败：默认关闭、严格字段/UTF8字节限制/确认/CSRF/维护、只读/撤权/归档/单元关闭、外库ID、过期revision/附件/标签变化、单次派发、写后回读与未知结果。
2. 两次精确快照/身份预检；PATCH只传白名单三字段并回读核对不变量。DELETE要求204、授权仍成立下GET404及原标签保持，派发后任何失败503 RELEASE_MANAGE_UNCERTAIN，不重试或清理。
3. 新实例真OAuth owner/非admin writer编辑删除和read拒绝；审核UI不可用、普通评论仍可用，并核对原生草稿未被门户触碰。管理API没有新UI，不称UI全量验收。

## Batch 3：完整回归与交接

1. 服务全测、构建、主浏览器和campus严格串行；历史证据先备份，新报告另存，再逐字节恢复。
2. 新原始日志/JSON及SHA256随Git，排除凭据、数据库、安装目录；核验测试监听关闭、旧环境不变。
3. 更新B台账和交接，分批本地提交，集中报告已完成与NO_GO/未完成边界。

## 执行结果

- 三个限定批次完成。原生5组复现同仓审核PENDING复用/隐藏行发布，草稿隔离仍NO_GO；同仓危险入口已服务/UI封堵，Demo/普通评论保留。不是实现安全审核提交。
- Release管理快照/编辑/删除后端独立默认关闭，非CAS与附件副作用显式确认；新增11项Release和1项审核服务测试。专项35/64服务、8浏览器通过，先失败日志及适配器精确404修正均保留。
- 真OAuth精确四scope/两角色5组通过：审核UI/6次直接提交拒绝保持原生PENDING，普通评论可用；owner和非admin writer编辑草稿/正式Release，read拒绝、双角色删除及附件404、全部refs不变、6条持久审计。无Release新UI、业务种行或上游mock。
- 最终763服务、TypeScript/Vite、206主浏览器后7课程/Pages串行通过。初次206通过后仅修正审核提示空间指向/补375px断言与截图滚动，随后重新构建、真实OAuth、763服务及完整206/7复验，不将旧源结果冒称最终源结果。
- 206历史证据恢复，测试监听关闭，原环境/共享安装/他人文档不动。原始报告/失败与成功日志/截图、SHA256及源码指纹随Git，回执 `docs/evidence/2026-11-11-b-review-release.md`；仅本地提交，不推送部署。全B及A/C独立签收继续保留。
