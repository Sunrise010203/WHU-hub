# Pages Deployment Reliability Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Make fixed publication atomic with pausing the source, and give branch deployments bounded recovery from known temporary upstream failures.

**Architecture:** Reuse the existing SQLite transaction and compare both the active ID and the source revision. Persist a bounded retry marker in the existing source JSON and consume it through the existing polling loop before reading snapshot content.

**Tech Stack:** TypeScript, SQLite, Fastify injection, Node test runner and mock clock, Playwright.

---

Design: `docs/superpowers/specs/2026-11-28-pages-deployment-reliability-design.md`.

### Task 1: Atomic fixed publication

- In `server/pages.test.ts`, assert overall state (active ID, source revision/enabled, releases) after validation failure, final auth failure, source edit, a winning auto deployment, and a SQLite failure while pausing. Also test successful pause and cancellation of a competing in-flight branch deployment.
- Run `npx tsx --test server/pages.test.ts`. Expect regressions for rejected requests that still pause or overwrite the source before the fix.
- In `server/pages.ts`, capture `store.source(id)?.revision ?? null` before the reader/snapshot awaits and call `store.publish(value, files, previous, { mode: 'fixed', revision })` only after final authorization. In `server/campus-store.ts`, compare the source revision inside the existing transaction, then pause the matched source inside that same transaction. Update `server/pages-service.ts` to use the explicit branch guard with its original semantics.
- Rerun `server/pages.test.ts` and both public eligibility suites.

### Task 2: Bounded transient retry

- In `server/pages-branch.test.ts`, inject temporary faults after SHA resolution and advance the clock over 60 seconds and five minutes; assert no early reads, no fourth attempt, preservation during branch lookup failure, re-resolution of newer targets, and stale plan cancellation after source changes, manual redeploy, pause or withdrawal. Reopen actual SQLite to verify persisted waiting and no replay after interrupted retry.
- Run `npx tsx --test server/pages-branch.test.ts`. Expect failures for missing automatic recovery.
- In `shared/campus.ts` add optional `retry?: { commitSha: string; retriesUsed: number; notBefore: number }` to `PagesSource`. In `server/campus-store.ts` preserve the last pinned SHA and retry plan when targeted by an update and clear the marker when pausing. In `server/pages-service.ts` schedule only for `UPSTREAM_BUSY` and `UPSTREAM_UNAVAILABLE` after pinning an automatic target; dequeue before snapshot read, and only at the next regular poll at/after the deadline. Keep a known SHA on a pre-pin lookup failure, stop on success/permanent failure or when exhausted. Keep final validation and compare-and-swap before publication.
- Rerun the branch suite and test the restart and permission cases.

### Task 3: Regression and handoff

- Update the Pages workflow notes in `docs/campus-workflows.md` and the existing form/log guidance in `src/PagesSettings.tsx` if it still claims no retry for any unchanged SHA.
- Run the Pages and runtime unit suites, `npm run build`, the Pages browser focus and the mixed campus suite on isolated loopback ports. Report known baseline failures separately; do not change unrelated tests or visit production.
- Check `git diff --check` and commit only this scoped implementation in the dedicated worktree. Do not push or deploy.
