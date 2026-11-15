# Current Project board filters implementation plan

**Goal:** 补F09当前仓库Project完整有界已放置卡片的条件筛选及列内展示排序；不是跨仓绑定、自定义字段、全站搜索或完整高级Projects。

**Architecture:** 复用原生唯一来源和现有双轮完整projectBoard。新独立默认关闭只读路径，不向原生传入未核实筛选参数、不新建索引/状态表。新路径局部绑定实际派发identity与独立刷新actor/token/精确grant，不修改旧读取/写入契约。

**Assumptions:** 用户要求自主继续且不再逐方案确认、不委派；学校SSO排除。原四scope、无新UI/依赖/资源，不改实际.env/旧服务/业务库，仅本地提交，不push/合main/部署/启用。已有跨仓绑定404证据不重复开发或计数。

## 1. 明确只读契约与失败测试

- 新GET/HEAD `/repos/:id/projects/:projectId/filter`，`WEB_PROJECTS_FILTER_ENABLED=false`依赖read。
- query仅kind(all/issue/pull)、state(all/open/closed)、q(标题字面子串)、columnId(正整数)、sort(native/updated-asc/updated-desc/title-asc/title-desc)。全条件AND，q去首尾空白后1..256 UTF8字节；大小写使用JS toLowerCase，无正则/正文搜索/高级语法。
- 完整看板先通过旧上限/单元/当前授权与稳定性核验再筛选；未命中卡片不绕过校验，未知column404。保留所有列、只过滤卡片，排序只在列内，非native相同key以id升序确定。
- 返回原board形状加规范filters和coverage(scope=placed-cards,totalCards,matchedCards)。complete仅指本次完整有界已放置看板，不包括无列成员/其它Project/跨仓，nonAtomic保留。
- 新server/project-board-filter.test.ts：默认关闭/依赖/HTTP严格、组合条件、空结果/空列、literal Unicode、排序及平局、超限/畸形/未命中变化拒绝、单元/撤权/身份对象独立、旧API形状/全部零写。先红后绿。

## 2. 最小实现

- shared/projects.ts只追加共享类型；server/project-board-filter.ts解析与纯投影，局部包装MetadataContext绑定初始实际identity及每次独立刷新identity。
- server/projects-read-routes.ts注册独立路径，旧路径query仍拒绝；严格flag/dependency，HEAD执行完整核验但空正文，无分页/局部成功。
- .env.example追加默认false，不启写/修改实际配置。

## 3. 原生与真实OAuth回归

- 新scripts/verify-project-board-filter-gate.ts复用新虚构Projects fixture：原生query忽略与真实完整集合、混合Issue/PR/closed/分列及当前权限/单元；无需新原生端点或产品写，失败原样保留。
- 新scripts/verify-project-board-filter-portal.ts真四scope owner/read member，完整22卡片与组合/排序/空结果/HEAD、旧API不变、实际修改可见、未命中单元关闭仍拒绝、真实撤权/CSRF无写/移动端旧工作台/logout。
- 注册verify-collaboration两个独立模式和scope分类。冻结源码后全服务(基线1320)/类型/构建、新native/OAuth、旧Projects read和卡片放置OAuth、工作台4。构建完成再运行浏览器。

## 4. 保全与交接

- 原样保存红/绿日志和原生/OAuth报告，源清单与历史证据SHA，浏览器覆盖前备份、覆盖后保存本轮再恢复原历史。
- 文档给出筛选语义/边界/请求预算/关闭/非原子及A/C待办。最多20列/100卡片及旧最多448固定JSON GET另有身份/仓库核验，无新metadata解析/额外目录读取。
- 本批只计1限定能力，不能把筛选/排序/测试/提交分别计数；labels/assignees/milestone/自定义字段/保存视图、迭代/路线图/自动化/跨仓/删除、新UI/非作者/容量/生产及全B仍缺。
