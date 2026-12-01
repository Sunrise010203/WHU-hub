# VSIX and portal UI cohesion Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Make the VSIX workbench and its portal screens recognizable as one product, without moving native approval or authentication into Webviews.

**Architecture:** Reuse the portal operating palette, compact radius and control hierarchy in the VSIX, using VS Code's surfaces, focus and contrast tokens. A strict local-only Webview intent maps fixed controls to existing native commands. Keep the existing React pairing and course state and reuse campus controls with scoped layout styles.

**Tech Stack:** React, CSS custom properties, VS Code Webview, Node test, Playwright CLI.

---

1. Side panel: in candidate `vscode-extension/{ui.cjs,sidebar.js,sidebar.css,extension.cjs}`, expose six existing native tools and the two setup actions. In `local-agent/workbench-sidebar.test.cjs` assert one accessible control per approved action and deny arbitrary commands, unexpected properties, and credential-bearing payloads. Check animated effects are not needed; use expanded/collapsible HTML details inside the scrolling conversation.
2. Portal: in `src/{PagesAgentConnect.tsx,CourseLibrary.tsx,workbench-ui.css}`, use existing `--ui-*`, campus form, button and state patterns. Pairing tiers: step, account, repository preview, reversible connection. Course tiers: current experiment, management, editor and entry list. Keep exact routes, request shapes, authorization and confirm actions.
3. Verify: portal `npm run build -- --logLevel error` and campus/pairing regressions; candidate `node --test local-agent/workbench-sidebar.test.cjs local-agent/native-context.test.cjs local-agent/signals-workbench.test.cjs`; browser checks with narrow/wide, light/dark/high contrast and keyboard activation. Package Windows preview to a new local `.vsix` using `npm run agent:vscode:package -- --output <path>`. Do not deploy, publish or stage mixed baseline changes.

## Verification — 2026-12-01

- Portal production build, 15 portal tests, eight extension tests and JS syntax checks passed.
- Local browser fixtures use the actual UI components with sample API replies and VS Code theme tokens. At 272 px the sidebar fit in light, dark and high contrast, supported keyboard collapse and shortcut activation, and kept the mode selector readable with a keyboard focus ring. At 375 px the pairing preview, bind and revoke flow fit without horizontal overflow. At 1260/375 px the course page used two/one columns respectively and focused the populated form when editing.
- Windows x64 preview `whuhub-native-workbench-preview-0.19.7.vsix`: 104 files, 9,206,824 bytes; SHA-256 `43fd814acc5e3c05b3f9b7fb3ba008b77d2ee61e435352f38f2fe574fb35c0e4`. An isolated VS Code host installed and activated this exact package, opened the sidebar and registered all eight fixed native commands. This did not exercise each native dialog or contact the live portal.
- No deployment or Marketplace publication.
