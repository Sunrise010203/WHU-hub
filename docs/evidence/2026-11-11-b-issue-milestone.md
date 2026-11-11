# B 连续批次回执：里程碑生命周期与讨论内容编辑

## 交付范围

- 计划：`docs/plans/2026-11-11-b-issue-milestone.md`。基线26f45cb，分支codex/b-issue-milestone-20261111；cd194ab计划、1a46c4b里程碑后端、ea4ef79内容编辑及真实OAuth验证器。仅本地提交，不代表main已交付。
- Batch 1：新增默认关闭的里程碑管理快照、编辑和删除API。编辑仅title/description/dueDate，保留状态/计数；删除需明确confirmDetach，解除全部Issue/PR绑定，不删除讨论或Git refs。write且非归档、双revision预检、单派发/写后核对；删除必须在仍授权下获得原生精确404，403不能当已删除。
- Batch 2：新增独立默认关闭的Issue/同仓未合并PR内容快照和编辑API，仅传title/body。可读作者或write成员有权，read非作者拒绝；关闭Issue可编辑，跨Fork/已合并PR明确不支持。版本绑定文本/作者/状态/metadata/PR SHA，严格字段/UTF8字节与正文预算、CSRF/维护/私有缓存、撤权/单元状态复核。
- 两项均**非CAS、无原子并发保证**，请求需confirm/nonAtomic；派发后任何核对失败503未知，不自动重试/回滚。里程碑删除确认包含预检后并发新增绑定；内容编辑也可能触发原生提及/更新通知。需要原子保证的环境不得启用。详见`docs/backend-issue-milestone-lifecycle.md`。

## 原生门禁与测试先行

全新虚构Gitea 28.2.0最终原生四组通过，未使用真实业务实例：

1. 截止时间被归一为服务端日历日23:59:59+08:00，并不保持精确传入时刻；因此产品采用YYYY-MM-DD/null，不承诺精确UTC时刻。显式null和零时刻均实测清空，产品采用null。错误If-Match未阻止编辑，不能当CAS。
2. 非admin writer和降为read的作者可编辑Issue/PR，read非作者403；closed Issue可编辑，metadata和Git refs保持。原生PATCH成功201，门户核对后返回200。
3. 关闭Issue单元后原生GET404但PATCH仍201；关闭PR单元则两者404。门户在读取编辑快照及派发前独立要求对应单元显式开启，关闭422、状态缺失502，不能依赖原生隐藏读取来代替写授权。
4. 外库里程碑ID的GET/PATCH/DELETE均404且源对象不变；删除真实解除Issue及PR绑定，保留其它metadata和refs。

里程碑与内容接口先保存缺路由失败测试；新增单元保护先保存“预期422但旧实现200”的复现，再补保护变绿。最终共22项新增服务测试（10里程碑、12内容，含多情形循环），未将循环子情形叠加成测试总数。早期精确时刻假设失败和验证器正则多转义失败均保留，修正规范/验证器后重跑，不放宽权限或伪造日期保持。

## 真实 OAuth 与 UI/API 边界

最终新实例`.runtime/phase2-isolated-1794403514604`：精确原四scope、两个浏览器context、真实静态门户，无page.route/上游mock/业务表种行；七组通过：

1. owner编辑member的Issue/PR、非admin writer编辑owner的Issue；原始metadata和refs保持，旧revision409。
2. read作者编辑自己的Issue/PR及关闭Issue，read非作者不能取得快照或写入；read成员不能管理里程碑。
3. owner设置日历日期，writer用null清空；编辑closed里程碑不改变state，回读核对原生日期语义。
4. writer删除里程碑，缺少解绑确认400；两个绑定清空，其余文本/标签/负责人/refs及另一里程碑保留。
5. 禁用对应Issue/PR单元后门户PATCH422，恢复后标题未被修改。
6. 既有桌面Issue/375px PR详情显示新标题和Markdown；移动页无横向溢出，危险审核入口仍不可用。两张截图已查看；它们仅证明上述详情呈现，不将截图中的其它异步加载区域当作已验收。
7. 实际撤权后即便作者也404、刷新UI清除私有内容，退出401，无pageerror。只读验证十条持久ID-only审计（六次内容、三次里程碑编辑、一次删除），不存自由文本。

**没有新增编辑/管理UI，API-only后端不能称完整产品UI验收。** 六组的早期OAuth报告是单元保护前版本，单独保留，不替代最终七组。未执行安全审核提交成功、实际合并、模型/扫描/Runner或项目执行。

## 完整回归、证据与环境保全

- 最终完整服务785通过（基线763），TypeScript/Vite构建通过；源码不再修改后206主浏览器（3.5分钟），再7课程/Pages（34.7秒）严格串行通过。主浏览器为既有demo/mock回归，不能替代上述真实OAuth。
- 历史237份证据先备份，本次browser/campus报告另存，然后全部逐字节恢复。测试端口4180/4480/4482/4599/4496均无监听；原两文档SHA256和mtime不变，junction目标仍本工作区隔离安装，原共享static仍10.1.7、当前10.1.10。
- 首次只读清理校验器将ConvertFrom-Json自动生成的DateTime再次转字符串，丢失小数秒，误报mtime变化。保存失败JSON后使用DateKind String保留原时间精度，精确ticks与SHA256均匹配；没有改写原文档时间或杀服务。
- 原始证据在`docs/evidence/b-issue-milestone-20261111/`：37份日志/JSON/截图/源指纹及SHA256SUMS，385份最终源码/测试/示例配置指纹。原字节由.gitattributes保护，摘要逐一核对磁盘和Git blob；不含凭据、数据库、安装目录或真实.env。

## 仍未完成

安全审核草稿原子隔离仍NO_GO；实际Fork同步、Projects、Issue模板/关联/批量/高级治理、Release管理UI/附件/发布隔离、可靠通知等仍在B总台账。跨Fork/已合并PR内容未支持；F06/F08及B全量未结项，A/C非作者评审与产品验收不由作者测试替代。学校统一登录排除。

未推送、合main、部署或打开真实写开关；真实.env、业务库、旧服务、原共享安装和他人文档不动。
