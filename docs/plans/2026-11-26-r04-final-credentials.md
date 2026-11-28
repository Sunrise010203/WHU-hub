# R04 最后原生候选凭据回归

承接A1本地检查点f1abf52，单代理、不改冻结旧runtime。新ignored `.runtime/r04-final-credentials-20261126`，原生精确clean61e5f31/46补丁/binary/static，新DB普通双账号与真实双portal原四scope；此批不改产品源码。

1. 基线：22旧索引/2012制品、1097产品源逐项保全；验证最后binary身份，新DB migrate/用户创建和真实OAuth。→ 核对SHA与非admin/原scope、独立进程receipt。
2. A2：原生本人4个最小PAT、REST/Git HTTP允许/拒绝、一次真实再生/撤销、跨owner/Origin拒绝；新DB精确4→3条PAT及4创建/1删除审计，不沿用父runtime7→6的夹具计数。→ 实际API、Git读/推、集合/审计、其它凭据控制组；成功写入不盲重放。
3. A3：完整原生TOTP启用/错误/登录/重放、恢复码一次性/再生旧值拒绝、重启/停用，沿用完整真实HTTP链。→ 真实会话族/remember/原生状态与双portal控制组。
4. A9：同owner双portal grant、其它账号及独立client控制；原生一次指定grant撤销，旧access/refresh/真实Git HTTP/双portal拒绝，再授权明确新登录、实际重启仍拒绝。→ 原生授权/审计及协议状态，不把无Origin非浏览器请求宣称CSRF必拒。
5. 完整相关测试按产品是否变更执行，最终只读核对/重启与实际值扫描、SHA索引及失败封存。→ 自建实例全停；旧证据不覆盖，原生ACL与历史浏览器失败不抹除。

A4最后WebAuthn、共享身份边界的真实Projects/Issue/PR/文件/组织相邻链及A10/A11/A12、A8实际运行证明边界仍保留；本批不代表R04.1或全B完成，不推main/部署生产/代签A或C。业务状态12 VERIFIED / 2 IN_PROGRESS / 31 TODO，全B goal active。

## 本批结果

上述1–5已按本批范围执行：最后候选PAT真实REST/Git读推、再生/撤销/重启，TOTP/恢复码/再生/停用/重启，指定grant撤销与双门户/API/Git/refresh及实际重启均通过；最后控制组只读核对通过，无成功写盲重放。5完整原生包114顶层/289通过事件；22索引2012旧制品、1097产品源与精确binary/static不变，108捕获私有值零命中，自建实例全停。[证据与限制](../evidence/2026-11-26-r04-final-credentials.md)。本批没有产品变化，不重复宣称标准全量/浏览器或完整native全绿；继续上列剩余门禁。
