# 固定提交代码搜索

`0001-fixed-code-search.patch` 在 Gitea 28.2.0 上增加两个仓库读接口。项目当前生产基线包含审查隔离补丁 0001–0037 和原生发布治理。可对这一基线执行 `git apply --check`，通过后再应用补丁并构建。两个接口沿用 Gitea 原有的仓库读取权限和 OAuth 范围。

- `/api/v1/repos/{owner}/{repo}/git/search-candidates/{sha}` 返回固定提交的候选路径。门户按同一提交读取每个候选文件，核对 Git blob 校验和，并过滤二进制内容后返回文字命中。
- `/api/v1/repos/{owner}/{repo}/git/search-snapshot/{sha}` 返回固定提交的有界清单和 blob。门户只给已核对的文本建立索引，单文件上限为 64 KiB，快照原始内容上限为 8 MiB，最多 16,000 个条目。超出建索引容量时沿用原生候选搜索。

先部署原生补丁，再给门户配置 `WEB_CODE_SEARCH_ENABLED=true`、`WEB_FIXED_CODE_CANDIDATES_ENABLED=true`、`WEB_CODE_SEARCH_INDEX_ENABLED=true` 和 `CODE_SEARCH_INDEX_DB_PATH`。最后一个变量必须指向静态服务目录外的独立绝对路径，Unix 文件权限为 `0600`。关闭 `WEB_CODE_SEARCH_INDEX_ENABLED` 会使门户使用原生候选搜索。

索引按仓库、所有者、提交哈希和树哈希隔离。进程重启后可复用索引，每次查询仍向 Gitea 核对读取权限和 Git 提交。过期索引不参与查询，启动或新建索引时会清理超过七天的数据。最多保留 12 个快照和 32 MiB 原始来源，SQLite 文件上限为 128 MiB。

## 代码逐行溯源

对已应用 `0001` 的源码执行 `git apply --check 0002-fixed-code-blame.patch`，验证通过后应用并构建。补丁为 `/api/v1/repos/{owner}/{repo}/git/fixed-blame/{sha}` 增加 `path` 查询参数，按固定提交和文件计算行归属。门户校验仓库身份、提交、文件路径、Git blob 哈希和内容摘要。服务端在返回前重新核验读权限。

部署原生补丁后启用 `WEB_CODE_BLAME_ENABLED=true` 和 `WEB_CODE_BLAME_NATIVE_ENABLED=true`。代码阅读器会为最多 64 KiB、2,000 行的 UTF-8 文件显示「逐行溯源」，各行提交链接打开同一仓库的固定版本历史。

隔离验收用两个真实 Git 提交和普通读者 OAuth 会话。覆盖历史版本、BOM 与 CRLF、空文件、二进制文件、代码阅读器提交跳转和会话内权限撤销。该验收使用临时私有仓库，生产就绪另行核查。
