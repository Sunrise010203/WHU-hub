# Pages 分支自动发布实施计划

**Goal:** 按已确认范围实现项目设置中的 Pages、分支/目录发布、自动更新、部署状态和失败保护，保留固定 SHA 手动发布与回滚。

**Architecture:** Campus SQLite 新增发布源和部署运行记录；Pages 服务共享静态目录打包器，轮询已授权源的分支，完整校验后原子切换。管理员确认的是分支后续内容公开；后台不持久化个人 OAuth。真实 Gitea 强制登录，后台使用运维配置的专用只读账号 PAT；没有 PAT 时仍能手动部署，自动配置入口明确说明不可用。独立站点保留不具同源能力的 sandbox，改善本地 JSON fetch、HTTPS 资源和干净 URL，不承诺 localStorage/任意构建。

**Tech Stack:** React、Fastify、Node SQLite、Gitea、node:test、Playwright。

## 步骤与验收

1. 契约/存储：新增分支源（revision 并发校验、enabled、上次检测）、最近 20 次运行（running/succeeded/failed/cancelled、限长日志）。写持久化/并发测试；旧数据库无破坏升级。
2. 服务：抽取原静态打包逻辑；实现首次发布、30 秒串行检测、未变更去重、失败不重试风暴/不切旧版、重新部署。提交与源切换/撤下竞态用 revision + expectedActive 双重校验。回滚/撤下暂停自动部署；重启中断运行标记失败。维护模式不启动自动写。
3. 安全：真实源按数字仓库 ID 和所有者 ID 绑定，每次校验公开/非课程/非归档；变私有/删除时停更并撤下。非管理员不能配置、跨源/后台身份不得复制私有文件。不保存账号 PAT、OAuth 或上游原始错误到库/日志。
4. 资源：本地模块、CSS/图片/二进制、JSON fetch，扩展名省略、目录重定向、自定义 404。保持独立源、nosniff/no-store 与 opaque sandbox；支持 HTTPS CDN，禁止平台私有数据访问。
5. UI：项目设置增加 Pages 子页；全局静态网站作为项目入口，保留高级手动 SHA 发布。显示状态、固定链接、发布源、检查时间、日志与历史；移动端/暗色保持现有设计语言。
6. 验证：服务端失败先行用例、浏览器分支发布/资源/权限/移动端；真实隔离 Gitea 创建专用只读 PAT，验证原生提交自动更新、失败保留、回滚暂停、重启持久化。执行 build、npm test、test:campus，再跑受影响旧浏览器回归。更新配置与使用说明，不改排行榜、不提交其他人的改动。

## 明确边界

- 不新增 Jekyll、Actions、自定义域名或任意构建执行。
- 自动更新按服务端定时检测，不假装为 webhook 即时部署；运行中进程需一直在线。
- 权限撤回存在至下一次检测的窗口；404/401 先撤下，临时网络失败保留旧公开版本并显示失败。
- 不保证和 GitHub Pages 的所有浏览器能力完全一致；sandbox 下 localStorage/Cookie/Service Worker 不可用。

## 执行结果

全部步骤已完成。构建、675 项服务端测试、154 项全站浏览器回归、7 项教学/Pages 浏览器测试通过；真实 Gitea 分支轮询更新、失败保护及回滚暂停通过。详见 `docs/campus-workflows.md` 的 Pages 升级验收记录。未提交或回退其他协作者的改动。
