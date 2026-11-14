# Projects多值筛选与元数据行视图

本次补F09的一个限定业务：已放置卡片的友好元数据投影、多值组内逻辑筛选与全局表格展示排序。Gitea仍是唯一业务来源，不建索引/表，不改A/C前端、真实.env、依赖或旧接口，不增加scope/原生写。不是完整Projects或全B交付。

## 开关与请求

`WEB_PROJECTS_VIEW_ENABLED=false`，只接受严格true/false；开启仅要求`WEB_PROJECTS_READ_ENABLED=true`。不依赖、不自动开启旧FILTER/METADATA_FILTERS、元数据目录或任何写开关。

`GET/HEAD /api/portal/v1/repos/:id/projects/:projectId/view`。要求登录及当前仓库read、精确支持的grant；原四scope足够。Projects及所有观察到的卡片类型Issue/PR单元必须明确开启。归档仓与closed Project可读；Demo422、关闭503、未登录401。路径ID规范正安全整数；无body/transfer metadata，成功和失败均private no-store；HEAD仍完整读取核验，成功无正文。

| query | 语义 |
|---|---|
| kind/state/q/columnId | 沿基础filter：all/issue/pull；all/open/closed；trim后≤256 UTF8字节的大小写不敏感标题字面子串；当前列ID |
| sort | native、updated-asc/desc、title-asc/desc；后四项对**扁平行全局**排序，平局ID升序；不写原生顺序 |
| labelIds/assigneeIds | 1..10个不同规范正安全整数的CSV，或独立小写none；ids数值升序规范化 |
| labelMode/assigneeMode | any（默认）或all；分别组内任一/全部ID匹配。没有对应IDs或IDs=none时不允许mode |
| milestoneIds | 1..10个ID或none；单卡只有一个里程碑，组内any，无milestoneMode |

各组及基本条件全部AND。none意味着实际空集合/null，不是找不到或隐藏字段。未知ID零结果，不另查目录泄漏存在性。重复ID/重复键、数组、空值、空白、前导零、大小写None、none混ID、旧singular labelId等、其它字段均400；不存在的columnId404。基础多值query本身不是布尔AST或保存视图；独立默认关闭的[逻辑筛选增量](backend-project-logic.md)另支持where树及排除，不改本节旧条件语义。

例（合成ID）：`?labelIds=8,7&labelMode=all&assigneeIds=2,1&milestoneIds=9,10&sort=title-desc`。

## 响应与信任边界

类型见`shared/project-view.ts`。顶层project保留原摘要；columns保留全部列（含空列）元数据但不内嵌cards；cards是扁平行，含旧id/number/title/state/kind/updatedAt、columnId及：

```json
{"labels":[{"id":7,"name":"<b>需求</b>","color":"abcdef"}],"assignees":[{"id":2,"login":"reader"}],"milestone":{"id":9,"title":"Milestone","state":"closed"}}
```

labels/assignees按ID规范顺序，空数组；milestone无值为null。标签原生颜色无`#`，规范为6位小写hex。filters包含规范基本条件及仅本次请求的labels/assignees `{ids,mode}` 或none、milestones ID数组或none。coverage `{scope:'placed-cards',totalCards,matchedCards}`；complete/nonAtomic均true。

只覆盖原生列接口中的当前放置卡片，不覆盖未分配成员或所有Project成员。名称/标题/登录名均来自**同一授权Issue/PR行**，负责人是任务上下文，不能据此声称用户公开资料可见或开启个人目录。无新增用户/profile/label/milestone目录GET，既有`/user`身份复核保留；不投影body/email/native URL/author头像/description等额外字段。标签名等是不可信文本，A必须转义，不能innerHTML或执行链接资源。Project description仍为原board已有摘要，不把本次卡片元数据“不投影description”误读为删去旧project字段。

原生labels必须数组≤200，assignees必须数组≤50或实际null，milestone必须对象或显式null；旧singular assignee若有值必须属于复数ID集合。ID唯一安全正整数。标签名≤1024、里程碑标题≤2048 UTF8字节且单行有效文本；登录名≤100字节且ASCII原生格式；颜色严格6hex，milestone state仅open/closed，pull_request必须显式null或对象。全看板同ID的标签/负责人/里程碑属性一致，同不区分大小写login不得多ID。坏字段502、容量413，均不返回部分行。

## 读取一致性与授权

复用原board完整有界双轮观察：Project、分页列/卡片、每张卡片当前`/issues/:number`别名、Project复读；基础卡片解析先于新元数据解析。友好属性进入同一digest，ID/updatedAt未变但label名称/颜色、login、milestone标题/状态变化仍409；集合顺序规范化，不把集合重排当业务修改。所有卡片在筛选前校验，包括不命中类型及最终零结果。

新wrapper同时绑定实际派发身份和独立刷新身份的actor/token/精确grant；刷新不替换派发凭据。收集所有观察到的Issue/PR种类，最终再次核其单元和仓库/会话。原读取器在资源读取前及多个后续/最终点复核，不宣称每次资源GET后立即独立复核。撤权/注销/身份或安全上下文变化、原生异常整请求失败，无早先部分卡片。非原子观察，无CAS、ABA/原子撤权保证；已发送数据不可撤回。

## 容量、兼容与交接

沿20列、总100卡片、limit20且必须真实空页的完整性上限；全量未筛投影和最终JSON各≤256KiB，包含filters/coverage，不用筛选绕过，也不截断。原生底层adapter仍4MiB字节读取上限，不宣称1MiB传输预算。固定资源GET不多于基础board，22卡夹具实测66；保守最多448固定GET另频繁身份/仓库授权，没有请求整体deadline或生产容量签收。HEAD/零结果同样昂贵。

旧board/filter/singular metadata接口及形状原样保留。新视图不做原生写、无需Projects写审计；fixture的建仓/卡片/标签编辑、归档、单元开关及成员撤权是独立测试写，不能称整批零写。

验证见[回执](evidence/2026-11-14-project-view.md)。A需新表格接入、多个值的选择/组合与覆盖/非原子提示、安全文本渲染；C需独立容量/并发预算、开关评审与非作者验收。Project/列删除、卡片排序NO_GO/批量/跨仓、未分配成员、自定义字段、保存视图/迭代/路线图/自动化、完整新UI与生产仍缺。学校SSO排除；仅本地提交，不push/合main/部署/启用生产。
