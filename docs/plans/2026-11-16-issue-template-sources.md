# Issue template management: source-proof prerequisite

> Execution: use executing-plans, in this worktree without subagents. User has requested direct development; no repeated design approval.

**Goal:** Establish a bounded, identity-bound default-branch source snapshot for subsequent real template/config create/edit/delete. The native catalog alone omits malformed and unrecognized sources and is not a source audit.

**Architecture:** First verify the installed native server against eight candidate directories, config variants, ignored/broken/nested sources and its file-write concurrency contract. Then add an independently disabled, read-only source proof. Pin the default-branch commit, verify the complete bounded Git tree (including tree hashes) and source blob bytes, reconcile native catalog names, observe twice and recheck head and current identity/token/exact grant/unit/repository. Do not claim native REST file SHA or If-Match is branch CAS.

**Tech:** Existing TypeScript/Fastify/OAuth adapter and isolated Gitea harness; no new dependencies/scopes/storage/Git worker.

## Task 1: Native assumptions
- Add scripts/verify-issue-template-sources-gate.ts, dispatch from verify-collaboration.ts.
- Real isolated fixtures only: all eight upper/lower root/.gitea/.github/.gitlab directories, malformed sources and ignored files, nested sources, config YAML/YML selection/deletion fallback, fixed Git trees/blobs and current Swagger write options.
- Probe stale file SHA/unknown last_commit_id/wrong If-Match only on a disposable branch; record actual result rather than treating returned success as CAS. No product writes.
- Preserve complete/failed reports. Capture installed version; public upstream source is advisory, not installed-runtime evidence.

## Task 2: RED -> minimal source proof
- Add server/issue-template-sources.test.ts, server/issue-template-sources.ts and shared/issue-template-sources.ts; extend issue-templates-routes.ts and .env.example.
- WEB_ISSUE_TEMPLATE_SOURCES_ENABLED defaults false, depends on templates. GET/HEAD /repos/:id/issue-template-sources, no query/body. No implicit write/UI/other flags.
- Eight explicit directory trees, all files below them (including nested/unknown and config), max50 files/32KiB each/256KiB total. Complete repository tree <1000 entries. Reject malformed/truncated tree, symlink/submodule under candidate roots, invalid bytes, unproven catalog paths, unstable head/default branch/context. Never fetch external URLs or unrelated blobs.
- Raw source text is untrusted data, not a native semantic parser or proof of safety. Native listed file names identify recognized catalog entries only; do not invent effective config source or full legacy single-file coverage.
- Strict UTF8/base64/Git SHA1 blob + full tree hash; two complete observations bound to actor/login/token/exact scopes/repo/default branch/commit/tree/file set and listing. Require existing grant; read members can inspect, archived read allowed, Issue-off denied.
- Tests: disabled/invalid flags; empty and all file kinds; exact bytes; malformed tree/hash/base64/size/status/catalog; capacity; HEAD/HTTP; two-round edit/default head/revocation/token/grant; zero writes and no unrelated blob reads.

## Task 3: Actual OAuth and regression
- Add scripts/verify-issue-template-sources-portal.ts. Real four-scope owner/read sessions, actual source edit and final-read revocation/Issue disablement/default-branch movement, raw invalid sources visible, old catalog/config routes unchanged; no product writes.
- Run new tests, all related template tests, full server tests, tsc/build and existing workbench. Preserve tracked old evidence byte-for-byte; freeze source commit and rerun native/OAuth plus existing template/config/CRLF chains.
- Archive new logs and manifests with exact bytes, exclude credentials/config/databases; close only new isolated processes. Local commits only.

## Delivery boundary
This prerequisite is not template CRUD/config management and does not increment the completed-business count (currently93). After provenance is proved, implement actual writes as a separate stage using a genuinely safe ref update route (existing Git lease machinery is auto-PR-scoped and must not be silently reused against default branches). Native-route limitations are not an all-B blocker. Schools SSO remains excluded. Full B goal stays active.

## Executed outcome

All three prerequisite tasks completed on frozen source `25f55f02e34bc4a9711e574b766c5a6c28f37b06`: 25 new / 310 related / 3005 service tests, types/build/workbench4, five frozen native/OAuth chains. Source810 and historical evidence4204 bytes preserved; seven isolated instances closed. See [acceptance](../evidence/2026-11-16-issue-template-sources.md). Native28.2.0 stale last_commit_id/wrong If-Match accepts file PUT; no default-branch product writes added. CRUD remains a separate pending stage; business count93 unchanged and full B goal active.
