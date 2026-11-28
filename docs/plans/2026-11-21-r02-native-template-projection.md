# R02 原生模板语义投影实施记录

> 2026-11-21最新：`9805ac6`完整模板门户消费/legacy管理与`38c274b`验证器时序修复已本地验证；R02.1仍IN_PROGRESS，接续完整元数据范围及原F08逐项审计。只认[R02唯一摘要](../evidence/2026-11-20-r02.md)，下方旧检查点保留历史。无push/合main/部署/生产启用或A前端改动。

**Goal:** 给门户完整来源证明提供原生解析器的精确投影，避免复制Markdown/YAML语义；不把只读基础算成R02.1完成。

**Architecture:** 保留原REST目录和旧接口。新增认证Code读取的独立POST投影端点，只解析调用方列出的有限候选文件，绑定当前默认分支及完整commit，并返回每个blob的SHA和原生有效/无效/非模板状态。另一个只读parse端点用于后续管理候选dry-run，绝不发布Git/Issue或修改默认分支。门户随后以完整source proof核对遗漏/顺序/SHA，默认关闭接入所有模板消费端。

**Tech Stack:** 当前Gitea Go原生template.Unmarshal、现有Fastify/shared/OAuth四scope；无新依赖/schema/生产开关启用。

当前：原生`bdc1f40`/0022基础保持；`9805ac6`已接入门户统一消费与legacy管理，20组真实OAuth及最终旧完整链30通过，见R02唯一摘要。元数据范围和原F08审计继续，R02.1仍IN_PROGRESS。下方原生基础步骤保留其执行记录。

## 1. 原生解析边界（已本地核验）

- 先写RED：18精确legacy路径和8目录边界；原生plain Markdown/合法frontmatter/损坏frontmatter回退/表单自动ID及description语义；非模板/损坏表单诊断；32KiB/50文件/256KiB预算与路径、链接拒绝。
- 最小实现`services/issue/template_projection.go`和同名测试；API请求严格JSON、总body限制、当前默认分支/commit首尾固定。响应只返回公共投影，不暴露内部路径或解析错误详情。
- 为两个新端点添加原生路由/structs/Swagger说明；原路径不改权限/行为。重跑定向及相邻原生包、fmt/Swagger/check/lint，保留6项Windows旧失败。

## 2. 独立候选与接入（后续）

- 单独提交原生、顺序0022补丁和独立binary；核对0001–0022精确tree重放及旧28索引/1657制品/8 binary保全，不覆盖旧binary/冻结实例。
- 接入默认关闭门户完整catalog/diagnostics/default或显式selection、forms/Markdown/metadata及管理dry-run/生命周期，绑定全部来源及actor；旧flag-off路径保持。
- 全新原四scope真实OAuth/原生网页对照、实际Git生命周期/metadata/撤权/竞争/UNKNOWN，以及服务/类型/构建/R01回归；全部闭环后才审计R02.1是否可签收。

执行单人串行；无push/合main/部署/生产启用/A前端更改。学校SSO排除，45目标9 VERIFIED/1 IN_PROGRESS/35 TODO不变。
