# Draft PR field gate and existing milestone lifecycle guard plan

**Goal:** 推进F06独立draft/ready原生核验并修复既有F08里程碑入口的单元、凭据和字节校验；不以标题前缀冒充草稿独立状态，不重复新增早已交付的里程碑编辑/期限/删除。

**Architecture:** Gitea唯一权威；milestone lifecycle局部包装已有MetadataContext，绑定实际派发identity及独立刷新actor/token/精确支持grant，当前Issue单元true，读/写确认strict UTF8 bytes。保留旧metadata/state-only、日历dueDate、删除confirmDetach、现有输出/成功审计及默认关闭开关，无新API/开关/scope/表/UI。

**Assumptions:** 用户已要求自主执行，不委派/不反复方案确认；学校SSO排除，实际.env/旧服务/业务库不改，仅本地提交，不push/合main/部署/启用。非原子观察，不承诺CAS/持久幂等或自动补偿。

## 1. 先核对，不重复开发

检查server/milestone-lifecycle.ts和docs/backend-issue-milestone-lifecycle.md，确认编辑/期限/删除已交付。初始以旧基础metadata文档推断缺功能的假设已纠正，本批不新增能力，累计仍58。原生fixture记录显式draft create/edit与WIP title耦合；若显式字段被忽略，记录此REST路线NO_GO，不增假状态或缩减原目标。同时记录milestone日期清除、权限、归档/关闭单元与refs。

## 2. 红测试与最小修复

修改server/milestone-lifecycle.test.ts：关闭/缺失/畸形unit派发前拒绝、坏UTF8不得修复成快照、固定及独立刷新token/grant、晚变unit结果未知，以及access每次新对象时实际派发凭据也受绑定。先保留失败，再仅修改server/milestone-lifecycle.ts和server/issue-metadata-routes.ts；PATCH确认bytes，DELETE204空字节。保留旧成功协议，任何派发后失败仍未知503，不重试/回滚/重建/恢复绑定。

## 3. 真实验证

新增scripts/verify-draft-milestones-gate.ts及scripts/verify-milestone-guards-portal.ts，在verify-collaboration分支与最终scope分类注册。前者仅native，夹具建PR的内部ref就绪后才冻结完整refs；失败也写报告。后者真四scope双context，非owner writer编辑/清空/closed/旧state-only，真实unit关闭派发前拒绝，native200后真实单元关闭/writer降级未知且写入保留，撤权/CSRF/HEAD/query/body/logout；不实际删除。既有内容/里程碑兼容脚本允许删除自己的新虚构fixture以复核旧契约，不操作实际业务数据。

专项包含lifecycle/旧metadata/内容/Fork；全服务/类型/Vite构建，冻结后native和新OAuth、旧内容/里程碑及Fork真实兼容、工作台4。构建结束才进行浏览器，备份/保存本轮/恢复全部历史证据SHA。

## 4. 交接与保全

文档准确区分独立草稿NO_GO、5项守卫回归和既有能力，累计仍58。保留fixture helper/refs时点错误和首版实际派发身份漏绑的失败，所有日志raw字节、source/history manifest、截图/credential scan/cleanup/SHA256SUMS与Git index核验。非作者/新UI/生产待签，不把局部修复或NO_GO宣称B全量完成。
