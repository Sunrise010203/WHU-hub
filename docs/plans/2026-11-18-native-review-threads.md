# Native Review Threads Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Complete R01.3's native thread foundation without treating it as the full thread/suggestion acceptance.

**Architecture:** Native `ReviewThread` owns an immutable fixed-commit, fixed-blob, side/range anchor and a monotonic revision. Native code comments carry persisted thread/parent IDs; only a newly submitted, explicitly threaded review can create roots. Legacy comments are never inferred into threads. Threaded reviews reject unversioned legacy replies/edit/delete/resolve, including review-wide deletion. New reply/resolve operations use a transaction and expected revision; authorization and Git/blob validation remain mandatory in the subsequent service layer before any API is exposed.

**Tech Stack:** Existing Gitea Go/XORM, native migration registry (next local migration 360), SQLite model/migration tests; existing TypeScript portal remains unchanged and disabled for this capability.

---

## Batch 1: native model and migration (current)

1. Add `models/issues/review_thread_test.go` schema assertion. Run `go test -json -tags 'sqlite sqlite_unlock_notify' ./models/issues -run '^TestReviewThreadSchema$' -count=1`; retain a genuine missing-table assertion failure, not an environment failure.
2. Add `models/issues/review_thread.go`: anchor/input, thread table, isolated threaded submission, internal root creation, persisted lookup, versioned reply/resolve. Extend `models/issues/{review,comment}.go` minimally for managed marker/links and fail-closed legacy guards. Do not expose a product route or advertise a capability in this batch.
3. Add migration `modelmigration/v29/v360.go` plus registry entry in `modelmigration/migrations.go`; add migration tests preserving old review/comment bytes and proving repeat application does not clear managed state. No legacy backfill/guessing.
4. Model tests: same-anchor independent roots, explicit nested parents, cross-thread/issue/pending/legacy rejection, strict anchors, stale revision no-op, real concurrent contenders, transaction rollback and old mutation bypass. Replies inherit thread-wide resolved state; resolving one root never affects another. Scope the parent SELECT before loading any comment body. Verify mid-write DB failures roll back revision and all rows. Add managed-comment guards before content-history writes; include the new table in existing issue/repository cascade cleanup and prove unrelated threads survive.
5. Run focused tests, all affected models/services/routers packages, `make fmt`, changed-Go lint, and `git diff --check`. Commit native source locally, export sequential `0011` patch, verify clean-index replay of patches `0001`–`0011`, freeze source/log SHA/bytes and update only the unique R01 summary and short delivery pointer.

## Batch 2: native service and explicit versioned API (still required)

Concrete contract: authenticated `GET /pulls/{index}/review-threads/capabilities` identifies `review-threads-v1`; collection GET uses stable ID cursors and POST creates a new isolated review with explicit old/new start/end roots. Individual GET returns immutable anchors, revision and ID-cursor-paged comments, requiring `expected_revision` on continuation pages. Individual POST accepts one explicit REPLY/EDIT/DELETE/RESOLVE/UNRESOLVE action, native current selection and expected thread revision; unused action fields are rejected. Mutations revalidate current state and original source visibility, own/PR-write editing and native conversation resolution permissions. Deletion redacts the body/history but retains the comment ID/parent links as a tombstone; it does not delete the anchor or collapse reply trees. Historical thread reads remain possible on closed/archived PRs while both current and original repository read permissions remain mandatory. Missing/changed refs are explicitly not-current; anchors never move.

Files: add `modules/structs/pull_review_thread.go`, `services/pull/review_thread.go`, `routers/api/v1/repo/pull_review_thread.go` and tests; minimally extend `models/issues/review_thread.go`, the existing isolated submission service's private common transaction, API router and Swagger responses/generated specification. First retain a real missing-route RED in `tests/integration/api_pull_review_thread_test.go`. Then verify model edit/redaction/history CAS, service fixed-object/range/role/late-state tests, real native REST workflow and legacy/UI write rejection, old isolated-review-v2 API/adjacent chain, fmt/Swagger/Linux lint/clean build and sequential patch replay. No native or portal suggestion-apply capability is advertised by this contract.

- Extend the fixed-selection review service with a separate thread capability/contract, preserving isolated-review-v2 semantics. Validate complete PR identity/selection, current actor, both repositories, fixed base/head/merge-base/blob, range/path/UTF-8 and budget, and recheck state before commit. Notifications only after commit. Deny unsupported legacy writes explicitly rather than silently accepting ignored fields.
- Add versioned read/reply/edit/delete/resolve/unresolve with scoped lookup and authoritative revision. Content history/redaction must be in the same transaction; no immutable anchor edits or legacy backfill. Stale anchors are explicit fixed facts, never automatically remapped. Recheck every public/native UI write route for bypasses.
- Test native REST and legacy/UI bypasses, permissions, concurrency, old v2 compatibility and pending isolation before advertising the new capability.

## Batch 3: suggestion apply and portal (still required)

- Structured suggestion explicitly binds review/comment/thread/version, fixed source blob/range/replacement, full source head and current selection. Do not execute Markdown, project code or auto-remap old ranges. Validate current actor/permissions/branch protection and publish using an exact old-head lease.
- Git publication and DB receipt are not atomic: use a durable intent/recovery proof, explicit uncertain outcomes and no automatic POST replay/compensation. Test two real concurrent publishers, permission/head changes, response loss and process restart.
- Integrate a separately default-off portal capability, real four-scope non-admin OAuth and full contribution/adjacent legacy regressions. Only after the complete multi-line/outdated/resolve/suggestion loop passes may R01.3 become VERIFIED. R01.4/R01.6 and all later B goals remain in scope.

## Safety and accounting

Single-agent serial execution in the existing independent worktree; no push/main merge/deployment/production flags or A UI edits. Preserve prior frozen artifacts and binaries. Current 45-target ledger stays **6 VERIFIED / 2 IN_PROGRESS / 37 TODO**, historical limited capabilities **99**, main **74** until a complete acceptance goal is signed off.

## Execution checkpoint — 2026-11-19

Batch 1 is locally verified at native `706bb97`, exported as sequential `0011`; final-source 7 packages/250 top tests/547 pass events, fmt/Linux lint/clean build and exact clean-index replay passed. Three behavior failures (schema, premature history write, orphaned anchor) were retained and fixed; setup/build/test-style failures are not counted as behavioral RED. See the [unique R01 summary](../evidence/2026-11-17-r01.md) and [39-artifact index](../evidence/r01-native-review-threads-20261118-artifacts.csv). No native service/API/capability/portal or suggestion application is delivered yet. Continue Batch 2 directly, retaining the whole Batch 3 acceptance and unchanged goal counts.

Batch 2 is now locally implemented at native `f771d89`, exported as sequential `0012`: fixed-object/range validation, explicit versioned API, immutable/outdated reads, transactional edit/history/redaction, authorization rechecks and legacy API/Web rejection. Final-source 9 packages/296 top tests/678 pass events, matching clean-candidate hook/API 23 groups/76 events plus separate manual autodetection 1/1, fmt/Linux lint/Swagger generation-validation-check/build and exact 0001–0012 tree replay passed. See the [Batch 2 artifact index](../evidence/r01-native-thread-api-20261119-artifacts.csv) and unique R01 summary. No suggestion, new standalone/restart, portal/OAuth or original UI acceptance is implied. Continue the full Batch 3 directly; R01.3 stays IN_PROGRESS and all 45 targets remain unchanged.
