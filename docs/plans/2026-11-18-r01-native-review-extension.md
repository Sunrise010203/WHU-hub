# R01 原生审核隔离扩展实施清单

**Goal:** 在获准的独立本地原生副本中补足安全审核提交及固定完整head的原生保证，随后通过门户真实OAuth与保护合并验收；不以本地原生原语替代完整R01.2交付。

**Architecture:** 用户于2026-11-18授权获取对应Gitea源码及独立本地扩展，未授权替换现有实例、push/合main或部署生产。复用原生Review/Comment及事务，不建立门户“官方审核”表。已提交审核必须新建独立ID、只关联此次明确载荷，绝不查询或发布已有PENDING；完整commit SHA不可自动改绑，保护审核计数须在原生渠道排除不匹配的新head，不能仅靠门户预读。

**Tech Stack:** 对应源码`829b49c1ae96015e345f9d2a0eb1ea7acd5f31e1`、Go/XORM/SQLite、原生路由与既有TypeScript/OAuth验证。单人串行，按executing-plans执行；不使用子代理，不新增OAuth scope。既有审核flag保持NO_GO，直至独立扩展的真实验收通过。

## 1. 对应源码与隔离基线

- 获取精确commit而非最新版本；核对GitHub commit/tree及全部源码Git blob。源码只放忽略的`.runtime/native-gitea-source/829b49c1ae96/`，外层Git后续仅收最小补丁、复现工具、短摘要/索引，不提交整个原生仓库或构建缓存。
- 阅读原生AGENTS、构建/测试/后端规范并执行`make help`。原始二进制只读SHA保持，构建输出使用独立名称/目录，测试仅新虚构库及独立端口。不连接现有原生数据库，不在原库执行迁移。
- 源码要求Go1.27/toolchain1.27.2，当前没有Go；从官方metadata核对SHA后仅在忽略目录解包Go1.27.4，不安装系统服务或改系统PATH，保留工具链差异而不冒称逐字节重现原二进制。go.mod/go.sum不因本批随意更新。
- 先跑原生受影响包基线；依赖下载、Windows路径/编码或测试环境故障保留原始输出，不把未运行的测试记为通过。

## 2. 原生隔离模型与服务（先RED）

**候选涉及：** `models/issues/review.go`、`models/issues/review_test.go`、`services/pull/review.go`及其测试；原生保护计数在`models/issues/pull.go`，必要schema迁移使用原生migration机制。具体补丁以源码审查后最小实现为准。

1. 原生数据库RED：同actor已有含隐藏行的PENDING，创建独立已提交审核后旧review及所有旧行逐字段不变；新ID、正文、行集合、完整commit必须准确。重复/并发提交可创建明确独立的新review，但绝不复用或发布旧PENDING；不声称持久请求幂等。
2. 正文或任一行失败必须整体回滚，不能留下部分已提交review/评论。PENDING、未知事件、无效完整SHA及不合法范围应在派发前拒绝；审核请求的正常清理、官方审核资格与通知沿原生逻辑，通知不能包含旧隐藏内容。
3. 固定head必须在原生服务验证，且存储后绝不自动改绑。新head的保护计数须核对准确commit；同树不同SHA亦不默认为已审核新head。旧语义兼容与新保证分开，不能通过修改原有保护规则/放开force来通过测试。
4. 实现后重跑上述RED、旧review/保护相关原生包；`make fmt`、所改Go lint、若改API则`make generate-swagger`。格式化只保留本批文件差异，不顺手重排整个原生树。

## 3. 原生API、隔离实例及门户验收

- 单次隔离提交须显式能力/契约，与旧集合提交区分，支持准确事件/正文/此次行载荷/完整固定head；不能在旧原生上因忽略字段而误调用不安全路径。原生归档、PR状态、作者/角色、私有双仓权限仍真实验证。
- 新虚构原生实例通过隐藏草稿隔离、完整head推进（含同树新SHA）、错误actor/PR、权限撤销、保护阻止旧审核及全新独立审核后合并；旧门禁的失败证据不覆盖。只有此处真实通过，才设计并接通门户默认关闭入口。
- 门户继续绑定actor/token/grant/origin、完整父链/仓库incarnation/PR原生ID/分支/SHA和此次内容，CSRF/维护/会话守卫不绕过。一次派发后异常保留未知，不重发、删除或回滚审核作为补偿。
- 最终类型/服务/构建、受影响真实OAuth、旧相邻链及完整贡献链通过，再更新唯一R01摘要/45目标状态；本批原生源码定位、工具下载和中间原语不计完成业务。

## 后续仍保留

审核原生扩展完成后继续R01.3可信线程/多行/suggestion、R01.4独立draft及R01.6跨通道可靠title/body CAS，不用本批替它们结项，不提前转R02或声明B完成。生产、A/C独立评审和发布批准仍另列。

## 执行检查点（2026-11-18）

