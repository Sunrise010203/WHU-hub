# 发布审核与平台管理部署

门户提供首次发布申请、更新申请、审核台账、审核工作台和平台管理后台。首次发布以私有个人仓库的默认分支为候选。后续更新使用独立私有仓库，提交必须继承当前已发布版本。发布服务以指定旧提交为前置条件，只将通过审核的提交推进到默认分支，更新期间维持原生写入限制。

## 构建 Gitea 权限扩展

从生产实例确认 Gitea 源码提交，再对照固定版本 `829b49c1ae96015e345f9d2a0eb1ea7acd5f31e1`。使用独立源码副本应用补丁，按该版本的 Go 工具链构建。补丁修改仓库授权、搜索过滤、Git HTTP/SSH 和 pre-receive 校验，并增加服务身份专用的候选验证接口。[Gitea 固定源码](https://github.com/go-gitea/gitea/commit/829b49c1ae96015e345f9d2a0eb1ea7acd5f31e1)

```sh
git apply --check /path/to/0001-native-publication-policy.patch
git apply /path/to/0001-native-publication-policy.patch
go test ./modules/publicationpolicy ./models/perm/access ./models/repo
go test ./routers/api/v1/repo ./routers/api/v1/misc ./routers/private ./routers/web/repo
```

按目标 Gitea 安装方式生成独立二进制。先使用测试实例执行三账号验收，再决定是否切换生产二进制。当前源码补丁已通过应用检查和策略包单测，整包编译和原生联验仍需在有 Go 依赖访问权限的构建环境完成。

## 目标实例验证

- 确认 Gitea 在所有原生读取入口要求登录，并按部署的校内身份规则准入。私有仓库创建策略部署后，用普通仓库所有者复测原生网页、API 和 Git 的创建及设置操作。
- 对测试仓库实测待审核期间只有提交者与授权审核员可以读取候选。核对原生成员变更、用户访问令牌、Git、raw 和 ZIP。候选校验要求仅有默认分支，并检查隐藏引用、不可达对象及对象完整性。单独确认附件、Wiki、Release 和 Pages 的公开边界。
- 在发布冻结阶段及完成后，验证普通仓库所有者不能撤销保护或改写公开源。应使用目标 Gitea 版本和实际的原生约束完成这一步。门户在发布时将仓库归档，并阻止门户内直接解除保护。
- 验证下架后，既有所有者、协作者和普通账号均无法从需要下架的原生入口继续读取。验证禁用后旧 Gitea 会话和 Git 凭据无法使用。私有和归档设置负责降低可见范围，完整下架还需要目标环境的原生读权限控制。

启用 `[repository] FORCE_PRIVATE = true`、`[service] REQUIRE_SIGNIN_VIEW = true` 和 `[server] LFS_START_SERVER = false`。门户在敏感操作前请求原生版本接口，要求指定管理身份读回当前策略文件的摘要。启用配置同时需要人工在目标实例完成下面的验收。

## 配置与发布

1. 将 `PUBLICATION_REVIEW_DB_PATH` 指向门户服务可写的持久化目录并加入备份。通过 `PUBLICATION_NATIVE_POLICY_PATH` 指定独立策略文件，目录由门户写入、Gitea 只读。Unix 可使用共同组和 setgid 目录继承策略文件的组，文件由门户以 `0640` 创建并原子替换。Gitea 的 `WHU_PUBLICATION_POLICY_FILE` 指向同一文件，`WHU_PUBLICATION_SERVICE_USER_ID` 填专用 Gitea 管理用户的数字 ID。部署使用一个门户进程执行治理写入，停用功能时保留同样的数据路径和 Gitea 保护策略。
2. 由管理员设置专用 Gitea PAT，写入受保护环境文件的 `PUBLICATION_GITEA_ADMIN_TOKEN`。凭据应具备项目读取、编辑可见性与归档、通过 Git 推送及平台账号管理所需的权限。审核员配置使用 `CAMPUS_REVIEWER_LOGINS`，平台管理员身份由 Gitea 当前用户响应判定。
3. 在隔离环境按角色验证后，将 `PUBLICATION_NATIVE_GUARD_VERIFIED=true` 与所需的 `WEB_PUBLICATION_REVIEW_ENABLED`、`WEB_PLATFORM_ADMIN_ENABLED` 一同配置。模板环境使用 `npm run ops:preflight` 核对持久化与凭据配置。
4. 基于确认的生产基线构建前端与服务器代码，备份旧版本与 SQLite 数据，按现有门户发布流程切换。在实际门户服务身份下确认 Git CLI 可运行且可在临时目录创建隔离工作区。检查 `/health`、`/ready` 和当前版本，再用专用仓库及独立测试会话进行终验。启用治理后，Gitea 策略摘要不可验证时 `/ready` 返回 503。
5. 若切换失败，优先关闭治理写入入口并继续使用原持久数据和原生保护。回退到不支持权限策略的 Gitea 二进制前，需要先隔离受控仓库的原生入口。对处于待核对状态的仓库，恢复前通过受控管理渠道核实真实 Gitea 状态。

## 三账号验收

1. 所有者创建私有仓库并提交默认分支。以普通账号确认门户列表、仓库直链、ZIP 和 Git 均不可读。
2. 审核员查看固定快照，空意见驳回被拒绝，填写原因后驳回。所有者修改并重提。审核通过后再发布，普通账号可读，推送与改设置仍被拒绝。
3. 所有者将已发布分支拉到独立私有候选仓库，提交更新后申请二次发布。普通账号在待审阶段仍读到旧提交，且候选仓库不可读。审核发布后，默认分支推进到获批提交。重复提交同一发布操作时核对没有产生第二条发布记录。
4. 所有者按仓库查询各轮历史，重启服务后复查。管理员在专用测试数据上执行禁用、启用、下架和恢复，复测旧会话、协作者的 Git 读取和直链。

本地测试可以用 `node --import tsx --test server/publication-review.test.ts` 执行。真实 Gitea 可见性及归档使用了官方 API，账号状态变更使用 Gitea 管理 API。[仓库属性说明](https://docs.gitea.com/api/operations/repo-edit/) · [账号管理说明](https://docs.gitea.com/api/operations/admin-edit-user/)
