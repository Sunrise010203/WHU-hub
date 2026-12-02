# 看板自动规则部署

后台服务处理已绑定看板的新卡片事件，可填写默认字段、选择迭代和为无人负责的卡片指定负责人。每个服务实例对应一个仓库、一个看板和一个 Gitea 执行账号。停止实例会保留规则、消费位置和回执。

1. 确认 Gitea 包含可靠项目事件和条件分配接口。对目标 Gitea 实例备份数据库后，以 Gitea 服务账号按实际工作目录及配置执行 `gitea admin project-events start --confirm`。该命令会保留已有有效事件纪元。
2. 将 `whu-prod-project-automation@.service` 安装到 systemd，并让 root 管理的 `/opt/whu-prod-portal/automation-current` 指向已验证的门户发行目录。更新链接时重启对应的自动规则实例。
3. 按 `project-automation.env.example` 创建 `/etc/whu-prod-project-automation/<instance>.env`。把指定账号生成的四权限令牌写入同目录、root 持有且权限为 `0600` 的 `<instance>.token`。账号应具有该仓库的 Projects 和任务写权限。门户和后台须使用一致的 Gitea 地址、项目字段库与事件库。
4. 启动 `whu-prod-project-automation@<instance>.service`。确认日志出现 `disabled` 或 `idle`，再通过门户环境的 `PROJECT_AUTOMATION_BINDINGS` 添加 `仓库ID:看板ID:执行账号ID`，并打开 `WEB_PROJECTS_AUTOMATION_ENABLED` 和 `WEB_PROJECTS_AUTOMATION_CONFIG_ENABLED`。多条绑定用逗号分隔。空值关闭所有绑定入口。配置过绑定的执行账号可在对应看板看到「自动规则」。
5. 用执行账号设置规则，再用该项目的另一名成员加入一张空白卡片。核对字段变化、实际负责人和回执。撤销测试执行账号的写权限后加入第二张卡片，确认规则暂停生效。测试完成后根据项目需要恢复权限并核对待处理事件。

轮换凭据后重启对应服务实例。需要停止功能时先在看板暂停规则并核对当前状态，再停后台实例并移除门户绑定。保留项目字段库、消费库和原生事件纪元，以便审计和恢复。
