# R04.2：最后 owner 事务保护修复

承接既有[自退出计划](2026-11-16-organization-self-exit.md)及[实际零owner RED](../evidence/2026-11-26-r04-governance-discovery.md)，是修复已明确的不变量，不替用户决定尚待确认的命名角色/继承产品语义。单代理，不改冻结ec26962源码/旧证据/实际服务。

## 选择与边界

- 仅在门户或原生handler预读owner数量仍会被迟到请求绕过，不能修这个共享写点；把异常吞掉或把200改403也不能恢复已删资格。
- 推荐在原生已有成员移除事务中先锁实际team行，再用当前读取核对team、本人实际成员行及至少两位实际owner。沿用本仓库已有“事务内无值变化UPDATE串行化＋适用DB的current-read/ForUpdate”方式；不信任传入`NumMembers`或计数缓存作为owner权威。只重新load而不串行化仍可能有写偏斜。
- 不新增通用锁框架、全局进程锁、schema、scope或权限模型。DB故障返回失败/原事务回滚，不自动重试；SQLite本机门禁不能替MySQL/PostgreSQL实际签收。

## 执行与验证

1. 将有效新增测试放入新的隔离native候选，旧canonical源保持clean。在未修版本确认有效RED对应第二次删除nil/真实owner0，不把初次编译失败当RED。→ 陈旧双预读、陈旧counter/普通团队及其它owner/成员控制有可复核断言。
2. 对共享`removeTeamMember`做最小事务内锁与当前真实成员检查，保留既有repo权限/订阅/组织资格清理。→ 完整services/org与organization/access/API/Web五包通过；原有行为不放宽。
3. 独立候选构建/元数据/fmt/lint、补丁精确重放；新隔离实例真实普通Web团队/组织退出、API拒绝、Git权限/独立授予、单owner/双owner及并发/重启回归。→ 旧RED/原生500/夹具scope失败原件保留，不把测试overlay当发布binary。
4. 运行受影响门户完整组织/账户及最终标准服务/类型/build门禁；新候选与R04.1旧通过身份分开，按实际共享影响补相邻链，不复用不同binary冒充通过。→ 凭据私有/公开SHA保全、持有进程全停，本地提交；R04.2未全齐不签VERIFIED，不推main或启生产。

此修复只收口owner不变量；普通成员完整产品接入、命名角色/继承、全部团队冲突/仓库外转和A/C签收仍是原R04.2/完整B后续范围。
