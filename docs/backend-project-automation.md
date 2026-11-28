# R02.4 新成员字段与负责人自动规则（本地候选）

默认补缺和手动/循环迭代规则已扩展可选的明确单负责人；负责人接线与恢复详见[条件派发契约](backend-project-assignee-automation.md)。不是通用自动化、燃尽或全R02.4验收。学校SSO排除；未push/合main/部署/替换旧实例/改A UI。继续[完整执行清单](plans/2026-11-23-r02-project-automation.md)。

后续新增独立默认关闭的[配置/状态/只读确认HTTP及A共享契约](backend-project-automation-http.md)，不托管凭据或启动worker。下方“没有公共HTTP”等描述保留原CLI/worker检查点范围，不代表后续配置入口不存在；通用规则和actor迁移治理未完成。

## 触发与效果

- 一个仓库Project配置一个明确执行actor的字段策略，包含defaults和显式iteration字段ID。仅处理已授权原生feed中的`membership.created`；安装基线不自动回填。初次启用先完整消费到检查点，最多100页原始journal（每页100行），未追平整拒配置，已消费位置保留；以后从该检查点之后处理。
- 启用点是消费检查点，不冒称原生事务中的配置墙钟时间。原生事务与配置仍可能有最终窗口；暂停不推进策略位置，恢复后按**当前配置**处理积压，不假装恢复每次历史配置。迭代始终使用事件观察UTC日，不使用恢复当天日期。
- 只在当前可靠成员中找到同一个成员行ID、Issue/PR稳定ID、编号和类型才处理；旧成员已移出/被重新加入的新行替换时记stale，不把旧触发写到新行。其它事件记ignored，不能自己造成规则循环。
- defaults只填活动字段真正缺失的值，保留0、已有字符串/选项/日程。配置的迭代字段优先于静态默认：活动手动期按UTC左闭右开区间，固定日数循环用真实index；无匹配期、归档期、循环间隔不伪造归属。非法/已归档规则字段拒绝而非悄悄忽略。
- 字段卡片新增内部`cleared`来源，单卡/批量值写入的null、空多选数组均持久记录清空；重新设置或显式手动初始化可解除相应清空。普通值响应不增加cleared字段。自动规则不覆盖清空；旧卡片无来源记录时，对其缺失值保守不补，不能事后猜成未填。真实新卡片及有来源但未清空的缺失项正常补缺，移出/移回保留。
- 原有typed、required、formula、全部活动默认校验、1000卡/20字段/4MiB文档、完整未筛256KiB投影预算和字段revision CAS继续生效；失败不留部分字段效果。

## 配置、当前权限及恢复

- 原四scope执行凭据由操作员注入进程环境，配置/SQLite收据不保存凭据；每次真实`currentUser`核对actor。单次执行前后复核原生actor/token/grants/origin、仓库身份/权限/可见性/归档/三单元，以及可靠Projects单元写证明。字段另沿用现有仓库字段写权限；不能凭Code写推断Projects写。
- 只有显式worker启用才轮询，不从普通应用启动或GET触发，不新增A界面或公共HTTP配置。独立严格默认关闭`WEB_PROJECTS_AUTOMATION_ENABLED`依赖READ/VIEW/VIEW_LOGIC/CUSTOM_FIELDS/MEMBERSHIP；defaults、multi_select、iteration、recurring、formula、required各沿原开关，不绕过关闭的类型。
- SQLite策略位置、效果、收据在**同一字段事务**中提交；配置变更/停用和字段并发CAS失败整回滚。同一事件只能有一条收据，两个worker不能重复应用。inbox和原生数据库仍是另一事务源，不能称分布式原子或业务写恰好一次。
- 收据applied意味着本地SQL已提交，但尚未终检。终检失败为UNKNOWN；进程在终检前退出仍留applied，重启按未解决处理。两者阻止后续派发，不自动补偿/重试原效果。普通写前撤权/暂时失败不推进字段策略位置；恢复后继续同epoch。
- `--status`需当前权限，返回配置、待核对收据和当前字段版本。`--acknowledge`必须明确eventKey/字段版本/配置版本及confirm=true，并当前完整只读观察与授权复核；只把收据标acknowledged，保留原applied/unknown、原proof及当前观察，不改变字段/成员、重放效果或认证原提交时的权限。确认后后续事件可继续；不是悄悄将UNKNOWN改成原操作成功。
- 暂停已存在策略无需等待feed追平，可在项目关闭/仓库归档后停用，仍需当前读取及规则写权限。全局feature-off完全不读取源或队列。单次tick串行，循环停止信号等待在途tick返回；没有在途事务撤销承诺。

