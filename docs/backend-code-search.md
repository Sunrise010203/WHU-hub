# 固定提交跨仓代码正文检索

2026-11-14；[计划](plans/2026-11-14-code-search.md)、[回执](evidence/2026-11-14-code-search.md)。推进 F12 的实际跨仓正文搜索，新增1限定业务，累计65限定能力/修复子项；不是完整索引、完整 F12 或全 B 完成。

## 开关和权限

`WEB_CODE_SEARCH_ENABLED=false`；只接受精确 true/false，缺省关闭。独立于 Issue/PR/comment 搜索、上传、Blame 和所有写开关；Demo 422，不模拟真实检索。不新增 UI、scope、依赖、表、缓存或索引服务；不改真实环境配置。真实联调使用原 `write:user write:repository write:issue read:organization`，沿用受支持精确 grant profile 校验，不接受任意更宽授权。

当前仓库 read 成员即可，归档允许读取，不要求 write/admin。先检查全部所选仓库再读取任何私有 Git 对象；一个隐藏仓、外来/不可读提交或中途撤权，整请求失败，不返回之前仓库的部分命中。不能以对象存在、历史访问或零命中绕过当前授权。

## HTTP 与范围

```text
GET /api/portal/v1/search/code?q=needle&targets=10:<40位小写commitSHA>,20:<40位小写commitSHA>
```

- q 是1..200 UTF8字节的**区分大小写字面子串**，至少一个非空白字符；无 C0/DEL/C1、损坏 Unicode。不把正则、引号、通配符当语法，不做大小写/Unicode/首尾空白归一。
- targets 是1..5个唯一正安全整数 repository ID 与完整40位小写 SHA，按请求顺序。每仓仅一个固定提交；不接收 branch/ref、短SHA、重复仓、CSV空项、前导0、额外或重复query。
- 只按正文匹配，不按文件名匹配；不是模糊搜索/词干/符号定义引用或原生索引结果的包装。
- GET 无请求正文或传输标记；HEAD 执行同样完整读取与授权核验，成功空正文。无 POST。登录/维护/no-store, private 策略沿用，不暴露原生 URL 或任何重定向代办。

成功形状（合成）：

```json
{
  "targets":[{"repositoryId":10,"commitSha":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}],
  "files":[{
    "repository":{"id":10,"owner":"example","name":"demo"},
    "commitSha":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    "blobSha":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    "path":"src/main.ts",
    "matches":[{"line":3,"text":"const needle = 1;"}]
  }],
  "scannedFiles":4,"textFiles":3,"binaryFiles":1,"scannedBytes":80,
  "excluded":{"symlinks":0,"submodules":0},
  "complete":true,"nonAtomic":true
}
```

只返回有命中的文件；文件按 targets 顺序、仓内 path 的 JS 字符串序排列，每文件行号递增。一个命中行只出现一次，即使同一行有多个匹配；不声称给出 occurrence 数或列位置。仓库/path/行文本都是不可信文本，A须转义、按组件编码导航参数，不能直接执行 HTML、脚本或其中 URL。用户代码本身可能包含 URL/email/秘密，不宣称自由文本自动脱敏。

行号从1起，CRLF/单独CR/LF均算换行，返回 text 去掉行分隔符但保留 BOM、tab、其余文本，不改原始 blob；末尾换行不产生虚构空行，空文件0行。不会将相邻行拼接成命中。任意扩展名的合格文本均搜索，包括 README/普通数据；不是只认代码后缀。

`complete` 仅指明确 targets 中完整有界目录及其中本契约定义的文本文件；不是全站/全部 refs/全仓历史或二进制内容完整索引。scannedFiles/Bytes 包含普通文件中的二进制和零字节文件，以每路径计数，同 blob 的两个路径也算两份。textFiles＋binaryFiles＝scannedFiles；excluded 明确报告未跟随链接/子模块的条目数。

## 固定对象和字节核验

