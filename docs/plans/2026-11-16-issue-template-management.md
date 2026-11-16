# Issue template/config management implementation plan

> Execute in this worktree using executing-plans, without subagents or repeated user design approval (direct-development request).

**Goal:** Real create/update/delete of bounded Markdown templates, supported YAML forms and chooser configuration, with current-user authorization and default-ref CAS rather than REST file-SHA pseudo-CAS.
**Architecture:** Explicit sourceRevision + one change -> read-only preview with intent-bound revision -> confirmed submit. Reuse proved source snapshots, YAML parser and existing pure projections. Dedicated default-disabled worker uses existing isolated bare-Git transport primitives only, never auto-PR orchestration. Filtered shallow fetch of exact current default ref; construct one normal child commit with one target change; final complete source/revision/authority check; one explicit-old-SHA lease push; verify exact parent/tree/new bytes/native target/config and current authority. No retry/rollback and no default-branch reset.
**Tech:** TypeScript/Fastify, yaml, existing withBareGit/filter/classification primitives; no dependency, database, scope or UI addition.

## 1. Establish current native Git prerequisite
- Re-run existing real-OAuth --git-lease-gate in a new disposable native instance. Require advertised filter, one winner under concurrent old-head leases and native protection/current-user enforcement. Preserve GO/NO_GO evidence; no global/private configuration edits.

## 2. RED, pure candidate rules and preview
- Add server/issue-template-candidate.ts and tests: direct source files in eight proved directories only, portable bounded names and exact .md/.yaml/.yml extensions; four directory config variants are config, nested/unknown files are not generic file-edit targets.
- Single-document core YAML, unique string keys, no anchors/aliases/tags/unknown fields. Explicit nonempty name/about or name/description; five supported field types using the existing field projection, metadata hints, LF/CRLF Markdown; preserve original bytes.
- Config requires explicit boolean/contact list, existing strict HTTP(S) contact checks and nonempty native-required about; include effective fallback after create/update/delete, reject invalid revealed config. Shadowed source edits are explicitly shown, not silently called active-config changes.
- Validate operations/existence/no-op and entire candidate source count/size budget before any Git process. A delete is history-preserving, not secure erasure. Untouched malformed sources remain preserved, not silently repaired.
- Management preview and submit require current write/nonarchive/Issue unit/exact supported grant. Source identity/revision and management intent revision bind actor/token/grant/repo/default head/change/derived result. Preview launches no Git and performs no mutation.

## 3. Dedicated worker and submit
- WEB_ISSUE_TEMPLATE_MANAGEMENT_ENABLED defaults false and requires sources/templates; WEB_ISSUE_TEMPLATE_GIT_PATH optional absolute executable. Does not enable web writes/auto-PR/forms/config read routes.
- POST /repos/:id/issue-template-management/preview: {baseRevision,change}; POST .../submit adds expectedRevision, confirm:true, nonAtomic:true.
- Change {operation:create|update|delete,path,source?}. No arbitrary branch/ref/message/URL/author input. Worker fetches server-selected current default ref with advertised filtering, verifies source commit/tree, preserves target regular mode and all other entries; exact single-parent commit; final plan rederivation and audit before one lease push. Native protection is never bypassed. All post-dispatch failures503 unknown, except positively classified stale/native rejection409.
- Postcondition: source proof matches expected file/list set/new commit/tree, native changed template metadata/body/fields or deleted absence, config effective result and validation, final current write/context. ID/hash-only audit, no source/credentials in audit.
- Tests use service-level writer seam for deterministic conflict/unknown/authority/audit cases, not as real delivery evidence. Native worker itself gets real Git/OAuth/protection/concurrency acceptance.

## 4. Real acceptance and regression
- New scripts/verify-issue-template-management-portal.ts: real owner/writer/read four-scope sessions, template Markdown/form/config create/edit/delete, config fallback, protected default branch rejection, concurrent different-target submissions one winner, actual final-check downgrade/no-push, post-push revoke/unknown independently confirmed by owner. No response mocks/seeded business DB; fixture changes separate from product writes.
- Full source proof and existing template/config/CRLF/auto-PR regression plus new unit, full server, tsc/build/workbench. Freeze source, preserve all old evidence, archive raw logs/failed attempts with hashes and -text; close only own instances. Local commit, no push/main/deployment/production approval.

## Completion boundary
Only count a new limited business capability after real create/edit/delete + safe publication/config fallback + authority/conflict/unknown tests pass. Not complete F08, general YAML, legacy templates, arbitrary Git editing, full template UI or all B. Keep global goal active.
