# WHU-hub Native VSIX Workbench Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Deliver Issue-to-PR, campus submission, and Pages publishing workflows that can be used independently of a coding model.

**Architecture:** The portal issues short-lived, single-use read-only task handoffs. The extension checks the matching Git workspace and prepares delivery; the existing portal forms remain the final write authority for PRs and campus submissions. Pages reuses its existing narrow device-pairing and upload protocol.

**Tech Stack:** Fastify, React, TypeScript, VS Code native extension APIs, Node test runner, Playwright, Gitea.

---

Baseline: portal design commit `dc2d7f8`; local extension is in the existing `autonomous-agent-convergence` worktree and includes uncommitted source. Do not replace either checkout with a bare HEAD clone or include unrelated files in commits. Keep runtime installs and verification artifacts out of the portal and extension sources.

### Task 1: Portal handoff and Issue-to-PR

- Create portal `server/vsix-handoff.ts`, `server/vsix-handoff.test.ts`, and `src/VsixHandoff.tsx`; wire `server/app.ts` and the Issue detail/PR composer in `src/Collaboration.tsx`.
- First test that malformed, expired, reused, revoked, and wrong-origin handoffs return no payload. Test concurrent redemption, and that the trusted resolver is used at redemption rather than replaying the response at issue time. Implement a bounded in-memory token store and recheck the session and permissions. Use `npm exec -- tsx --test server/vsix-handoff.test.ts` before and after the implementation.
- Add browser coverage for the clickable VS Code launch URI, copy fallback, and PR prefill without mutating any branch. Verify the PR still requires user confirmation and the real branch/commit is checked by the portal.
- In the extension candidate, create `vscode-extension/native-workbench.cjs` and its Node tests under `local-agent/`; wire the URI handler and commands in `vscode-extension/extension.cjs`, command declarations in `vscode-extension/package.json`, and packaging in `scripts/package-vscode-agent.ts`. Test unsafe origins, URI format, unrelated remotes, and unsafe local Git branches before wiring network/Git behavior. Reuse staged-only review, explicit commit/push confirmation, and the existing Git push path; open the portal PR form only after checking the pushed branch.
- Run focused extension/portal tests, then an isolated Gitea run with exact Issue and PR numbers, changed branch commit, and unchanged target SHA. Commit only the slice if tracked changes can be separated cleanly.

### Task 2: Course assignments and claimed challenges

- Extend `server/campus-routes.ts` with the existing student/claim/visibility guards for desktop handoff; limit handoff to requirements, deadline, and current student's permitted feedback. Add isolated tests for unauthorized students, cross-user feedback, and unclaimed challenges.
- Add launch/prefill in `src/Campus.tsx`. Keep the existing final submission form and its file selection/request-ID flow; only prefill a validated repository and fixed SHA. In the extension workbench, open the portal selection form for a confirmed pushed revision; do not submit automatically.
- Run focused backend and `npm run test:campus` coverage; check an assignment and claimed challenge with distinct real test identities; verify fixed source and receipt. Commit only the slice.

### Task 3: Pages and packaging

- In the extension workbench, use `shared/pages-agent.ts`, `server/pages-agent.ts`, and `scripts/pages-agent-deploy.ps1` as the protocol reference. Exercise native single-file HTML/ZIP selection, byte-limit enforcement before upload, no redirects, remote deployment revision checks, explicit approval, and returned active deployment confirmation. Add mock protocol success/refusal/cancellation/unknown-result tests before wiring the command. Do not introduce a new portal write API for Pages.
- Update extension `README.md` and portal `docs/help.md`. Build the portal with `npm run build`. Package from the extension candidate with `npm run agent:vscode:package -- --output <unique-test-output>` using the packager's supported arguments, and verify that the new module is present. Exercise installation and three workflows in an isolated VS Code profile. Record exact baseline, VSIX hash, successes, and any real-environment checks not run.

### Preview verification (2026-12-01)

- Portal baseline `dc2d7f8`; extension candidate baseline `f298c7b` in `autonomous-agent-convergence`. The preview uses local changes in both workspaces, not a merged or released revision. Existing edits were not staged or reset.
- Package: `whuhub-native-workbench-preview-0.19.2.vsix`, Windows x64, 102 entries, 9,192,032 bytes, SHA-256 `8ec19b4be8cf78ed52ff9b86b603ad411cfc0f6416a60211f832218b924de946`. The actual VS Code host activated the isolated installation and registered all three workbench commands.
- Portal production build passed; focused handoff and Pages API tests **9/9**; campus browser regression **11/11** on the full rerun. Extension-focused protocol and real staged-tree Git tests **6/6**.
- Real isolated HTTPS Gitea/portal with separate OAuth teacher and student accounts: browser Issue handoff → Git staged tree → verified push → real PR with the correct Issue and unchanged target branch; coursework and claimed challenge returned fixed-version submissions visible to their teacher without repository access. Verified clipboard-denial fallback, no remote write after cancelling or detecting branch drift, and the student's own feedback on a later handoff. The modules loaded from the installed VSIX also paired and published HTML and ZIP to Pages; both links were verified anonymously. A local fixture script and receipts are under `.runtime/vsix-native-tls/` (not production data).
- The real host smoke test, installed-module/browser integration, and mocks are separate evidence. Operating-system URI dispatch, manual completion of the full VS Code modal flow, cohort comparison, SSH remotes, and non-Windows packaging were not validated. No production site flag was enabled, no production repository was written, and no marketplace package was published.
