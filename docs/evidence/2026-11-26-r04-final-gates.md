# R04 最后候选 A11 门禁与局部TEMP权限修正

2026-11-26，门户基线`187c9aa`，新ignored `.runtime/r04-final-gates-20261126`。不改产品、旧证据、47补丁、全局ACL或生产配置；[逐项矩阵](2026-11-26-r04-acceptance-matrix.md)保留完整A1–A12及未关闭项。R04.1仍IN_PROGRESS，全B goal active。

## 当前实际退出结果

| 命令/回执前缀 | 实际结果 |
| --- | --- |
| full-service | 标准`npm test`，**4474通过**，0 fail/skip/cancel，exit0 |
| portal-typecheck | 项目本地TypeScript CLI显式`--noEmit`（与`npx tsc --noEmit`同一安装版本、无下载），exit0 |
| portal-build | 标准`npm run build`，类型及Vite构建exit0；保留构建timing提示，不称零warning |
| browser-related | 原portal/security/management-writes三完整文件，**26通过**，0 fail/skip，exit0；隔离5496/独立空env/证据路径，不覆盖旧浏览器报告 |
| native-complete | 13完整包，12包通过，asymkey失败；190顶层/460通过事件，两个叶子`TestFromOpenSSH/rsa`、`ed25519`和父测试失败，0skip，**exit1** |
| private-temp | 只为新建本批`private/go-temp`设置受保护、仅当前用户继承FullControl的Windows目录ACL，读回核对规则/owner；exit0，不改默认TEMP或其它目录 |
| native-complete-private | **相同13完整包/相同源码/无skip过滤**，只把该子进程TEMP/TMP指向上述新目录：13包、191顶层/463通过事件、0 fail/skip，exit0 |
| native-build / native-metadata | 当前clean源码独立`-trimpath`/sqlite/sqlite_unlock_notify/CGO0构建与元数据exit0；新binary与既有冻结binary逐字SHA相同 |
| replay-and-identity | 从原base新index逐份check/apply47补丁，精确当前tree、clean源码、独立binary元数据/哈希及两次完整包结果，exit0 |

13个完整原生包：models/db、models/asymkey、models/auth、services/auth、services/auth/source/oauth2、routers/api/v1/user、routers/web/user/setting、其security包、routers/web/auth、modules/session、modelmigration/v29、modelmigration、services/user。463是包含子测试的通过事件，不当463个独立顶层测试；两次不相加成更多独立能力。

原生精确clean `ec26962358c0472fc31d22f5d5e5bbb82974d6e4`，tree `235ad87913864fafd7b8d7a485494d4f19e0036c`；新构建114624000字节、SHA256 `b421a17f2a37b22117f9b91217936b1647bc223d4332cf09fc8308f16c69ae8a`。47补丁及1718 static不改。独立构建不是启动/替换旧部署。

## 失败归因与边界

默认TEMP继承了OpenSSH拒绝的其它SID权限；完整原生包本轮仍实际复现UNPROTECTED PRIVATE KEY FILE，不因父基线相同就忽略。新受保护临时目录下，原测试真实调用ssh-keygen生成sshsig、原正常/错误公钥/篡改数据断言全部通过，未改ssh-keygen、测试文件、断言、PATH或产品处理。只改本轮子进程TEMP/TMP，无全局环境或ACL改动。

因此可以说**当前源码的13完整包在该受保护夹具环境通过**，不能说默认Windows环境或部署ACL已修复。原失败/命令/日志和临时目录SDDL私有保留。现有Windows临时SQLite清理file-in-use及审计unknown-actor日志仍保留，测试exit0不是无警告。

首个temp准备脚本在已存在的baseline private父目录上被New-Item拒绝，exit1且尚未改ACL。原脚本/失败说明保留，新脚本仅复用专属父目录并新建go-temp后继续，不改产品、不删除目录绕过保护。已有WSL只做只读uname/command核查，未发现Linux Node；本轮没有安装/部署Linux运行资源，也未据此宣称A8替换通过。

完整浏览器历史8失败/5条件skip、旧原生默认TEMP失败仍保留。当前26相关通过不把原完整浏览器变绿，不替代A12账户新UI/实体硬件/生产资源与非作者确认。

## 保全与出口

34旧R04索引3663制品、1097产品源及1718 static逐hash保全。无新的真实账号/OAuth/PAT材料；沿用最后双门户已捕获的271个实际私有值检查本批公开材料、文档及本批门户测试DB，零命中，防止无意携入旧凭据；不称对所有测试生成值或所有历史凭据做了完整审计。DB、临时夹具、SDDL不入公开索引，私有路径仅摘要。[SHA制品索引](r04-final-gates-20261126-artifacts.csv)定位ignored原件。

所有命令句柄已终结；本批浏览器服务5496最终无监听，不停止其它实例。没有真实账户业务写入、成功撤销重放或生产开关变化。

最后A11所列门禁具备当前证据，但A8 Windows活跃路径/inode替换仍未通过，任意缓存页bitrot即时检测不由meta故障代替；A12独立签收未完成。继续[矩阵下一步](2026-11-26-r04-acceptance-matrix.md)，不标R04.1 VERIFIED，不推main/部署启用生产，45目标保持 **12 VERIFIED / 2 IN_PROGRESS / 31 TODO**。
