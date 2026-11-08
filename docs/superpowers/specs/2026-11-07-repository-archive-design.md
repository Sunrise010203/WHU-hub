# B R04：有界仓库归档与恢复

用户继续授权自主执行、不审批方案、不作中间汇报。本轮按 B 剩余路线 R04，选择可逆的归档/取消归档；不实施删除、转移、导入、扩大 OAuth scope 或生产启用。

## 选择与假设

原生跳转最省代码但不能提供统一确认/审计；把 archived 塞入原有 settings 会把危险开关混进普通资料保存；推荐独立、默认关闭的两接口。仅当前仓库 admin（不是普通 write 成员）可读/改状态，实际 native OAuth 最小既有四 scope 先门禁。archive 是可逆的只读状态，不是备份、删除或不可逆保密锁；取消归档可能恢复既有写通道，必须单独明确确认。

## 契约

- `GET /api/portal/v1/repos/:id/archive` 返回 `{repositoryId,owner,name,archived}`，真实当前授权、最小投影，无 query/正文；自动 HEAD 沿用同样校验。只能读取 boolean archived，缺失/畸形上游值不得猜测 false。
- `POST` 同一路径，严格 `{owner,name,expectedArchived,archived,confirm:true}` 五项，8KiB、无 query。owner/name 必须精确匹配用户所见项目；两个 boolean 必须相反。200 返回相同投影。只发一次原生仓库 PATCH，正文只有 `{archived}`。
- `WEB_REPOSITORY_ARCHIVE_ENABLED` 默认 false，非法值启动失败；仅 Gitea 支持，不依赖网页代码写入开关，不扩大产品 scope。CSRF/Origin、登录、维护模式、实时身份/仓库/权限和会话校验复用既有路由访问函数。
- 预检核对 repo ID/owner/name、actor ID/login、admin/read、旧 archived；审计 started 后再预检。旧状态/改名/身份变化 409 `REPOSITORY_ARCHIVE_CHANGED`，非 admin 403，撤权404；无效输入400，畸形上游502。
- PATCH 已开始后的任何错误（包括原生拒绝、读回/权限/会话/审计失败）统一503 `REPOSITORY_ARCHIVE_OUTCOME_UNKNOWN`，不重试/反向PATCH/删除。成功回复及独立按ID读回都必须匹配身份、项目、目标状态。审计仅 repo/actor/旧新状态和项目标识，不含凭据/代码。

原生 archived PATCH 没有 expected-state CAS。预检/读回不是锁，不承诺跨原生客户端/多实例排他，也不检测所有往返变化；并发相同确认可以各发一次相同 PATCH。当前状态不等于请求旧值则拒绝，不把重复操作伪装新成功。若原生门禁无法证明原权限及只读/恢复行为，不开放产品接口，保留实际失败证据。

## 验证与边界

先在全新虚构仓库验证 owner/admin、write/read、archive/unarchive、真实Git ref/Issue/PR保留和写入禁用、恢复后普通协作者写入；禁止旧数据库测试。服务失败测试覆盖参数、权限、前后竞态/审计、单PATCH及未知结果。实际浏览器 OAuth 验证原四scope、两身份、真实归档/恢复、只读/撤权、响应丢失（真实PATCH应用后测试层丢弃回复）。只含本轮B提交的快照跑后端、构建、浏览器、真实专题和完整默认关闭回归。A/C交接、合成夹具、机器证据完整后选择性提交并推送b。

本轮无新 UI、无生产 .env 或 ops 改动；A负责确认/恢复入口及页面验收，C负责独立归档语义、所有原生写通道/后台作业、备份/容量和生产启用复核。不是R04全量或F02全部完成。
