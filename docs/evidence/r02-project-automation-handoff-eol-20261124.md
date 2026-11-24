# 固定交接验证器换行补正

公共接线提交 `b3832b4` 后补做 staged diff 检查，发现新验证器混用了 CRLF 和一个独立 CR，Git 将其中 CR 视为行尾空白。此前工作树 `git diff --check` 没有覆盖未跟踪新文件；不能用它证明全部 staged 文件无空白问题。

只将 `scripts/verify-project-automation-handoff.ts` 换行为 LF，非换行字节完全一致；已冻结的119制品、索引与源码快照不修改。补正前失败检查保留在 `.runtime/r02-project-automation-handoff-eol-20261124/`，补正后 staged 检查、`npx tsc --noEmit` 与 build 通过。误用不存在的 `npm run typecheck` 失败也保留，不算类型验证通过。

不修改产品行为，不增加业务完成数，不把本补正当新OAuth验收。后续批次以补正后的提交建立新基线。