- 原生模型`f77372b`与外层`2dbc87a`保留；对应源码、独立工具链、原生迁移/模型与首批5包已验证，29原始制品不改。
- 原生`5fe9f2e`补服务及`GET/POST …/reviews/isolated`，准确契约见[0002补丁说明](../../ops/gitea-extensions/review-isolation/README.md)：必填完整`commit_id/base_commit_id`、明确事件与单行集合、严格JSON、固定两侧patch/blame、隐藏PENDING完全不碰、失败整单回滚及提交后通知。9包323测试事件、6组原生API/旧链19事件、fmt/Swagger/Linux lint/独立编译通过，33新制品见[R01唯一摘要](../evidence/2026-11-17-r01.md)。这是步骤2与步骤3的原生API部分，不是完整步骤3签收。
- 接下来先把合并实际clone选定的tracking SHA与新绑定审核的保护判断打通，明确原生force/auto既有政策边界；再补更多跨通道状态/权限/重定向并发及全新独立实例验收，然后接门户默认关闭入口与真实OAuth。当前首尾ref检查不是Git/DB原子事务，API无持久幂等、通知无outbox，不得放开旧NO_GO。原二进制/56门户源不变，不push/合main/部署/生产启用，45目标及98/main74不加数。
- 后续原生`5858f68`为`RequiredApprovals`补实际tracking SHA的两阶段检查、明确force与auto策略，并清理拒绝合并的意图；同树新head/滞后PR ref及空PR意图错误均先RED后修复。不是完整合并保护或R01.2签收：下一步仍须补CODEOWNERS独立消费的固定输入/绑定筛选，继续跨通道PR状态/权限/重定向验证，再在全新独立候选实例证明真正保护合并，最后接门户OAuth。见[0003边界](../../ops/gitea-extensions/review-isolation/README.md)。
- `5858f68`冻结已通过13包编译/12包测试（258顶层、488通过事件，无测试跳过）、7组原生API/旧链20事件、fmt/Swagger/Linux lint及独立编译/版本检查；27新制品、旧29/33制品和56门户源不变。`services/automerge`无测试文件不计执行测试；原生测试仅虚构SQLite/PAT，正向到推送前哨兵，不是独立实例成功合并或门户OAuth。保持R01.2 IN_PROGRESS/旧NO_GO及所有目标计数不变。
- `7042628`继续补CODEOWNERS独立门槛：临时库original_base规则/固定base-head diff及tracking SHA绑定审核，抓取后与推送前检查；最新审核优先且非official/未绑定/stale及force/auto政策保留。13包编译/12包262顶层501事件、13组API旧链34事件及fmt/Swagger不变/Linux lint/独立编译通过；首次证明测试框架内实际Git hook保护合并及隐藏草稿不变。新[0004与证据](../../ops/gitea-extensions/review-isolation/README.md)不能替代standalone实例/门户OAuth；旧29/33/27制品、原exe和56门户源不变，Windows占用清理警告保留。接下来仍先补实际选定head的其它保护、更多跨通道状态/权限/重定向及清理失败恢复安全，再独立实例及门户集成；不转R02刷切片、不结项或加数、不push/合main/部署/启用。
- `69d1d17`补状态门槛的实际tracking SHA/目标仓库消费，抓取后及推送前检查；required scoped workflow、glob/最新状态/skipped及force/auto原生策略保留。先RED后修，13包编译/12包268顶层517事件、fmt/Linux lint通过；原生API已验证意图阶段状态变坏拒绝并清理、发布新成功状态后真实hook合并。API/schema、Swagger和依赖不改，不把状态context绑定当可信发布者交付。仍继续其余最终保护、PR状态/权限/重定向交错与DB清理失败恢复，再standalone实例和门户OAuth；旧NO_GO/业务目标计数不变，不push/合main/部署/启用。
- `69d1d17`最终clean-commit独立构建及16组API/旧链43事件冻结通过，涵盖Fork/AGit自动合并，21制品/顺序重放和完整失败保留；测试hook别名已删、3003无监听，Windows占用清理警告仍在。旧29/33/27/28制品、原exe与56门户源不变。下一批优先验证DB清理失败的意图恢复及其它最终保护，随后跨通道状态/权限/重定向与独立实例，不把本地测试成功当完整R01.2签收或提前转R02。
- `d448668`增加意图original_base持久证明和v359本地候选迁移，清理PR/auto失败及内存回滚后空PR不误恢复，旧可达但无证明的意图保守报错；无意图手工检测保留。13包编译/12包273顶层528事件、最终clean候选18组51事件及另进程手工检测1组1事件、fmt/Linux lint/独立构建通过，28制品与顺序重放冻结。两个重试场景仅暂停检查入队，两个后台场景用真实队列；不是进程重启、standalone或门户OAuth验收。旧29/33/27/28/21制品、原exe/56门户源不变，Windows占用警告保留。接下来继续其余最终保护及状态/权限/重定向交错，再独立实例/真实重启与门户接入，旧NO_GO/业务数不变，不push/合main/部署/启用。
- `34461aa`补请求变更/待审核请求的原生独立flag、固定original_base/tracking落后比较及实际候选净文件保护；文件在意图前与推送前检查，保留原生glob及显式force/auto政策。四类API交错先RED后验证正常拒绝、清意图，再按原生允许的force真实hook合并且隐藏草稿不变。13包编译/12包281顶层583事件、clean候选19组56事件、fmt/Linux lint/独立构建及0001–0007顺序重放通过，见[0007边界与索引](../../ops/gitea-extensions/review-isolation/README.md)。不把局部门槛补齐当R01.2签收，继续PR状态/权限/重定向、standalone/真实重启及门户OAuth；旧NO_GO/业务数和不push/部署边界不变。
- `1555168`补抓取后/意图后当前PR选择、关闭/已合并/WIP、目标归档、有效actor和当前合并资格复核，force不能越过；意图不覆盖已完成PR，清理匹配本次字段，auto匹配候选与actor。5服务顶层/20事件先RED后绿，13包编译/12包286顶层603事件、clean候选20组62事件及另进程手工检测1组1事件、fmt/Linux lint/独立构建/0001–0008顺序重放通过，36制品与边界见[R01唯一摘要](../evidence/2026-11-17-r01.md)。SQLite trigger的retarget交错不是公共API并行签收，仍有最后检查到push的窗口。
- 下一批继续审核提交**事务末尾**的状态/权限/选择复核；另须把明确PR原生ID、来源/目标仓库和分支绑定到原生隔离提交契约，双SHA不能区分开始前同SHA的retarget。仍先RED、最小实现及旧链回归，再全新standalone/真实重启和门户OAuth；不以WIP检查代替独立draft，不拿补丁/测试增加业务数或提前结项，旧NO_GO及不push/合main/部署/启用保持。
- `c30e918`完成上述审核事务末尾复核：首尾有效actor、双仓/Issue状态及权限、原生PR选择一致和official资格重算；原有refs检查/事务后通知保留，失败整单回滚且旧批准/隐藏草稿不变。11服务叶行为及4类API先RED后绿，13包编译/12包287顶层615事件、clean候选21组67事件及另进程手工检测1组1事件、fmt/Linux lint/独立构建/0001–0009重放通过，32制品见[R01唯一摘要](../evidence/2026-11-17-r01.md)。trigger变化同事务回滚，不是外部已提交撤权或公共API并行签收；接下来继续**开始前选择绑定契约**，再独立实例/真实重启及门户OAuth，旧NO_GO/业务数/不push部署边界不变。
- `8d48362`完成开始前显式选择绑定v2：必填原生PR ID/双仓ID/双分支，缺失400、不符409（即使SHA相同），不降级或自动补选择。15服务叶行为/4类API先RED后绿；13包编译/12包290顶层633事件、clean综合22组72事件及另进程手工检测1组1事件，fmt/Swagger及check/Linux lint/构建/0001–0010重放通过，37制品见[R01唯一摘要](../evidence/2026-11-17-r01.md)。仍非完整R01.2；下一批直接执行全新standalone隔离候选与真实进程重启，然后门户默认关闭入口/真实OAuth，不继续以局部补丁计业务完成。旧NO_GO/业务数及不push部署边界保持。
- 原生`8d48362`不变，新增standalone验证器，最终同一源连续两个全新实例各6组通过：公开同SHA retarget/来源撤权、同树新SHA保护、实际push后DB收尾失败的真实进程重启/启动队列恢复（不重发merge POST）、再次重启持久性及隐藏草稿全字段不变。每次3个实际PID/2次重启，54制品冻结，旧十索引/原exe/56门户源不变，见[R01唯一摘要](../evidence/2026-11-17-r01.md)。不是门户OAuth、所有重启方式/数据库/并发或完整R01.2签收；下一批直接接门户默认关闭的v2审核入口及真实OAuth/未知结果回归，不再把standalone列作完全未验。旧集合写NO_GO、计数和不push/合main/部署/启用边界保持。

- 门户最终验收完成：原生8d48362不变，新v2预览/提交默认关闭，最终两实例各8组真实四scope OAuth、125相关/3274服务、类型/构建及原二进制读取10/反馈9/保护合并9与完整链30通过；118新制品、旧11索引/54未修改源保持，当前61源冻结。就绪状态2下旧批准明确405，新的固定head审核后普通保护合并成功，隐藏PENDING全字段不变；派发后未知不重试。R01.2本地VERIFIED，45目标6/2/37、历史限定99/main74；非完整线程/PR草稿/可靠内容CAS、所有合并方式重启/数据库/ABA或Git/DB原子签收，仍不push/合main/部署/启用。详见[R01唯一摘要](../evidence/2026-11-17-r01.md)与[门户执行记录](2026-11-18-isolated-review-portal.md)。
