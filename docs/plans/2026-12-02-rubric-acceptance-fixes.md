# Historical Tag and Capability Gating Implementation Plan

**Goal:** Pass the two P1 acceptance gaps without changing platform administration or production configuration.

**Architecture:** The tag form uses the existing paginated history endpoint pinned to the selected branch head. The write request preserves the current branch-head precondition, and the server verifies a separately selected tag target against that exact history page before its existing single write and readback. The signed-in Gitea `/me` response publishes optional capability states; UI guards hide each explicitly closed action and skip its requests while leaving direct API and authorization behavior unchanged.

**Tech Stack:** TypeScript, Fastify, React, TanStack Query, Playwright, Gitea.

---

### Task 1: Tag a selected historical commit

1. Add failing cases in `server/refs.test.ts` for a historical target and for a target absent from the pinned history. Verify with `node --import tsx --test server/refs.test.ts`.
2. Extend only tag creation in `shared/contracts.ts` and `server/refs.ts` to accept a paired `commitSha` and `commitPage`, validate the bounded page, verify the typed commit and keep the existing stale-base, authorization and single-write behavior.
3. In `src/RepositoryRefs.tsx`, keep the default branch-head behavior and add an on-demand paginated history picker. Reset confirmation when the target changes. Test in `tests/browser/refs-forks.spec.ts`.

### Task 2: Skip disabled optional capabilities

1. Add a Playwright case that publishes mixed and all-off capability states and fails on accidental requests. Server tests assert that `/me` derives the states from the same flags used by affected routes.
2. Update `server/app.ts` and `shared/contracts.ts`; gate the affected paths in `src/App.tsx`, `src/Notifications.tsx`, `src/Subscriptions.tsx`, `src/RepositoryRefs.tsx`, `src/Collaboration.tsx`, `src/IssueMetadata.tsx`, `src/IssueTemplateComposer.tsx`, `src/NativeReviewDiff.tsx` and `src/PullDrafts.tsx`. Missing capability metadata remains compatible; explicit false never triggers the associated request.
3. Verify that open modules and genuine errors still behave normally with their existing browser and server regressions.

### Task 3: Final acceptance

1. Build and run the automated regressions on the isolated worktree.
2. Use a fresh loopback Gitea database and OAuth accounts; create a branch, select a non-head commit in the portal, create its tag and publish a Release in the same repository. Compare the portal, Gitea and Git refs.
3. Revisit the reported workflow in the same fixture with optional capabilities closed. Require zero requests to those disabled endpoints and zero 503 responses. Record the evidence and commit the verified changes locally; do not push or deploy.

### Isolated verification record

Run `npm run build` and `npm run verify:collaboration -- --rubric-acceptance` with the local Gitea binary at `.runtime/native-gitea/gitea-28.2.0-windows-amd64.exe`. The verifier starts a new loopback Gitea database and prints the path to its `rubric-acceptance.json`. The optional `ISOLATED_GITEA_PORT` and `ISOLATED_PORTAL_PORT` variables override the local ports.

On 2026-12-02 the portal created `rubric-tag` at historical commit `0c9d58813d7c95f233fb881adefb92f983ce04dd` and published Release #1. The portal confirmation, native Gitea API and Git reference agreed. The separate branch stayed at head `cea0c43d6bbbae195e58ef64dbdb4a8a2613dc15`. A stale branch-head precondition still returned 409. The browser visited nine paths and recorded 26 portal responses, with zero disabled-capability requests and zero HTTP 503 responses. The enabled inbox and ordinary PR diff both returned 200. Read-only clone, push denial and settings denial were also rechecked.
