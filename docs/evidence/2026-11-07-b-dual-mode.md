# B 双模式后端验证记录（2026-11-07）

## 交付边界

- B-01：共享工作台聚合契约、读取接口、全状态夹具。
- B-02：复用既有固定 SHA/新分支/多文件原子提交，补归档拒绝与回归。
- B-04：创建场景与课程作业门户私有锁，场景持久化在 Gitea topic。
- B-03 **部分交付**：固定用户分支首次原子提交和 PR；已有分支安全追加、关闭/合并后重启尚未开放，appendSupported=false。原生管理员/具有 topic 修改权限的用户可改场景标记，不承诺全平台不可撤销的隐私锁。
- 没有 UI 双模式切换实现、通用二进制上传、LFS/配额、秘密扫描、生产部署或独立安全签收。

## 已执行

| 命令 | 结果 |
| --- | --- |
| npm test | 534 passed，0 failed（含工作区已有的其他开发测试；不将总数归为本轮新增） |
| npm run build | TypeScript 与 Vite 构建通过 |
| npm run test:e2e -- --reporter=line --output=.runtime/b-dual-mode-browser-20261107 | 93 passed；既有浏览器回归，不代表新增 A 模式 UI 已实现 |
| npm run verify:collaboration -- --dual-mode-portal | 通过，隔离实例 phase2-isolated-1794021977714；报告 scope=DUAL_MODE_PORTAL_ONLY，不冒充全量 |
| npm run verify:collaboration（修复验证脚本后重跑） | 通过，29组验证；隔离实例 phase2-isolated-1794022119634，scope=COMPLETE_INTEGRATION；新增双模式5项真实检查 |
| git diff --check | 通过（仅 Git 换行提示，无空白错误） |

第一次全量真实协作验证在新增验证脚本的第二用户 OAuth 步骤失败：用户已有授权，直接回跳门户，脚本仍等待授权按钮。已修正为同时接受首次授权和直接回跳，并保留失败运行用于追溯，不将失败伪装为通过。后续完整重跑结果见下方。

## 实测要点

真实 Gitea 与真实 OAuth 证明：课程作业请求 campus 仍创建为 private，原生 topic 读回一致，门户可见性解锁被403拒绝；统一工作台返回场景和权限；保护 main 不变，中文路径多文件只有一个提交，PR 作者是当前 OAuth 用户；旧 SHA 为409，重复请求不创建多余分支/PR；追加明确503，不作伪 CAS；只读用户写入403、撤权后读取404。完整重跑还验证普通非管理员协作者用自己的 OAuth 创建独立固定分支/PR，降为只读立即拒绝写入（新增5项真实检查全部通过）。

原生能力探测另证明：旧 blob SHA 在其它文件推进分支后仍可有效，不等价于整分支 expected-head。故不能用门户进程锁或写前检查开放 B-03 安全追加。

单元测试另覆盖：空仓库、上游失败不伪装空态、多卡片读取完毕后再次核对早先项目的权限、严格参数/预算/CSRF/维护、未知结果不自动重试、归档拒绝和脱敏审计。此为自查，不代替 C 的独立安全复核。

## 全量重跑

隔离实例 `phase2-isolated-1794022119634` 的 `npm run verify:collaboration` 已完整通过，退出码0，报告 scope=`COMPLETE_INTEGRATION`，共29组验证。新增双模式5项真实检查及原有仓库、Refs/Fork/Diff、审核、Issue元数据、订阅、Release、安全和 Agent 链路全部执行完毕。模型/验证器/OSV/CI 的原有模拟边界仍以各报告为准，不将其冒充真实模型、项目执行或生产签收。隔离子服务已退出。

## 证据位置

- 隔离切片：`.runtime/phase2-isolated-1794021977714/dual-mode-report.json` 和 `report.json`（仅 metadata，不含令牌）。
- 新增流程完整5项真实检查：`.runtime/phase2-isolated-1794022119634/dual-mode-report.json`。
- 全量报告：`.runtime/phase2-isolated-1794022119634/report.json`。
- 浏览器本轮截图已保存至 `.runtime/b-dual-mode-browser-20261107/screenshots/`，恢复了测试自动覆写的原有受版本控制截图，避免混入 A 的视觉资产。
- 交接：`docs/backend-dual-mode.md`；夹具：`docs/contracts/dual-mode.examples.json`。
- 未修改原有 .env、前端或部署；保留原有未提交修改，没有提交或发布。
