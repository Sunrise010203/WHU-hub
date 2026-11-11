# B 候选包交付回执（2026-11-11）

## 固定交付物

本轮先完成用户确认的B第一项“整合A可接入版本”，不是全部四项或全B完成。候选包 **B-candidate-20261111.zip**，5,167,645字节（约4.93MiB），位于本任务 `.runtime/b-candidate-20261111-1794382994911/`。实际交付文件可转交，接收者无需访问作者磁盘；包中README、源码、差异、manifest及回执完整。

- 外层zip SHA256：`13c4a80cc28c6f663a89666070d6787e77d369aa0fe85723e95de3ea35e38d28`。
- 基线及当时远端main：`5ca8638cab18e066b8a6752b266d9da80f218c64`，fetch与直接远端核对一致，无新增main差异。
- 候选tree内容标识：`dc6f3075f6aa9577cefedec0275bfce641e8385c`；**不是提交SHA，不可据此要求远端checkout**，未提交/推送。
- 完整源码zip SHA256：`0941533b161e6aac2d9bbac1802d743e1d30652187f2bdbc601b572ebb0a3aae`。
- 完整二进制patch SHA256：`37555b83bd7b1b97bf30a4e414679439d389d9c8128b44e5c2a2f2b2ea9a5b3e`。

外层包含 `START-HERE.md`、`source.zip`（593文件）、`candidate.patch`、`manifest.json`、`CHECKSUMS.sha256`、`evidence/acceptance.json`、安装/审计/构建/服务及浏览器日志和13份明确选取的原生/OAuth报告；不含真实.env、运行数据库、Git目录/索引、node_modules、dist、Gitea二进制或原生配置。报告检查无凭据字段，原始隔离配置/数据库从未进入包。不将此前运行目录整包转交。

## 从包验证

1. 使用独立临时Git index从当前候选生成tree/archive/patch；实际HEAD、暂存区文件摘要不变，没有commit/branch/ref更新。候选源码在15:43（北京时间）冻结；本记录为之后的验收回执，不冒称已写入冻结源码。包外同样附有实际回执。
2. 新导出main目录 `git apply --check` 及实际apply成功；包含新增文件的593项内容逐文件与完整源码zip一致，不只验证tracked diff。
3. 从完整源码zip新解压，`npm ci --ignore-scripts` 独立安装225包，不使用原node_modules junction；Node26.10.0、npm11.19.1、Windows/Edge。
4. 该解压目录执行 `npm test` **695/695**，TypeScript/Vite构建通过。
5. 完整主浏览器 **200/200（3.5m）**；其退出后才运行课程/Pages **7/7（15.4s）**，均来自该解压目录的新dist。对应4802、4803/4804，没有复用或重启既有服务。
6. CODEOWNERS本轮全新Gitea原生3组观察、真正OAuth6组通过，仍仅GO单规则CODEOWNERS配置；签名写策略NO_GO。其它子批的原生/OAuth报告是保留原日期的历史分项，不能冒称新的全部UI联合业务闭环。
7. 最终外层zip再次解压：28个外层校验项、内层源码zip摘要和593文件摘要全部匹配。生成历史截图/JSON另外保存并只恢复9项已知生成文件；原工作区历史证据从未被本轮测试覆盖。测试结束4802/4803/4804/4810/4811无监听残留。

所有详细结果在随包 `evidence/acceptance.json`、日志、manifest及本地 `transfer-verification.json`；状态 **READY_FOR_A_INTEGRATION_REVIEW_NOT_PRODUCTION**。

## 未解决告警与职责

- 新依赖安装/审计发现既有锁文件3项moderate，0high/critical：`@fastify/static`通过 `glob/minimatch` 引入的取消/遍历及模式放大DoS告警，详见随包 `npm-audit.json`。未执行 `audit fix --force`、未静默升级；B后续最小升级和回归，C独立评估实际暴露面。不以测试全绿宣称告警已修复。
- 大部分新API没有新UI，A按 `docs/b-candidate-handoff-20261111.md` 及各能力契约接入；旧双模式/主题及管理功能保留。
- B继续负责工作台串行聚合/重复权限读取的测量和安全优化、遍历/通知覆盖契约、固定版本双角色真实业务闭环，以及实际Fork同步、审核草稿隔离、Release扩展和通知可靠投递等。不能都归为等待A/C。
- C独立验收运行/持久存储/备份恢复/代理缓存/实际Git-SSH-LFS下载/Agent隔离及安全；作者的包验证不代签。学校统一登录暂缓。
- 原工作区两份未跟踪文档保留未改，不停止/重置旧实例；本轮未修改真实.env或业务库，未提交/推送/合并/部署。
