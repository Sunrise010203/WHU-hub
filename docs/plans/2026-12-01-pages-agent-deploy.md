# Pages Agent Deployment Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Let a Windows Agent publish local static Pages artifacts without installing a CLI or operating the browser.

**Architecture:** Bind an expiring project-scoped bearer credential to an existing portal session using device-code pairing. Reuse the Pages quick-upload handler and commit checks behind a separate, exact route namespace; keep webpage routes Cookie/CSRF-only.

**Tech Stack:** Fastify, React, TypeScript, Node crypto, PowerShell and the current Pages publisher.

---

Specification: `docs/superpowers/specs/2026-12-01-pages-agent-deploy-design.md`. Work in the existing checkout because its uncommitted AI Pages entry is the feature baseline; preserve other edits. Do not push or use production credentials.

### Task 1: Pairing, identity and route isolation

**Files:** `server/pages-agent.ts`, `server/app.ts`, `server/pages-agent.test.ts`, `shared/pages-agent.ts`.

1. Add route tests: `assert.equal((await anonymous('POST', bind, { code })).statusCode, 403)`; poll before binding returns pending, only the original device can redeem exactly once, and a revoked/expired session cannot be reused. Verify anonymous bounds and exact route isolation.
2. Run `npx tsx --test server/pages-agent.test.ts`; expect the new endpoint assertions to fail before registration.
3. Add a bounded in-memory device store. Generate independent codes with Node crypto, store secret digests only, and bind a redeemed token to the active portal session and selected repository. A fixed return destination for pairing survives the existing OAuth flow; no arbitrary redirects.
4. Run the new tests plus `npx tsx --test server/auth-entry.test.ts`; expect both suites to pass.

### Task 2: Reuse the Pages publisher

**Files:** `server/pages.ts`, `server/app.ts`, `server/pages-agent.test.ts`.

1. Extend tests to send `application/octet-stream` HTML/ZIP with a bearer token, then assert the returned `activeId` and anonymously served new content. Cover wrong projects, no or stale revision, disallowed overwrite/pause, missing or mixed credentials, and existing browser upload CSRF.
2. Run the Agent test and `npx tsx --test server/pages-quick.test.ts`; expect only missing Agent routes to fail.
3. Register Agent status and the two upload formats under the explicit Agent prefix. Load identity from the bound session, validate before body consumption and again before commit, and reuse the existing publication path. Require explicit permission flags for overwrite and pausing an active source. Do not expose management operations to the Agent token.
4. Rerun both suites; expect them to pass.

### Task 3: User entry points and PowerShell workflow

**Files:** `src/App.tsx`, `src/PagesAgentDeploy.tsx`, `src/PagesAgentConnect.tsx`, `scripts/pages-agent-deploy.ps1`, `server/pages-agent-client.test.ts`, `docs/campus-workflows.md`.

1. Add coverage for fixed OAuth return, prompt target and explicit overwrite/pause consent. Use a generated PowerShell invocation with the non-secret target and CAS values only.
2. Add the public pairing screen using existing login and CSRF helpers; preserve the existing AI deployment page and its styling conventions. Generate a project-specific prompt using status from the selected target. Embed the reviewed PowerShell client as an inspectable script block, not a new installer: keep tokens in process memory or DPAPI-protected per-user storage, validate the known origin, poll, perform status/HTML/ZIP upload, verify the active receipt and check anonymous access. Never retry an ambiguous write. Pass `-MaximumRedirection 0` to credential-bearing PowerShell requests.
3. Run `npm run build`, `npm run test:campus` and focused local smoke checks with PowerShell, then `npm test`. Verify unauthorized/conflict failures leave the live version unchanged. Keep any commits path-specific; do not stage previously existing user edits.
