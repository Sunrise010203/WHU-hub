# Backend Entry Hardening Implementation Plan

> Execute sequentially in the existing isolated worktree using the executing-plans workflow. User approved the written design on 2026-11-26; no further scope approval is needed for these tasks.

**Goal:** Fix the three reproduced anonymous-session/OAuth issues without weakening current authorization or changing production settings.

**Architecture:** Keep the existing session Map and shared revocation directory. Admit anonymous sessions only through bootstrap routes, bound their lifetime/count/allocation rate, and bind each OAuth exchange to its exact still-current attempt. Preserve existing API status codes, CSRF, PKCE and secret filtering.

**Tech Stack:** Existing TypeScript, Fastify, Node test runner, tsx and Playwright; no added dependencies.

## Task 1: Anonymous session admission

Files: modify `server/app.ts`; add `server/session-admission.ts` and `server/session-admission.test.ts`; add `server/auth-entry.test.ts`.

1. Add HTTP regression assertions: unauthorized/unknown/invalid-CSRF/callback requests never issue session cookies, a flood beyond the old 20,000 capacity does not prevent bootstrap, and bootstrap cookies expire in 600 seconds. Run `node --import tsx --test server/auth-entry.test.ts` against the old code and retain the failure log in `.runtime/security-entry-audit-20261126/`.
2. Implement the smallest bounded admission helper: anonymous lifetime 600,000 ms/count 2,000; global stored-session cap 20,000; token bucket capacity 60/refill 10 per second. Keep the clock injectable only in the helper for deterministic tests; do not add production configuration switches.
3. Use only matched GET/HEAD me and GET login routes to create anonymous sessions. Other requests use non-stored request context, never accepted for CSRF or authenticated access. Preserve account-route Map deletions and shared revocation; prune expired anonymous records before admission and ensure logout remains possible at capacity.
4. Test limits/refill/clock rollback/expiry/rotation/logout, spoofed forwarded headers and independent apps. Re-run the HTTP tests and account/shared-session/static/operations suites.
5. Check the exact diff and commit only this task's files after passing relevant checks.

## Task 2: OAuth attempt binding

Files: modify `server/app.ts`; extend `server/auth-entry.test.ts`.

1. Add failing tests for invalid state preserving pending login, one exchange under duplicate callbacks, newer login superseding an in-flight exchange, malformed input, expiry and logout during exchange. Use deferred mock responses, not timing sleeps.
2. Keep a consumed marker on each attempt. Validate before consumption; consume synchronously before awaiting exchange. Before/after exchange require the exact original attempt and active session; stale responses cannot rotate or issue authenticated cookies.
3. Run OAuth/app/account/shared-session suites, preserve PKCE/scope/state and existing revocation assertions, and commit only passing targeted changes.

## Task 3: Privacy, compatibility and closeout

Files: extend `server/auth-entry.test.ts` only where needed; add a concise `docs/evidence/2026-11-26-backend-entry-hardening.md`; update the approved design's implementation status.

1. Add sentinel checks for errors/state JSON, secure cookie attributes, unknown routes, static traversal and authenticated download regressions. Existing safe behavior is a passing control, not a newly fixed vulnerability.
2. Run `npm test`, `node node_modules/typescript/bin/tsc --noEmit`, `npm run build` and affected browser suites sequentially where they share dist/output. Keep complete logs ignored under `.runtime/`.
3. Inspect available verified Gitea binaries/fixtures without reading old credentials. Run a new isolated real OAuth verification if the required binary/static files are available; otherwise explicitly report NOT_RUN and why. Do not copy real databases/configuration or touch running instances.
4. Review scope, diff, tests, worktree status and residual limitations. Record exact passing/failing counts and distinguish mock/real/production. Commit the isolated candidate only when its recorded status is accurate; never push/merge/deploy.

## Acceptance and progress

- [x] Task 1: original capacity reproducer no longer allocates cookies or blocks bootstrap; bounded quotas verified.
- [x] Task 2: each current OAuth attempt exchanges at most once; superseded attempts cannot authenticate.
- [x] Task 3: privacy/compatibility checks and all available verification recorded accurately.

Product changes were kept in one atomic commit (`72f82ca`) because both session admission and callback handling touch the same session lifecycle. Evidence: `docs/evidence/2026-11-26-backend-entry-hardening.md`. No push, main merge or deployment.

Stop only for an actual scope/resource decision; ordinary test failures are investigated and fixed without weakening the approved invariants.
