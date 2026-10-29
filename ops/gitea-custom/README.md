# Gitea 校园主题

将 `public/assets/css/theme-luojia.css` 放进所选 Gitea 实例的 `custom/public/assets/css/`，然后在 `app.ini` 加入：

```ini
[ui]
THEMES = gitea-auto,gitea-light,gitea-dark,luojia
DEFAULT_THEME = luojia
```

主题继承实例自带的 `theme-gitea-light.css`。本项目只覆盖品牌色、基础容器和按钮，不替换审核、合并等业务模板。每次升级后检查主题资源是否加载、代码差异的颜色与对比是否保留。

`public/assets/img/logo.svg` 是本项目原创标志，和门户中的标志一致，不是学校官方校徽。`options/locale/locale_zh-CN.ini` 只覆盖少量中文术语；升级时核对这些键是否仍有效。

`templates/custom/*.tmpl.example` 是返回门户的导航模板。正式门户域名确定后，将 `__PORTAL_ORIGIN__` 替换为该 HTTPS 来源，再去掉 `.example` 后缀并放到 Gitea 的同名目录。本地启动脚本自动生成指向 `http://127.0.0.1:4280` 的模板；可用 `NATIVE_PORTAL_ORIGIN` 指定其他本地门户。

正式校标和智慧珞珈产品规范仍需按学校提供的材料确认，不将本地回环地址写进正式模板。
