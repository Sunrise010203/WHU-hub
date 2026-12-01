# WHU-hub VSIX Collaboration Signals Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Ship read-only project pairing, a local overlap radar, and an evidence-based delivery preflight in the existing VSIX workbench.

**Architecture:** Reuse the tested device-code data flow with separate credentials and exact routes; expose only sanitized, current Gitea facts. The editor compares remote PR paths to local paths without uploading local changes. Existing Git and web delivery remain write authorities.

**Tech Stack:** Fastify, TypeScript, React, VS Code native APIs, Node test, local Gitea.

---

Specs: `docs/superpowers/specs/2026-12-01-vsix-collaboration-signals-design.md`; batch two `2026-12-01-vsix-task-context-design.md`; batch three `2026-12-01-vsix-course-troubleshooting-design.md`. Use the existing portal checkout and `autonomous-agent-convergence` extension candidate. Their local revisions include uncommitted baseline changes; do not reset, restage, or copy them wholesale. Commit only cleanly separable changes.

### Task 1: Repository-only read grant

- Add `shared/vsix-signals.ts` for the exact API namespace, browser verification route, and response contracts. Add regression cases in `server/vsix-signals.test.ts`: grant cannot be redeemed twice, different repo/device/bearer prefixes fail, binding requires same-origin browser/CSRF, revoke/logout/expiry/permission loss stop reads, disabled flag allocates nothing. First run: `npm exec -- tsx --test server/vsix-signals.test.ts` (red before implementation).
- Extend `server/pages-agent.ts` with an independent profile for the supported workbench route namespace; preserve Pages compatibility. Wire `server/app.ts` into its existing HTTPS, browser session, and restricted native device/bearer hooks. Require current Gitea read permissions for preview and bind; assert grant and current repository again before disclosing any results. Add a session-scoped revoke route for workbench grants only.
- Reuse `src/PagesAgentConnect.tsx` with explicit workbench labels and a scoped revoke action. Add the exact browser route in `src/App.tsx` and allow only that destination through existing OAuth. Preserve the default-off gate in development and production sample config.
- Run `npm exec -- tsx --test server/vsix-signals.test.ts server/pages-agent.test.ts server/vsix-handoff.test.ts` and `npx tsc --noEmit`.

### Task 2: Real collaboration facts

- Add `server/vsix-signals.ts`. Test fixture-backed read paths for exact open PR identity/head, renames, self exclusion, bounded/partial reads, and inaccessible fork sources. Include target SHA drift, protected direct push, lack of branch/advanced rule data, and private course repository qualification without exposing feedback.
- Reuse `GiteaAdapter.request` with fixed paths and the caller's identity; no admin account, arbitrary URL/route, or write API. Check stable PR head and source access around reads; project listing and preflight explicitly distinguish partial/unknown from empty/pass. Read policy through available native fields only and use existing campus qualification. A candidate that is not yet on Gitea cannot be reported CI/approval verified.
- Run the focused test file again, plus the portal build. Sanity-check endpoints against disposable real Gitea before citing real behavior.

### Task 3: VS Code commands and delivery gate

- In the candidate checkout, add `vscode-extension/signals-workbench.cjs` and `local-agent/signals-workbench.test.cjs`. Write tests for strict exact origin/ref/response validation, case-sensitive local paths, rename intersection, unknown/partial results, and no log/token/path upload. Run `node --test local-agent/signals-workbench.test.cjs` before/after implementation.
- Wire `vscode-extension/extension.cjs` and `package.json`: native pair/refresh/disconnect, foreground-only radar, click through to PR, separate read-only preflight. Run preflight before the known Git write path when connected; confirmed blockers stop that path. Keep local-only matching, clear on workspace or grant loss, show unknown distinctly, retain old workflows. Cover workspace/delivery drift or cancellation with the actual adapter where possible.
- Include the module in `scripts/package-vscode-agent.ts`; update `vscode-extension/README.md` and portal `docs/help.md`. Produce a unique Windows VSIX with `npm run agent:vscode:package -- --output <new absolute .vsix path>`. Verify `node --check`, focused extension tests, isolated installation and real Gitea cases. Record the exact hash, what was tested in the host, and anything not yet validated. No production flags or release actions.

### Checkpoint and later batches

- Review the first independently testable batch before exposing the next read scopes. Batch two uses committed-line Git origin and authoritative PR/issue evidence, existing task and dependency checks, then a local preview/copy-only trusted task packet. Batch three adds versioned course entries with educator/explicit TA write access on the portal and on-demand local-only literal matching in the editor. Prepare their file-by-file plans at the checkpoint, using the already approved specs and preserving the same delivery boundaries.

### Verification checkpoint

- Batch 1 preview: `whuhub-collaboration-signals-preview-0.19.3.vsix` (103 entries, 9,197,716 bytes, SHA-256 `7f2298167d0bd3eca993a0ef6c61f7f84b3363063cd40264120961f1d90ffb16`). Five workbench commands and built-in Git API activated in an isolated Windows VS Code profile.
- Real disposable HTTPS Gitea 28.2.0: peer OAuth login, browser project preview/binding, installed client saw the exact peer PR SHA and `solution.txt`, local-only intersection, protected `main` blocked direct push, candidate CI/signature/review stayed unknown. Browser revocation made the same installed credential fail with 401.
- Combined workbench preview and later acceptance: [task context and course plan](2026-12-01-vsix-task-and-course.md). No production toggle, production repository write, deployment or Marketplace publication.
