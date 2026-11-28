# 原生 Issue 模板语义投影（R02 本地候选）

此接口复用原生 `template.Unmarshal`，用于门户完整来源/legacy闭环。门户消费现已实现为默认关闭候选，真实联验状态只认[R02唯一摘要](evidence/2026-11-20-r02.md)；不是部署批准。不新增scope、数据库迁移、依赖或生产配置；仅独立本地候选，不替换旧binary。

## 只读API

原生路径均以`/api/v1/repos/{owner}/{repo}`开头，需要认证及当前仓库Code读权限。POST只是有界解析，不发布Git、不创建Issue；原四scope OAuth包含路由所需scope，不能把scope当仓库写权限。

- `POST /issue_templates/projection`：`{default_branch,commit_sha,paths}`。branch必须为当前默认分支，commit是40位小写完整SHA；paths为调用方显式列出的不重复候选文件，最多50项。原生观察默认head首尾，解析固定commit的常规/可执行blob，不跟随链接/子模块。
- 返回`{contract:"template-projection-v1",default_branch,commit_sha,rows}`；每行`{file_name,blob_sha,status,template}`，按请求顺序。status为`valid/invalid/ignored`，后两者template为null。原生错误只给公共状态，不返回内部解析错误或服务器路径。
- **仅对请求的paths完整，不是完整仓库catalog证明**。后续门户必须用完整source proof核对全部路径、顺序、SHA和首尾授权/默认分支/commit；不能把省略文件的200当完整目录。
- `POST /issue_templates/parse`：`{file_name,source}`，返回同形行、`blob_sha:""`。仅dry-run，绝不声称候选已存在或已发布，也不读其它blob。

候选范围：八个既有目录下的来源，以及根/`.gitea/`/`.github/`中的精确18个legacy路径。目录下非原生格式、嵌套文件、config返回ignored；目录外任意README/路径穿越不允许。此范围不等于网页任意`template=`路径均支持。

## 原生语义与限制

- 不复制JS YAML/frontmatter解析器。plain Markdown和原生无法提取头部时的完整正文fallback均保留；损坏frontmatter可能是**valid原生fallback**，不能冒称原生invalid。合法头部但缺about等原生校验失败则为invalid。
- 保留原生description兼容、自动ID、默认visibility、labels/assignees等全部投影；ref按既有REST目录规则补`refs/heads/`前缀。字段属性仍需门户规则/容量校验，原生有效不等于门户支持。
- 不执行答案regex/numeric校验，不渲染答案，不自动采用默认值。管理候选仍需门户隔离regex校验和写前/写后证明，不能直接将dry-run当发布成功。
- 每源32KiB、联合256KiB、paths50、请求body512KiB、序列化rows/单个dry-run行256KiB（响应封装另有固定及分支名开销）；超限不截断。拒绝非UTF8/控制字符和非候选路径/链接。未知JSON字段、重复成员、尾随文档拒绝。
- 这不是Git/权限/默认分支的原子事务或OS级解析沙箱；当前请求middleware权限检查之外的末轮授权仍由后续门户消费链复核。

## 门户消费契约

- `WEB_ISSUE_TEMPLATE_PROJECTION_ENABLED=false` 是独立严格布尔；启用必须同时启用 sources/templates。关闭时保持旧目录、管理候选及 revision 行为；不会自动启用 forms、提交、元数据或管理开关。
- 开启后 `issue-templates` 的 `templates` 包含原REST目录和有效legacy单文件（后者按原生优先级排列），并增加 `selection:{defaultFileName,diagnostics}`。没有有效legacy时defaultFileName为null，不擅自选择第一个目录模板。
- diagnostics覆盖完整来源集合，逐项给出fileName、blob SHA、valid/invalid/ignored、legacy。Markdown完整源fallback另标nativeFallback；原生valid仅表示解析有效，不保证表单属性在门户支持范围内。
- `GET /api/portal/v1/repos/:id/issue-template-selection`，可选唯一query `fileName`；需要当前会话/原四scope/read，无正文，`no-store, private`。显式有效模板优先，否则取首个有效legacy；无有效legacy返回null。结果含requestedFileName、selectedFileName、usedLegacyFallback、actor绑定revision及同一selection，不返回任意路径内容。只做选择，不创建Issue。
- Markdown目录/预览/提交、forms目录/规则校验/预览/提交及显式metadata共同使用完整来源revision；包括损坏、忽略和影子文件的字节、默认head、授权变化。目录与投影的路径、顺序、blob及语义必须相符；缺失扩展、部分投影或未知contract拒绝，不退回REST-only“成功”。
- 旧普通提交仍只发title/body，read成员不因新目录获得metadata或Git写权限。labels/assignees/ref只有原显式write预览/确认入口应用，提交后实际读取核对；没有隐式补写。
- 管理开关另行启用后，可创建/更新/删除精确18个legacy路径。plain Markdown使用原生生成的提示；结构化候选仍拒绝未知键、别名、tag、重复键及不支持字段，并与原生dry-run语义核对。原生可能接受的损坏frontmatter并不因此变为可发布的结构化候选。既有目录的完整CRLF源兼容修复保持不变；新legacy条目则保留原生完整正文fallback（包括CRLF或损坏头部），不擅自去头或猜测提示。结构化legacy候选若原生只接受为fallback、与作者所写元数据不一致，预览422拒绝，不能先推Git再返回未知。
- 管理预览增加selection中的legacyDefaultFileName/editedSourceIsLegacyDefault，说明删除后的实际fallback及编辑影子源的效果；大小写不同的精确legacy源可共存。发布仍是单个受限Git子提交/exact-head lease，写前重证/写后完整源及语义核对，不改作者、源字节或无关文件。写后失权或无法核对均503未知，不重试/补偿。
- 容量沿用完整源证明：完整递归树小于1000项、最多50个候选、单源32KiB/联合256KiB；模板目录最多50，表单最多30字段、20选项。超限整体拒绝，不截断；原生有效而门户不支持的字段在相应forms/metadata/管理入口显式拒绝，不等于任意Gitea模板完全兼容。

这不是权限/Git/默认分支/Issue写入的原子事务，也不是A前端集成或C生产签收。原REST目录/配置及flag-off门户接口不变；补丁、精确tree重放和验收指纹见`ops/gitea-extensions/review-isolation/0022-issue-template-projection.patch`及R02唯一摘要。
