# B 后续门禁回执：固定提交文件 Blame

## 结论与计数

**当前原生适配方案 NO_GO，Blame 产品后端未实现。** 本批新增完成子项0，累计仍28，不把四组门禁执行或增加拒绝路由算作已完成能力；F12和全B均未完成。

- 基线a71a633，分支 `codex/b-file-blame-20261112`。457b3a2保存设计/计划，a0c1afe保存验证器及边界说明。
- [已确认设计](../superpowers/specs/2026-11-12-file-blame-design.md)、[实施计划](../plans/2026-11-12-file-blame.md)、[能力限制与后续路线](../backend-file-blame.md)。用户批准的是先实测后适配，不是直接在门户执行Git或抓取HTML。
- 没有新增产品路由、开关、DTO、数据库、UI或OAuth scope。学校统一登录排除；仅本地提交，没有推送合main、部署或改真实配置/库/旧服务。

## 原生探测与对照

最终全新实例 `.runtime/phase2-isolated-1794464730421`；认证版本接口和Swagger均确认Gitea28.2.0。门禁四组完成，scope明确 `FILE_BLAME_NATIVE_ONLY`；使用虚构账号的scoped fixture token，**不是产品真实OAuth**。

1. 核对实际342个API路径和每个operationId/summary/description，未发现文件Blame/annotate行归属接口；完整API metadata原样保留。Git AnnotatedTag接口存在，但它是标签对象，不是文件逐行来源。
2. 虚构私库建立两个不同提交：旧正文 `first 中文\n\nlast`，新正文 `first 中文\nchanged\nlast\n`。read身份读取旧/新commit均200，contents均200且正文与不同blobSHA精确相同，证明两个固定版本真实存在并获授权。此夹具并不等于逐行来源验证。
3. 明确**未文档化候选** `/api/v1/repos/<owner>/<repo>/blame/history.txt?ref=<40hex>`：owner旧SHA、read旧SHA、read新SHA均text/plain 404。不能把它写成已知受支持接口；也不从单个候选404声称任何未知接口/未来版本均无Blame。
4. 归档后read读取旧文件仍200而候选仍404；恢复后真实移除read成员，原本可读的contents变404，候选亦404。候选本来就不存在，因此该404不是Blame授权正确的证明。fixture完成后的探测前后主refs一致；归档/成员操作仅作用于新虚构实例。

首个较窄的路径名探测 `.runtime/phase2-isolated-1794464495681` 四组完成NO_GO。随后加强到operation/annotation检索时，`.runtime/phase2-isolated-1794464607656` 将 `GetAnnotatedTag` 宽匹配为候选，脚本主动停止UNRESOLVED；独立查看原生schema，确认该操作仅返回tag对象后，改为准确词边界检索并保留完整目录，在全新实例重跑最终四组。初次成功/中间失败/最终报告及日志全部保留，不把失败报告改成成功。

## 未实施与验证边界

原生未提供可验证的逐行输出，无法证明固定提交下每行最后修改SHA、行号/空行/末尾换行完整性，也没有验证空文件、二进制/超限拒绝或Blame途中撤权/退出。因此Task 2的GO前提未满足，未实施产品API，也未以文件级提交历史替代逐行Blame。

最终验证器源下：

| 检查 | 本批结果 |
|---|---|
| 原生门禁 | 四组执行完成，NO_GO，不是产品PASS |
| 既有服务测试 | 842/842通过，新增业务测试0 |
| TypeScript/Vite构建、最终tsc | 通过 |
| server/src/shared/示例配置/依赖/测试等产品源对a71a633 | 完全未变 |
| Blame产品真实OAuth | NOT_RUN |
| 206主浏览器、7课程/Pages | NOT_RUN；不借用Wiki上批报告冒称重跑 |
| 新UI/生产验收 | 未实施/NOT_RUN |

最后一次目录匹配修正后重新执行完整842服务、构建及tsc；修正前同样通过的日志另存。没有现存产品行为变化，无需覆盖旧浏览器证据来制造Blame验收。

## 保全与交接

- 394份历史证据执行前/后只读SHA256一致，未覆盖或恢复旧报告。原两份他人文档SHA/mtime、node_modules junction及共享安装不变；当前static10.1.10，原共享static10.1.7。
- 4180/4480/4482/4606/4498测试监听均关闭，只读核对，不停止旧服务。原真实.env、库和安装目录没有变更。
- 原始目录 `file-blame-20261112/` 保留21份原始文件及SHA256SUMS，包括原生完整metadata/两份发现快照、成功失败日志、842服务/构建/tsc、394历史清单及核对、cleanup、404份最终受测源码指纹和验证状态。原始证据磁盘/index/HEAD摘要逐份核对，源码核对工作区受测字节；不保存真实token/密码/DB/app.ini。

下一步必须重新选择受支持的认证原生API/扩展，或单独设计鉴权与对象可达性、仓库映射、进程/网络/资源隔离完备的只读Git计算服务。升级或新服务不是当前方案的隐含授权；本批未实施。文件提交历史可另作任务，但不等价Blame。A/C独立签收及全B其它职责继续保留。
