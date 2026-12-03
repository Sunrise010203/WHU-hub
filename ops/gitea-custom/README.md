# Gitea 校园主题

将 `public/assets/css/theme-luojia.css` 放进所选 Gitea 实例的 `custom/public/assets/css/`，然后在 `app.ini` 加入：

```ini
[ui]
THEMES = gitea-auto,gitea-light,gitea-dark,luojia
DEFAULT_THEME = luojia
```

主题包含 Gitea 28.2.0 完整浅色变量，再覆盖品牌色、基础容器和按钮。基础资源自带构建指纹，不依赖不存在的无指纹 `theme-gitea-light.css`。上游 MIT 许可见 `GITEA-THEME-LICENSE`。每次升级后检查主题资源、输入框、菜单、代码差异的颜色与对比。

原生服务会缓存 CSS 6 小时。`scripts/native-gitea.mjs` 按主题内容的 SHA256 前 16 位生成 `luojia-palette-<revision>.css`，并从 `header.tmpl.example` 生成头部链接；样式更新会使用新地址，让已有缓存的浏览器也能获得完整主题。此链接仅对 `luojia` 主题启用。部署到其他实例时也需生成这一版本文件及头部模板，不能只覆盖旧 CSS 文件。自定义模板更新后重启 Gitea，原项目数据保持不变。

`public/assets/img/logo.svg` 是原生 Gitea 主题使用的项目标志。门户的武汉大学标识素材见 [UI 设计与品牌依据](../../docs/design.md)。`options/locale/locale_zh-CN.ini` 只覆盖少量中文术语；升级时核对这些键是否仍有效。

`templates/custom/*.tmpl.example` 是返回门户的导航模板。正式门户域名确定后，将 `__PORTAL_ORIGIN__` 替换为该 HTTPS 来源，再去掉 `.example` 后缀并放到 Gitea 的同名目录。本地启动脚本自动生成指向 `http://127.0.0.1:4280` 的模板；可用 `NATIVE_PORTAL_ORIGIN` 指定其他本地门户。

正式校标和智慧珞珈产品规范仍需按学校提供的材料确认，不将本地回环地址写进正式模板。


## 登录与注册界面

从仓库根目录运行 `node scripts/stage-gitea-brand.mjs .runtime/gitea-brand-stage https://hub.whu-hub.cn`。该命令把主题资源及模板输出到独立暂存目录，并为样式与校徽生成带版本的文件名。发布说明沿用 [Gitea 官方自定义入口](https://docs.gitea.com/administration/customizing-gitea/)。

在目标实例备份现有对应模板。对照暂存目录合入 `templates/custom/header.tmpl` 中的登录样式引用、`body_inner_pre.tmpl` 中的品牌和帮助，以及 `public/assets` 下对应的版本资源。目标已有其他模板修改时保留其内容。按实例发布流程生效后，核对 Gitea 未登录的登录页、注册页、手机宽度和深浅主题，再从门户完成 OAuth。回退时恢复原模板即可，保留版本资源供浏览器缓存在更新期间使用。

展示文案说明 `@whu.edu.cn` 邮箱及激活要求。实际准入继续由 Gitea 的注册配置和既有门户会话检查执行。Windows 默认启动实例供虚构账号首次登录复验，注册仍关闭。
