# 随 Git 交付的候选证据

用户在封包验收后授权推送并合并main。本目录逐个复制已审查的无凭据原生/OAuth元数据报告、审计及固定包acceptance，供A/C直接从Git读取，不再依赖作者的.runtime路径。

- `acceptance.json` 验证的固定tree为 `dc6f3075f6aa9577cefedec0275bfce641e8385c`；695服务/构建、200主浏览器、7课程来自该包解压独立依赖安装。此tree不是已发布提交。合并前核对server/shared/src/scripts/tests/package/.env.example与此tree无差异，新增仅交付/证据文档，不将打包后文档修改冒充重新测试产品。
- `*.native.json` 与 `*.oauth.json` 保留各子批原始验证事实，不等于一次最新全部业务联合UI闭环。CODEOWNERS新原生3组观察/OAuth6组，签名策略写入明确NO_GO；Pages8组包含真正OAuth/原生变更/匿名HTTP。
- `npm-audit.json` 为封包独立安装发现的3项moderate（0high/critical），尚未修复。`acceptance.json` 中codeowners/其余局限和非生产状态继续适用。
- 不包含.env、账号口令、OAuth/PAT、原生app.ini、数据库、Git元数据或原始认证trace；不要复制完整隔离运行目录补证据。
- author tests不代签A/C；真实UI联合闭环、工作台性能和实际Fork同步/草稿隔离/Release/可靠通知等B任务仍未完成。main代码可拉取接入，不代表新UI已交付或新开关已启用。
