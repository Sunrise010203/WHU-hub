# 真实无列Project成员管理 Implementation Plan

> 使用brainstorming→writing-plans→executing-plans；用户已明确连续开发不重复方案审批，不委派。上一goal turn为progress：7b20154交付跨项目原生依赖与计划关键路径及完整证据，累计81限定子项，长期全B目标active。

**Goal:** 证明并闭环真实未放列成员的定位、放入明确列与仅移除当前Project成员关系，保持讨论、其它Project及字段值与实时查询语义。

**Architecture:** 原生Project/Issue/PR成员为唯一来源。先用真实原生API构造无列状态并核验可逆管理路线，不用SQL种业务行或删真实资源。复用完整成员读与旧绑定/解绑的显式非原子约定，新独立默认关闭入口；旧接口默认行为不变。若原生不能提供正确操作，不把拒绝接口或探测本身计为交付。

**Tech Stack:** Fastify/TypeScript、MetadataContext/Gitea、原生完整Project成员、Node tests、独立Gitea与真实四scope OAuth。

## 设计自审与路线选择

1. 直接放宽旧placement/detachment把columnId:null当attach：拒绝，会混淆已绑定未放列与无成员，并丢旧保护及未知结果语义。
2. 新明确成员状态与意图入口：采用。完整读取证明unbound/unassigned/placed，未放列→明确列是已有成员的place，不是attach；detach明确只去除当前Project，需原生单操作且保全其它成员。API/容量/字段终检在原生门禁后固定。
3. 自建关系/SQL种值/删除后重建：拒绝，会制造第二真相源或用fixture假冒真实状态/危险补偿。原生列删除仅用于全新虚构fixture可选探测，不开放产品列删除。

## Task1 原生门禁

新增scripts/verify-project-unassigned-gate.ts及隔离控制器flag。真实普通Issue/PR、控制Project和有列/未放列对照，按schema探测合法0列放置、无模板/无默认列原生成员、独立临时列删除后的实际成员状态；真实API读证明确为成员但所有列均无该Issue。观察单次明确列放置/仅去成员的行为、其它成员位置/内容/refs、read/write撤权、归档/closed/单元边界。记录失败，不宣称CAS/原子撤权。

## Task2 产品与失败测试（门禁通过才实施）

冻结门禁结论及确切输入/输出/上限；新独立默认关闭模块复用完整成员检查，不接受客户端全量projects数组或源Issue id。先写真实状态/权限/容量/末段变更/写后未知失败测试再实现，保持旧接口形状和保护。无原生写后的自动重试/反向补偿。字段SQL不是原生关系事务，成员移出休眠不删值，重新成员不凭旧revision写。

## Task3 全回归与交付

类型/构建、专项/相关/全服务/全Projects列、工作台、新真实OAuth与受影响旧placement/detachment/membership/fields/saved查询串行；OAuth期间不重建dist。原始证据与浏览器报告逐字保全，记录失败并只关闭本批实例。契约/台账/A-C交接与SHA归档，本地提交。全部通过才按1个业务能力计数，不拆状态/API/探测计数。

## 边界

学校SSO排除。仅本地提交，不push/main/部署/启用；不改真实.env/业务库/旧服务，不新增scope/外部资源，不执行模型或用户项目。无Project/列产品删除、排序、批量/跨仓、持久幂等/CAS/整体deadline或生产容量承诺；全F01–F27不缩减，非作者/生产PENDING。

## Task1实测结果

三条已测路线不能构造真实无列成员：column0添加404、move0校验422、非默认列删除204回默认列而默认列删除422。见[记录](../backend-project-unassigned.md)。不是所有替代方案已穷尽，Task2/3未执行，不新增产品能力/计数。旧管理保护保留，继续其它独立B缺口。
