# B Auto PR Explicit Lease Implementation Plan

**Goal:** 在当前用户 OAuth 权限下，验证并实现绑定完整草稿 SHA 的同分支、同 PR 追加；安全前提不成立时保持关闭。

**Architecture:** Gitea remains authoritative. A bare, temporary Git repository stages text with plumbing only, never checks out files or executes repository code. A commit has exactly the expected draft parent; an explicit lease is enforced by native receive-pack. Credentials are per-child environment headers, never argv, URLs, files or HTTP responses. Native authorization and protection remain final arbiters.

**Tech Stack:** TypeScript, Fastify, node:test, Git CLI, isolated Gitea OAuth and Playwright.

## Scope / assumptions

- User approved OAuth + explicit lease after explanation of the new Git runtime dependency. Do not modify frontend/deployment/.env or unrelated ongoing Agent work.
- Add an opt-in append flag, default false. Without verified transport/runtime prerequisites do not advertise appendSupported.
- Need bounded Git acquisition: require advertised server-side filtering before partial shallow fetch; do not silently download a whole repository if filtering is absent. Preserve existing text/tree budgets and paths/modes.
- Open PR only. Closed/merged/orphan recovery and branch reset are not covered; no force overwrite, rebase, automatic merge or new suffix branches.

## Execution / verification

1. Add isolated Git lease capability probe and dedicated script flag. Obtain real user OAuth from the existing test-only token exchange observer, never reuse admin/PAT as proof. Verify bearer HTTP, filter capability, concurrent different-file updates, protection, readonly and revocation. Save sanitized GO/NO_GO evidence.
2. Add failing local transport tests. Minimal child environment disables inherited Git config, credentials, proxy, tracing, hooks, filters, templates, signing, redirects and non-HTTP protocols. Bare init + shallow partial fetch + index plumbing only; bounded command duration/output and cleanup restricted to the generated temp directory.
3. Reuse snapshot/path/content validation for existing-branch edits without loosening the new-branch endpoint. Validate current user commit attribution via authenticated native user data. Construct an exact one-parent commit and push an explicit ref/expected SHA lease once.
4. Integrate opt-in append into auto-pr service/routes and boolean capability contracts. Recheck target/default/draft SHA, PR identity/number and user permissions before push; verify resulting SHA/PR after. Stale SHA=409; uncertain push=503, never automatic retry/rollback/cleanup of remote state.
5. Add frontend fixtures and backend/API/C-runtime handoff documentation. Run targeted tests, npm test/build, browser regression and real isolated OAuth append flow. Capture actual results and remaining gate failures; no commit/publish.

## Execution checkpoint (2026-11-07)

- Steps 1–4 implemented. Native OAuth lease gate: GO, six checks, filter advertised. Service/routes now support opt-in same-PR append, shared capability is boolean; default remains off.
- Bare process isolation includes command/session/output limits and restricted cleanup. Real response-loss testing exposed libcurl POST replay on reused connections; fixed HTTP/1.1 + Connection: close and added a local regression proving one request.
- Step 5: fixtures/API/C handoff updated; 549 backend tests, build and 93 browser tests passed. Final real OAuth append fixture passed eight groups including actual applied-push response loss, concurrent updates, protection, permission revocation and PR close races.
- Full default-disabled isolated collaboration regression passed 29 groups, scope COMPLETE_INTEGRATION; the opt-in append fixture is separately scoped. Steps 1–5 complete for this approved slice; closed/merged recovery and deployment remain excluded. Final evidence: `docs/evidence/2026-11-07-b-auto-pr-append.md`.
