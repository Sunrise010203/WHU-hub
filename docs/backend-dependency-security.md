# 依赖安全补丁（2026-11-11）

- @fastify/static 10.1.7 → 10.1.10；必要传递链glob 14.0.4、minimatch 11.0.8及path-scurry等按lock解析，不追新其它直接依赖、不使用audit fix --force或override。
- 修复npm当日已知的glob取消后继续遍历、minimatch模式放大拒绝服务告警链；原3项moderate，补丁后npm audit退出0/0项。不是“系统没有任何安全风险”。
- node_modules原为指向`E:/WHU-hub/repository/node_modules`的junction，先lock-only，再在本工作区全新忽略目录npm ci，仅替换本工作区junction。原目标仍10.1.7，未向共享目录安装或递归删除；没有修改实际.env/业务库/旧服务。
- 新静态回归覆盖JS/HEAD、SPA、dotfile与目录穿越不泄漏、未知api/auth不回退HTML；739服务测试及TypeScript/Vite构建通过。浏览器与真实整合验证在连续三批的最终回执中另列。
- npm ci成功（226包）；npm提示esbuild现有postinstall未获allowScripts批准，未为消除提示修改全局策略；实际构建使用已安装平台二进制成功。仅声明当前Windows/Node v26.10.0验证，不冒称所有平台运行时通过。

原始audit/安装/测试证据见[三批合并回执](evidence/2026-11-11-b-multi-batch.md)，随Git交付。后续定期审计仍需要；这不是生产上线批准。
