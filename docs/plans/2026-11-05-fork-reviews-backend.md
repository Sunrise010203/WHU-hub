# Cross-Fork Reviews Implementation Plan

> 使用 writing-plans / executing-plans，当前工作区顺序执行。禁止子代理、新会话、提交、推送、真实环境改动；保留所有既有未提交成果。

**Goal:** 执行[已确认审核设计](../superpowers/specs/2026-11-05-fork-review-design.md)，先分别验证原生列表和写入能力，仅实施 GO 的切片。

**Architecture:** 使用当前用户凭据调用目标 PR 原生审核 API；门户即时授权双仓库并绑定 PR、分支、完整双 SHA 和会话。独立默认关闭入口，不修改旧审核/合并拒绝；写入 NO_GO 时只实现已验证列表，读取 NO_GO 时停止产品实现。

**Tech Stack:** TypeScript、Fastify、Node test/assert、Gitea28.2.0、Playwright OAuth。

## Task 1：新隔离原生门禁

**Files:** 新增 `scripts/verify-fork-review-capabilities.ts`，修改 `scripts/verify-collaboration.ts`。

1. 保存基线 `npm test`、既有源码与截图 SHA256；日志放 `E:/WHU-hub/review-20261105-b-fork-reviews-backend/`，不读取旧配置/凭据/数据库。
2. 增加 `--fork-review-gate` 快速门禁参数：仍使用 harness 新数据目录/账号，仅执行本批原生验证，不声称完整联调。无参数必须继续执行原有全部检查，不能移除耗时 Diff 夹具。
3. 新建私有目标/直接 Fork 和不同 PR；探测列表字段、分页、双读取、目标权限、显式 head、作者自审、跨 PR review ID、dismiss/undismiss、旧 head、已有含行评论草稿与 create 行为；记录脱敏具体状态/字段，不输出令牌/原生错误正文。
4. 运行 `npx tsx scripts/verify-collaboration.ts --fork-review-gate`。分别输出 readDecision/writeDecision；预期是实测结果而非预定 GO。误归属或字段不可靠 => 读取 NO_GO；草稿不能可靠隔离 => 写入 NO_GO。不改协议规避失败。

## Task 2：通过读取门禁后先写红灯

**Files:** 新增 `server/fork-reviews.test.ts`。

1. 使用独立新模拟 fixture：目标10、源20、开放PR1、完整 a/b SHA；审核原生字段完整，含旧 head/stale/dismissed/official=false 情况。
2. 覆盖：严格路径/查询（page1–10000/limit20）、开关、身份/直接关系/可见性/双授权/分支/对象、PR改向/版本变化、分页与畸形/草稿/团队整页拒绝、读取后撤权/注销、HTTP错误脱敏。
3. `npx tsx --test server/fork-reviews.test.ts` => 保存红灯；确认是缺失实现/行为失败，不以故意缺依赖测试充当验收。
4. 如果 writeDecision=GO，再补写入参数、目标write/作者自审、单次POST/详情绑定、并发/审计与未知结果测试；NO_GO不写产品原生POST。

## Task 3：最小实现与绿灯

**Files:** 新增 `server/fork-reviews.ts`、`server/fork-review-routes.ts`；修改 `shared/contracts.ts`、`server/app.ts`、`.env.example`。

1. 读取函数独立于Diff正文，沿用双仓库身份/关系/分支/对象/会话检查，不引入通用重构。
2. GET 输出 `{context,items,page,hasMore}`；明确保留原生状态，`headMatches`只做SHA相等；不汇总有效批准数。整页失败，不伪造默认状态。
3. 独立 `WEB_FORK_REVIEWS_ENABLED=false`。写入NO_GO则POST始终不支持，即使误设写入flag=true也不能原生写；配置示例及错误明确不支持的原因。两个flag均严格布尔字符串，不因读取开启而开启写入。
4. `npx tsx --test server/fork-reviews.test.ts` => 新测试绿；`npm test` / `npm run build` => 保留实测结果。旧路径和同仓库测试必须仍通过。

## Task 4：真实 OAuth 与完整回归

**Files:** 新增 `scripts/verify-fork-reviews.ts`，修改 `scripts/verify-collaboration.ts`。

1. 在原有新门户测试配置内存启用列表flag，旧flag与数据不动；新函数复用已登录owner和新contributor OAuth上下文，夹具审核由原生创建，区分产品GET和夹具POST。
2. 覆盖：两种OAuth身份、无源权404/授权后可读、三个审核事件及生命周期、旧commit与当前context分别绑定、分页/错源/过期、草稿拒绝、源/目标撤权、旧review和merge仍422。若写入NO_GO，测试两个flag都开仍拒绝且零审核新增，不误报门户写入已验收。
3. 对最终源码运行 `npm test`、`npm run build`、`npm run verify:collaboration`。完整联调必须包含原有全部组（含1006文件Diff准备）及本批新增原生/OAuth组；快速门禁不可替代。
4. 如果原生读取NO_GO，Task2–4不执行，仅保存能力缺口与既有测试回归结果，不宣称新功能通过。

## Task 5：证据、契约和交接

**Files:** 新增 `docs/backend-fork-reviews.md`、`docs/evidence/backend-fork-reviews-20261105.json`、`docs/contracts/fork-reviews.examples.json`；更新 `docs/API.md` 和本批设计/计划，不更新前七批证据。

1. 记录真实read/write门禁、边界、测试数量、未做项。A/C评审、生产批准仍PENDING；无UI、合并、真实模型、Runner或项目执行。
2. 保存失败历史、受测源码指纹、脱敏原生/OAuth报告；复核8张历史截图不变、Markdown本地链接/JSON/空白。
3. 仅关闭本轮新建进程，核对4180/4480/4580无新增遗留监听；不停止既有服务。无commit/push/stage/reset/clean。

## 执行记录

- 设计确认：用户在明确设计确认问题后回复“继续”。本计划的原生门禁可以得出NO_GO，非承诺审核写入交付。
- Task1：新夹具 `.runtime/phase2-isolated-1793873788078` 完成8项原生检查；读取GO，写入NO_GO。原生create复用审核27，连同行评论将PENDING发布为COMMENT，故只实施读取。
- Task2：保留缺失实现模块红灯；首次服务测试21/22，失败是全局CSRF早于匿名认证，修正为使用合法匿名会话/CSRF验证401，未放宽产品检查。新增日历、末次会话、上游边界及个人来源作者绑定后共26项。
- Task3：26项新测试及全量213项通过。首次构建发现测试flags联合类型含undefined，改为NodeJS.ProcessEnv后类型检查/构建通过。原生审核POST没有实现，两个flag都true仍422；只读开关默认false。
- Task4：最终源码全量213项服务测试/构建、22组完整隔离联调通过，保留原有1006文件完整性夹具；新增8项原生与8项真实OAuth；独立浏览器套件未重跑。
- 自检发现OAuth夹具把目标只读用户的旧merge拒绝误写为422；实际原有目标write检查先403，正确断言为只读403、目标所有者422。仅修正新增验收脚本，不改产品权限；停止首轮（尚未运行该OAuth用例）并保留日志，使用全新实例完整重跑，不续用中断的夹具或重试不确定写入。
- Task5：最终夹具 `.runtime/phase2-isolated-1793874672084`；13份源码指纹一致、8张历史截图未变、4180/4480/4580均无遗留监听。完成[交付](../backend-fork-reviews.md)、[证据](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/backend-fork-reviews-20261105.json)及8份合成样例；读取默认关闭，写入NO_GO，A/C独立评审与生产批准PENDING。未提交/推送/部署。
