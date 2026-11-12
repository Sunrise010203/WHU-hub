# 固定SHA上传清单 Implementation Plan

> 使用 brainstorming / writing-plans / executing-plans 顺序实施，不委派；承接用户继续B任务。A审查F05，不是总表Fork F05。旧.env/业务库/服务及其它人文件不动。

**Goal:** 消除上传预览100目录/300分支场景中的重复分支枚举，保留实时授权、固定版本及完整性拒绝边界。

**Architecture:** 推荐复用已有adapter.snapshot，增加独立只读fixed-tree HTTP投影（commitSha、complete:true、entries），以一个固定提交完整清单代替100次目录读取。旧/tree含branches接口不变，上传仍先解析一次ref，再读取固定SHA快照；不新增权限缓存或第二套Git数据源。相比“目录响应跳过branches”少更多往返；相比缓存branches不引入跨请求失权风险。目录没有独立于仓库的原生ACL；全清单由同一次仓库授权覆盖，不再声称逐目录各发原生授权GET。

**Tech Stack:** Fastify、Gitea Git tree snapshot、React上传data helper、Node test、Playwright。

## Task 1：RED和固定旧代码测量

Files：`server/fixed-tree-test-support.ts`、`server/fixed-tree.test.ts`、`scripts/benchmark-fixed-tree.ts`。

1. 合成OAuth原生fixture：100目录/每目录1文件、300分支分6页，逐GET计数。测试实际前端readSnapshot，不复制遍历算法；冻结旧3520cb8导出源码单独运行before，记录HTTP/native GET、branches页/条数、repo/commit/contents/tree和源码hash。
2. 新fixed-tree路由未实现先跑RED，验证拒绝分支ref/额外和重复参数，返回不含branches/ref或内部闭包；失败无entries。
3. 覆盖每请求身份/仓库复核、重复请求无授权缓存、途中撤权/logout/身份变化、owner/rename、截断、数量/路径畸形及固定SHA不匹配。前端完整清单超限/重复/不同SHA拒绝，旧根树协议不变。

## Task 2：最小实现

Files：`shared/contracts.ts`、`server/domain.ts`、`server/app.ts`、`server/gitea.ts` 快照完整性校验、`server/demo.ts` 模拟快照的目录项与complete标记、`src/web-upload-data.ts`。

1. `GET /repos/:id/fixed-tree?commit=<40hex>`；严格query，只接受commit。开始/结束当前身份、session有效性、repo权限和ownerID/name/read等绑定；阶段内不缓存授权。snapshot截断或>=1000条422，不输出部分数据。
2. 复用已有snapshot而非构建第二套逐目录reader；加强原生总数/畸形数据拒绝，不放宽旧readBytes/大文件/符号链接限制。
3. readSnapshot保留一次旧根树解析、改用新完整清单，校验complete/同SHA、保留<1000条/重复路径及后续文本预算。旧树/代码阅读/branch选择协议不改。

## Task 3：复验与交接

Files：`tests/browser/web-upload.spec.ts`、`scripts/verify-fixed-tree-portal.ts`、`scripts/verify-collaboration.ts`、对应契约/证据及B台账。

1. 同fixture比较before/after，区分协议模拟与真实网络，不虚构生产SLA。真实全新Gitea/OAuth验证所有者/只读者、真实撤权/改名、logout及故障注入；门户GET不原生写入。
2. 前端实际上传流程浏览器回归证明新协议使用与失败无预览；完整服务/构建、主浏览器、课程依次执行，不共享dist并行重建。先保护历史截图/JSON。
3. 报告、原样日志与源码hash可随Git交接，说明单清单<1000上限、非原子快照、现有根树一次枚举、旧代码阅读子树仍未优化等限制。全B、通知/依赖和A/C独立签收保留。

## 状态

- [x] Task1：失败测试及固定旧基线。7项初始测试全RED；3520cb8独立导出、相同fixture/driver执行5样本，固定旧源码保留；100目录/300分支共101门户GET、1010原生GET、606次分支分页。
- [x] Task2：最小实现。复用snapshot增加显式complete证明；11项专项及719服务通过。相同输入/5样本为2门户GET、17原生GET、6次分支分页；未缓存权限，固定树接口仍有2次身份/3次repo检查。Demo补目录项以保留前端目录冲突识别，而非伪造无目录列表。
- [x] Task3：矩阵/原生OAuth/回归/交接。719服务、11专项、构建、真正OAuth6组、202主浏览器后7课程串行通过；94份旧证据摘要恢复，契约/随Git原始报告及B台账已补齐。

本项作者验证完成，未推送/合并main或部署。两个使用虚构SHA的旧浏览器transport fixture同步增加fixed-tree应答，并保留/加强原有版本、提交和未知回执断言；不是用真实Demo不存在的假SHA去请求新的服务器端快照。旧/tree和代码阅读子树未改协议。详见 `docs/evidence/2026-11-11-fixed-tree-snapshot.md`；A交接F06通知等仍未完成。
