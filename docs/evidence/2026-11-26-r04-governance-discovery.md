# R04.2：原生自退出替代路径与最后 owner 缺陷

2026-11-26，门户`cce6ddb`，原生精确clean `ec26962358c0472fc31d22f5d5e5bbb82974d6e4`/47补丁、冻结Windows binary `b421a17f2a37b22117f9b91217936b1647bc223d4332cf09fc8308f16c69ae8a`及1718 static不改。承接[已批准自退出调查计划](../plans/2026-11-16-organization-self-exit.md)，不是新门户接口/UI交付，不为自定义角色选择语义。

## 新隔离实例的真实结果

新ignored `.runtime/r04-governance-discovery-20261126`，端口4970、db-provider/DB370、三个普通账号（全部is_admin=0）。各自原生密码Web登录、本人Web签发显式scope的夹具PAT；组织owner只配置其自己的虚构组织/团队/仓库，不代普通成员执行退出、不提升普通成员为owner绕过失败。没有新增产品scope、环境开关或实际服务资源。

`verify-web-current-receipt.json` exit0，包含初次已成功登录检查的完整`summary.json`共**10个检查点**：

- 当前原生REST普通成员即使持`write:organization`，团队/组织自删除仍403，完整成员状态不变；历史NO_GO继续成立，但**只限定REST路径**。
- 普通成员实际POST原生`/org/{org}/teams/{team}/action/leave`成功：两个重叠read/write团队中只退出自己的write团队，仍保留read团队/组织；其它成员不变。真实Git HTTP先成功push一个隔离分支，退出write团队后push拒绝而读取仍成功，全部refs不再变化。
- 实际POST原生`/org/{org}/members/action/leave?uid={ownerId}`仍只退出当前普通本人：其所有剩余团队/组织资格消失，原owner及另一成员不变，原私仓API404、Git读取拒绝；另一账号个人仓库独立授予的read权限保持。没有通过管理员或owner代办退出。
- 另一个组织中退出最后一个普通团队同时移除本人的组织资格，原owner保持。跨Origin403、隐藏团队非成员404，成员/审计均不改。
- 单owner顺序退出组织/Owners团队时资格保持，但HTTP均200；不能只看200称成功。独立双owner案例中额外owner可退出，原owner保留；这个案例不是普通成员退出的授权替代。
- 真实native停止/重启，完整成员/仓库/相关审计状态相同，旧组织仓库拒绝/独立仓库允许/原owner登录均保持。

这是**真实原生Web HTTP/cookie及Git HTTP**调查，不是浏览器按钮可用性、门户OAuth产品验收、黏性路由或全通道原子撤权。3个原生生命周期（初次失败后继续、实际重启）均已由持有句柄的包装器终止，包装器exit0、原生子进程实际SIGTERM；4970无监听。不能把包装器exit0写成原生优雅exit0。

## 实质失败：迟到预读可删除最后 owner

顺序HTTP保护通过后，进一步对当前未修改的真实`services/org`执行单独Go测试overlay，**只增加一个测试文件，不替换驱动/服务实现**。它从夹具实际创建双owner，分别预读两个team对象（各NumMembers=2），先执行第一人的真实`RemoveTeamMember`，再执行第二人携带旧预读的同一服务调用。没有sleep或随机碰撞，不使用SQL伪造删除结果。

`native-last-owner-stale-current-red-command.json` **exit1**，有效业务RED：

```text
second removal error=<nil> actual remaining owner memberships=0 stale team count=1
FAIL TestR04LastOwnerRejectsStalePreRead
```

最后owner拒绝与至少保留一位owner两条断言均失败，其余原有完整services/org测试通过。原因定位在`services/org/team.go`：事务内仍信任事务外传入的`team.NumMembers`，实际成员删除后还用旧counter写回；`RemoveOrgUser`在事务外做owner预检不能作为共享写点的最终保护。**不是仅日志/计数显示错误，而是真实team_user中owner数量为0。**这是服务层确定性交错，不冒称已在冻结Web内暂停两个handler或证明全部DB driver并发。

现有完整5个相关原生包（models/organization、models/perm/access、services/org、routers/api/v1/org、routers/web/org）在未加新测试时exit0：**78顶层/146通过事件、0失败/skip**；完整三个门户组织测试文件**34通过、0失败/skip**。这些绿灯不掩盖新RED，不签最后owner并发安全或完整R04.2。

## 保留的调查器失败与下一步

1. 初次脚本已建主组织、两团队、3个PAT及仓库后，control的`read:user + write:repository`在`POST /api/v1/user/repos`获403，总回执exit1。保留全部成功状态；继续脚本只改为该普通账号本人原生Web创建自己的仓库，**不加scope、不重放已成功配置/退出**。
2. 初次overlay测试误用了当前assert依赖不存在的`GreaterOrEqualValues`，仅编译失败，不当业务RED；源码/回执保留。当前独立测试用既有`assert.True`，完整包真正执行并得到上述零owner失败。Windows测试DB临时文件占用清理告警同样保留。

后续先修复原生共享成员删除事务的最终owner保护，保留RED，覆盖陈旧双预读、真实并发/重启、org/team两入口及普通成员/独立权限控制；只在新候选验证后才能新增安全的门户接入，不能只在门户预检或屏蔽按钮。当前尚未交付修复，不将原生Web路径链接冒充完整产品能力。

材料与[SHA索引](r04-governance-discovery-20261126-artifacts.csv)保全36旧索引3869制品及1097产品源。DB/INI/PAT/密码/cookie/原始敏感响应仅ignored private，公开材料对实际捕获值去敏扫描，禁止force-add。R04.2改**IN_PROGRESS**而非VERIFIED；全B **13 VERIFIED / 2 IN_PROGRESS / 30 TODO**，完整自定义角色/继承、团队冲突、仓库外转等范围不减。A/C未签项及main/部署/生产启用边界保持，goal active。
