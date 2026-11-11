# 上传固定SHA清单 F05 验证回执（2026-11-11）

范围为A独立审查交接F05（上传目录请求放大），不是总计划Fork F05。基线本地提交 `3520cb8`，独立分支 `codex/fixed-tree-snapshot-20261111`；上一批main候选PR7不等于本项已上main。本项尚未推送/合并或生产部署，全B未完成。

契约见 [固定提交上传清单](../backend-fixed-tree-snapshot.md)。`fixed-tree-snapshot-20261111/` 提供before/after原始样本、RED/专项/服务/构建/浏览器/课程日志、真正OAuth报告、源码SHA256和CHECKSUMS；资料可随Git读取，不只给作者本机路径。报告字节使用局部gitattributes保留，源码hash是测量当时的工作文件字节（不是Git tree或提交SHA，换行设置会影响字节hash）。

## RED、方案与安全边界

- 初始7项新测试全部RED，真实上传helper会请求101个门户tree，期望2；新接口不存在，各状态/结构测试失败，旧helper也没有拒绝新协议的不完整数据。原日志保留，未删除断言换取通过。
- 探查后选择复用已有adapter.snapshot的完整递归树，而非给100次目录请求各加“省略branches”参数或缓存授权。旧根tree只负责解析一次ref，随后固定SHA一次完整清单；无第二套Git真相源，无跨请求身份/权限缓存。
- 新只读API只投影commitSha/complete:true/entries，不输出函数、字节或branches。原生提交必须一致；显式truncated:false、整数total_count与完整返回条数一致、<1000项才能成功。畸形/截断/超限/重复/不同版本不返回entries。Demo补真实存在的目录项，保留目录冲突识别；不把空数组当完整清单。
- 开始/结束原生身份与repo核验，snapshot自身额外repo核验；返回前绑定会话对象/identity引用/id/login/expiry、repo ID/ownerID/login/name/visibility/read/write/admin。实际失权404、会话失效401、元数据变化409，无部分私有路径返回；旧tree、其它securityAccess语义及写入预算/未知回执规则不改。

## 100目录 / 300分支：原始计数对照

从 `3520cb8` 实际git archive独立导出before源码，复制同一新fixture/driver，在该目录用实际旧上传readSnapshot执行；没有以新代码重算before。after从本分支执行，相同fixture和benchmark脚本hash，各5个顺序样本，所有请求计数均稳定一致。

| 每份上传基线 | 之前 | 之后 |
|---|---:|---:|
|门户GET|101|2|
|原生GET合计|1010|17|
|分支列表分页GET|606|6|
|可变ref解析|1|1|
|原生repo授权|101|4|
|原生/user|101|3|
|原生固定commit|100|1|
|contents目录GET|101|1|
|递归Git tree GET|0|1|

场景含100目录各1文件，共200条；300分支每50条6页。之后仍保留一次旧根树10个GET，新fixed-tree独立7个GET（2身份、3repo、1commit、1tree）。没有100次目录HTTP读取后，由一次完整快照的仓库授权覆盖全部目录，不能说仍逐目录各发GET。轻量base/draft两份快照可能共4个门户请求。

矩阵为合成原生协议和合成OAuth交换，无注入延迟；原始ms仅记录本机模拟成本，不是实际网络提速百分比或生产SLA。100/300压力并非新Gitea实际创建了300个分支，不能混称真实规模测试。最终after源码hash再次匹配本分支产品文件。

## 验证结果

- **11项专项**：100/300请求计数、跨请求重新授权、严格query、截断/计数不一致/缺失证明、999允许/1000拒绝、畸形路径/条目/commit/repo、symlink/submodule类型保留且无blob读取、途中撤权/身份/ownerID/改名、logout及最终repo await竞态、上游500、前端拒绝不完整/不同SHA/重复/超限、分支前进后仍固定原SHA。
- **719/719服务测试**及TypeScript/Vite构建通过。初轮类型检查抓到一处新测试assert.rejects签名问题，改为Error谓词后全量通过；未放宽产品检查。Demo新增目录项后的既有AI/Agent/Pages等服务回归包含在719中。
- **真正OAuth6组**：新Gitea28.2.0、虚构私有库和两个账号；owner与read用户完整路径可读、无branches/contents/blob读取，实际撤权后整份拒绝且下次无缓存授权，实际改名409，注入truncated/count不一致422、上游500→502及新读取恢复、真实logout/旧cookie401。工作目录 `.runtime/phase2-isolated-1794394115305/`，scope `FIXED_TREE_REAL_OAUTH`，不是完整上传/PR/合并/通知业务流。
- **202/202主浏览器（4.2m）**，新增100目录单快照及拒绝/不完整保留草稿两项实际UI状态用例；两个旧虚构SHA transport fixture同步应答新接口，并保留/加强当前main而非旧draft的版本及回执断言。未把新协议缺路由当作“正常失败”放行。
- 主浏览器完全退出后才跑 **课程/Pages7/7（15.9s）**；最终TypeScript/Vite重验通过，阶段间无并行重建dist。浏览器为Demo/transport UI回归，真实OAuth为API验证，两者不冒称同一原生全业务联合验收。
- 预先保护94份历史证据，新产物独立保存，最后94份逐项SHA恢复一致；原checkout两份未跟踪文档仍在，真实.env/业务库/4484及3180旧服务未动。4860/4861、4870/4871/4872结束无监听残留。

## 剩余职责与限制

仅修复上传清单，旧代码浏览器按目录tree仍含分支枚举；不扩展999条上限，不进行无界分页或生产容量承诺。原生完整性是Gitea响应声明及数量/结构校验，不是另建Git对象证明系统。跨服务权限复核仍非原子，已下载清单不能撤回。

此前F04工作台本地改动和本项都尚未合并main。后续A交接F06通知覆盖/故障语义、F10查询/审计、依赖3项moderate告警和全B的实际Fork同步/审核草稿隔离/Release扩展/可靠通知及真实双角色全流程仍保留；学校统一登录继续暂缓，A/C独立签收和生产部署另列。
