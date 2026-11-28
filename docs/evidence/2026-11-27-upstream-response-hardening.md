# 上游响应资源边界加固验收（2026-11-27）

状态：第三轮本地修复与验证完成；未推送、未合 main、未部署、未修改生产配置。

## 候选与审计范围

- 基线 `1b27dde`；产品提交 `794964cbf31b02598596a3e15456d644f6dc112a`。
- 独立工作副本 `C:/Users/Sunrise/.codex/worktrees/backend-security-hardening/repository`；保留前两轮会话/OAuth 和静态文件加固，不修改其他工作副本。
- 检查 Gitea、AI、隔离 verifier、OSV 和 readiness 的外部请求入口：地址为固定或可信配置，均有显式跳转限制；本轮未建立新的任意目标 SSRF 或跨站凭据泄露证据，不把资源问题表述为认证绕过。
- 产品只改 `server/gitea.ts` 和 `server/operations.ts`（15 行新增、1 行替换），新增 `server/upstream-boundary.test.ts` 共 9 项测试。没有依赖、OAuth scopes、schema、原生 Gitea 或业务功能扩展。

## 修复与失败先行

1. readiness 原先对上游成功响应直接 `response.json()`，没有字节上限；有限测试流在 256 KiB 空白后返回合法健康 JSON，缺少/伪报 Content-Length 均仍被判为 ready。
2. 现在将健康 JSON 限为 64 KiB（含边界），同时检查宣告长度与解码后流字节；越限取消读取并返回通用 503/not-ready，不截断后假装健康。保留 2.5 秒超时、single-flight、5 秒缓存、no-store 和无匿名 Cookie 行为。
3. Gitea 原先拒绝错误/跳转状态后没有主动取消未读响应体；自建 loopback HTTP 流在请求已拒绝 1.5 秒后仍继续发送。现在在拒绝前取消正文，不解析或反射它，不跟随跳转，取消异常也不覆盖原有会话/访问/冲突错误。成功响应和限定 raw404 例外继续读取。
4. 修改产品前原 8 项测试为 6 项行为失败、2 项通过；保留 RED，不是缺模块的无效失败。另补的 UTF-8 BOM 控制暴露初版解码回归（503 而非 200），已以 TextDecoder 修正并保留该中间失败日志；不把它算作原有漏洞。
5. 最终验证涵盖 10 类 Gitea 拒绝状态、取消失败仍保留错误映射、正常/限定 raw404 正文、健康流早停、伪报/缺失长度、精确上限、多字节计数和 BOM 兼容。真实 loopback HTTP 流在修复后被取消；Location 不被访问。

## 最后验证结果

|检查|结果|限定范围|
|---|---|---|
|联合专项|73/73，0 失败/跳过|9 项新增边界测试，加 operations/app/auth-entry/AI/coding-agent/security-scanner；初版 72 项通过日志也保留|
|标准 `npm test`|4511/4511，0 失败/跳过/取消|第二轮 4502 项加本轮 9 项；不等于全站安全签收|
|类型检查及生产构建|退出 0|`npm run build` 包含 `tsc --noEmit`；不代表部署|
|浏览器回归|33/33，退出 0|portal/security/collaboration，名称匹配同时包含 ai-collaboration；示例/模拟模型，不是付费模型联验|
|真实 Gitea OAuth|6 组完整通过，退出 0|全新隔离实例/虚构账号，真实授权、账户/公钥/门户会话兼容控制；不代替新异常流测试|

真实链调用既有 `verify-collaboration.ts --account-portal`，新实例为 `.runtime/phase2-isolated-1795712898776`，没有复用旧数据库/配置/凭据。程序 SHA256 `d13471c433903d8c6c8b4cc7dd2783cff8b8ffb66d4698a76c2c0213ac378d53` 与既有测试程序一致，不代替独立供应链认证。报告 `complete=true`、6 组检查，原生停止回执 `stopped=true`；5860/5861/5862 已释放，其他服务未操作。

## 证据保全

- 新 RED、中间解码 RED、专项、全量、构建、浏览器和真实链日志只放忽略目录 `.runtime/security-upstream-audit-20261127/`；真实报告留新隔离目录，没有覆盖既有 docs 浏览器报告。
- 全量验证前冻结 9 份选定源码/测试/依赖指纹，完成后逐项一致。前两轮 26 项制品与两个索引均逐 hash 一致；这不是全树冻结或永久远程托管承诺。
- 本轮 13 项制品路径/大小/SHA256 索引为 `.runtime/security-upstream-audit-20261127/artifact-index.csv`，索引 SHA256 `04a8c697dc85f541237bd2f55a823b4d0a9345a4e59aba0d1bf879eb39736db2`。

## 未覆盖与限制

- 两项缺口依赖上游的异常/过大响应；没有证明普通远程用户能控制 Gitea 健康端点，未进行生产 DoS、流量或容量测试。原有超时仍存在，不能声称修复前连接永久不释放。
- 64 KiB 是健康文档政策而非所有上游/进程内存总上限；网络实现仍可能先交付单个较大 chunk，且解析/缓冲有额外开销。合法过大健康文档会返回 503，需另行评估部署要求。
- 取消正文释放资源，不撤销可能已派发的上游写入，不提供回滚或盲重试；现有写入不确定性语义不变。
- 未增加 DNS/出口防火墙、统一分布式限流或新 HTTP 抽象；可信主机配置、HTTPS、生产代理/ACL 仍由运维负责。本轮没有宣称修复全部 SSRF、凭据泄露或外部请求风险。
- 真实 OAuth 是兼容检查，不代表原生全通道会话/PAT/grant 撤销、所有定制功能或全 B 业务完成；安全测试与提交数量不计作业务能力。
