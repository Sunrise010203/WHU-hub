# R04.1 原生 OAuth source 真实轮换局部证据

2026-11-25。补 A5/A6 普通已认证轮换的**真实产品消费者**缺口；非完整 A6、R04.1、全 B 或生产签收。本批无产品源码修改。

## 候选与隔离

- 门户基线 `f744c8a`；native 仍 clean `37a5bab8d2fbc6970cc3c1408b93e1da902ba449`、45 补丁。逐 hash 复用冻结 binary `d089bcb63722d3c6af7afd41b062882d72aee41f72b6e5742e921aaeca5eec76` 和 1718 项 static，未冒称重新构建或全补丁重放。
- 全新 db/file 两份 SQLite DB370，分别运行两个原生进程，队列/index 按进程隔离；4860/4861 顺序复用，没占用或替换旧部署。各两个普通非管理员 fixture 账号，独立 Chromium 上下文通过原生页面密码登录。
- 每份 fixture 由普通 owner 原生应用表单创建真实 confidential OAuth app；CLI 仅配置隔离 Gitea source。使用自身真实原生 authorize/grant/token/profile 服务与 callback，**非 mock IdP**。两种 provider 均实际完成 source 绑定和独立登录。
- scope 精确为 `write:user write:repository write:issue read:organization`；无学校身份/新增 scope/外部 IdP/SSH/注册/Actions/生产资源变化。localhost HTTP、非 Secure cookie 仅测试配置；自托管同一 native 的 provider/RP 不等于独立企业 IdP 或 C 的 HTTPS 签收。

## 两种 provider 均实测通过

| 步骤 | 观察与断言 |
| --- | --- |
| 普通双账号 | 原生页面登录后，两个进程均接受本人会话；所有 fixture 用户 `is_admin=0` |
| 已认证 source callout | 真实 `/user/oauth2/r04local` 返回 307，实际走 gothic Save → RegenerateSession；同一管理 ID/family，generation 1→2，未新建 family，浏览器 cookie 确实更换 |
| 轮换后凭据 | 轮换前完整 cookie 在两个进程均 303→login；新 cookie 和其它账号在两个进程均 200。此批密码登录**未勾选 remember**，不拿此结果替代 remember 的独立恢复/竞态证据 |
| 完整绑定 | 真实授权/同意和服务端 code exchange/profile/callback 后 303→security；产生一条本人 external link，family 数不增加，保持轮换后的身份 |
| 独立 source 登录 | 新上下文的原生登录页有 source 入口，真实 callout 时不登记 family；provider 在已认证 owner 上下文批准后，原新上下文完成真实 callback，只新建一个本人 generation1 family；双进程均接受。不是复制 provider cookie或手写 proof |
| 跨进程撤销 | 独立 source 登录族实际 POST 撤销原轮换族，303；旧轮换前后 cookie 均拒绝，source 新登录及其它账号保持。每份 DB 恰一条 count1 撤销审计 |
| 实际重启 | 两个 Web 进程均停止再启动同一 binary；原族终态/旧 cookie 拒绝、新 source 登录及控制账号 200 均保持。最终仅停止本脚本持有的进程 |

最终 db 共5族/1撤销，file 共3族/1撤销。db 首轮观测失败前已完成的两个密码登录族保留；续行明确创建新的独立登录，未谎称所有 owner 族均已撤销。真实绑定/授权/成功撤销没有盲重放。

## 验证、失败与原件

- `verify-db` exit1：验证脚本误查 `user_session_event.actor_id`（实际 `user_id`）；错误处理再次读同列，遮盖首错。首轮脚本/私有异常/退出日志、已登录族和进程停止回执保留。仅修正观测查询，未改产品或删除断言；续行选择最新已知族，不复用错误的 first-family 假设。
- `verify-db-continued`、`verify-file` 均 exit0，各6组真实行为断言。Chromium `153.0.8010.12`；注册的 callback 由实际 HTTP 客户端跟随，页面密码由真实浏览器完成，不冒称所有 source 交互均为 UI 点击。
- 同一 clean 候选四个**完整** Go 包 `models/auth`、`services/auth`、`modules/session`、`services/auth/source/oauth2`：99 顶层测试/263 pass 事件、0 fail、exit0，无筛选测试名。未重跑 fmt/lint/build，因为本批无产品修改；不冒称最后 A11 全量门禁。
- 19 份旧 R04 索引/1665 个唯一制品逐 hash 保全；1096 个产品源文件不变。新 DB、配置、密码、cookie、client secret 和完整回调只在 ignored runtime/private。
- 首次实际凭据扫描发现两个新 Web 日志含 code/state，**不是产品无泄漏证明**。原日志完整保存到 private，公开副本仅遮盖实际敏感值；28 个捕获私有值扫描70份当时公开材料零命中，最终追加材料另有 `public-credential-check.json` 复核。私有原件只记录 SHA256/位置，不收进 Git。
- `.runtime/r04-oauth-source-runtime-20261125` 保存日志/receipt/脚本/终态；[SHA256 制品索引](r04-oauth-source-runtime-20261125-artifacts.csv)。4860/4861/4862 最后均不监听。

## 边界与下一步

本批消除了“普通轮换仅 helper”的指定缺口，但不证明同一 challenge 的网络并发、独立企业 source/停用治理、所有 provider、历史 binary/schema 升级或硬件 WebAuthn。A1 当前候选/key 协议、A8 实际损坏/路径故障，最后 A2/A3/A9 和 A10/A11 完整回归及 A12 独立交接仍待；Windows EBUSY、COMMIT 注入与实际丢 HTTP 响应的旧证据边界不变。

45 项保持 **12 VERIFIED / 2 IN_PROGRESS / 31 TODO**；全 B goal active。仅本地检查点，不同步 main、不部署/启用生产、不代签 A/C；阶段完整验收后才执行既有正常同步授权。
