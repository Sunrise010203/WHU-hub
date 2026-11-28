# R04.1 原生 session provider 错误去敏局部检查点

2026-11-25。仅完成 Task4 的错误/日志边界核查和修复；**真实运行门禁、R04.1 及全 B 尚未完成**。

## 实现与身份

- native `3ed5d29ab19e0e4d3bd95b67caab8adb43781af2`，父 `f759ad6dc1f8d4aaabcdfaf2dd7b71775c17b572`；9 文件，提交后 clean。
- 生产配置经既有 `VirtualSession` 包装，而不是测试中原先直接使用的 file/db。强制模式在该现有边界保护 Init/Read/Regenerate/Count/Destroy 及实际返回 store 的 Set/Delete/Flush/Release；lazy VirtualStore 的 Release 同样受保护。
- 返回错误仅显示固定操作名称；`Unwrap` 保留原 cause，`errors.Is/As` 可供有权限的诊断核对。未将 I/O 失败改成成功，也不依赖仅替换 SID 字符串。SDK 验证旧 cookie 时发生的 regenerate 错误在原生共同入口保护。
- SDK 文件 GC 自行打印原始文件路径，单靠包装返回错误不够：强制模式在既有 VirtualSession 锁内遍历清理，保留原有到期判定/失败停止语义，只记录安全错误；实际 store Release 使用同一锁，防止 GC 与保存交错。DB GC 原生错误日志也使用安全错误。
- 默认关闭时返回原错误/原 store，保留 SDK GC 与 lazy 行为。不改第三方 module cache、不全局屏蔽日志、不新增 provider/依赖/生产配置。其它远程 provider、显式 SQL debug 日志及全站所有日志不在本次已验范围。
- 0043 SHA256 `b92bb862d4415c007ac34c6ae6a51122f718e6b9597793850b908c70b8ed9350`；从 base `6b5abfce8e722329ceb1411e39f06158e8a95efd` 独立 index 精确应用 43 patch，tree `269410ce24c585bc32185ee68c331f54da0f32d6` 与 HEAD 一致。

## 真实故障、验证与失败保留

原件 `.runtime/r04-native-session-errors-20261125`；[75 条逐 hash 索引](r04-native-session-errors-20261125-artifacts.csv) 包含命令/退出码、初始 RED 夹具、baseline overlay、最终 9 源码快照及重放。前六份索引共 280 条原制品逐 hash 保全，旧 binary/runner/0038–0042 未改。

| 运行 | 实际结果 |
| --- | --- |
| privacy-red | 退出 1；真实文件/目录冲突复现 Read/Release/Regenerate/Destroy 与 SDK Start/自动 Release 泄漏。初版 GC 只读属性夹具未产生删除错误，断言失败保留，不算有效 GC RED |
| privacy-red-valid | 退出 1；Windows 用真实非共享删除文件句柄阻止 GC 删除，实际日志含 SID；随后关闭句柄可清理，不靠 mock GC |
| sdk-boundary-red | 精确旧 store.go overlay，实际 SDK cookie 格式校验错误含 SID，退出 1；最终同一行为断言通过 |
| virtual-db-privacy-red / red-complete | 旧 Virtual/DB 源 overlay；前者 cause 断言提前结束，后者完整执行真实 SQLite UPDATE/DELETE 触发失败、SDK 自动 Release 和 DB GC，日志/返回错误含夹具 SID/秘密，退出 1；最终全部通过 |
| privacy-full-approved（最终） | 十个完整相关包，154 顶层 / 387 含子测试 pass 事件，0 fail/skip，退出 0；包含真实 Virtual→file/db 登录、轮换、remember、迟到写及撤销回归，不是独立进程验收 |
| native-fmt-approved / native-lint-approved / native-lint-windows-approved | 字面 make fmt、两个受影响包原生 Linux lint、含 Windows 专用句柄测试的 Windows lint 均退出 0，0 issues |
| router-compile-final | routers 依赖编译退出 0，无测试文件，不算测试通过包；发生在最后测试补充前，产品实现未再变更 |

另外保留：首轮与后续 lint 的 testify 错误断言规范失败（改用 Error/NoError，未关规则）；一次 fmt 因未预先设置离线 GOPROXY 而访问公网超时，退出 2，随后以已有本机 module cache 重跑成功。部分运行仍有 Windows SQLite 临时清理 file-in-use 警告，不抹除。

正常日志/错误去敏、lazy 空 store 不落地、实际持久读写/轮换/计数、未过期记录保留/到期删除、错误 cause 及 disabled 原行为均有断言。原完整 setting 包 15 个 Windows 旧失败仍按 0039 的精确基线对照保留，**不称全原生测试全绿**。

## 下一步及未完成项

继续 Task4：独立新 binary/前端制品，真实 HTTP/浏览器渲染及 CSRF、file/db 多实例、重启、旧 session/remember 拒绝、未知 COMMIT/只读核对。未把 httptest、标准 logger 捕获或模板编译当成独立产品服务验收。

门户共享撤销目录、完整 PAT/TOTP/恢复码/WebAuthn/grant/多门户/Git/API 联验与 A/C 独立签收仍未完成；A1–A12 原出口不变。45 目标仍 12 VERIFIED / 2 IN_PROGRESS / 31 TODO，全 B active。此本地安全检查点不 push，不生产部署/启用；完整阶段验收后按授权正常同步 GitHub main。
