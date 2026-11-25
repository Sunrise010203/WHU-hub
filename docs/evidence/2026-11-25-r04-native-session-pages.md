# R04.1 本人原生会话页局部检查点

2026-11-25。Task4仅完成页面/路由及本地控制器接线，**Task4真实运行门禁、R04.1与全B均未完成**。

## 实现与冻结

- native `f759ad6dc1f8d4aaabcdfaf2dd7b71775c17b572`，父 `912b57bf6d970e059e7129bae504cbf9a76db46c`；9文件，提交后clean。
- `/user/settings/security/sessions` 本人分页、`/{management_id}` 只读active/revoked/expired、POST单个/其它撤销；“其它”不受当前页限制。当前记录撤销后清provider和remember cookie并要求新登录。
- 每次控制器访问检查强制模式、当前目录证明、本人主体和既有manage_credentials限制；拒绝impersonation，他人/不存在记录统一404。POST还须精确`confirm=true`，无GET写路由；同源CSRF沿用原生既有全局web中间件，**真实HTTP拒绝尚未验收**。
- 返回private/no-store。投影仅公开管理ID、创建/两个期限/撤销时间、状态和current，不把SID/hash、token、IP、UA或内部主键交给模板。明确标识当前原生账号、未过期记录不等于在线设备，grant/PAT/key/门户会话独立。
- 界面复用原生设置布局/列表/表单，无新JS/CSS/字体或产品依赖；只改英文源locale，不代签实际渲染、移动/键盘/i18n或A/C界面验收。
- `DestroyCurrentSession` 在强制模式克隆request、仅向底层Destroy交付值匹配当前provider SID的cookie，避免同请求regenerate追加cookie后Destroy取首个旧SID；非强制模式保留原行为。普通logout和当前记录撤销复用，不修改第三方库/cache。
- 0042 SHA256 `09290518d88e7128778634bc9f78d6a2b775583bc71dd07cd32d919411ffe749`；42patch从base6b5abf独立index精确apply，tree `20a1e7c822ac710d6a9904f3570344ee9df4ac06` 与HEAD一致。

## 验证与保留失败

原件 `.runtime/r04-native-session-pages-20261125`，含所有命令/退出码、有效RED、最终9源码快照和重放；[50条逐hash索引](r04-native-session-pages-20261125-artifacts.csv)。前四批216条制品逐hash一致，旧37patch/0038–0041/binary未改。

| 运行 | 实际结果 |
| --- | --- |
| page-red | 可执行501拒绝stub，5顶层行为失败，退出1；所有权/确认/分页/当前及其它撤销尚无实现 |
| page-first / current-cleanup-diagnostic | 退出1，当前撤销已终态但返回500；原夹具同一request登录并撤销，provider.Destroy读到被regenerate移走的首个旧SID，不能当无害失败删掉 |
| page-provider-roundtrip | 共享夹具改为真实file provider两请求往返（登录交付cookie→新请求读回）后5顶层通过，退出0；此结果未覆盖或掩盖同请求缺陷 |
| same-request-current-red | 独立保留同请求重新完整登录再撤销当前的回归，仍303预期/500实际，退出1；随后共同Destroy入口按当前SID选择cookie，原事务与成功断言不改 |
| native-lint-first | 退出1，1个新测试未检查type assertion；补精确类型检查，未关lint规则或放宽数据断言 |
| page-full-roundtrip（最终） | 九完整相关包147顶层/364含子测试pass事件，0fail/skip，退出0；含模型/服务/auth/OAuth/设置/security/迁移/templates。modules/session无测试，不计通过包 |
| native-fmt-roundtrip / native-lint-roundtrip | 字面make fmt、四受影响包原生Linux lint均退出0，0 issues |
| templates-lint-first | 原生锁定djlint检查两个改动模板，0 errors、退出0；无产品依赖变更 |
| page-template-compile-first | 原生PageRenderer编译实际全模板并lookup新模板通过，退出0；不是DOM视觉渲染或完整浏览器验收，亦包含最终完整包 |
| router-compile-roundtrip | routers完整依赖编译退出0，无测试文件；不是服务启动 |

测试包括本人/外人/缺失、legacy/disabled/marker/impersonation拒绝、确认和方法门禁、其它跨页、当前终态、过期/撤销只读核对和非法page；控制器HTML使用既有MockRender，仅额外原生模板编译为真实，不称实际浏览器通过。部分命令临时SQLite file-in-use清理警告保留；原setting包15个Windows旧失败仍按0039基线结论，不称全原生测试全绿。

## 继续执行而非阶段签收

下一小批先验证本批session provider错误/日志去敏：底层PathError可能含raw SID，须用可执行失败和实际日志验证并做必要最小修复，不能只检查显式fmt日志，亦不能吞错误或关闭保护。
之后独立新binary与配置、真实file/db provider多浏览器/CSRF/并发/多实例/重启/旧session与remember失效/丢COMMIT确认及只读未知核对仍缺；未验证组合不启用。旧binary/runner保持冻结，无产品服务启动或生产开关。
门户共享目录和完整PAT/TOTP/恢复码/WebAuthn/grant/多门户/Git/API实际链未做；A1–A11完整出口与A12独立签收保留。
45目标12 VERIFIED / 2 IN_PROGRESS / 31 TODO不变，全B active。本地检查点不push/部署/启用生产；完整阶段验收后正常同步GitHub main。
