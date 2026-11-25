# R04.1 门户真实物理目录故障局部证据

2026-11-25 运行、2026-11-26 核对封存。接续 A8；**不是任意磁盘损坏检测、完整 A8/R04.1/A11/A12 或生产签收**。本批无产品源码修复。

## 候选与隔离

- 门户基线 `86b46c0`；native 仍 clean `37a5bab8d2fbc6970cc3c1408b93e1da902ba449` /45补丁。逐 hash 复用冻结 binary `d089bcb63722d3c6af7afd41b062882d72aee41f72b6e5742e921aaeca5eec76` 与1718项 static，不冒称重新构建。
- 新原生 DB370/普通双账号、真实本人原生 OAuth app；两个独立门户 OS 进程、独立 Map/boot，共享新私有 SQLite。原生 db provider。四次门户 OAuth 均精确原四 scope、PKCE S256、真实 native authorize/grant/token/currentUser；非 mock 或手写目录行。
- 建立 actor-A、target-B、other-B 三个登录；真实跨进程撤销 target 后，再独立登录 active-B。故障前4条目录记录、1条 revoked、1条 count1 成功撤销审计。其它成功写入不盲重放。
- 仅新 ignored `.runtime/r04-portal-physical-faults-20261125`。localhost HTTP/non-Secure cookie、SSH/注册/Actions关闭，无外部资源/scope/生产变化。

## 实际物理操作与 HTTP 结果

| 场景 | 真实结果和准确范围 |
| --- | --- |
| 活跃硬链接别名 | 对正在使用的主文件实际创建硬链接，nlink1→2；两门户及另一账号的 `/me`、sessions 共6次读均503/`SESSION_DIRECTORY_UNAVAILABLE`，一次实际撤销亦503，无 Set-Cookie。外部只读确认记录/终态/审计完全不变 |
| 别名恢复 | 只移除本脚本创建的别名；原 dev/ino/nlink 完全恢复。原 actor/active/other 的受保护 profile 均200，原 revoked target 仍401，另一会话只读看到 revoked；没有用重新登录掩盖凭据丢失 |
| 主文件 rename | Windows 实际返回 EBUSY，未发生移动；同一文件和全部身份/终态保持。**不是 live missing-path/inode replacement 通过** |
| 父目录 rename | Windows 实际返回 EPERM，未发生移动；不强制关闭句柄或绕过保护。**不是父目录替换通过** |
| 首次 schema 页字节损坏 | 外部 SQLite 无业务变化提交/checkpoint 后，实际将主文件 offset100 的 sqlite_schema btree type13改0。原门户 `/me` 仍200/user存在、无 Set-Cookie，未达到503断言，`verify-bytes` exit1；已编译 schema/合法页缓存没有在该读中观察此损坏。此结果完整保留，不宣称即时任意 bitrot 检测 |
| 实际证明页损坏 | 原 inode 上只恢复首个注入字节，并逐字节证明主文件恢复原物理快照、记录/审计与原状态相同；再由真实外部 SQLite 无业务变化提交/checkpoint，使后续证明读取重载。查询实际 meta rootpage2/page-size4096，将 offset4096 的 btree type13改0；不是包装驱动错误或生成 HTTP 响应 |
| 证明读取失败关闭 | 上述实际 meta 页损坏后，两个门户的 actor/active/other 共6次读及一次实际撤销均503/固定目录错误、无 Set-Cookie；独立真实 SQLite 读 meta 得到 SQLITE_CORRUPT/errcode11。主文件其余每个字节不变；故障不触发数据库重建、业务重派或凭据恢复 |
| 损坏目录重启 | 正常停止两个门户；分别真实启动原 worker/createApp，均在 ready/listen 前以exit1/`SESSION_DIRECTORY_UNAVAILABLE`拒绝启动。损坏主文件 hash 不变；未把坏目录当空白初始化、未恢复 DB 或删文件重试 |

最终损坏主文件24576字节、SHA256 `94c55b4afd31b4bbe827adc4bd16894fc54027604677bba7c966119f5af5d8ba`。五份健康/损坏快照及原始异常仅在 private；最终只有原主文件，无遗留别名、rename目标或 sidecar。健康快照只用于只读核对，不拿它覆盖最后的损坏目录。

本批证明**实际被 SQLite 证明读取发现的损坏**能够失败关闭，不证明未读/已缓存页的连续磁盘完整性扫描。首轮200没有证实撤销复活或错误身份授权，也不是任意损坏门禁通过；缓存下的检测延迟是明确限制。若运行要求是即时任意页 bitrot 检测，当前证据不足，不能以本批替代该要求或 C 的存储/完整性签收。

## 退出结果、失败与保全

- `prepare-native` exit1：bootstrap 已复制 binary，后续 COPYFILE_EXCL 正确拒绝覆盖 EEXIST；紧随的 `init-native` 因尚未创建 credentials 而 ENOENT/exit1。两份原始失败保留。续行先核对已有 binary/metadata/identity 后只创建新 fixture，不删文件绕过；`prepare-native-continued`、`init-native-continued` 均exit0。后续外部命令加退出码门禁。
- `verify-topology` exit0；`verify-bytes` exit1（上述真实200≠503）；`verify-proof-page`、`verify-corrupt-restart` exit0。首轮不是产品有效安全 RED，不为追求全绿添加逐请求整库哈希或放宽原断言。
- 当前候选6个完整门户测试文件：`account-session-path.test.ts`、`account-session-store.test.ts`、`account-session.test.ts`、`account-shared-session.test.ts`、`account.test.ts`、`account-http.test.ts`，**50/50通过、0 fail/skip、exit0**。不是最后全服务/浏览器门禁。
- 同一 clean native 的4个完整 Go 包 `models/auth`、`services/auth`、`modules/session`、`services/auth/source/oauth2`：99顶层/263 pass事件、0 fail、exit0。无产品变更，未新增声称 fmt/lint/build/补丁重放。
- 20份旧 R04 索引/1742个唯一制品逐 hash 保全；1096个产品源不变。31个实际捕获的 cookie/CSRF/password/client-secret 等值对最终79份公开材料、实际损坏目录及5份私有门户快照扫描零命中；未捕获的内存 access token 不声称逐字扫描。
- 新 native 日志中实际 code/state 命中后，原日志完整保存 private，仅公开副本按捕获值去敏；不称产品日志本来无敏感值。配置/DB/凭据/完整 HTTP 回调/raw日志不进 Git。[SHA256制品索引](r04-portal-physical-faults-20261125-artifacts.csv)。
- 两个门户正常exit0停止；两个损坏启动为预期exit1；仅终止所持有 native 子进程。最终4860/4861/4862不监听。旧 runtime/部署未操作。

## 接续门禁

A8 新增真实硬链接拓扑与已读 meta 页物理损坏/拒绝重启证据；Windows live pathname/inode replacement仍未通过，COMMIT未知的内核驱动注入与旧真实HTTP丢响应保持不同范围。完整 A8 不提前签收。

下一步 A1当前候选完整字段/key链、最后 A2/A3/A9 与相邻 Projects/Issue/PR/文件/组织链、最后 A10/A11全量及A12交接；原浏览器8项失败/5项条件跳过仍在范围。45目标仍 **12 VERIFIED / 2 IN_PROGRESS / 31 TODO**，全B goal active。仅本地检查点，不同步main、不生产部署/启用、不代签A/C。
