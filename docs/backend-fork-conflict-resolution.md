# 明确冲突选择写回来源Fork（R01.5，完整有界历史/父链）

> 共享父链随后由`3d58644`提供给同步与Fork生命周期两个真实调用者，当前21源冻结不变；新长历史9/旧同步10/冲突10及全部旧相邻/完整链30 passed、3212服务/304相关通过，66新制品与8a6ca28旧冻结均见[R01唯一摘要](evidence/2026-11-17-r01.md)。生命周期扩展不代表完整R01.6。

独立`WEB_FORK_CONFLICT_RESOLUTION_ENABLED`默认关闭，原四scope，不改生产配置、依赖、审核或合并限制。复用R01.1当前用户授权、完整对象预算、隔离bare与一次精确旧head lease；跨库为本人个人Fork和已证实的上游祖先父链（最多16个中间仓库，均需当前read和身份/权限/parent终检），另支持同仓库不同base/source分支与当前write非owner。独立开关不要求同时启用普通同步API，不放宽普通同步的同库拒绝。`f9a9612`旧冻结/69制品保留，`8a6ca28`完整有界历史/父链扩展已本地冻结验收（3200服务、292相关、新OAuth9与旧相邻/完整链30 passed，16源指纹一致）；本地验收不等于生产签收，以[R01唯一摘要](evidence/2026-11-17-r01.md)为准。

## 接口与确认

根路径`/api/portal/v1/repos/:id/forks/:forkId`：

保留Fork路径/字段命名；同仓库场景`:forkId=:id`，`upstreamBranch/upstream`是base分支，`forkBranch/fork`是来源分支，不把同仓库伪称真实Fork。必须是不同且非大小写别名的分支；来源仓库当前write、两端当前read，非空非归档；相同分支/大小写别名400，普通同步仍拒绝相同repo ID。

- `GET /conflicts?upstreamBranch=...&upstream=<SHA>&forkBranch=...&fork=<SHA>`：严格四参数，双完整小写非零SHA，拒绝重复/额外参数和正文。仅在确实存在冲突时返回`state:conflict`及完整`conflicts`，**没有可发布marker tree**。无冲突422 `FORK_CONFLICT_NOT_PRESENT`。
- `POST /conflict-plan`：仅四选择字段与`resolutions`；不写原生仓库，只计算完整明确决策的候选树、`operation:conflict-resolution`、`resolutionHash`和独立`revision`。POST亦受维护模式保护。
- `POST /conflict-resolution`：重复同五字段，加`expectedRevision`、`confirm:true`、`nonAtomic:true`、`confirmHistoryRetained:true`、`confirmPullPublication:true`。只有专用候选revision可用，GET冲突revision、普通同步preview均不可用于该发布。读取、候选及结果均明确`pullPublicationPossible:true`；返回原双端ID/head、新commit/tree、`method:conflict-resolution`、`resolutionHash`和非原子/历史副本保留事实。

一个冲突`{path,base?,fork?,upstream?}`。存在的阶段对象`{mode,sha,contentBase64?}`；普通/可执行文件及符号链接都是原字节base64，gitlink只给固定对象编号，不获取或运行子模块。base是Git三方计算的阶段1，可能是虚拟合并基，而非某个单独共同提交。缺失阶段不伪造空文件。

`resolutions`必须恰好覆盖每个冲突路径一次，路径不规范化；不允许修改非冲突文件、额外路径/字段/作者/URL/凭据：

```json
[
  {"path":"file.txt","action":"content","mode":"100644","contentBase64":"ZXhwbGljaXQK"},
  {"path":"binary.bin","action":"upstream"},
  {"path":"obsolete.txt","action":"delete"}
]
```

`action`仅base/fork/upstream/delete/content；前四种仅path/action两字段，选择的阶段必须存在。content必须显式100644或100755和规范base64（允许空文件）；不接收新symlink/gitlink目标、任意SHA或自动选边。已有symlink/gitlink可明确选择原阶段，始终是惰性对象。

## 对象、版本与写入

1. 完整授权和固定ref fetch沿用[同步契约](backend-fork-sync-write.md)，同仓库以当前write授权而不限制个人owner。Git内置文本合并，禁止rename/renormalize和提交属性的union/custom driver/filter/encoding干预。无checkout、客户端hooks或项目代码执行；原生服务保护钩子仍有效。
2. 仅在已证实冲突后读取Git的完整NUL分隔三阶段记录。内部marker tree从不作为候选返回；以全部明确决策替换所有冲突路径，候选树逐条核对完整路径/mode/SHA，非冲突自动合并结果必须保全。
3. 候选revision绑定R01.1完整当前身份/token/精确grant/双仓身份、创建时间、权限/双分支head/方向/候选树，另外绑定规范排序后的**完整决策**。即使两种决策得同一tree，也不能互换已确认意图。
4. 发布先重新算专用候选，再由原同步发布器独立重复授权/计算/终检及原revision比较，创建双父正常child（第一父旧来源、第二父选定base），仅向来源分支一次精确旧head lease。不直接更新选定base分支/其它heads/tags，不调用旧compare或代办PR审核/合并。**已有原生PR会正常更新内部ref并导入来源对象，令目标读者可读来源提交/内容**；独立发布确认不可省略。接口不枚举所有既有PR，也不承诺原生对象通道的双仓隔离；它是来源分支操作，不是PR状态事务。临时库清理后再次核对双方授权与head，失权时不释放已解码冲突字节或成功结果。
5. `fork.conflict.started/completed/uncertain`审计仅ID/SHA/意图摘要/revision；不写路径、正文、base64内容、URL或令牌。继承固定原actor归属、保护拒绝和临时库清理失败语义。

主要错误：无效输入400、会话401、失权404、拒绝/过期409 `FORK_CONFLICT_REJECTED/CHANGED`；超预算413，当前关系不支持/无冲突422；不完整对象/运行时错误沿用同步错误。派发不明、已应用后撤权/目标降权/对象不符、审计或派发后清理失败，503 **`FORK_CONFLICT_UNCERTAIN`**：只能只读核对来源分支，禁止自动重试/回滚/删除补偿。

## 明确预算与范围

输入每端完整选定分支filtered fetch，无固定depth；完整联合父图≤4096提交且总对象仍≤4096，单blob≤65536、输入对象≤8MiB，不以shallow/缺失对象猜测合并或跳过中间历史来凑预算。最多32冲突，全部阶段blob原字节合计≤512KiB；明确新content每个≤65536、总和≤256KiB，请求上限512KiB。完整候选最多4096叶项；不截断后返回部分集。Git60秒生命周期、单命令30秒/2MiB输出限制不是pack/磁盘总额或整个HTTP deadline；完整fetch后才校验对象预算，候选重算可能有多次隔离生命周期，生产容量/资源由C另验。

目录/文件冲突可能包含Git生成的实际暂存路径；必须对显示的路径明确处理，不猜测原名、不静默删除非冲突目录、不自动更名。路径必须有效UTF-8，拒绝控制字符、穿越、反斜杠及`.git`路径组件；不宣称任意历史路径或所有原生merge策略兼容。

本接口内完整有界历史/间接父链及同步中的来源删除/重写已验；R01.6其它贡献入口/可靠内容并发、R01.2审核隔离、R01.3完整线程/suggestion、R01.4草稿转换仍未完成。无前端实现、A/C非作者/生产签收或部署启用。显式导入/既有PR发布的内容与历史是持久副本，源后续撤权不能擦除；未知结果保留提交，不因新API承诺安全擦除。
