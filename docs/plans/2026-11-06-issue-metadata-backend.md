# Issue Metadata Backend Implementation Plan

> 使用writing-plans / executing-plans在本会话连续执行三个模块；用户回复“开始”已批准批量设计。不创建子代理、提交或部署。

**Goal:** 按[已批准设计](../superpowers/specs/2026-11-06-issue-metadata-design.md)交付标签、负责人、基础里程碑14接口，完成服务测试、原生/真实OAuth联调和交接。

**Architecture:** 三个独立业务服务共用严格输入/集合校验和即时授权上下文；Gitea唯一数据源。原生非分页集合有界完整返回，三个开关默认关闭。旧Issue/PR协议及NO_GO边界不变。

**Tech Stack:** TypeScript、Fastify、Node test/assert、Gitea28.2.0、现有Playwright OAuth harness。

## Task 1 原生契约与基线

Files: 新增`scripts/verify-issue-metadata-capabilities.ts`，最小修改`scripts/verify-collaboration.ts`添加`--issue-metadata-gate`，保留默认完整流程。

1. 保存旧源码、证据、文档/截图SHA256，运行213项服务基线。
2. 全新实例验证负责人非分页数组/空值、单人增删状态及其它负责人保留、只读作者原生权限；里程碑创建/分页/关闭、跨仓库ID、设置closed/清空与其它Issue字段保留。
3. 输出分模块GO/NO_GO；未知结果不默认成功。关键模块失败仅隔离该模块，不能放行未经验证的写入。

## Task 2 先红灯测试，再实现14接口

Files: 新增`server/issue-metadata.ts`、`server/issue-labels.ts`、`server/issue-assignees.ts`、`server/issue-milestones.ts`、`server/issue-metadata-routes.ts`、`server/issue-metadata.test.ts`；修改`server/app.ts`、`shared/contracts.ts`、`.env.example`。

1. 写严格输入、数量/字节上限、空集合/高级属性、关闭开关/demo、CSRF/登录、权限/归档/PR/跨库/来源、最后会话撤销、写入不确定性与零重试测试。
2. `npx tsx --test server/issue-metadata.test.ts`确认模块缺失或接口未实现的红灯，保存日志。
3. 最小实现公共授权/验证及标签5接口，负责人4接口，里程碑5接口。写请求仅发目标字段；稳定ID校验、最后复核、事件审计不含正文。
4. 重跑新测试、`npm test`与`npm run build`；修复本批错误，不重构无关模块。

## Task 3 实际门户OAuth与全量回归

Files: 新增`scripts/verify-issue-metadata.ts`；将原生门禁与OAuth检查追加到`scripts/verify-collaboration.ts`默认流程，三个开关仅隔离夹具显式true。

1. 新实例真实OAuth双身份验证14接口、只读作者/撤权、跨库/PR/归档/高级标签拒绝、增量操作、closed里程碑/清空、CSRF与输入边界。
2. `npm run verify:collaboration`执行保留原有22组的完整流程，不把PAT或旧历史替代OAuth验收。若失败保存记录，修复后从新实例重跑。
3. 独立浏览器套件是否重跑按实际说明；真实模型、OSV、Runner仍不调用。

## Task 4 文档与交接

Files: `docs/backend-issue-metadata.md`、`docs/contracts/issue-metadata.examples.json`、`docs/evidence/backend-issue-metadata-20261106.json`；更新`docs/API.md`、本设计/计划、B台账。

1. 记录契约、三模块实际状态、受测源码、计数/环境与并发/容量限制；旧负向证据不改。
2. 检查旧证据/截图、JSON/链接/空白与进程清理。A/C非作者评审及生产批准PENDING，B其它范围未完成。

## 进度

- [x] 用户批准批量设计。
- [x] Task1 原生契约与基线。
- [x] Task2 14接口及测试。
- [x] Task3 新实例完整联调。
- [x] Task4 交接与台账。

## 最终验证（2026-11-06）

- 服务测试244/244（原213＋新31），辅助测试21/21；构建/类型检查通过。
- 最终冻结源码的全新夹具`.runtime/phase2-isolated-1793955039053`完整联调24组通过，保留原22组及1006文件Diff样本；新增原生4组、真实OAuth8组覆盖14接口。后两者是24组内的分组，不额外累加。
- 原生允许只读作者修改自己Issue的里程碑（201），门户明确要求write并验证403；不把原生权限观察误写为原生拒绝。适配器隐藏的403/404仅记为映射404。
- 独立43项浏览器套件本批未运行，避免其固定输出覆盖旧证据；完整联调内已有真实OAuth/UI检查。模型、OSV、验证器仍为夹具mock，无真实Runner或项目执行。
- [证据](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/backend-issue-metadata-20261106.json)记录受测源码指纹、日志与限制；三个开关仍默认false。A/C非作者评审和生产验收PENDING，B全量任务未完成。
