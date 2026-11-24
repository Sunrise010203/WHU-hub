# R04.1 原生认证证明门禁局部检查点

2026-11-25。已批准[设计](../superpowers/specs/2026-11-24-r04-account-revocation-design.md)与[接线计划](../plans/2026-11-25-r04-native-session-enforcement.md)Task1；**不是完整原生登录/撤销产品，更不是R04.1完成。**

## 实现及身份

- 新native提交 `5632581cfca24fa5b364e2dd929bbb85b4d70410`，父 `5353f1dfd3fbc82dc1d19197848b1f38fd036f4b`；独立r04候选提交后clean。共13文件，无旧候选/binary/runner改动或服务启动。
- 默认false的 `[session] ENFORCE_USER_SESSIONS`；DB迁移369（DB369→370）仅创建singleton标记表，不启用、不重写会话或remember。
- Web已安装实例在DB迁移后/接请求前核对持久标记；首次显式启用写版本1/时间，之后关闭配置拒绝启动，未知版本/畸形行拒绝且不重写。不是阻止旧binary启动的外部锁，仍必须排空旧实例及批准切换。
- 启用时Session.Verify检查marker和完整目录证明；uid-only旧会话不收养、错误SID/gen/owner、过期和撤销拒绝。已证明无效变匿名以允许独立重新登录；DB/marker错误返回鉴权错误，不伪报确定撤销成功。
- impersonation从备份实际认证主体取proof，畸形备份拒绝；真实Impersonate/Exit服务测试验证撤销原family后切回不能恢复认证。新管理页面仍待，尚未证明其拒绝代办。
- 0039 SHA256 `4fda19b03878fd15b9bc405e56ac2d637a99b58a86411c7130699e25bb0f4818`；39补丁从原始6b5abf精确index重放，tree `f4f16b908b3a82eca2554927105f3e46d7b554dc` 与HEAD一致。

## 验证、失败及基线对照

原件 `.runtime/r04-native-session-enforcement-20261125`，包括命令/退出码、可执行RED源码、最终源码快照、overlay和重放回执；[逐hash索引](r04-native-session-enforcement-20261125-artifacts.csv)。前内核59制品逐hash仍一致。

| 运行 | 实际结果 |
| --- | --- |
| enforcement-red | 两完整可编译专项包：1通过/4断言失败，退出1；拒绝stub和原Verify行为，不以编译错作RED |
| enforcement-first | 最小实现5/5专项通过，退出0 |
| migration-config-red | 空迁移缺表、配置尚未加载true，共2行为失败，退出1 |
| native-fmt-first/final | 同版本工具、已有cache file GOPROXY；make fmt均退出0 |
| native-lint-first/final | 原生脚本7相关包Linux lint均0 issues、退出0；不是CI全平台lint |
| affected-full-first/final | 真实四完整包auth模型/服务及迁移均通过；最终81顶层/202含子测试pass事件，0失败/跳过。扩展modules/setting包两次均15失败，**完整命令退出1**；modules/session无测试，不能计测试通过 |
| settings-baseline | 以精确5353f1d的modules/setting源和测试作只读Go overlay，完整包74顶层通过/15失败，退出1；未改冻结源码 |
| session-config-first | 新开关及原Redis配置专项2顶层/6含子测试pass事件，退出0 |
| router-compile-first | routers依赖编译退出0，无测试文件；不是启动/运行验收 |

设置包候选75通过/15失败，基线74通过/15失败；失败名称集合完全相同（2个log配置、13个storage路径/配置）。原件显示Windows反斜线日志JSON与绝对路径解析差异，不归因本批，不删断言或修无关文件；完整失败集合见ignored run-summary.json。不将该包写成全绿。
原生测试框架的临时SQLite占用清理警告在部分运行保留；最终auth服务完整包本次未打印该警告，不追删历史原件。

## 未完成及下一步

Task2完整登录/轮换、Task3 remember同事务恢复/退出、Task4本人页面及file/db provider实际门禁未完成；本次测试手写目录证明只测认证消费端，不是假冒完整登录。
现在没有新binary、不允许据此启用flag，旧remember运行时尚待接线。继续覆盖密码/MFA/WebAuthn/OAuth/可信非交互等实际登录路径，后续门户共享撤销/PAT与MFA/grant真实链仍缺。
45目标12 VERIFIED / 2 IN_PROGRESS / 31 TODO；R04.1仍进行中，无完成数增加，全B active。仅本地检查点，无push/部署/生产启用或A/C代签；完整阶段验收后按用户授权同步main。
