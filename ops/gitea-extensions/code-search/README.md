# 固定提交代码搜索

`0001-fixed-code-search.patch` 在 Gitea 28.2.0 上增加两个仓库读接口。项目当前生产基线包含审查隔离补丁 0001–0037 和原生发布治理。可对这一基线执行 `git apply --check`，通过后再应用补丁并构建。两个接口沿用 Gitea 原有的仓库读取权限和 OAuth 范围。

- `/api/v1/repos/{owner}/{repo}/git/search-candidates/{sha}` 返回固定提交的候选路径。门户按同一提交读取每个候选文件，核对 Git blob 校验和，并过滤二进制内容后返回文字命中。
- `/api/v1/repos/{owner}/{repo}/git/search-snapshot/{sha}` 返回固定提交的有界清单和 blob。门户只给已核对的文本建立索引，单文件上限为 64 KiB，快照原始内容上限为 8 MiB，最多 16,000 个条目。超出建索引容量时沿用原生候选搜索。

先部署原生补丁，再给门户配置 `WEB_CODE_SEARCH_ENABLED=true`、`WEB_FIXED_CODE_CANDIDATES_ENABLED=true`、`WEB_CODE_SEARCH_INDEX_ENABLED=true` 和 `CODE_SEARCH_INDEX_DB_PATH`。最后一个变量必须指向静态服务目录外的独立绝对路径，Unix 文件权限为 `0600`。关闭 `WEB_CODE_SEARCH_INDEX_ENABLED` 会使门户使用原生候选搜索。

索引按仓库、所有者、提交哈希和树哈希隔离。进程重启后可复用索引，每次查询仍向 Gitea 核对读取权限和 Git 提交。过期索引不参与查询，启动或新建索引时会清理超过七天的数据。最多保留 12 个快照和 32 MiB 原始来源，SQLite 文件上限为 128 MiB。
