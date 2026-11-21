# 门户可靠依赖（本地 B/API）

R02.2任务2b；依赖0027原生 `issue-dependencies-guarded-v1`，不支持stock/旧REST写fallback。默认关闭 `WEB_ISSUE_DEPENDENCIES_ENABLED=false`。学校SSO、A前端和生产部署不在本批；其它结构化关系仍属任务3。

## 配置与授权

开启要求显式、绝对、持久且不被静态目录服务的 `SECURITY_DB_PATH`（仅test允许显式`:memory:`）。复用既有文件，新增独立 `issue_dependency_operations` 表；不保存影子图或凭据。不新增OAuth scope，接受既有明确scope profiles，真实验收使用原四scope普通非admin writer/reader。

当前actor/token/精确grant/origin、源仓和候选/所有直接依赖及阻塞端点仓库的稳定ID、owner/name、createdAt、ownerID/type、可见性、归档、Issue/PR单元和当前权限全部绑定。三轮完整原生观察及末尾授权复验，隐藏或部分列表整包拒绝。读允许源归档/依赖功能关闭并明确返回flags，写要求源当前write、未归档及原生政策允许；新增跨仓受政策约束，关闭跨仓后已有边仍可移除。

## HTTP

均需登录，返回no-store/private。POST沿用当前Origin/CSRF，严格UTF-8/JSON，拒绝重复键、未知字段、query和尾随文档，body上限16KiB。GET/自动HEAD拒绝body和多余/重复query。

- `GET /api/portal/v1/repos/:id/issues/:number/dependencies/reliable?dependencyId=<nativeIssueID>`；PR源用`pulls`。返回`{context,revision,complete:true,nonAtomic:true}`；节点包含稳定原生IssueID/repoID/编号/issue或pull种类，不按URL猜对象。原生完整直接边上限500，不截断。
- `POST /api/portal/v1/repos/:id/issue-dependencies/preview`：`{edits}`。返回`{items:[{edit,context,willChange}],revision,complete:true,nonAtomic:true}`。
- `POST /api/portal/v1/repos/:id/issue-dependencies/apply`：见下；单项就是一条edit，同一受控执行路径。
- `GET /api/portal/v1/repos/:id/issue-dependencies/operations/:operationId`：`{operation,current,nonAtomic:true}`。仅原actor、原仓、原origin且所有端点仍当前可读才能取得；返回持久历史和独立当前事实，不从边存在/不存在推断某操作已应用。

```json
{
  "operationId": "00000000-0000-4000-8000-000000000001",
  "edits": [{"kind":"issue","number":1,"dependencyId":123,"operation":"add"}],
  "expectedRevision": "预览返回的64位小写十六进制revision",
  "confirm": true,
  "nonAtomic": true
}
```

每批1–20条有序、显式、唯一边；kind为issue/pull，operation为add/remove，number/dependencyId为安全正整数。可夹杂既有目标状态no-op，全部no-op拒绝。revision绑定完整选择/上下文/当前授权。每步started审计之后重新完整观察，只允许前面本批已知边变化，不吸收外部图、标题、状态或政策变化。派发仅发送原生`dependency_id,operation,expected_revision`；严格回包、完整回读与observed审计后再验。

## 持久结果与未知边界

operation状态为`completed/stopped/unknown`；逐项为`not_dispatched/verified/unknown/unchanged`。`verified`仅表示当步写后核对成功，不保证未来仍存在。逐项partial或未知立即停止，**不重派、不续跑、不补偿**。HTTP503未知响应含`outcome:UNKNOWN`和operationId，应只读查询原操作。

在原生请求前先用SQLite事务持久标记dispatch。同UUID同payload只读返回原历史，换payload409；跨连接竞争仅一个start/dispatch。dispatch之后原生409等错误、丢回包、提交后撤权、回包/回读不符、审计失败均保守UNKNOWN，不把“可能没写”当作安全重试许可。进程中断遗留running/dispatching只读投影unknown，不启动恢复业务写。

关闭flag后禁止上下文/预览/新写，但已有操作表可用只读连接恢复查询；不建表。没有操作表时不对无关旧custom static配置新增约束，已有操作表仍禁止公开服务。表内只存UUID、actor/repo、origin hash、确认digest、稳定ID/编号和逐项状态，无token、正文、标题或关系快照。其它既有security表的契约不变。

revision是内容确认，可发生ABA；多轮观察不是原子授权事务。跨仓/批量不具全局事务，没有自动业务重试、恢复或补偿；其它数据库未实测，生产容量未签收。旧通用依赖写NO_GO保持，新guarded入口只在明确0027与显式开关下局部验收。[R02唯一摘要](evidence/2026-11-20-r02.md)。
