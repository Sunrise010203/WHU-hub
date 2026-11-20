# 原生 Issue 模板语义投影（R02 本地候选）

此接口复用原生 `template.Unmarshal`，用于后续门户完整来源/legacy闭环。**当前不是门户catalog/selection/管理已接入，不是R02.1签收或部署批准。** 不新增scope、数据库迁移、依赖或生产配置；仅独立本地候选，不替换旧binary。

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

## 接续

完整门户语义catalog/诊断/显式及默认selection、Markdown/forms/metadata消费、legacy管理create/update/delete及完整原要求审计均仍待。原REST目录/配置/旧门户接口不变；新补丁、精确tree重放和本地验收指纹见`ops/gitea-extensions/review-isolation/0022-issue-template-projection.patch`及R02唯一证据摘要。
