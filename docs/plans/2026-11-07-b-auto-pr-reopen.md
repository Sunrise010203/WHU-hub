# Auto PR Explicit Reopen Implementation Plan

> Execution: follow executing-plans task by task in this chat. User approved the written spec. Keep the existing workspace and unrelated changes; no subagents, commits, push or deployment.

**Goal:** Reopen the current user's closed, unmerged fixed-branch PR only after explicit confirmation, without changing Git refs or review history.

**Architecture:** A separate POST operation validates the confirmed PR/default/draft context, reads native detail and bounded auto-PR state, checks authorization again, PATCHes only state=open once, then independently verifies the result. Native PR metadata has no SHA CAS: post-attempt ambiguity is503, never retry/rollback; file writes remain a separate explicit-lease operation.

**Tech Stack:** TypeScript, Fastify, node:test, isolated Gitea/browser OAuth, existing Git append adapter for regression only.

## Task 1: Failing service/route tests

- Create `server/auto-pr-reopen.test.ts` with an independent native fixture that records every write and can simulate access changes, response loss and unexpected readback.
- Import `reopenAutoPr`; assert exact `PATCH /pulls/1 {state:'open'}`, unchanged refs/number, explicit confirmation and strict inputs, stale SHA, merged/orphan/open/forged identity, post-write ambiguity and no compensation.
- Test session/CSRF/Origin/maintenance/flags,8KiB body and query/id rejection through Fastify.
- Run `npx tsx --test server/auto-pr-reopen.test.ts`; expect failure before implementation.

## Task 2: Minimal service, contract and route

- Modify `shared/contracts.ts`: add `AutoPrReopenRequest` with number/baseBranch/baseSha/draftSha/confirm:true; keep existing state shape.
- Modify `server/auto-pr.ts`: reuse context/writable/readAutoPr. Strictly validate request and bound detail to the current user's fixed auto branch and same repository; check native branch heads before/after. Record started/completed/uncertain metadata, including PR number. No native write other than one state PATCH.
- Modify `server/auto-pr-routes.ts`: add explicit reopen route with shared auth/feature/id/query checks, bodyLimit8192 and status200; no new environment flag or Git requirement.
- Run the new tests and existing auto-pr/web/Git tests, then `npx tsc --noEmit`; expect all pass.

## Task 3: Real OAuth native verification

- Create `scripts/verify-auto-pr-reopen.ts` and a `--auto-pr-reopen-portal` dispatch in `scripts/verify-collaboration.ts` with scope `AUTO_PR_REOPEN_PORTAL_ONLY`; preserve full/default/append verification modes.
- Exercise ordinary collaborator ownership, same PR/comments/reviews/ref preservation, stale confirmations, wrong/merged/deleted targets, readonly/revoked access, subsequent exact-parent append, and a real applied native PATCH with a lost response. Observe mutation count in the test-only in-memory fetch wrapper, never save OAuth.
- Run `npm run verify:collaboration -- --auto-pr-reopen-portal`; require sanitized native report, no retry/close/create/ref movement. Rerun append and default dual-mode slices to guard the existing flow.

## Task 4: Fixtures, documentation and regression

- Update `docs/contracts/dual-mode.examples.json`, `server/dual-mode-fixtures.test.ts`, `docs/API.md`, `docs/backend-dual-mode.md`; add `docs/evidence/2026-11-07-b-auto-pr-reopen.md` with actual results and native metadata race boundary.
- Run `npm test`, `npm run build`, browser regression with separate `.runtime` output/screenshots, and `git diff --check`.
- Distinguish this run's results from previous549/93/29 evidence. Record untested scope honestly; merged new-cycle recovery, orphan recovery, UI and deployment stay excluded.

## Completion checkpoint (2026-11-07)

- Tasks 1–4 completed. Initial test failed on the missing service export before implementation; ten new reopen tests and the fixture assertions now pass. The first anonymous POST assertion was corrected to supply a valid anonymous CSRF session, keeping authentication and CSRF checks separate.
- 573 backend tests and production build passed;93 existing browser regressions passed with separate screenshots/output. Counts include unrelated concurrent work; no frontend or deployment changes were made for reopen.
- Final real OAuth reopen:6 groups, including main advancing while the PR is closed, native state/review preservation, explicit-lease subsequent append, merged/deleted/readonly/revoked refusal, and test transport discarding an already-applied PATCH reply. Original append8 and default-disabled dual-mode5 checks rerun successfully in fresh isolated instances.
- Metadata PATCH has no native SHA CAS, and the response-loss injection is not a TCP-drop test. No merged-cycle/orphan recovery, automatic reopen, rollback, commit/push or deployment. Actual reports and scope are in `docs/evidence/2026-11-07-b-auto-pr-reopen.md`.
