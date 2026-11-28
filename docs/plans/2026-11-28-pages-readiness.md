# Pages Readiness Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Make Pages discoverable in both modes, explain the existing publication limits before submission, and verify the Pages proxy contract without a deployed site.

**Architecture:** Reuse the portal navigation, existing publishing forms and runtime status command. Keep quota policy shared between the server and client; probe the independent root with a credential-free HEAD without changing publication behavior.

**Tech Stack:** React, TypeScript, Fastify, Node fetch and test runner, Playwright.

---

Design: `docs/superpowers/specs/2026-11-28-pages-readiness-design.md`.

### Task 1: Navigation and publication guidance

- Test: `tests/browser/campus.spec.ts` and `tests/browser/document-workspace.spec.ts`. Keep the existing mobile route-width checks and change the document-workspace test's expectation for Pages only. At desktop and mobile widths, open `getByRole('link', { name: '静态网站', exact: true })` from the main navigation in each mode and verify the resulting heading and path. Verify the 200-file, 1 MiB / 5 MiB and local-build copy before consent in the fixed and branch publication tests. Extend the existing invalid snapshot test in `server/pages.test.ts` to verify actionable errors for missing entry points and size limits.
- Red: `npm run test:campus -- --grep 'Pages navigation|static hosting|Pages settings'` on isolated loopback ports. Expect missing document-mode link or missing prerequisite copy.
- Implement: In `src/App.tsx`, add `'/sites'` to the document-mode filter and order after `'/teaching'`, preserving the relative order of other links. In `shared/campus.ts` export `pagesLimits = { files: 200, fileMiB: 1, siteMiB: 5 } as const`; use it in the two help texts (`src/StaticSites.tsx`, `src/PagesSettings.tsx)) and in `server/pages-files.ts` and `server/pages-service.ts`. Retain error codes and limits while directing the user to check the selected directory/version or remove oversized resources.
- Green: Rerun the same browser filter and the Pages backend suites. Retain failure-protection and mobile layout assertions.

### Task 2: Runtime Pages proxy probe

- Test: `server/runtime-tools.test.ts`. Keep the original three-probe contract when unconfigured. Stub credential-free `HEAD https://pages.example.test/` with status 404 and enforceable `sandbox allow-scripts`, `Cache-Control: no-store`, and no `Set-Cookie`. Assert reject-on-redirect, timeout signal, no custom request headers, no response body reads, and failure on unsupported origins, unsafe/missing headers, unexpected status, or request failure.
- Red: `npx tsx --test server/runtime-tools.test.ts` fails for configured Pages because no probe runs.
- Implement: Extend `scripts/runtime-status.ts` after existing checks. Reuse `loadPagesConfig(env, config.portalOrigin, true)`; make one fetch with `{ method: 'HEAD', redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(3_000) }`. Report a stable `pages-proxy` PASS/FAIL row solely from status and response headers. Use the enforcing CSP header, require a sandbox without an effective allow-same-origin flag, and require a real no-store directive rather than matching a substring.
- Green: Run runtime-tools tests and verify the Pages root contract in the existing isolated browser fixture. Reject a trailing DNS dot on the same portal host and loopback aliases via the shared production validation in `server/pages.ts`.

### Task 3: Documentation and final verification

- Update `docs/c-runtime-operations-20261112.md`: exact optional behavior, what it checks, and what still requires an authorized environment. Do not contact production.
- Run `npm test`, `npm run build` and `npm run test:campus` using dedicated loopback ports. Report any pre-existing mixed-suite failures separately.
- Run `git diff --check`. Keep only this scoped change set in the dedicated worktree; do not push or deploy.
