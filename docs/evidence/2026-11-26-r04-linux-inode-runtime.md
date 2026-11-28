# R04 A8：Linux 活跃文件与父目录实际替换

2026-11-26，承接`494d395`，无产品代码、依赖或47补丁改动。新隔离运行材料位于ignored `.runtime/r04-linux-inode-runtime-20261126`，不是常驻部署或生产启用。[逐项出口矩阵](2026-11-26-r04-acceptance-matrix.md)汇总A1–A11；本页只补A8实际替换缺项。

## 平台与精确身份

- Ubuntu WSL2，kernel `6.6.87.2-microsoft-standard-WSL2`，普通uid1000；新专属目录`/home/sunrise/.codex-r04-portal-inode-20261126-ff2b40ff`为0700，主DB为0600/nlink1。`stat -f`的共同magic显示`ext2/ext3`，另以实际`findmnt -n -o FSTYPE -T`读回确认**ext4**，不改写原记录。
- 使用原已存在但不在PATH的Linux Node **v24.18.0**，SHA256 `41a74efb34cbde5c7632cdac0cf8bd1a14d0b8d73dc1e82755014d9a9ce70f5c`。没有安装/下载运行时或npm依赖，没有改全局PATH/ACL、创建服务或使用Docker。
- 同一clean原生源码`ec26962358c0472fc31d22f5d5e5bbb82974d6e4`，tree `235ad87913864fafd7b8d7a485494d4f19e0036c`；现有Windows Go离线交叉构建linux/amd64、CGO0、sqlite/sqlite_unlock_notify。Linux binary为111616160字节，SHA256 `91a142126e8cfec5d9838f392c9cf9fe84f8a979733929745bc5e595a4abc124`，**不是**冻结Windows binary `b421a17f…`。
- 现有esbuild0.28.2把未改动的`createApp`及七个完整账户测试文件编译成8个CJS制品；本地源bundle、npm包external，`import.meta.url`仅绑定制品URL，worker为API-only。未替换guard、SQLite驱动或认证响应。记录全部输入与输出SHA，复制已有73包/2917文件及1718 static；归档逐文件复核相符。不是以Linux制品替代标准Windows类型/构建门禁。

## 实际业务及故障结果

`verify-current-receipt.json`、`linux-run-current-receipt.json`均exit0，`summary.json`有**9个运行检查点**：

1. 新DB370，原生实际db-provider、普通双账号、两个独立Linux门户进程/Map/boot，真实原四scope/PKCE OAuth。先跨门户撤销一条目标一次，另有actor-A、active-B及另一账号-B控制组；4条目录/1终态/1次count1审计。
2. 在所有连接保持打开时，无业务变化事务后checkpoint，保存与健康主DB**字节完全相同且绑定/全部行一致**的合法副本。不是用空文件、坏DB或错绑定冒充替换。
3. 真实rename主DB到held：两门户及另一账号的`/me`和会话读取均503/`SESSION_DIRECTORY_UNAVAILABLE`，一次实际撤销也503，无新cookie、缺失文件不重建、原连接完整目录/审计不变。
4. 在原路径放入上述合法同字节副本，新inode **292120≠292076**，同样拒绝且不收养/修改副本。把观察到的副本移入专属private保存，恢复原inode；**不重新OAuth**，原有效凭据恢复200，原撤销目标仍401，审计不增。
5. 同样真实rename父目录，再新建原名0700父目录并放合法副本：新父inode **292124≠292075**、新主inode292125。缺失/替换阶段均同样503、不重建、不改业务。保存新父目录后恢复原父/主dev、ino、mode，控制组200、旧终态401。
6. 实际停止并重启两个门户，新PID/boot拒绝全部旧cookie，不能凭持久active记录重建凭据。三次新真实OAuth工作，旧终态与审计保持。总共7次登录；最终**7目录/1撤销/6未撤销记录/1次count1审计**，不把未撤销记录称在线设备。

Linux七个完整账户测试文件**53通过、0失败/skip/cancel，exit0**。复用同候选[最后标准门禁](2026-11-26-r04-final-gates.md)4474/类型/build/26相关浏览器及13完整原生包，不声称本批重跑。原生加两门户初次/重启共**5个持有进程句柄均exit0**；实际Linux `ss`及后续只读`/proc`专属cwd核对无遗留进程，4960–4962无监听。未关闭WSL或其它进程。

## 失败与纠正保留

- 初次构建已产生8个bundle，随后因现有node_modules junction的依赖根断言exit1；保留脚本/日志/回执，只纠正打包器对真实依赖根的识别，不覆盖bundle或改产品。
- 初次Linux验证器在原生启动前的空端口`net.connect`检查停在SYN-SENT；独立自HTTP探针200。首个停止助手因探针端口从4960推进到4961而只读断言失败，未执行kill。后续核对精确PID/cwd/argv、无子进程、原生0族/0应用，仅终止自建验证器；旧验证回执SIGTERM/总运行exit1保留在独立初次私有归档。当前改用真实内核`ss`检查监听/就绪，不伪造网络结果，不重放成功OAuth/撤销。
- 封存审计初版把WAL-mode合法副本反序列化进Python内存DB后读取失败；初版脚本与exit1说明保留。改为仅把归档字节复制到新ignored private文件，以`mode=ro&immutable=1`打开，完整比较副本/最终行及`integrity_check=ok`；未改活跃或归档DB，也未重跑业务。

## 封存、隐私与范围

保全35旧SHA索引/**3720**制品、**1097**产品源和原生clean身份、Windows binary与1718 static。公开[SHA索引](r04-linux-inode-runtime-20261126-artifacts.csv)只含可公开制品；初次与当前完整归档、DB、密码/INI/真实cookie及code/token原件仍ignored private，绝不force-add。当前归档363356160字节、SHA256 `dadab88e4c705fb57c6442138c7cc6a8c5619461c506876c0c5dce669142d040`；初次归档独立保留。

实际捕获**91个私有值**，原生敏感日志原件private、公开副本去敏。Linux端公开材料/10个门户DB文件零命中；封存再扫描新公开制品与暂存文档及常见编码形式零命中。不是所有潜在凭据或生产ACL审计。

本批补证**Linux ext4本机拓扑**的活跃路径/inode替换失败关闭，不把Windows EBUSY/EPERM改成通过。缓存schema损坏仍200的旧失败继续保留，已读meta页损坏503不代表任意bitrot即时检测；不签跨主机/NFS、实体硬件、HTTPS/黏性路由/生产DB ACL或灾备。A12独立签收仍未完成，完整B与后续目标继续执行，不推main、不启生产。
