# R04 原生只读迟到session保存核查与最小修复

最后候选WebAuthn主链通过，但新库零counter注册POST真实500、未创建credential；native记录`no webauthnName`，其前有同session后台notifications/stopwatches响应。原件留在 `.runtime/r04-final-webauthn-20261126`。`networkidle`诊断因后台请求未idle超时，第二失败保留；不以等待或删断言签收。

假设：DB provider对未修改的过时session快照也全量Release，覆盖后来保存的WebAuthn挑战。先用真实SQLite双Read/后写先Release/旧只读后Release确定性交错核实，不把日志顺序当唯一根因。仅新独立candidate/runtimes，不改clean61e5f31/46补丁或冻结旧源码。

1. 新源worktree `r04-session-read-release`；新ignored `.runtime/r04-readonly-release-20261126`。在modules/session补完整DB provider测试：挑战保留、非existent Delete不算数据写、TTL继续更新、正常Set/Delete、destroy后不upsert。→ 父源码有效行为RED而非编译/夹具失败。
2. RED确认后仅DBStore跟踪实际Set/有值Delete/Flush；未修改Release只刷新既有session expiry、不提交旧data；修改仍沿用原保存行为、保持错误与无upsert。→ 同一测试变绿，明确不保证两个真实写请求的合并或provider跨DB原子，不扩大file/redis行为。
3. 完整session/auth/WebAuthn/迁移相关包、fmt/scoped lint、新独立clean构建与下一补丁全量精确重放。→ 保留原有OpenSSH ACL/Windows/浏览器失败，不称全native全绿。
4. 最后新candidate新库重跑实际WebAuthn/零counter/重启/双portal及后台请求链；使用确定性迟到只读Release测试证明，不能只靠一次真实成功或改成禁用后台轮询。→ 旧500/超时原件保留、不重放已经成功注册。
5. 实际值扫描/旧制品/源码身份与SHA索引，更新准确限制。→ 新candidate出现后A1/A2/A3/A9与相邻/最终门禁按受影响边界再回归，完整R04.1出口前不推main。

全B范围与原批准A1–A12保持；业务仍12 VERIFIED / 2 IN_PROGRESS / 31 TODO。此修复不能以改善WebAuthn为由绕过会话终态、generation、remember、grant或私有凭据边界。

## 执行检查点

本批1–5完成：有效SQLite RED→同测试变绿；clean ec26962/0047、47补丁精确tree、新独立binary；10完整包160顶层/383通过事件、fmt/scoped lint/4474标准服务/类型/build/26相关浏览器通过，11包运行保留原OpenSSH ACL失败。新库实际原生JS/WebAuthn/零counter/重启/删除及后台请求与双门户控制通过；空map、两真写合并、provider/driver与missing-session 500限制明确。[证据](../evidence/2026-11-26-r04-readonly-release.md)。

下一批从本新候选最后完整A1/A2/A3/A9回归与真实相邻业务链继续；不以本检查点代替完整R04.1或全B出口，不代签A12。