1. 固定仓库路径 `/git/commits/:sha` 必须返回同 SHA 和合法 tree SHA。
2. tree SHA 的 `recursive=true&per_page=1000&page=1` 必须明确 `truncated:false`、安全整数 total_count 等于实际条目、条数<1000、响应 sha 等于请求 tree。不是读取第一页就宣称完整。
3. 每条 path 有效 UTF8、≤2048字节、无控制符/反斜线/绝对/空段/`.`/`..`，唯一且所有父目录均在完整目录中。严格 type/mode 配对：普通100644/100755，目录040000（原生40000规范成040000）、链接120000、子模块160000。SHA、size结构严格。
4. 所有普通文件预先合计预算，再逐一固定 `/git/blobs/:sha`；不跟随原生 url/contents/download，严格1MiB JSON/UTF8、sha/encoding/base64/size，canonical base64 往返以及 Git `SHA1("blob <size>\0"+bytes)` 和目录 SHA 一致。
5. blob不能往返严格UTF8，或含除tab/CR/LF以外C0、DEL/C1，则明确算binary，不尝试修复/解码并返回片段。链接/子模块不取目标内容；LFS指针只作为存储的普通文本，不获取外部LFS对象。
6. 末尾重读全部固定 commit/tree，完整规范目录须一致。固定 blob 字节已核对 Git SHA，末段不重复下载；不是依靠 mutable branch 或当前内容接口返回旧行号。

固定提交在分支前进后仍按指定版本搜索，用户当前 read 可以读取的历史对象属于所选范围；不保证其仍可由当前 refs 到达。仓库和账号当前资格仍随每次请求改变，不缓存旧授权。

## 当前授权、失败和容量

每个固定资源 GET 前后均核验当前会话、仓库 read/身份以及初始、实际派发、独立刷新对象的 actor/token/精确 scope 集合。仓库 owner ID/name/名称/可见性/归档变化沿 MetadataContext 拒绝；最后全部仓和会话再次复核。原生固定对象端点也必须实际成功，不能把只有仓库目录可见当作代码内容已获授权。

输入400 `INVALID_CODE_SEARCH`；关闭503 `CODE_SEARCH_DISABLED`；Demo422 `UNSUPPORTED_CODE_SEARCH`；原生坏对象/编码502 `INVALID_CODE_SEARCH_RESPONSE`，目录跨观察变化409 `CODE_SEARCH_CHANGED`，仓库上下文变化沿409，身份401/grant403、隐藏403/404归门户404。上游302拒绝502、429映射503、其它原生失败沿既有adapter，不重试/缓存降级/把错误当空命中。错误不含 files 或私有匹配片段。

- 每仓完整tree<1000条；所有 targets 合计≤100普通文件（含binary），每普通blob≤64KiB、总字节≤1MiB；单原生JSON≤1MiB，门户整个JSON≤256KiB，末尾counter增长也算入。
- 文件数/尺寸先整体核验，超限不取任何blob；其它超限413 `CODE_SEARCH_LIMIT`，完整性元数据缺失/不一致同样失败关闭。不会跳过大文件、返回部分页或伪造complete。
- R仓、F普通文件共 `4R+F` 固定资源 GET，最大 **120**，另有频繁身份/仓库核验；HEAD/零命中同样昂贵。adapter单次10秒不是整个请求deadline；无总体deadline、并发预算、生产SLA或容量签收，不应自动轮询。

1MiB原生JSON限制在新模块解析前检查；底层沿用adapter的4MiB流读硬上限，不宣称网络只接收1MiB。超限响应不会进入搜索结果。

只读不等于原子：多仓资格、最后观察后窗口和 ABA 仍存在；无法撤回已返回给客户端的文本，不承诺原子撤权/全站匿名性。关闭新开关即停入口；旧搜索/浏览/上传逻辑不改。

## 交接和未完成项

A需要新搜索 UI/固定提交选择、明确覆盖范围、行导航/转义和失败清旧数据；无此 UI 不能声称完整用户闭环。C需非作者/容量/生产签收。全站/更大仓库代码索引、跨 refs/历史检索、语言语义与定义引用、完整 Blame、其它搜索类型和其它 F 域仍未完成。学校 SSO 排除，仅本地提交，不 push/合 main/部署/生产启用。