## 操作员入口（未在既有实例执行）

运行`node --import tsx scripts/project-automation-worker.ts`启动串行1秒轮询；不要把token写入配置文件、命令行、日志或Git。脚本不自动加载.env，环境由安全启动器注入。

必须明确注入：

- `GITEA_URL`、`PROJECT_AUTOMATION_REPOSITORY_ID`、`PROJECT_AUTOMATION_PROJECT_ID`、`PROJECT_AUTOMATION_ACTOR_ID`。
- `PROJECT_AUTOMATION_TOKEN`及精确`PROJECT_AUTOMATION_SCOPES=write:user write:repository write:issue read:organization`；环境声明不是对凭据签发来源的独立认证，原生端点仍执行实际当前权限，真实验收使用OAuth。
- `PROJECT_EVENT_DB_PATH`、`PROJECT_FIELDS_DB_PATH`两个绝对持久路径；字段文件应与门户使用同一个origin绑定的字段库。操作员须放在私有、非静态服务目录，按一致备份管理；不是生产存储/密钥运维签收。
- `WEB_PROJECTS_AUTOMATION_ENABLED=true`及其依赖、实际字段类型/规则所需的既有开关。未配置策略不会自动创建或从基线批量初始化。

`--configure`从stdin读取`{"revision":0,"defaults":true,"iterations":[],"enabled":true}`；更新使用明确当前配置revision，停用enabled=false，保留消费位置。`--status`只读；`--acknowledge`从stdin读取`{"eventKey":"明确64位opaque键","fieldRevision":明确当前整数,"ruleRevision":明确当前整数,"confirm":true}`。拒绝未知/重复JSON键、多余参数和超4KiB输入，不输出正文或凭据。

## 明确限制与继续范围

SQLite文件是可信本地存储，不声称任意文件篡改检测、加密/保留/容量运维已验收；HTTP仍有既有4MiB完整body上限，原生基线和worker放大未签生产容量。没有整体请求deadline、授权原子性或ABA版本。SECRET_KEY轮换/坏cursor/epoch变化整拒，不能自动重新基线。

负责人规则已使用独立0037原生事务内条件写，不用先GET再普通POST伪装未分配时原子添加；通用自动规则、配置公共HTTP/A消费、执行actor迁移治理、SQL字段完整事实历史、实际燃尽和其余高级规划/全B原要求仍需继续。当前45目标12 VERIFIED / 1 IN_PROGRESS / 32 TODO，历史102/main74，全B active。

## 本地验证检查点（2026-11-23）

最终36专项/3650全服务、类型和构建通过，0失败/skip；新增18规则相关测试，包含纯字段、事务回滚/CAS/双连接、UNKNOWN/显式确认及串行循环。真实原四scope新增6组验证循环、实际成员触发、默认/手动期/循环期、清空/移回、关闭/归档停用、撤权/恢复、旧行stale、native重启后独立worker和SQL提交后实际降权UNKNOWN；真实CLI配置/状态/只读确认通过。原native6组（10/10成功页严格解码）与内部消费4组重跑通过。

首实例在规则验收前Git建branch超时UNKNOWN，未重放；首次类型未收窄输入和正常写前观察竞争失败全部留存。没有重跑Go；复用clean0036，不新增patch/binary。四实例已退出、5080/4880空闲。证据见[独立冻结索引](evidence/r02-project-automation-fields-20261123-artifacts.csv)。该检查点不是负责人、通用自动化、SQL历史/燃尽或完整R02.4验收。
