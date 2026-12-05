import { verifyForkMergeLineagePortal } from './verify-fork-merge-lineage-portal';
import { verifyForkFeedbackLineagePortal } from './verify-fork-feedback-lineage-portal';
import { verifyForkReadLineagePortal } from './verify-fork-read-lineage-portal';
import { verifyForkLifecyclePortal } from './verify-fork-lifecycle-portal';
import { verifyForkHistoryPortal } from './verify-fork-history-portal';
import { verifyForkNetworkGate } from './verify-fork-network-gate';
import { verifyPrThreadReplyGate } from './verify-pr-thread-reply-gate';
import { verifyForkConflictResolutionPortal } from './verify-fork-conflict-resolution-portal';
import { verifyForkReviewIsolationGate } from './verify-fork-review-isolation-gate';
import { verifyIsolatedReviewPortal } from './verify-isolated-review-portal';
import { verifyForkSyncWritePortal } from './verify-fork-sync-write-portal';
import { verifyForkSyncWriteGate } from './verify-fork-sync-write-gate';
import { verifyWikiGitRestoreGate } from './verify-wiki-git-restore-gate';
import { verifyWikiHistoryRestorePortal } from './verify-wiki-history-restore-portal';

import { verifyIssueTemplateManagementPortal } from './verify-issue-template-management-portal';
import { verifyIssueAdvancedLabelsPortal } from './verify-issue-advanced-labels-portal';
import { verifyIssueTemplateSourcesPortal } from './verify-issue-template-sources-portal';
import { verifyIssueTemplateSourcesGate } from './verify-issue-template-sources-gate';
import { verifyOrganizationSelfExitGate } from './verify-organization-self-exit-gate';
import { verifyReleaseAssetDeleteGate } from './verify-release-asset-delete-gate';
import { verifyReleaseAssetDeletePortal } from './verify-release-asset-delete-portal';
import { verifyDiscussionsNotificationsPortal } from './verify-discussions-notifications-portal';
import { verifyDiscussionsTagsPortal } from './verify-discussions-tags-portal';
import { verifyDiscussionsHistoryRestorePortal } from './verify-discussions-history-restore-portal';
import { verifyDiscussionsSearchPortal } from './verify-discussions-search-portal';
import { verifyDiscussionsOrganizationPortal } from './verify-discussions-organization-portal';
import { verifyDiscussionsGovernancePortal } from './verify-discussions-governance-portal';
import { verifyIndependentDiscussionsPortal } from './verify-independent-discussions-portal';
import { verifyIndependentDiscussionsGate } from './verify-independent-discussions-gate';
import { verifyTemplateCrlfGate } from './verify-template-crlf-gate';
import { verifyProjectFieldBatchPortal } from './verify-project-field-batch-portal';
import { verifyProjectUnassignedGate } from './verify-project-unassigned-gate';
import { verifyProjectPlanningPortal } from './verify-project-planning-portal';
import { verifyProjectPlanningGate } from './verify-project-planning-gate';
import { verifyProjectSavedRoadmapsPortal } from './verify-project-saved-roadmaps-portal';
import { verifyProjectPortfolioPortal } from './verify-project-portfolio-portal';
import { verifyProjectRequiredPortal } from './verify-project-required-portal';
import { verifyProjectDefaultsPortal } from './verify-project-defaults-portal';
import { verifyProjectFormulasPortal } from './verify-project-formulas-portal';
import { verifyProjectRecurringPortal } from './verify-project-recurring-portal';
import { verifyProjectIterationsPortal } from './verify-project-iterations-portal';
import { verifyProjectRoadmapPortal } from './verify-project-roadmap-portal';
import { verifyProjectMultiSelectPortal } from './verify-project-multi-select-portal';
import { verifyProjectMembershipPortal } from './verify-project-membership-portal';
import { verifyProjectMembershipGate } from './verify-project-membership-gate';
import { verifyProjectCombinedFiltersPortal } from './verify-project-combined-filters-portal';
import { verifyProjectCustomFieldsPortal } from './verify-project-custom-fields-portal';
import { verifyProjectCustomFieldsGate } from './verify-project-custom-fields-gate';
import { verifyProjectSavedViewsPortal } from './verify-project-saved-views-portal';
import { verifyCodeSearchPortal } from './verify-code-search-portal';
import { verifyDiscussionsReportsPortal } from './verify-discussions-reports-portal';
import { verifyPublicContributionsPortal } from './verify-public-contributions-portal';
import { verifyProjectReportsPortal } from './verify-project-reports-portal';
import { verifyDocumentWorkspace } from './verify-document-workspace';
import { verifyCodeSearchGate } from './verify-code-search-gate';
import { verifyIssueBatchPortal } from './verify-issue-batch-portal';
import { verifyIssueBatchGate } from './verify-issue-batch-gate';
import { verifyIssueBatchPlanGate } from './verify-issue-batch-plan-gate';
import { verifyIssueBatchPlanPortal } from './verify-issue-batch-plan-portal';
import { verifyCommentSearchPortal } from './verify-comment-search-portal';
import { verifyCommentSearchGate } from './verify-comment-search-gate';
import { verifyIssueTemplateConfigPortal } from './verify-issue-template-config-portal';
import { verifyIssueTemplateConfigGate } from './verify-issue-template-config-gate';
import { verifyIssueFormPresentationPortal } from './verify-issue-form-presentation-portal';
import { verifyIssueFormPresentationGate } from './verify-issue-form-presentation-gate';
import { verifyContributionHeatmapGate } from './verify-contribution-heatmap-gate';
import { verifyProjectMetadataFilterPortal } from './verify-project-metadata-filter-portal';
import { verifyProjectLogicPortal } from './verify-project-logic-portal';
import { verifyProjectLogicGate } from './verify-project-logic-gate';
import { verifyProjectViewPortal } from './verify-project-view-portal';
import { verifyProjectViewGate } from './verify-project-view-gate';
import { verifyProjectMetadataFilterGate } from './verify-project-metadata-filter-gate';
import { verifyProjectBoardFilterGate } from './verify-project-board-filter-gate';
import { verifyProjectBoardFilterPortal } from './verify-project-board-filter-portal';
import { verifyIssueAssigneesPortal } from './verify-issue-assignees-portal';
import { verifyMilestoneGuardsPortal } from './verify-milestone-guards-portal';
import { verifyDraftMilestonesGate } from './verify-draft-milestones-gate';
import { verifyTeamReviewerGate } from './verify-team-reviewer-gate';
import { verifyTeamReviewerPortal } from './verify-team-reviewer-portal';
import { verifySearchFiltersGate } from './verify-search-filters-gate';
import { verifySearchFiltersPortal } from './verify-search-filters-portal';
import { verifyForkContentPortal } from './verify-fork-content-portal';
import { verifyForkContentGate } from './verify-fork-content-gate';
import { verifyPublicActivityPortal } from './verify-public-activity-portal';
import { verifyPublicActivityGate } from './verify-public-activity-gate';
import { verifyWikiUnicodeWritePortal } from './verify-wiki-unicode-write-portal';
import { verifyWikiUnicodeWriteGate } from './verify-wiki-unicode-write-gate';
import { verifyTemplateMetadataPortal } from './verify-template-metadata-portal';
import { verifyTemplateMetadataGate } from './verify-template-metadata-gate';
// Creates an isolated disposable Gitea instance. Never reads existing credentials or .env.
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import { GiteaAdapter, OAUTH_SCOPES } from '../server/gitea';
import { GiteaCollaboration } from '../server/collaboration';
import { PortalError, type Identity } from '../server/domain';
import type { CollaborationAnswer, PullRequest } from '../shared/contracts';
import { createApp } from '../server/app';
import { chromium } from '@playwright/test';
import { verifySecurity } from './verify-security';
import { verifyAgent } from './verify-agent';
import { verifyRepositoryCapabilities } from './verify-repository-capabilities';
import { verifyWebChanges } from './verify-web-changes';
import { verifyDualMode } from './verify-dual-mode';
import { verifyGitLease } from './verify-git-lease';
import { verifyAutoPrAppend } from './verify-auto-pr-append';
import { verifyAutoPrReopen } from './verify-auto-pr-reopen';
import { verifyAutoPrLifecycle } from './verify-auto-pr-lifecycle';
import { verifyRepositoryArchive } from './verify-repository-archive';
import { verifyRepositoryLifecycle } from './verify-repository-lifecycle';
import { verifyRepositoryLifecycleRecovery } from './verify-repository-lifecycle-recovery';
import { verifyRefCapabilities } from './verify-ref-capabilities';
import { verifyRefs } from './verify-refs';
import { verifyForkCapabilities } from './verify-fork-capabilities';
import { verifyForks } from './verify-forks';
import { verifyForkDiffCapabilities } from './verify-fork-diff-capabilities';
import { verifyForkDiff } from './verify-fork-diff';
import { verifyForkReviewCapabilities } from './verify-fork-review-capabilities';
import { verifyForkReviews } from './verify-fork-reviews';
import { verifyForkSyncCapabilities } from './verify-fork-sync-capabilities';
import { verifyIssueLabelCapabilities } from './verify-issue-label-capabilities';
import { verifyIssueLabelBoundaries } from './verify-issue-label-boundaries';
import { verifyIssueMetadataCapabilities } from './verify-issue-metadata-capabilities';
import { verifyIssueMetadata } from './verify-issue-metadata';
import { verifySubscriptionCapabilities } from './verify-subscription-capabilities';
import { verifySubscriptionV2Capabilities } from './verify-subscription-v2-capabilities';
import { verifySubscriptions } from './verify-subscriptions';
import { verifyReleaseCapabilities } from './verify-release-capabilities';
import { verifyReleases } from './verify-releases';
import { verifyNotificationCapabilities, NOTIFICATION_PROBE_SCOPES } from './verify-notification-capabilities';
import { verifyNotificationCountGate } from './verify-notification-count-gate';
import { verifyNotificationCountPortal } from './verify-notification-count-portal';
import { verifyOrganizationCapabilities } from './verify-organization-capabilities';
import { verifyCampus } from './verify-campus';
import { verifyManagement, MANAGEMENT_PROBE_SCOPES } from './verify-management';
import { verifyAccountCapabilities } from './verify-account-capabilities';
import { verifyAccountPortal } from './verify-account-portal';
import { verifyVersionLifecycle } from './verify-version-lifecycle';
import { verifyVersionPortal } from './verify-version-portal';
import { verifyForkAncestry } from './verify-fork-ancestry';
import { verifyForkAncestryPortal } from './verify-fork-ancestry-portal';
import { verifyPrReviewerRequests } from './verify-pr-reviewer-requests';
import { verifyPrReviewerPortal } from './verify-pr-reviewer-portal';
import { verifyPrReviewThreads } from './verify-pr-review-threads';
import { verifyPrReviewCommentsPortal } from './verify-pr-review-comments-portal';
import { verifyAdvancedProtection } from './verify-advanced-protection';
import { verifyCodeownerProtectionPortal } from './verify-codeowner-protection-portal';
import { verifyPagesEligibility } from './verify-pages-eligibility';
import { verifyWorkspacePortal } from './verify-workspace-portal';
import { verifyFixedTreePortal } from './verify-fixed-tree-portal';
import { verifySqlQueryPortal } from './verify-sql-query-portal';
import { verifyLabelLifecycle } from './verify-label-lifecycle';
import { verifyIntegratedRoles } from './verify-integrated-roles';
import { verifyReviewReleaseGate } from './verify-review-release-gate';
import { verifyReviewReleasePortal } from './verify-review-release-portal';
import { verifyIssueContentGate } from './verify-issue-content-gate';
import { verifyIssueContentPortal } from './verify-issue-content-portal';
import { verifyFileBlameGate } from './verify-file-blame-gate';
import { verifyWikiPortal } from './verify-wiki-portal';
import { verifyWikiGate } from './verify-wiki-gate';
import { verifyWikiHistoryGate } from './verify-wiki-history-gate';
import { verifyWikiRevisionGate } from './verify-wiki-revision-gate';
import { verifyWikiRenameGate } from './verify-wiki-rename-gate';
import { verifyReleaseAssetsPortal } from './verify-release-assets-portal';
import { verifyReleaseAssetsGate } from './verify-release-assets-gate';
import { verifyPullSearchGate } from './verify-pull-search-gate';
import { verifyPullSearchPortal } from './verify-pull-search-portal';
import { verifyWikiHistoryPortal } from './verify-wiki-history-portal';
import { verifySocialPortal } from './verify-social-portal';
import { verifySocialGate } from './verify-social-gate';
import { verifySocialListsGate } from './verify-social-lists-gate';
import { verifySocialListsPortal } from './verify-social-lists-portal';
import { verifySocialCountsPortal } from './verify-social-counts-portal';
import { verifyIssueSearchGate } from './verify-issue-search-gate';
import { verifyIssueSearchPortal } from './verify-issue-search-portal';
import { verifyProjectCardDetachmentPortal } from './verify-project-card-detachment-portal';
import { verifyProjectCardDetachmentGate } from './verify-project-card-detachment-gate';
import { verifyProjectCardPlacementPortal } from './verify-project-card-placement-portal';
import { verifyProjectCardPlacementGate } from './verify-project-card-placement-gate';
import { verifyProjectColumnDefaultPortal } from './verify-project-column-default-portal';
import { verifyProjectColumnDefaultGate } from './verify-project-column-default-gate';
import { verifyReleaseAssetUploadPortal } from './verify-release-asset-upload-portal';
import { verifyReleaseAssetUploadGate } from './verify-release-asset-upload-gate';
import { verifyReleaseAssetRenamePortal } from './verify-release-asset-rename-portal';
import { verifyReleaseAssetRenameGate } from './verify-release-asset-rename-gate';
import { verifyProjectCardOrderGate } from './verify-project-card-order-gate';
import { verifyProjectColumnOrderPortal } from './verify-project-column-order-portal';
import { verifyProjectColumnOrderGate } from './verify-project-column-order-gate';
import { verifyProjectColumnsPortal } from './verify-project-columns-portal';
import { verifyProjectColumnsGate } from './verify-project-columns-gate';
import { verifyProjectsManagementPortal } from './verify-projects-management-portal';
import { verifyProjectsManagementGate } from './verify-projects-management-gate';
import { verifyProjectsReadPortal } from './verify-projects-read-portal';
import { verifyProjectsReadGate } from './verify-projects-read-gate';
import { verifyIssueTemplatesGate } from './verify-issue-templates-gate';
import { verifyPublicSocialListsPortal } from './verify-public-social-lists-portal';
import { verifyColumnPermutationPortal } from './verify-column-permutation-portal';
import { verifyColumnPermutationGate } from './verify-column-permutation-gate';
import { verifyPublicSocialCountsPortal } from './verify-public-social-counts-portal';
import { verifyPublicSocialCountsGate } from './verify-public-social-counts-gate';
import { verifyPublicSocialListsGate } from './verify-public-social-lists-gate';
import { verifyWikiUnicodeReadPortal } from './verify-wiki-unicode-read-portal';
import { verifyWikiUnicodeReadGate } from './verify-wiki-unicode-read-gate';
import { verifyMarkdownIssueApplyPortal } from './verify-markdown-issue-apply-portal';
import { verifyMarkdownIssueApplyGate } from './verify-markdown-issue-apply-gate';
import { verifyIssueFormSubmitPortal } from './verify-issue-form-submit-portal';
import { verifyIssueFormSubmitGate } from './verify-issue-form-submit-gate';
import { verifyIssueFormsGate } from './verify-issue-forms-gate';
import { verifyIssueFormsPortal } from './verify-issue-forms-portal';
import { verifyIssueTemplatesPortal } from './verify-issue-templates-portal';
import { verifyIssueGovernanceGate } from './verify-issue-governance-gate';
import { verifyIssueGovernancePortal } from './verify-issue-governance-portal';
import { verifyCChannels } from './verify-c-channels';
import { verifyCManagedRecovery } from './verify-c-managed-recovery';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dualModeOnly = process.argv.includes('--dual-mode-portal');
const forkDiffOnly = process.argv.includes('--fork-diff-portal');
const gitLeaseOnly = process.argv.includes('--git-lease-gate');
const appendOnly = process.argv.includes('--auto-pr-append-portal');
const reopenOnly = process.argv.includes('--auto-pr-reopen-portal');
const lifecycleOnly = process.argv.includes('--auto-pr-lifecycle-portal');
const archiveGate = process.argv.includes('--repository-archive-gate'), archivePortal = process.argv.includes('--repository-archive-portal');
const isolatedReviewPortal = process.argv.includes('--isolated-review-portal');
const nativeThreadCandidate = process.argv.includes('--native-thread-candidate');
assert.ok(!nativeThreadCandidate || !isolatedReviewPortal, 'Candidate selectors cannot be combined');
const exe = path.join(root, nativeThreadCandidate ? '.runtime/native-gitea-extensions/r01-thread-context/gitea-thread-context.exe' : isolatedReviewPortal ? '.runtime/native-gitea-extensions/r01-review-selection/gitea-review-selection.exe' : '.runtime/native-gitea/gitea-28.2.0-windows-amd64.exe');
if (nativeThreadCandidate) {
  assert.equal(createHash('sha256').update(readFileSync(exe)).digest('hex'), 'd20486a234c29459721ef8f7cfbb818204cac027119681e79db53e02ae43ff63');
  const source = path.join(root, '.runtime/native-gitea-source/829b49c1ae96');
  assert.equal(spawnSync('git', ['-C', source, 'rev-parse', 'HEAD'], { encoding: 'utf8', windowsHide: true }).stdout.trim(), 'cc923bbb55d63489c850cd31a930add2cbfd1a57');
  assert.equal(spawnSync('git', ['-C', source, 'status', '--porcelain'], { encoding: 'utf8', windowsHide: true }).stdout.trim(), '');
}
if (isolatedReviewPortal) {
  assert.equal(createHash('sha256').update(readFileSync(exe)).digest('hex'), 'fda1481627871aee1726efd9de1684b9f1c9e7630d528ac9a2db34e567064bc5');
  const source = path.join(root, '.runtime/native-gitea-source/829b49c1ae96');
  assert.equal(spawnSync('git', ['-C', source, 'rev-parse', 'HEAD'], { encoding: 'utf8', windowsHide: true }).stdout.trim(), '8d48362f15f29ffc351961a1efa377e220ecc536');
  assert.equal(spawnSync('git', ['-C', source, 'status', '--porcelain'], { encoding: 'utf8', windowsHide: true }).stdout.trim(), '');
}
if (!existsSync(exe)) throw new Error('需要已安装的本地 Gitea 二进制；此验证不会自动下载或使用现有数据库。');
const work = path.join(root, '.runtime', `phase2-isolated-${Date.now()}`), port = Number(process.env.ISOLATED_GITEA_PORT || 4580), origin = `http://127.0.0.1:${port}`;
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Invalid isolated Gitea port');
const portalPort = Number(process.env.ISOLATED_PORTAL_PORT || 4480);
if (!Number.isInteger(portalPort) || portalPort < 1024 || portalPort > 65535 || portalPort === port) throw new Error('Invalid isolated portal port');
const occupied = await new Promise<boolean>(resolve => { const socket = net.connect(port, '127.0.0.1'); socket.once('connect', () => { socket.destroy(); resolve(true); }); socket.once('error', () => resolve(false)); });
if (occupied) throw new Error(`${port} 已被使用，未停止或修改原有服务。`);
mkdirSync(work, { recursive: true });
const git = spawnSync('where.exe', ['git.exe'], { encoding: 'utf8', windowsHide: true }).stdout.trim().split(/\r?\n/)[0];
assert.ok(existsSync(git));
const childEnv = { ...process.env, PATH: `${path.resolve(path.dirname(git), '../bin')};${process.env.PATH}` };
const ini = path.join(work, 'app.ini'), unix = (value: string) => value.replaceAll('\\', '/');
writeFileSync(ini, `APP_NAME = Isolated collaboration test\nRUN_MODE = prod\nWORK_PATH = ${unix(work)}\n[database]\nDB_TYPE = sqlite3\nPATH = ${unix(path.join(work, 'data/gitea.db'))}\n[repository]\nROOT = ${unix(path.join(work, 'repositories'))}\nDEFAULT_PRIVATE = private\nSCRIPT_TYPE = sh\n[server]\nHTTP_ADDR = 127.0.0.1\nHTTP_PORT = ${port}\nROOT_URL = ${origin}/\nAPP_DATA_PATH = ${unix(path.join(work, 'data'))}\nDISABLE_SSH = true\nSSH_ROOT_PATH = ${unix(path.join(work, "ssh"))}\nSSH_CREATE_AUTHORIZED_KEYS_FILE = false\nOFFLINE_MODE = true\n[security]\nINSTALL_LOCK = true\nSECRET_KEY = ${randomBytes(32).toString('hex')}\nINTERNAL_TOKEN = ${randomBytes(32).toString('hex')}\n[service]\nDISABLE_REGISTRATION = true\nREQUIRE_SIGNIN_VIEW = true\n${process.argv.includes('--repository-lifecycle') ? '[migrations]\nEGRESS_MODE = strict\nALLOWED_HOST_LIST = 127.0.0.1:4497\nSKIP_TLS_VERIFY = false\nMAX_ATTEMPTS = 1\n' : ''}[actions]\nENABLED = false\n[webhook]\nALLOWED_HOST_LIST = 127.0.0.1\n[git]\nPATH = ${unix(git)}\n[log]\nMODE = file\nROOT_PATH = ${unix(path.join(work, 'log'))}\nLEVEL = Warn\n`, { mode: 0o600 });
const common = ['--work-path', work, '--config', ini];
if (isolatedReviewPortal || nativeThreadCandidate) writeFileSync(ini, readFileSync(ini, 'utf8').replace('OFFLINE_MODE = true\n', `OFFLINE_MODE = true\nSTATIC_ROOT_PATH = ${unix(path.join(root, '.runtime/native-gitea-source/829b49c1ae96'))}\n`), { mode: 0o600 });
function cli(args: string[]) {
  const result = spawnSync(exe, [...args, ...common], { cwd: work, env: childEnv, encoding: 'utf8', windowsHide: true });
  if (result.status !== 0) throw new Error(`隔离 Gitea CLI 失败：${args.slice(0, 3).join(' ')}；请检查隔离实例日志。`);
  return result.stdout.trim();
}
cli(['migrate']);
const passwords = new Map<string, string>();
const socialListNames = (process.argv.includes('--public-social-counts-gate') || process.argv.includes('--public-social-counts-portal') || process.argv.includes('--public-social-lists-gate') || process.argv.includes('--public-social-lists-portal') || process.argv.includes('--social-lists-gate') || process.argv.includes('--social-lists-portal') || process.argv.includes('--social-counts-portal')) ? Array.from({ length: 20 }, (_, n) => 'sandbox-social-' + String(n + 1).padStart(2, '0')) : [];
for (const login of ['sandbox-alice', 'sandbox-bob', 'sandbox-scanner', ...socialListNames, ...((process.argv.includes('--fork-merge-lineage-portal') || process.argv.includes('--fork-preview-pages-gate')) ? ['sandbox-merge-writer', 'sandbox-merge-reader'] : []), ...(process.argv.includes('--fork-feedback-lineage-portal') ? ['sandbox-feedback-writer', 'sandbox-feedback-candidate'] : []), ...(process.argv.includes('--fork-read-lineage-portal') ? ['sandbox-fork-reader'] : []), ...((process.argv.includes('--pr-reviewer-requests-gate') || process.argv.includes('--pr-reviewer-requests-portal')) ? ['sandbox-reviewer-outsider'] : []), ...((process.argv.includes('--organizations-gate') || process.argv.includes('--organizations-portal')) ? ['sandbox-org-provisioner'] : [])]) {
  const password = randomBytes(24).toString('base64url') + 'Aa1!'; passwords.set(login, password);
  cli(['admin', 'user', 'create', '--username', login, '--password', password, '--email', `${login}@example.invalid`, '--must-change-password=false']);
}
if (isolatedReviewPortal) for (const login of ['sandbox-review-reader', 'sandbox-review-outsider']) {
  const password = randomBytes(24).toString('base64url') + 'Aa1!'; passwords.set(login, password);
  cli(['admin', 'user', 'create', '--username', login, '--password', password, '--email', `${login}@example.invalid`, '--must-change-password=false']);
}
function identity(login: string, scopes: readonly string[] = OAUTH_SCOPES, tokenName = 'isolated-verifier'): Identity {
  const accessToken = cli(['admin', 'user', 'generate-access-token', '--username', login, '--token-name', tokenName, '--scopes', scopes.join(','), '--raw']).split(/\r?\n/).at(-1)!;
  return { user: { id: 0, login, name: login }, accessToken };
}
const alice = identity('sandbox-alice'), bob = identity('sandbox-bob');
const scanner = identity('sandbox-scanner', ['read:user', 'write:repository']);
const child = spawn(exe, ['web', ...common], { cwd: work, env: childEnv, stdio: 'ignore', windowsHide: true });
const adapter = new GiteaAdapter({ giteaUrl: origin, clientId: '', clientSecret: '', portalOrigin: `http://127.0.0.1:${portalPort}` });
const service = new GiteaCollaboration(adapter), report: string[] = [];
async function step(label: string, check: () => Promise<void>) { await check(); report.push(label); console.log(`PASS ${label}`); }
try {
  for (let i = 0; i < 120; i++) {
    if (child.exitCode !== null) throw new Error('隔离 Gitea 未能启动。');
    try { alice.user = await adapter.currentUser(alice); break; } catch { await new Promise(resolve => setTimeout(resolve, 500)); }
  }
  assert.ok(alice.user.id); bob.user = await adapter.currentUser(bob);
  if (process.argv.includes('--rubric-acceptance')) {
    const { verifyRubricAcceptance } = await import('./verify-rubric-acceptance');
    report.push(await verifyRubricAcceptance(adapter, service, alice, bob, passwords, work));
    console.log('隔离验收通过；报告：' + path.join(work, 'rubric-acceptance.json'));
  } else if (process.argv.includes('--document-workspace-portal') || process.argv.includes('--office-workflow')) {
    const operator = identity('sandbox-scanner', ['public-only', 'read:user', 'read:repository', 'read:issue'], 'ac-public-reader');
    operator.user = await adapter.currentUser(operator);
    report.push(await verifyDocumentWorkspace(adapter, service, alice, bob, operator, passwords, work));
  } else if (process.argv.includes('--project-reports-portal')) {
    const moderator = identity('sandbox-scanner', OAUTH_SCOPES, 'isolated-project-report-moderator'); moderator.user = await adapter.currentUser(moderator);
    report.push(await verifyProjectReportsPortal(adapter, service, alice, bob, moderator, passwords, work));
  } else if (process.argv.includes('--public-contributions-portal')) {
    const reader = identity('sandbox-scanner', ['public-only', 'read:user', 'read:repository', 'read:issue'], 'public-contribution-reader');
    report.push(await verifyPublicContributionsPortal(adapter, service, alice, bob, reader, passwords, work));
  } else if (process.argv.includes('--contribution-source-gate')) {
    const reader = identity('sandbox-scanner', ['public-only', 'read:user', 'read:repository', 'read:issue'], 'public-contribution-probe');
    const read = async (url: string, actor = reader) => {
      const response = await fetch(origin + '/api/v1' + url, { headers: { Authorization: `Bearer ${actor.accessToken}` } });
      const data = await response.json();
      return { status: response.status, total: response.headers.get('x-total-count'), data };
    };
    const repo = await service.create(alice, { name: 'contribution-source', description: '', visibility: 'campus' });
    const repoPath = `/repos/${repo.owner}/${repo.name}`;
    const write = (suffix: string, method: string, body: unknown, actor = alice) => adapter.request(`/api/v1${suffix}`, actor, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    await service.setMember(alice, repo, bob.user.login, 'write');
    await write('/user/settings', 'PATCH', { hide_activity: false }, bob);
    await write(repoPath + '/issues', 'POST', { title: 'public fixture' }, bob);
    const feed = `/users/${bob.user.login}/activities/feeds?only-performed-by=true&page=1&limit=20`;
    const snapshot = async (actor = reader) => { const { status, total, data } = await read(feed, actor); return { status, total, rows: Array.isArray(data) ? data.map(item => ({ id: item.id, type: item.op_type, private: item.is_private })) : null }; };
    const token = await read('/token');
    const visible = await snapshot();
    await write('/user/settings', 'PATCH', { hide_activity: true }, bob);
    const hidden = await snapshot();
    await write(repoPath + '/issues', 'POST', { title: 'created while activity hidden' }, bob);
    await write('/user/settings', 'PATCH', { hide_activity: false }, bob);
    const unhidden = await snapshot(), ownerWindow = await snapshot(bob);
    await write(repoPath, 'PATCH', { private: true });
    const privateRepo = await snapshot();
    await write(repoPath, 'PATCH', { private: false });
    const republished = await snapshot();
    const observation = { tokenStatus: token.status, scopes: token.data.scopes, profileStatus: (await read(`/users/${bob.user.login}`)).status, repoStatus: (await read(`/repositories/${repo.id}`)).status, visible, hidden, unhidden, ownerWindow, privateRepo, republished };
    writeFileSync(path.join(work, 'contribution-source.json'), JSON.stringify(observation, null, 2));
    console.log(JSON.stringify(observation));
    report.push('Public contributions: isolated source observations');
  } else if (isolatedReviewPortal) {
    const reviewer = identity('sandbox-scanner', OAUTH_SCOPES, 'isolated-review-full-scope'); reviewer.user = await adapter.currentUser(reviewer);
    const reader = identity('sandbox-review-reader'), outsider = identity('sandbox-review-outsider');
    for (const who of [reader, outsider]) who.user = await adapter.currentUser(who);
    report.push(await verifyIsolatedReviewPortal(adapter, service, alice, bob, reviewer, reader, outsider, passwords, work));
  } else if ((process.argv.includes('--fork-merge-lineage-portal') || process.argv.includes('--fork-preview-pages-gate'))) {
    const leaf = identity('sandbox-scanner', OAUTH_SCOPES, 'isolated-merge-leaf'), writer = identity('sandbox-merge-writer', OAUTH_SCOPES, 'isolated-merge-writer'), reader = identity('sandbox-merge-reader', OAUTH_SCOPES, 'isolated-merge-reader');
    for (const who of [leaf, writer, reader]) who.user = await adapter.currentUser(who);
    report.push(await verifyForkMergeLineagePortal(adapter, service, alice, bob, leaf, writer, reader, passwords, work, process.argv.includes('--fork-preview-pages-gate')));
  } else if (process.argv.includes('--fork-feedback-lineage-portal')) {
    const leaf = identity('sandbox-scanner', OAUTH_SCOPES, 'isolated-feedback-leaf'), writer = identity('sandbox-feedback-writer', OAUTH_SCOPES, 'isolated-feedback-writer'), candidate = identity('sandbox-feedback-candidate', OAUTH_SCOPES, 'isolated-feedback-candidate');
    for (const who of [leaf, writer, candidate]) who.user = await adapter.currentUser(who);
    report.push(await verifyForkFeedbackLineagePortal(adapter, service, alice, bob, leaf, writer, candidate, passwords, work));
  } else if (process.argv.includes('--fork-read-lineage-portal')) {
    const leafOwner = identity('sandbox-scanner', OAUTH_SCOPES, 'isolated-fork-read-leaf'), reviewer = identity('sandbox-fork-reader', OAUTH_SCOPES, 'isolated-fork-read-reviewer');
    leafOwner.user = await adapter.currentUser(leafOwner); reviewer.user = await adapter.currentUser(reviewer);
    report.push(await verifyForkReadLineagePortal(adapter, service, alice, bob, leafOwner, reviewer, passwords, work));
  } else if (process.argv.includes('--fork-lifecycle-portal')) {
    const leafOwner = identity('sandbox-scanner', OAUTH_SCOPES, 'isolated-fork-lifecycle-leaf'); leafOwner.user = await adapter.currentUser(leafOwner);
    report.push(await verifyForkLifecyclePortal(adapter, service, alice, bob, leafOwner, passwords, work));
  } else if (process.argv.includes('--fork-history-portal')) {
    const leafOwner = identity('sandbox-scanner', OAUTH_SCOPES, 'isolated-fork-history-leaf'); leafOwner.user = await adapter.currentUser(leafOwner);
    report.push(await verifyForkHistoryPortal(adapter, service, alice, bob, leafOwner, passwords, work));
  } else if (process.argv.includes('--fork-network-gate')) {
    const leafOwner = identity('sandbox-scanner', OAUTH_SCOPES, 'isolated-fork-network-leaf'); leafOwner.user = await adapter.currentUser(leafOwner);
    report.push(await verifyForkNetworkGate(adapter, service, alice, bob, leafOwner, work));
  } else if (process.argv.includes('--pr-thread-reply-gate')) {
    const replyReader = identity('sandbox-scanner', OAUTH_SCOPES, 'isolated-thread-reply-reader'); replyReader.user = await adapter.currentUser(replyReader);
    report.push(await verifyPrThreadReplyGate(adapter, service, alice, bob, replyReader, work));
  } else if (process.argv.includes('--fork-conflict-resolution-portal')) {
    const recipient = identity('sandbox-scanner', OAUTH_SCOPES, 'isolated-conflict-transfer-recipient'); recipient.user = await adapter.currentUser(recipient);
    report.push(await verifyForkConflictResolutionPortal(adapter, service, alice, bob, recipient, passwords, work));
  } else if (process.argv.includes('--fork-review-isolation-gate')) {
    const reviewerPeer = identity('sandbox-scanner', OAUTH_SCOPES, 'isolated-review-isolation-peer'); reviewerPeer.user = await adapter.currentUser(reviewerPeer);
    report.push(await verifyForkReviewIsolationGate(adapter, service, alice, bob, reviewerPeer, work));
  } else if (process.argv.includes('--fork-sync-write-portal')) {
    const transferRecipient = identity('sandbox-scanner', OAUTH_SCOPES, 'isolated-fork-sync-transfer-recipient'); transferRecipient.user = await adapter.currentUser(transferRecipient);
    report.push(await verifyForkSyncWritePortal(adapter, service, alice, bob, transferRecipient, passwords, work));
  } else if (process.argv.includes('--fork-sync-write-gate')) {
    report.push(await verifyForkSyncWriteGate(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--wiki-history-restore-portal')) {
    const reader = identity('sandbox-scanner', OAUTH_SCOPES, 'isolated-wiki-history-body-reader'); reader.user = await adapter.currentUser(reader);
    report.push(await verifyWikiHistoryRestorePortal(adapter, service, alice, bob, reader, passwords, work));
  } else if (process.argv.includes('--wiki-git-restore-gate')) {
    const reader = identity('sandbox-scanner', OAUTH_SCOPES, 'isolated-wiki-git-reader'); reader.user = await adapter.currentUser(reader);
    report.push(await verifyWikiGitRestoreGate(adapter, service, alice, bob, reader, work));
  } else if (process.argv.includes('--discussions-reports-portal')) {
    const peer = identity('sandbox-scanner', OAUTH_SCOPES, 'isolated-discussions-reports-peer'); peer.user = await adapter.currentUser(peer);
    report.push(await verifyDiscussionsReportsPortal(adapter, service, alice, bob, peer, passwords, work));
  } else if (process.argv.includes('--issue-advanced-labels-portal')) {
    const reader = identity('sandbox-scanner', OAUTH_SCOPES, 'isolated-label-reader'); reader.user = await adapter.currentUser(reader);
    report.push(await verifyIssueAdvancedLabelsPortal(adapter, service, alice, bob, reader, passwords, work));
  } else if (process.argv.includes('--issue-template-management-portal')) {
    const reader = identity('sandbox-scanner', OAUTH_SCOPES, 'isolated-template-reader'); reader.user = await adapter.currentUser(reader);
    report.push(await verifyIssueTemplateManagementPortal(adapter, service, alice, bob, reader, passwords, work));
  } else if (process.argv.includes('--issue-template-sources-portal')) {
    report.push(await verifyIssueTemplateSourcesPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--issue-template-sources-gate')) {
    report.push(await verifyIssueTemplateSourcesGate(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--release-asset-delete-portal')) {
    report.push(await verifyReleaseAssetDeletePortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--release-asset-delete-gate')) {
    report.push(await verifyReleaseAssetDeleteGate(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--organization-self-exit-gate')) {
    const scopes = ['write:user', 'write:repository', 'write:issue', 'write:organization'];
    const owner = identity(alice.user.login, scopes, 'isolated-self-exit-owner'); owner.user = await adapter.currentUser(owner);
    const member = identity(bob.user.login, scopes, 'isolated-self-exit-member'); member.user = await adapter.currentUser(member);
    report.push(await verifyOrganizationSelfExitGate(adapter, owner, member, bob, work));
  } else if (process.argv.includes('--discussions-notification-retention-portal')) {
    report.push(await verifyDiscussionsNotificationsPortal(adapter, service, alice, bob, passwords, work, true, true));
  } else if (process.argv.includes('--discussions-notification-cleanup-portal')) {
    report.push(await verifyDiscussionsNotificationsPortal(adapter, service, alice, bob, passwords, work, true));
  } else if (process.argv.includes('--discussions-notifications-portal')) {
    report.push(await verifyDiscussionsNotificationsPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--discussions-tags-portal')) {
    report.push(await verifyDiscussionsTagsPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--discussions-history-restore-portal')) {
    report.push(await verifyDiscussionsHistoryRestorePortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--discussions-search-portal')) {
    report.push(await verifyDiscussionsSearchPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--discussions-organization-portal')) {
    report.push(await verifyDiscussionsOrganizationPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--discussions-governance-portal')) {
    report.push(await verifyDiscussionsGovernancePortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--independent-discussions-portal')) {
    report.push(await verifyIndependentDiscussionsPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--independent-discussions-gate')) {
    report.push(await verifyIndependentDiscussionsGate(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--code-search-portal')) {
    report.push(await verifyCodeSearchPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--code-search-gate')) {
    report.push(await verifyCodeSearchGate(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--issue-batch-plan-portal')) {
    report.push(await verifyIssueBatchPlanPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--issue-batch-plan-gate')) {
    report.push(await verifyIssueBatchPlanGate(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--issue-batch-portal')) {
    report.push(await verifyIssueBatchPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--issue-batch-gate')) {
    report.push(await verifyIssueBatchGate(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--comment-search-portal')) {
    report.push(await verifyCommentSearchPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--comment-search-gate')) {
    report.push(await verifyCommentSearchGate(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--issue-template-config-portal')) {
    report.push(await verifyIssueTemplateConfigPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--issue-template-config-gate')) {
    report.push(await verifyIssueTemplateConfigGate(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--issue-form-presentation-portal')) {
    report.push(await verifyIssueFormPresentationPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--issue-form-presentation-gate')) {
    report.push(await verifyIssueFormPresentationGate(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--contribution-heatmap-gate')) {
    const reader = identity('sandbox-scanner', OAUTH_SCOPES, 'isolated-heatmap-reader'); reader.user = await adapter.currentUser(reader);
    report.push(await verifyContributionHeatmapGate(adapter, service, alice, bob, reader, passwords, work));
  } else if (process.argv.includes('--template-crlf-portal')) {
    report.push(await verifyTemplateMetadataPortal(adapter, service, alice, bob, passwords, work, true));
  } else if (process.argv.includes('--template-crlf-gate')) {
    report.push(await verifyTemplateCrlfGate(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--project-field-batch-portal')) {
    report.push(await verifyProjectFieldBatchPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--project-unassigned-gate')) {
    report.push(await verifyProjectUnassignedGate(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--project-planning-portal')) {
    report.push(await verifyProjectPlanningPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--project-planning-gate')) {
    report.push(await verifyProjectPlanningGate(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--project-saved-roadmaps-portal')) {
    report.push(await verifyProjectSavedRoadmapsPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--project-portfolio-portal')) {
    report.push(await verifyProjectPortfolioPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--project-required-portal')) {
    report.push(await verifyProjectRequiredPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--project-defaults-portal')) {
    report.push(await verifyProjectDefaultsPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--project-formulas-portal')) {
    report.push(await verifyProjectFormulasPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--project-recurring-portal')) {
    report.push(await verifyProjectRecurringPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--project-roadmap-portal')) {
    report.push(await verifyProjectRoadmapPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--project-iterations-portal')) {
    report.push(await verifyProjectIterationsPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--project-multi-select-portal')) {
    report.push(await verifyProjectMultiSelectPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--project-membership-portal')) {
    report.push(await verifyProjectMembershipPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--project-membership-gate')) {
    report.push(await verifyProjectMembershipGate(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--project-combined-filters-portal')) {
    report.push(await verifyProjectCombinedFiltersPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--project-custom-fields-portal')) {
    report.push(await verifyProjectCustomFieldsPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--project-custom-fields-gate')) {
    report.push(await verifyProjectCustomFieldsGate(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--project-saved-views-portal')) {
    report.push(await verifyProjectSavedViewsPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--project-logic-portal')) {
    report.push(await verifyProjectLogicPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--project-logic-gate')) {
    report.push(await verifyProjectLogicGate(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--project-view-portal')) {
    report.push(await verifyProjectViewPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--project-view-gate')) {
    report.push(await verifyProjectViewGate(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--project-metadata-filter-portal')) {
    report.push(await verifyProjectMetadataFilterPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--project-metadata-filter-gate')) {
    report.push(await verifyProjectMetadataFilterGate(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--project-board-filter-gate')) {
    report.push(await verifyProjectBoardFilterGate(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--project-board-filter-portal')) {
    report.push(await verifyProjectBoardFilterPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--issue-assignees-portal')) {
    const candidate = identity('sandbox-scanner', OAUTH_SCOPES, 'isolated-assignee-candidate'); candidate.user = await adapter.currentUser(candidate);
    report.push(await verifyIssueAssigneesPortal(adapter, service, alice, bob, candidate, passwords, work));
  } else if (process.argv.includes('--milestone-guards-portal')) {
    report.push(await verifyMilestoneGuardsPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--draft-milestones-gate')) {
    report.push(await verifyDraftMilestonesGate(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--team-reviewer-portal')) {
    const provisioner = identity('sandbox-scanner', ['write:user', 'write:repository', 'write:issue', 'write:organization'], 'isolated-team-reviewer-provisioner'); provisioner.user = await adapter.currentUser(provisioner);
    report.push(await verifyTeamReviewerPortal(adapter, alice, bob, provisioner, passwords, work));
  } else if (process.argv.includes('--team-reviewer-gate')) {
    const provisioner = identity('sandbox-scanner', ['write:user', 'write:repository', 'write:issue', 'write:organization'], 'isolated-team-reviewer-provisioner'); provisioner.user = await adapter.currentUser(provisioner);
    report.push(await verifyTeamReviewerGate(adapter, alice, bob, provisioner, work));
  } else if (process.argv.includes('--search-filters-portal')) {
    report.push(await verifySearchFiltersPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--search-filters-gate')) {
    report.push(await verifySearchFiltersGate(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--fork-content-portal')) {
    report.push(await verifyForkContentPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--fork-content-gate')) {
    const reader = identity('sandbox-scanner', OAUTH_SCOPES, 'isolated-fork-content-reader'); reader.user = await adapter.currentUser(reader);
    report.push(await verifyForkContentGate(adapter, service, alice, bob, reader, work));
  } else if (process.argv.includes('--public-activity-portal')) {
    report.push(await verifyPublicActivityPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--public-activity-gate')) {
    report.push(await verifyPublicActivityGate(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--wiki-unicode-write-portal')) {
    report.push(await verifyWikiUnicodeWritePortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--wiki-unicode-write-gate')) {
    report.push(await verifyWikiUnicodeWriteGate(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--template-metadata-portal')) {
    report.push(await verifyTemplateMetadataPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--template-metadata-gate')) {
    report.push(await verifyTemplateMetadataGate(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--wiki-unicode-read-portal')) {
    report.push(await verifyWikiUnicodeReadPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--wiki-unicode-read-gate')) {
    report.push(await verifyWikiUnicodeReadGate(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--markdown-issue-apply-portal')) {
    report.push(await verifyMarkdownIssueApplyPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--markdown-issue-apply-gate')) {
    report.push(await verifyMarkdownIssueApplyGate(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--issue-form-submit-portal')) {
    report.push(await verifyIssueFormSubmitPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--issue-form-submit-gate')) {
    report.push(await verifyIssueFormSubmitGate(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--public-social-counts-portal')) {
    const peers = []; for (const login of socialListNames) { const peer = identity(login); peer.user = await adapter.currentUser(peer); peers.push(peer); }
    report.push(await verifyPublicSocialCountsPortal(adapter, alice, bob, peers, passwords, work));
  } else if (process.argv.includes('--public-social-counts-gate')) {
    const peers = []; for (const login of socialListNames) { const peer = identity(login); peer.user = await adapter.currentUser(peer); peers.push(peer); }
    report.push(await verifyPublicSocialCountsGate(adapter, alice, bob, peers, passwords, work));
  } else if (process.argv.includes('--column-permutation-portal')) {
    report.push(await verifyColumnPermutationPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--column-permutation-gate')) {
    report.push(await verifyColumnPermutationGate(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--public-social-lists-portal')) {
    const peers = []; for (const login of socialListNames) { const peer = identity(login); peer.user = await adapter.currentUser(peer); peers.push(peer); }
    report.push(await verifyPublicSocialListsPortal(adapter, alice, bob, peers, passwords, work));
  } else if (process.argv.includes('--public-social-lists-gate')) {
    const peers = []; for (const login of socialListNames) { const peer = identity(login); peer.user = await adapter.currentUser(peer); peers.push(peer); }
    report.push(await verifyPublicSocialListsGate(adapter, alice, bob, peers, passwords, work));
  } else if (process.argv.includes('--project-column-default-portal')) {
    report.push(await verifyProjectColumnDefaultPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--project-column-default-gate')) {
    report.push(await verifyProjectColumnDefaultGate(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--release-asset-upload-portal')) {
    report.push(await verifyReleaseAssetUploadPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--release-asset-upload-gate')) {
    report.push(await verifyReleaseAssetUploadGate(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--release-asset-rename-portal')) {
    report.push(await verifyReleaseAssetRenamePortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--release-asset-rename-gate')) {
    report.push(await verifyReleaseAssetRenameGate(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--project-card-order-gate')) {
    report.push(await verifyProjectCardOrderGate(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--project-column-order-portal')) {
    report.push(await verifyProjectColumnOrderPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--project-column-order-gate')) {
    report.push(await verifyProjectColumnOrderGate(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--project-card-detachment-portal')) {
    report.push(await verifyProjectCardDetachmentPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--project-card-detachment-gate')) {
    report.push(await verifyProjectCardDetachmentGate(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--project-card-placement-portal')) {
    report.push(await verifyProjectCardPlacementPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--project-card-placement-gate')) {
    report.push(await verifyProjectCardPlacementGate(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--project-columns-portal')) {
    report.push(await verifyProjectColumnsPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--project-columns-gate')) {
    report.push(await verifyProjectColumnsGate(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--projects-management-portal')) {
    report.push(await verifyProjectsManagementPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--projects-management-gate')) {
    report.push(await verifyProjectsManagementGate(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--projects-read-portal')) {
    report.push(await verifyProjectsReadPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--projects-read-gate')) {
    report.push(await verifyProjectsReadGate(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--issue-forms-portal')) {
    report.push(await verifyIssueFormsPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--issue-forms-gate')) {
    report.push(await verifyIssueFormsGate(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--issue-templates-portal')) {
    report.push(await verifyIssueTemplatesPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--issue-templates-gate')) {
    report.push(await verifyIssueTemplatesGate(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--issue-search-portal')) {
    report.push(await verifyIssueSearchPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--issue-search-gate')) {
    report.push(await verifyIssueSearchGate(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--social-counts-portal')) {
    const peers = socialListNames.map(n => identity(n, OAUTH_SCOPES, 'social-counts-fixture')); for (const p of peers) p.user = await adapter.currentUser(p);
    report.push(await verifySocialCountsPortal(adapter, alice, bob, peers, passwords, work));
  } else if (process.argv.includes('--social-lists-gate')) {
    const peers = socialListNames.map(n => identity(n, OAUTH_SCOPES, 'social-lists-fixture')); for (const p of peers) p.user = await adapter.currentUser(p);
    report.push(await verifySocialListsGate(adapter, alice, bob, peers, passwords, work));
  } else if (process.argv.includes('--social-lists-portal')) {
    const peers = socialListNames.map(n => identity(n, OAUTH_SCOPES, 'social-lists-fixture')); for (const p of peers) p.user = await adapter.currentUser(p);
    report.push(await verifySocialListsPortal(adapter, service, alice, bob, peers, passwords, work));
  } else if (process.argv.includes('--wiki-history-portal')) {
    report.push(await verifyWikiHistoryPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--release-assets-portal')) {
    report.push(await verifyReleaseAssetsPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--release-assets-gate')) {
    report.push(await verifyReleaseAssetsGate(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--pull-search-portal')) {
    report.push(await verifyPullSearchPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--pull-search-gate')) {
    report.push(await verifyPullSearchGate(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--notification-count-portal')) {
    const memberRead = identity(bob.user.login, NOTIFICATION_PROBE_SCOPES, 'notification-count-member'); memberRead.user = await adapter.currentUser(memberRead);
    report.push(await verifyNotificationCountPortal(adapter, service, alice, bob, memberRead, passwords, work));
  } else if (process.argv.includes('--notification-count-gate')) {
    const ownerRead = identity(alice.user.login, NOTIFICATION_PROBE_SCOPES, 'notification-count-owner'), memberRead = identity(bob.user.login, NOTIFICATION_PROBE_SCOPES, 'notification-count-member'); ownerRead.user = await adapter.currentUser(ownerRead); memberRead.user = await adapter.currentUser(memberRead);
    report.push(await verifyNotificationCountGate(adapter, service, alice, bob, ownerRead, memberRead, work));
  } else if (process.argv.includes('--wiki-rename-gate')) {
    const reader = identity('sandbox-scanner', OAUTH_SCOPES, 'wiki-rename-reader'), low = identity(bob.user.login, ['read:user'], 'wiki-rename-low'); reader.user = await adapter.currentUser(reader); low.user = await adapter.currentUser(low);
    report.push(await verifyWikiRenameGate(adapter, service, alice, bob, reader, low, work));
  } else if (process.argv.includes('--wiki-revision-gate')) {
    report.push(await verifyWikiRevisionGate(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--wiki-history-gate')) {
    const reader = identity('sandbox-scanner', OAUTH_SCOPES, 'wiki-history-reader'), low = identity(bob.user.login, ['read:user'], 'wiki-history-low'); reader.user = await adapter.currentUser(reader); low.user = await adapter.currentUser(low);
    report.push(await verifyWikiHistoryGate(adapter, service, alice, bob, reader, low, work));
  } else if (process.argv.includes('--file-blame-gate')) {
    report.push(await verifyFileBlameGate(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--wiki-portal')) {
    report.push(await verifyWikiPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--wiki-gate')) {
    const reader = identity('sandbox-scanner', OAUTH_SCOPES, 'wiki-reader'), low = identity(bob.user.login, ['read:user', 'read:repository'], 'wiki-low'); reader.user = await adapter.currentUser(reader); low.user = await adapter.currentUser(low);
    report.push(await verifyWikiGate(adapter, service, alice, bob, reader, low, work));
  } else if (process.argv.includes('--social-portal')) {
    report.push(await verifySocialPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--social-gate')) {
    const reader = identity('sandbox-scanner', OAUTH_SCOPES, 'social-reader'), low = identity(bob.user.login, ['read:user'], 'social-low'); reader.user = await adapter.currentUser(reader); low.user = await adapter.currentUser(low);
    report.push(await verifySocialGate(adapter, service, alice, bob, reader, low, passwords, work));
  } else if (process.argv.includes('--issue-governance-portal')) {
    report.push(await verifyIssueGovernancePortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--issue-governance-gate')) {
    const reader = identity('sandbox-scanner', OAUTH_SCOPES, 'issue-governance-reader'); reader.user = await adapter.currentUser(reader);
    report.push(await verifyIssueGovernanceGate(adapter, service, alice, bob, reader, work));
  } else if (process.argv.includes('--issue-content-portal')) {
    report.push(await verifyIssueContentPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--issue-content-gate')) {
    const reader = identity('sandbox-scanner', OAUTH_SCOPES, 'issue-content-reader'); reader.user = await adapter.currentUser(reader);
    report.push(await verifyIssueContentGate(adapter, service, alice, bob, reader, work));
  } else if (process.argv.includes('--review-release-portal')) {
    report.push(await verifyReviewReleasePortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--review-release-gate')) {
    report.push(await verifyReviewReleaseGate(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--integrated-roles-portal')) {
    report.push(await verifyIntegratedRoles(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--label-lifecycle-gate')) {
    report.push(await verifyLabelLifecycle(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--sql-query-portal')) {
    const other = identity('sandbox-scanner', OAUTH_SCOPES, 'isolated-sql-query-student'); other.user = await adapter.currentUser(other);
    report.push(await verifySqlQueryPortal(adapter, service, alice, bob, other, passwords, work));
  } else if (process.argv.includes('--fixed-tree-portal')) {
    report.push(await verifyFixedTreePortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--workspace-portal')) {
    report.push(await verifyWorkspacePortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--pages-eligibility-portal')) {
    const pagesReader = identity('sandbox-scanner', ['read:user', 'read:repository'], 'isolated-pages-public-readonly');
    report.push(await verifyPagesEligibility(adapter, alice, bob, pagesReader, passwords, work));
  } else if (process.argv.includes('--advanced-protection-gate') || process.argv.includes('--codeowner-protection-portal')) {
    scanner.user = await adapter.currentUser(scanner); report.push(await verifyAdvancedProtection(adapter, service, alice, bob, scanner, work));
    if (process.argv.includes('--codeowner-protection-portal')) report.push(await verifyCodeownerProtectionPortal(adapter, service, alice, bob, scanner, passwords, work));
  } else if (process.argv.includes('--pr-review-threads-gate') || process.argv.includes('--pr-review-comments-portal')) {
    scanner.user = await adapter.currentUser(scanner); report.push(await verifyPrReviewThreads(adapter, service, alice, bob, scanner, work));
    if (process.argv.includes('--pr-review-comments-portal')) report.push(await verifyPrReviewCommentsPortal(adapter, service, alice, bob, scanner, passwords, work));
  } else if (process.argv.includes('--pr-reviewer-requests-gate') || process.argv.includes('--pr-reviewer-requests-portal')) {
    scanner.user = await adapter.currentUser(scanner); const outsider = identity('sandbox-reviewer-outsider'); outsider.user = await adapter.currentUser(outsider);
    report.push(await verifyPrReviewerRequests(adapter, service, alice, bob, scanner, outsider, work));
    if (process.argv.includes('--pr-reviewer-requests-portal')) report.push(await verifyPrReviewerPortal(adapter, service, alice, bob, scanner, passwords, work));
  } else if (process.argv.includes('--fork-ancestry-gate') || process.argv.includes('--fork-ancestry-portal')) {
    report.push(await verifyForkAncestry(adapter, service, alice, bob, work));
    if (process.argv.includes('--fork-ancestry-portal')) { scanner.user = await adapter.currentUser(scanner); report.push(await verifyForkAncestryPortal(adapter, service, alice, bob, scanner, passwords, work)); }
  } else if (process.argv.includes('--version-lifecycle-gate') || process.argv.includes('--version-lifecycle-portal')) {
    const provisioner = identity(alice.user.login, ['write:user', 'write:repository', 'write:issue', 'write:organization'], 'version-provisioner');
    report.push(await verifyVersionLifecycle(adapter, service, alice, bob, provisioner, work));
    if (process.argv.includes('--version-lifecycle-portal')) report.push(await verifyVersionPortal(adapter, service, alice, bob, passwords, work));
  } else if (process.argv.includes('--account-gate') || process.argv.includes('--account-portal')) {
    const reader = identity(alice.user.login, ['read:user'], 'account-readonly-gate'); reader.user = await adapter.currentUser(reader);
    report.push(await verifyAccountCapabilities(adapter, alice, bob, reader, work, git));
    if (process.argv.includes('--account-portal')) report.push(await verifyAccountPortal(adapter, alice, bob, passwords, work, git));
  } else if (process.argv.includes('--management-gate') || process.argv.includes('--management-portal')) {
    const owner = identity(alice.user.login, MANAGEMENT_PROBE_SCOPES, 'isolated-management-writer'); owner.user = await adapter.currentUser(owner); owner.oauthScopes = MANAGEMENT_PROBE_SCOPES;
    const member = identity(bob.user.login, MANAGEMENT_PROBE_SCOPES, 'isolated-management-writer'); member.user = await adapter.currentUser(member); member.oauthScopes = MANAGEMENT_PROBE_SCOPES;
    report.push(await verifyManagement(adapter, owner, member, passwords, work, process.argv.includes('--management-portal')));
  } else if (process.argv.includes('--campus-portal')) {
    const pagesReader = identity('sandbox-scanner', ['read:user', 'read:repository'], 'isolated-pages-readonly');
    report.push(await verifyCampus(adapter, alice, bob, passwords, work, pagesReader));
  } else if (process.argv.includes('--repository-lifecycle')) {
    report.push(await verifyRepositoryLifecycle(adapter, alice, bob, work, passwords));
  } else if (archiveGate || archivePortal) {
    report.push(await verifyRepositoryArchive(adapter, alice, bob, work, passwords, archivePortal));
  } else if ((process.argv.includes('--organizations-gate') || process.argv.includes('--organizations-portal'))) {
    const provisioner = identity('sandbox-org-provisioner', ['write:user', 'write:repository', 'write:issue', 'write:organization'], 'isolated-org-read-fixture-provisioner');
    provisioner.user = await adapter.currentUser(provisioner);
    const outsider = identity('sandbox-scanner', OAUTH_SCOPES, 'isolated-org-read-outsider'); outsider.user = await adapter.currentUser(outsider);
    report.push(await verifyOrganizationCapabilities(adapter, alice, bob, outsider, provisioner, passwords, work, process.argv.includes('--organizations-portal')));
  } else if (process.argv.includes('--notifications-gate') || process.argv.includes('--notifications-portal')) {
    const ownerRead = identity(alice.user.login, NOTIFICATION_PROBE_SCOPES, 'isolated-notification-read');
    const memberRead = identity(bob.user.login, NOTIFICATION_PROBE_SCOPES, 'isolated-notification-read');
    report.push(await verifyNotificationCapabilities(adapter, service, alice, bob, ownerRead, memberRead, passwords, work, process.argv.includes('--notifications-portal')));
  } else if (process.argv.includes('--releases-gate')) {
    report.push(await verifyReleaseCapabilities(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--subscriptions-v2-gate')) {
    report.push(await verifySubscriptionV2Capabilities(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--subscriptions-gate')) {
    report.push(await verifySubscriptionCapabilities(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--issue-metadata-gate')) {
    report.push(await verifyIssueMetadataCapabilities(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--issue-label-boundaries')) {
    const provisioner = identity(alice.user.login, ['write:user', 'write:repository', 'write:issue', 'write:organization'], 'isolated-org-provisioner');
    provisioner.user = alice.user;
    report.push(await verifyIssueLabelBoundaries(adapter, service, alice, bob, provisioner, work));
  } else if (process.argv.includes('--issue-label-gate')) {
    report.push(await verifyIssueLabelCapabilities(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--fork-sync-gate')) {
    report.push(await verifyForkSyncCapabilities(adapter, service, alice, bob, work));
  } else if (process.argv.includes('--fork-review-gate')) {
    scanner.user = await adapter.currentUser(scanner);
    report.push(await verifyForkReviewCapabilities(adapter, service, alice, bob, scanner, work));
  } else {
  const repo = await service.create(alice, { name: 'isolated-phase2', description: '新建隔离数据，仅验证协作', visibility: 'private' });
  const schemaResponse = await fetch(`${origin}/swagger.v1.json`);
  if (schemaResponse.ok) writeFileSync(path.join(work, 'swagger.json'), await schemaResponse.text());
  await step('create + settings + branch list', async () => {
    assert.equal(repo.permissions.admin, true);
    assert.deepEqual(await service.branches(alice, repo), ['main']);
    const updated = await service.settings(alice, repo, { name: repo.name, description: '更新说明', visibility: 'private', defaultBranch: 'main' }); assert.equal(updated.description, '更新说明');
  });
  await step('private authorization + members + role mapping', async () => {
    await assert.rejects(adapter.repo(bob, repo.id), (e: unknown) => e instanceof PortalError && e.status === 404);
    await service.setMember(alice, repo, bob.user.login, 'read');
    assert.equal((await adapter.repo(bob, repo.id)).permissions.write, false);
    const members = await service.members(alice, repo, 1);
    assert.equal(members.items.find(x => x.user.login === bob.user.login)?.permission, 'read');
    await service.setMember(alice, repo, bob.user.login, 'write');
    assert.equal((await adapter.repo(bob, repo.id)).permissions.write, true);
  });
  const issue = await service.open(alice, repo, 'issues', { title: '隔离 Issue', body: '# 说明' });
  await step('Issue list/detail/comment/close/reopen', async () => {
    assert.equal((await service.detail(alice, repo, 'issues', issue.number)).title, '隔离 Issue');
    await service.comment(bob, repo, issue.number, '**确认**');
    assert.equal((await service.comments(alice, repo, issue.number, 1)).items[0].body, '**确认**');
    await service.state(alice, repo, 'issues', issue.number, 'closed');
    assert.equal((await service.list(alice, repo, 'issues', 'closed', 1)).items[0].state, 'closed');
    await service.state(alice, repo, 'issues', issue.number, 'open');
  });
  const repoPath = `/api/v1/repos/${repo.owner}/${repo.name}`;
  const seed = async (suffix: string, payload: object) => adapter.request(`${repoPath}${suffix}`, alice, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  await seed('/branches', { new_branch_name: 'feature', old_branch_name: 'main' });
  await seed('/contents/phase2.txt', { branch: 'feature', message: '验证真实差异', content: Buffer.from('phase2 integration\n').toString('base64') });
  let pr = await service.open(alice, repo, 'pulls', { title: '隔离 PR', body: '真实提交', base: 'main', head: 'feature' }) as PullRequest;
  await step('PR list/detail + Issue separation + diff + comments', async () => {
    assert.equal((await service.list(alice, repo, 'pulls', 'open', 1)).items.length, 1);
    assert.equal((await service.list(alice, repo, 'issues', 'open', 1)).items.length, 1);
    await assert.rejects(service.detail(alice, repo, 'issues', pr.number));
    assert.match((await service.diff(alice, repo, pr.number, pr.headSha, pr.baseSha)).text, /\+phase2 integration/);
    await service.comment(bob, repo, pr.number, 'PR comment');
    assert.equal((await service.comments(alice, repo, pr.number, 1)).items[0].body, 'PR comment');
    assert.equal((await service.state(alice, repo, 'pulls', pr.number, 'closed')).state, 'closed');
    assert.equal((await service.state(alice, repo, 'pulls', pr.number, 'open')).state, 'open');
  });
  await step('portal review NO_GO + native fixture review read + stale merge rejection', async () => {
    await assert.rejects(service.review(bob, repo, pr.number, 'APPROVED', '通过', pr.headSha), (e: unknown) => e instanceof PortalError && e.code === 'REVIEW_DRAFT_ISOLATION_UNSUPPORTED');
    // Explicit native fixture only, not a portal review submission success.
    await adapter.request(`/api/v1/repos/${repo.owner}/${repo.name}/pulls/${pr.number}/reviews`, bob, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ event: 'APPROVED', body: 'Native fixture only', commit_id: pr.headSha }) });
    const reviews = await service.reviews(alice, repo, pr.number, 1);
    assert.equal(reviews.items[0].state, 'APPROVED'); assert.equal(reviews.items[0].commitSha, pr.headSha);
    await assert.rejects(service.merge(alice, repo, pr.number, 'merge', '0'.repeat(40)), (e: unknown) => e instanceof PortalError && e.status === 409);
  });
  if (!appendOnly && !reopenOnly && !lifecycleOnly && !forkDiffOnly) {
  await step('real merge + commits + pinned file + access revocation', async () => {
    for (let i = 0; i < 20; i++) { pr = await service.detail(alice, repo, 'pulls', pr.number) as PullRequest; if (pr.mergeable === true) break; await new Promise(resolve => setTimeout(resolve, 300)); }
    await service.merge(alice, repo, pr.number, 'merge', pr.headSha);
    assert.equal((await service.detail(alice, repo, 'pulls', pr.number) as PullRequest).merged, true);
    const commits = await service.commits(alice, repo, 'main', 1); assert.ok(commits.items.length >= 2);
    assert.equal((await adapter.file(alice, repo.id, commits.items[0].sha, 'phase2.txt')).content, 'phase2 integration\n');
    await service.setMember(alice, repo, bob.user.login, null);
    await assert.rejects(adapter.repo(bob, repo.id), (e: unknown) => e instanceof PortalError && e.status === 404);
  });
  for (const method of ['squash', 'rebase'] as const) await step(`real ${method} merge`, async () => {
    await seed('/branches', { new_branch_name: method, old_branch_name: 'main' });
    await seed(`/contents/${method}.txt`, { branch: method, message: `verify ${method}`, content: Buffer.from(method + '\n').toString('base64') });
    let candidate = await service.open(alice, repo, 'pulls', { title: method, body: '', base: 'main', head: method }) as PullRequest;
    for (let i = 0; i < 20; i++) { candidate = await service.detail(alice, repo, 'pulls', candidate.number) as PullRequest; if (candidate.mergeable === true) break; await new Promise(resolve => setTimeout(resolve, 300)); }
    await service.merge(alice, repo, candidate.number, method, candidate.headSha);
    assert.equal((await service.detail(alice, repo, 'pulls', candidate.number) as PullRequest).merged, true);
  });
  }
  await seed('/branches', { new_branch_name: 'ai-review', old_branch_name: 'main' });
  await seed('/contents/ai-context.ts', { branch: 'ai-review', message: 'AI fixture source', content: Buffer.from('export const phaseThree = 3;\n').toString('base64') });
  const aiPull = await service.open(alice, repo, 'pulls', { title: 'Phase three real AI context', body: 'AI integration fixture', base: 'main', head: 'ai-review' }) as PullRequest;
  if (!dualModeOnly && !gitLeaseOnly && !appendOnly && !reopenOnly && !lifecycleOnly && !forkDiffOnly) {
    report.push(await verifyRepositoryCapabilities(adapter, service, alice, bob, work));
    report.push(await verifyRefCapabilities(adapter, service, alice, bob, work));
    report.push(await verifyForkCapabilities(adapter, service, alice, bob, scanner, work));
    report.push(await verifyForkDiffCapabilities(adapter, service, alice, bob, work));
    scanner.user = await adapter.currentUser(scanner);
    report.push(await verifyForkReviewCapabilities(adapter, service, alice, bob, scanner, work));
    report.push(await verifyIssueMetadataCapabilities(adapter, service, alice, bob, work));
    report.push(await verifySubscriptionV2Capabilities(adapter, service, alice, bob, work));
    report.push(await verifyReleaseCapabilities(adapter, service, alice, bob, work, true));
  }
  const securityRepo = await service.create(alice, { name: 'isolated-phase4', description: 'Disposable security test', visibility: 'private' });
  const agentRepo = await service.create(alice, { name: 'isolated-phase5', description: 'Disposable agent test; mock verification only', visibility: 'private' });
  const webRepo = await service.create(alice, { name: 'isolated-web-changes', description: 'Disposable real portal web-write test', visibility: 'private' });
  await service.setMember(alice, securityRepo, scanner.user.login, 'write');
  await step('real OAuth + exact scopes + portal UI create/Issue/comment/history', async () => {
    const portalOrigin = `http://127.0.0.1:${portalPort}`;
    const { data: oauth } = await adapter.request<{ client_id: string; client_secret: string }>('/api/v1/user/applications/oauth2', alice, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Isolated portal', redirect_uris: [`${portalOrigin}/auth/callback`], confidential_client: true }) });
    const contexts: Array<Record<string, any>> = [], oauthTokens: string[] = [];
    const reopenProbe = { path: '', patches: 0, discardReply: false };
    const lifecycleProbe = { path: '', posts: 0, discardReply: false };
    const portal = await createApp({ fetch: async (url, init) => {
      const result = await fetch(url, init);
      if ((gitLeaseOnly || appendOnly || reopenOnly || lifecycleOnly) && new URL(String(url)).pathname === '/login/oauth/access_token' && result.ok) oauthTokens.push((await result.clone().json()).access_token);
      if (lifecycleOnly && init?.method === 'POST' && new URL(String(url)).pathname === lifecycleProbe.path) {
        lifecycleProbe.posts++;
        if (lifecycleProbe.discardReply && result.ok) { lifecycleProbe.discardReply = false; await result.arrayBuffer(); throw new Error('Test transport discarded applied native PR response'); }
      }
      if (reopenOnly && init?.method === 'PATCH' && new URL(String(url)).pathname === reopenProbe.path) {
        reopenProbe.patches++;
        if (reopenProbe.discardReply && result.ok) { reopenProbe.discardReply = false; await result.arrayBuffer(); throw new Error('Test transport discarded applied native reopen response'); }
      }
      if (result.status >= 400 && init?.method === 'POST' && String(url).includes('/isolated-web-changes/')) console.log('Web fixture native write status:', new URL(String(url)).pathname, result.status);
      if (result.status >= 400 && String(url).includes('/isolated-phase5/')) console.log('Agent fixture upstream diagnostic:', init?.method || 'GET', new URL(String(url)).pathname, result.status, (await result.clone().json().catch(() => ({}))).message);
      return result;
    }, verifierFetch: async (url, init) => {
      assert.equal(String(url), 'https://sandbox.invalid/verify');
      const input = JSON.parse(String(init?.body));
      assert.equal(input.files['src/value.js'], 'export const value = 2;\n');
      assert.equal(input.files['src/extra.js'], 'export const extra = true;\n');
      assert.equal(input.files['old.txt'], undefined);
      assert.equal(input.accessToken, undefined);
      return Response.json({ version: 1, profile: input.profile, nonce: input.nonce, digest: input.digest, baseSha: input.baseSha, passed: true }); // Mock verifier, NOT an executed CI result.
    }, securityFetch: async (url, init) => {
      assert.equal(String(url), 'https://api.osv.dev/v1/querybatch');
      const queries = JSON.parse(String(init?.body)).queries;
      return Response.json({ results: queries.map(() => ({})) }); // Explicit metadata-only mock, no external OSV request.
    }, aiFetch: async (_url, init) => {
      const sent = String(init?.body);
      assert.ok(!sent.includes(alice.accessToken!)); assert.ok(!sent.includes(oauth.client_secret));
      const data = JSON.parse(JSON.parse(sent).messages[1].content); contexts.push(data);
      if (data.allowedPaths) return Response.json({ choices: [{ message: { content: JSON.stringify({ summary: '隔离模拟多文件提案；验证器也是显式模拟。', changes: [{ path: 'src/value.js', content: 'export const value = 2;\n' }, { path: 'src/extra.js', content: 'export const extra = true;\n' }, { path: 'old.txt', content: null }] }) } }] });
      return Response.json({ choices: [{ message: { content: '## 隔离模拟分析\n真实 Gitea 上下文，模型响应为模拟，需人工核验。' } }] });
    }, env: { MODE: 'gitea', HOST: '127.0.0.1', PORT: String(portalPort), PORTAL_ORIGIN: portalOrigin, GITEA_URL: origin, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, NODE_ENV: 'test', WEB_WRITE_ENABLED: 'true', AUTO_PR_ENABLED: 'true', AUTO_PR_APPEND_ENABLED: appendOnly || reopenOnly || lifecycleOnly ? 'true' : 'false', WEB_REFS_ENABLED: 'true', WEB_FORKS_ENABLED: 'true', WEB_FORK_DIFF_ENABLED: 'true', WEB_FORK_REVIEWS_ENABLED: 'true', WEB_FORK_REVIEW_WRITE_ENABLED: 'true', WEB_ISSUE_LABELS_ENABLED: 'true', WEB_ISSUE_ASSIGNEES_ENABLED: 'true', WEB_ISSUE_MILESTONES_ENABLED: 'true', WEB_SUBSCRIPTIONS_ENABLED: 'true', WEB_RELEASES_ENABLED: 'true', AI_BASE_URL: 'https://mock.invalid/v1', AI_MODEL: 'isolated-mock-only', AI_API_KEY: 'isolated-fake-key', SECURITY_DB_PATH: path.join(work, 'security.sqlite'), AUTOMATION_TOKEN: scanner.accessToken, AUTOMATION_WEBHOOK_SECRET: randomBytes(32).toString('hex'), AUTOMATION_REPO_IDS: String(securityRepo.id), SECURITY_OSV_ENABLED: 'true', AGENT_ENABLED: 'true', AGENT_DB_PATH: path.join(work, 'agent.sqlite'), AGENT_ENCRYPTION_KEY: randomBytes(32).toString('hex'), AGENT_VERIFIER_URL: 'https://sandbox.invalid/verify', AGENT_VERIFIER_TOKEN: randomBytes(32).toString('hex') } });
    let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
    try {
      await portal.listen({ host: '127.0.0.1', port: portalPort });
      await step('readiness accepts public Gitea health with required sign-in, not an anonymous version probe', async () => {
        assert.equal((await fetch(`${origin}/api/v1/version`, { redirect: 'error' })).status, 403);
        const ready = await fetch(`${portalOrigin}/ready`); assert.equal(ready.status, 200); assert.deepEqual(await ready.json(), { status: 'ready' });
      });
      browser = await chromium.launch({ channel: 'msedge', headless: true });
      const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
      await page.goto(portalOrigin); await page.getByRole('link', { name: '登录协作平台', exact: true }).click();
      await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(alice.user.login);
      await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(alice.user.login)!);
      await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
      await page.getByRole('button', { name: /授权|Authorize/ }).click();
      await page.waitForURL(`${portalOrigin}/`);
      if (forkDiffOnly) {
        report.push(await verifyForkDiff(page, portalOrigin, adapter, service, alice, bob, passwords.get(bob.user.login)!, work));
        return;
      }
      if (lifecycleOnly) {
        report.push(await verifyAutoPrLifecycle(page, portalOrigin, adapter, service, alice, bob, passwords.get(bob.user.login)!, work, () => { const token = oauthTokens.shift(); assert.ok(token); return token; }, lifecycleProbe));
        return;
      }
      if (reopenOnly) {
        report.push(await verifyAutoPrReopen(page, portalOrigin, adapter, service, alice, bob, passwords.get(bob.user.login)!, work, () => { const token = oauthTokens.shift(); assert.ok(token); return token; }, reopenProbe));
        return;
      }
      if (appendOnly) {
        report.push(await verifyAutoPrAppend(page, portalOrigin, adapter, service, alice, bob, passwords.get(bob.user.login)!, work, () => { const token = oauthTokens.shift(); assert.ok(token); return token; }));
        return;
      }
      if (gitLeaseOnly) {
        report.push(await verifyGitLease(page, portalOrigin, adapter, service, alice, bob, passwords.get(bob.user.login)!, work, () => { const token = oauthTokens.shift(); assert.ok(token); return token; }));
        return;
      }
      if (dualModeOnly) {
        report.push(await verifyDualMode(page, portalOrigin, adapter, service, alice, bob, passwords.get(bob.user.login)!, work));
        return;
      }
      await page.getByRole('link', { name: '创建项目', exact: true }).click();
      await page.getByLabel('项目名称', { exact: true }).fill('oauth-browser');
      await page.getByRole('button', { name: '创建项目', exact: true }).click();
      await page.getByRole('dialog', { name: '项目已创建', exact: true }).waitFor();
      await page.getByRole('button', { name: '关闭下一步引导', exact: true }).click();
      await page.getByRole('dialog', { name: '项目已创建', exact: true }).waitFor({ state: 'detached' });
      // This legacy workflow uses the detailed Git navigation; lightweight
      // navigation is exercised separately by verifyDualMode below.
      await page.getByRole('radio', { name: '代码协作', exact: true }).click();
      await page.getByLabel('README.md 文件内容').waitFor();
      await page.getByRole('link', { name: '问题讨论', exact: true }).click();
      await page.getByRole('link', { name: '新建 Issue', exact: true }).click();
      await page.getByLabel('标题', { exact: true }).fill('OAuth scoped workflow');
      await page.getByLabel('正文', { exact: true }).fill('## Real Gitea\n使用实际用户令牌验证');
      await page.getByRole('button', { name: '提交 Issue', exact: true }).click();
      await page.getByRole('heading', { name: /OAuth scoped workflow/ }).waitFor();
      await page.getByLabel('评论内容', { exact: true }).fill('real comment');
      await page.getByRole('button', { name: '发表评论', exact: true }).click();
      await page.locator('.collab-comments').getByText('real comment', { exact: true }).waitFor();
      await page.screenshot({ path: path.join(work, 'oauth-issue.png'), fullPage: true });
      await page.getByRole('button', { name: '打开 AI 协作助手', exact: true }).click();
      await page.getByRole('button', { name: '分析 Issue', exact: true }).click();
      try { await page.getByRole('heading', { name: '隔离模拟分析', exact: true }).waitFor(); } catch (error) { console.log('AI panel diagnostic:', await page.locator('.ai-assistant').innerText().catch(() => 'panel absent')); throw error; }
      assert.equal(contexts.at(-1)?.discussion.title, 'OAuth scoped workflow');
      assert.equal(contexts.at(-1)?.comments[0].body, 'real comment');
      assert.ok(contexts.at(-1)?.project.snippets.length);
      await page.screenshot({ path: path.join(work, 'ai-issue-mock-model.png'), fullPage: true });
      await page.getByRole('button', { name: '关闭 AI 协作助手', exact: true }).click();
      await page.goto(`${portalOrigin}/repo/${repo.id}/pulls/${aiPull.number}`);
      await page.getByRole('button', { name: '打开 AI 协作助手', exact: true }).click();
      await page.locator('.ai-assistant form').getByRole('button', { name: 'PR 总结', exact: true }).click();
      try { await page.getByRole('heading', { name: '隔离模拟分析', exact: true }).waitFor(); } catch (error) { console.log('AI panel diagnostic:', await page.locator('.ai-assistant').innerText().catch(() => 'panel absent')); throw error; }
      assert.match(JSON.stringify(contexts.at(-1)?.diff), /export const phaseThree = 3/);
      assert.equal(contexts.at(-1)?.project.commit, aiPull.headSha);
      await page.locator('.ai-suggestions').getByRole('button', { name: '审查建议', exact: true }).click();
      await page.locator('.ai-assistant form').getByRole('button', { name: '审查建议', exact: true }).click();
      try { await page.getByRole('heading', { name: '隔离模拟分析', exact: true }).waitFor(); } catch (error) { console.log('AI panel diagnostic:', await page.locator('.ai-assistant').innerText().catch(() => 'panel absent')); throw error; }
      assert.equal(contexts.at(-1)?.task, 'pr-review');
      const me = await (await page.request.get(`${portalOrigin}/api/portal/v1/me`)).json();
      const logs = await page.request.get(`${portalOrigin}/api/portal/v1/repos/${repo.id}/ai/build-log?run=1&job=1`);
      assert.equal(logs.status(), 404); // Actions disabled: no fabricated build records.
      const diagnosis = await page.request.post(`${portalOrigin}/api/portal/v1/repos/${repo.id}/ai-collaboration`, {
        headers: { Origin: portalOrigin, 'X-CSRF-Token': me.csrfToken },
        data: { task: 'build-diagnosis', source: 'manual', log: 'ERROR isolated fixture\nPASSWORD=do-not-send', consent: true }
      });
      assert.equal(diagnosis.status(), 200, await diagnosis.text());
      const answer = await diagnosis.json() as CollaborationAnswer;
      assert.equal(answer.log?.source, 'manual'); assert.ok(!JSON.stringify(contexts.at(-1)).includes('do-not-send'));
      assert.equal((await service.reviews(alice, repo, aiPull.number, 1)).items.length, 0);
      report.push('phase3 real OAuth Issue + PR summary/review + source SHA + manual log (mock model only; no runner)');
      await page.screenshot({ path: path.join(work, 'ai-pr-mock-model.png'), fullPage: true });
      // Save public API schema, not user credentials, for log adapter compatibility inspection.
      const schema = await fetch(`${origin}/swagger.v1.json`);
      if (schema.ok) writeFileSync(path.join(work, 'swagger.json'), await schema.text());
      await page.getByRole('button', { name: '关闭 AI 协作助手', exact: true }).click();
      await page.getByRole('link', { name: '提交历史', exact: true }).click();
      await page.locator('.collab-list a').first().waitFor();
      assert.ok(page.url().startsWith(portalOrigin));
      report.push(await verifyWebChanges(page, portalOrigin, webRepo, adapter, service, alice, bob, passwords.get(bob.user.login)!, work));
      report.push(await verifyDualMode(page, portalOrigin, adapter, service, alice, bob, passwords.get(bob.user.login)!, work));
      report.push(await verifyRefs(page, portalOrigin, adapter, service, alice, bob, passwords.get(bob.user.login)!, work));
      report.push(await verifyForks(page, portalOrigin, adapter, service, alice, bob, passwords.get(bob.user.login)!, work));
      report.push(await verifyForkDiff(page, portalOrigin, adapter, service, alice, bob, passwords.get(bob.user.login)!, work));
      report.push(await verifyForkReviews(page, portalOrigin, adapter, service, alice, bob, passwords.get(bob.user.login)!, work));
      report.push(await verifyIssueMetadata(page, portalOrigin, adapter, service, alice, bob, passwords.get(bob.user.login)!, work));
      report.push(await verifySubscriptions(page, portalOrigin, adapter, service, alice, bob, passwords.get(bob.user.login)!, work));
      report.push(await verifyReleases(page, portalOrigin, adapter, service, alice, bob, passwords.get(bob.user.login)!, work));
      report.push(await verifySecurity(page, portalOrigin, securityRepo, adapter, service, alice, work));
      // Shared per-user AI/verification budget: let the phase3 fixture window expire.
      await new Promise(resolve => setTimeout(resolve, 61_000));
      report.push(await verifyAgent(page, portalOrigin, agentRepo, adapter, service, alice, work));
      await page.getByRole('button', { name: '退出登录' }).click();
      await page.getByRole('link', { name: '登录协作平台', exact: true }).waitFor();
    } finally { await browser?.close(); await portal.close(); }
  });
  }
  if (process.argv.includes('--c-channels')) report.push(await verifyCChannels(adapter, alice, bob, work));
  if (process.argv.includes('--repository-lifecycle')) {
    if (child.exitCode === null) { const ended = new Promise<void>(resolve => child.once('exit', () => resolve())); child.kill(); await ended; }
    report.push(await verifyRepositoryLifecycleRecovery(work, exe, childEnv, origin, alice, bob));
    if (process.argv.includes('--c-runtime-recovery')) report.push(await verifyCManagedRecovery(work, exe, childEnv, origin, alice, bob));
  }
  writeFileSync(path.join(work, 'report.json'), JSON.stringify({ passed: report, giteaPort: port, isolated: true, scope: process.argv.includes('--office-workflow') ? 'OFFICE_REAL_ISOLATED_GITEA_OAUTH' : process.argv.includes('--rubric-acceptance') ? 'P1_RUBRIC_REAL_OAUTH_GITEA_GIT' : process.argv.includes('--issue-assignees-portal') ? 'ISSUE_ASSIGNEES_MILESTONES_REAL_FOUR_SCOPE_OAUTH' : process.argv.includes('--issue-advanced-labels-portal') ? 'ISSUE_ADVANCED_LABELS_REAL_OAUTH_API_ONLY' : isolatedReviewPortal ? 'ISOLATED_REVIEW_V2_REAL_FOUR_SCOPE_OAUTH' : (process.argv.includes('--fork-merge-lineage-portal') || process.argv.includes('--fork-preview-pages-gate')) ? (process.argv.includes('--fork-preview-pages-gate') ? 'FORK_PREVIEW_PAGES_NATIVE_ONLY' : 'FORK_LINEAGE_PREVIEW_MERGE_REAL_FOUR_SCOPE_OAUTH') : process.argv.includes('--fork-feedback-lineage-portal') ? 'FORK_LINEAGE_FEEDBACK_REAL_FOUR_SCOPE_OAUTH' : process.argv.includes('--fork-read-lineage-portal') ? 'FORK_ANCESTOR_READ_REAL_FOUR_SCOPE_OAUTH' : process.argv.includes('--fork-lifecycle-portal') ? 'FORK_ANCESTOR_LIFECYCLE_REAL_FOUR_SCOPE_OAUTH' : process.argv.includes('--fork-history-portal') ? 'FORK_FULL_HISTORY_INDIRECT_REAL_FOUR_SCOPE_OAUTH' : process.argv.includes('--fork-network-gate') ? 'FORK_NETWORK_NATIVE_PAT_NOT_PRODUCT' : process.argv.includes('--pr-thread-reply-gate') ? 'PR_THREAD_REPLY_NATIVE_PAT_NOT_PRODUCT' : process.argv.includes('--fork-conflict-resolution-portal') ? 'FORK_CONFLICT_RESOLUTION_REAL_FOUR_SCOPE_OAUTH_API' : process.argv.includes('--fork-review-isolation-gate') ? 'FORK_REVIEW_ISOLATION_NATIVE_PAT_NOT_PRODUCT' : process.argv.includes('--fork-sync-write-portal') ? 'FORK_SYNC_WRITE_REAL_FOUR_SCOPE_OAUTH_API' : process.argv.includes('--fork-sync-write-gate') ? 'FORK_SYNC_WRITE_NATIVE_ONLY_NOT_PRODUCT' : process.argv.includes('--wiki-history-restore-portal') ? 'WIKI_HISTORY_RESTORE_REAL_OAUTH_API_ONLY' : process.argv.includes('--wiki-git-restore-gate') ? 'WIKI_GIT_RESTORE_NATIVE_ONLY' : process.argv.includes('--discussions-reports-portal') ? 'DISCUSSIONS_REPORTS_REAL_OAUTH_API_ONLY' : process.argv.includes('--issue-template-management-portal') ? 'ISSUE_TEMPLATE_MANAGEMENT_REAL_OAUTH_GIT' : process.argv.includes('--issue-template-sources-portal') ? 'ISSUE_TEMPLATE_SOURCES_REAL_OAUTH_API_ONLY' : process.argv.includes('--issue-template-sources-gate') ? 'ISSUE_TEMPLATE_SOURCES_NATIVE_ONLY' : process.argv.includes('--release-asset-delete-portal') ? 'RELEASE_ASSET_DELETE_REAL_OAUTH_API_ONLY' : process.argv.includes('--organization-self-exit-gate') ? 'ORGANIZATION_SELF_EXIT_NATIVE_ONLY' : process.argv.includes('--release-asset-delete-gate') ? 'RELEASE_ASSET_DELETE_NATIVE_ONLY' : process.argv.includes('--discussions-notification-retention-portal') ? 'DISCUSSIONS_NOTIFICATION_RETENTION_REAL_OAUTH_API_ONLY' : process.argv.includes('--discussions-notification-cleanup-portal') ? 'DISCUSSIONS_NOTIFICATION_CLEANUP_REAL_OAUTH_API_ONLY' : process.argv.includes('--discussions-notifications-portal') ? 'DISCUSSIONS_NOTIFICATIONS_REAL_OAUTH_API_ONLY' : process.argv.includes('--discussions-tags-portal') ? 'DISCUSSIONS_TAGS_REAL_OAUTH_API_ONLY' : process.argv.includes('--discussions-history-restore-portal') ? 'DISCUSSIONS_HISTORY_RESTORE_REAL_OAUTH_API_ONLY' : process.argv.includes('--discussions-search-portal') ? 'DISCUSSIONS_SEARCH_REAL_OAUTH_API_ONLY' : process.argv.includes('--discussions-organization-portal') ? 'DISCUSSIONS_ORGANIZATION_REAL_OAUTH_API_ONLY' : process.argv.includes('--discussions-governance-portal') ? 'DISCUSSIONS_GOVERNANCE_REAL_OAUTH_API_ONLY' : process.argv.includes('--independent-discussions-portal') ? 'INDEPENDENT_DISCUSSIONS_REAL_OAUTH_API_ONLY' : process.argv.includes('--independent-discussions-gate') ? 'INDEPENDENT_DISCUSSIONS_NATIVE_EXPLORATION' : process.argv.includes('--issue-batch-plan-portal') ? 'ISSUE_BATCH_PLAN_REAL_OAUTH_API_ONLY' : process.argv.includes('--issue-batch-plan-gate') ? 'ISSUE_BATCH_PLAN_NATIVE_ONLY' : process.argv.includes('--template-crlf-portal') ? 'TEMPLATE_CRLF_REAL_OAUTH_API_ONLY' : process.argv.includes('--template-crlf-gate') ? 'TEMPLATE_CRLF_NATIVE_ONLY' : process.argv.includes('--project-field-batch-portal') ? 'PROJECT_FIELD_BATCH_REAL_OAUTH_API_ONLY' : process.argv.includes('--project-unassigned-gate') ? 'PROJECT_UNASSIGNED_NATIVE_EXPLORATION' : process.argv.includes('--project-planning-portal') ? 'PROJECT_PLANNING_REAL_OAUTH_API_ONLY' : process.argv.includes('--project-planning-gate') ? 'PROJECT_PLANNING_NATIVE_ONLY' : process.argv.includes('--project-saved-roadmaps-portal') ? 'PROJECT_SAVED_ROADMAPS_REAL_OAUTH_API_ONLY' : process.argv.includes('--project-portfolio-portal') ? 'PROJECT_PORTFOLIO_REAL_OAUTH_API_ONLY' : process.argv.includes('--project-required-portal') ? 'PROJECT_REQUIRED_REAL_OAUTH_API_ONLY' : process.argv.includes('--project-defaults-portal') ? 'PROJECT_DEFAULTS_REAL_OAUTH_API_ONLY' : process.argv.includes('--project-formulas-portal') ? 'PROJECT_FORMULAS_REAL_OAUTH_API_ONLY' : process.argv.includes('--project-recurring-portal') ? 'PROJECT_RECURRING_REAL_OAUTH_API_ONLY' : process.argv.includes('--project-roadmap-portal') ? 'PROJECT_ROADMAP_REAL_OAUTH_API_ONLY' : process.argv.includes('--project-iterations-portal') ? 'PROJECT_ITERATIONS_REAL_OAUTH_API_ONLY' : process.argv.includes('--project-multi-select-portal') ? 'PROJECT_MULTI_SELECT_REAL_OAUTH_API_ONLY' : process.argv.includes('--project-membership-portal') ? 'PROJECT_MEMBERSHIP_REAL_OAUTH_API_ONLY' : process.argv.includes('--project-membership-gate') ? 'PROJECT_MEMBERSHIP_NATIVE_ONLY' : process.argv.includes('--project-combined-filters-portal') ? 'PROJECT_COMBINED_FILTERS_REAL_OAUTH_API_ONLY' : process.argv.includes('--project-custom-fields-portal') ? 'PROJECT_CUSTOM_FIELDS_REAL_OAUTH_API_ONLY' : process.argv.includes('--project-custom-fields-gate') ? 'PROJECT_CUSTOM_FIELDS_NATIVE_ONLY' : process.argv.includes('--project-saved-views-portal') ? 'PROJECT_SAVED_VIEWS_REAL_OAUTH_API_ONLY' : process.argv.includes('--project-logic-portal') ? 'PROJECT_LOGIC_REAL_OAUTH_API_ONLY' : process.argv.includes('--project-logic-gate') ? 'PROJECT_LOGIC_NATIVE_ONLY' : process.argv.includes('--project-view-portal') ? 'PROJECT_VIEW_REAL_OAUTH_API_ONLY' : process.argv.includes('--project-view-gate') ? 'PROJECT_VIEW_NATIVE_ONLY' : process.argv.includes('--code-search-portal') ? 'CODE_SEARCH_REAL_OAUTH_API_ONLY' : process.argv.includes('--code-search-gate') ? 'CODE_SEARCH_NATIVE_ONLY' : process.argv.includes('--issue-batch-portal') ? 'ISSUE_BATCH_REAL_OAUTH_API_ONLY' : process.argv.includes('--issue-batch-gate') ? 'ISSUE_BATCH_NATIVE_ONLY' : process.argv.includes('--comment-search-portal') ? 'COMMENT_SEARCH_REAL_OAUTH_API_ONLY' : process.argv.includes('--comment-search-gate') ? 'COMMENT_SEARCH_NATIVE_ONLY' : process.argv.includes('--issue-template-config-portal') ? 'ISSUE_TEMPLATE_CONFIG_REAL_OAUTH_API_ONLY' : process.argv.includes('--issue-template-config-gate') ? 'ISSUE_TEMPLATE_CONFIG_NATIVE_ONLY' : process.argv.includes('--issue-form-presentation-portal') ? 'ISSUE_FORM_PRESENTATION_REAL_OAUTH_API_ONLY' : process.argv.includes('--issue-form-presentation-gate') ? 'ISSUE_FORM_PRESENTATION_NATIVE_ONLY' : process.argv.includes('--contribution-heatmap-gate') ? 'CONTRIBUTION_HEATMAP_NATIVE_ONLY' : process.argv.includes('--project-metadata-filter-portal') ? 'PROJECT_METADATA_FILTER_REAL_OAUTH_API_ONLY' : process.argv.includes('--project-metadata-filter-gate') ? 'PROJECT_METADATA_FILTER_NATIVE_ONLY' : process.argv.includes('--project-board-filter-gate') ? 'PROJECT_BOARD_FILTER_NATIVE_ONLY' : process.argv.includes('--project-board-filter-portal') ? 'PROJECT_BOARD_FILTER_REAL_OAUTH_API_ONLY' : process.argv.includes('--milestone-guards-portal') ? 'MILESTONE_GUARDS_REAL_OAUTH_API_ONLY' : process.argv.includes('--draft-milestones-gate') ? 'DRAFT_MILESTONES_NATIVE_ONLY' : process.argv.includes('--team-reviewer-portal') ? 'TEAM_REVIEWER_REAL_OAUTH_API_ONLY' : process.argv.includes('--team-reviewer-gate') ? 'TEAM_REVIEWER_NATIVE_ONLY' : process.argv.includes('--search-filters-portal') ? 'SEARCH_FILTERS_REAL_OAUTH_API_ONLY' : process.argv.includes('--search-filters-gate') ? 'SEARCH_FILTERS_NATIVE_ONLY' : process.argv.includes('--fork-content-portal') ? 'FORK_CONTENT_REAL_OAUTH_API_ONLY' : process.argv.includes('--fork-content-gate') ? 'FORK_CONTENT_NATIVE_ONLY' : process.argv.includes('--public-activity-portal') ? 'PUBLIC_ACTIVITY_REAL_OAUTH_API_ONLY' : process.argv.includes('--public-activity-gate') ? 'PUBLIC_ACTIVITY_NATIVE_ONLY' : process.argv.includes('--wiki-unicode-write-portal') ? 'WIKI_UNICODE_WRITE_REAL_OAUTH_API_ONLY' : process.argv.includes('--wiki-unicode-write-gate') ? 'WIKI_UNICODE_WRITE_NATIVE_ONLY' : process.argv.includes('--template-metadata-portal') ? 'TEMPLATE_METADATA_REAL_OAUTH_API_ONLY' : process.argv.includes('--template-metadata-gate') ? 'TEMPLATE_METADATA_NATIVE_ONLY' : process.argv.includes('--wiki-unicode-read-portal') ? 'WIKI_UNICODE_READ_REAL_OAUTH_API_ONLY' : process.argv.includes('--wiki-unicode-read-gate') ? 'WIKI_UNICODE_READ_NATIVE_ONLY' : process.argv.includes('--markdown-issue-apply-portal') ? 'MARKDOWN_ISSUE_APPLY_REAL_OAUTH_API_ONLY' : process.argv.includes('--markdown-issue-apply-gate') ? 'MARKDOWN_ISSUE_APPLY_NATIVE_ONLY' : process.argv.includes('--issue-form-submit-portal') ? 'ISSUE_FORM_SUBMIT_REAL_OAUTH_API_ONLY' : process.argv.includes('--issue-form-submit-gate') ? 'ISSUE_FORM_SUBMIT_NATIVE_ONLY' : process.argv.includes('--public-social-counts-portal') ? 'PUBLIC_SOCIAL_COUNTS_REAL_OAUTH_API_ONLY' : process.argv.includes('--public-social-counts-gate') ? 'PUBLIC_SOCIAL_COUNTS_NATIVE_ONLY' : process.argv.includes('--column-permutation-portal') ? 'COLUMN_PERMUTATION_REAL_OAUTH_API_ONLY' : process.argv.includes('--column-permutation-gate') ? 'COLUMN_PERMUTATION_NATIVE_ONLY' : process.argv.includes('--public-social-lists-portal') ? 'PUBLIC_SOCIAL_LISTS_REAL_OAUTH_API_ONLY' : process.argv.includes('--public-social-lists-gate') ? 'PUBLIC_SOCIAL_LISTS_NATIVE_ONLY' : process.argv.includes('--issue-forms-portal') ? 'ISSUE_FORMS_REAL_OAUTH_API_ONLY' : process.argv.includes('--issue-forms-gate') ? 'ISSUE_FORMS_NATIVE_ONLY' : process.argv.includes('--social-counts-portal') ? 'SOCIAL_COUNTS_REAL_OAUTH_API_ONLY' : process.argv.includes('--notification-count-portal') ? 'NOTIFICATION_COUNT_REAL_OAUTH_API_ONLY' : process.argv.includes('--notification-count-gate') ? 'NOTIFICATION_COUNT_NATIVE_ONLY' : process.argv.includes('--wiki-rename-gate') ? 'WIKI_RENAME_NATIVE_ONLY' : process.argv.includes('--project-column-default-portal') ? 'PROJECT_COLUMN_DEFAULT_REAL_OAUTH_API_ONLY' : process.argv.includes('--project-column-default-gate') ? 'PROJECT_COLUMN_DEFAULT_NATIVE_ONLY' : process.argv.includes('--release-asset-upload-portal') ? 'RELEASE_ASSET_UPLOAD_REAL_OAUTH_API_ONLY' : process.argv.includes('--release-asset-upload-gate') ? 'RELEASE_ASSET_UPLOAD_NATIVE_ONLY' : process.argv.includes('--release-asset-rename-portal') ? 'RELEASE_ASSET_RENAME_REAL_OAUTH_API_ONLY' : process.argv.includes('--release-asset-rename-gate') ? 'RELEASE_ASSET_RENAME_NATIVE_ONLY' : process.argv.includes('--project-card-order-gate') ? 'PROJECT_CARD_ORDER_NATIVE_ONLY' : process.argv.includes('--project-column-order-portal') ? 'PROJECT_COLUMN_ORDER_REAL_OAUTH_API_ONLY' : process.argv.includes('--project-column-order-gate') ? 'PROJECT_COLUMN_ORDER_NATIVE_ONLY' : process.argv.includes('--project-card-detachment-portal') ? 'PROJECT_CARD_DETACHMENT_REAL_OAUTH_API_ONLY' : process.argv.includes('--project-card-detachment-gate') ? 'PROJECT_CARD_DETACHMENT_NATIVE_ONLY' : process.argv.includes('--release-assets-portal') ? 'RELEASE_ASSETS_REAL_OAUTH_API_ONLY' : process.argv.includes('--release-assets-gate') ? 'RELEASE_ASSETS_NATIVE_ONLY' : process.argv.includes('--pull-search-portal') ? 'PULL_SEARCH_REAL_OAUTH_API_ONLY' : process.argv.includes('--pull-search-gate') ? 'PULL_SEARCH_NATIVE_ONLY' : process.argv.includes('--wiki-revision-gate') ? 'WIKI_REVISION_NATIVE_ONLY' : process.argv.includes('--project-card-placement-portal') ? 'PROJECT_CARD_PLACEMENT_REAL_OAUTH_API_ONLY' : process.argv.includes('--project-card-placement-gate') ? 'PROJECT_CARD_PLACEMENT_NATIVE_ONLY' : process.argv.includes('--project-columns-portal') ? 'PROJECT_COLUMNS_REAL_OAUTH_API_ONLY' : process.argv.includes('--project-columns-gate') ? 'PROJECT_COLUMNS_NATIVE_ONLY' : process.argv.includes('--projects-management-portal') ? 'PROJECTS_MANAGEMENT_REAL_OAUTH_API_ONLY' : process.argv.includes('--projects-management-gate') ? 'PROJECTS_MANAGEMENT_NATIVE_ONLY' : process.argv.includes('--projects-read-portal') ? 'PROJECTS_READ_REAL_OAUTH_API_ONLY' : process.argv.includes('--projects-read-gate') ? 'PROJECTS_READ_NATIVE_ONLY' : process.argv.includes('--issue-templates-portal') ? 'ISSUE_TEMPLATES_REAL_OAUTH_API_ONLY' : process.argv.includes('--issue-templates-gate') ? 'ISSUE_TEMPLATES_NATIVE_ONLY' : process.argv.includes('--issue-search-portal') ? 'ISSUE_SEARCH_REAL_OAUTH_API_ONLY' : process.argv.includes('--issue-search-gate') ? 'ISSUE_SEARCH_NATIVE_ONLY' : process.argv.includes('--social-lists-portal') ? 'SOCIAL_LISTS_REAL_OAUTH_API_ONLY' : process.argv.includes('--social-lists-gate') ? 'SOCIAL_LISTS_NATIVE_ONLY' : process.argv.includes('--wiki-history-portal') ? 'WIKI_HISTORY_REAL_OAUTH_API_ONLY' : process.argv.includes('--wiki-history-gate') ? 'WIKI_HISTORY_NATIVE_ONLY' : process.argv.includes('--file-blame-gate') ? 'FILE_BLAME_NATIVE_ONLY' : process.argv.includes('--wiki-portal') ? 'WIKI_REAL_OAUTH_API_ONLY' : process.argv.includes('--wiki-gate') ? 'WIKI_NATIVE_ONLY' : process.argv.includes('--social-portal') ? 'SOCIAL_REAL_OAUTH_API_ONLY' : process.argv.includes('--social-gate') ? 'SOCIAL_NATIVE_ONLY' : process.argv.includes('--issue-governance-portal') ? 'ISSUE_GOVERNANCE_REAL_OAUTH_API_ONLY' : process.argv.includes('--issue-governance-gate') ? 'ISSUE_GOVERNANCE_NATIVE_ONLY' : process.argv.includes('--issue-content-portal') ? 'ISSUE_CONTENT_REAL_OAUTH_API_AND_EXISTING_READ_UI' : process.argv.includes('--issue-content-gate') ? 'ISSUE_CONTENT_NATIVE_ONLY' : process.argv.includes('--review-release-portal') ? 'REVIEW_RELEASE_REAL_OAUTH_UI_AND_API_SLICE' : process.argv.includes('--review-release-gate') ? 'REVIEW_RELEASE_NATIVE_ONLY' : process.argv.includes('--integrated-roles-portal') ? 'INTEGRATED_REAL_UI_TWO_ROLES_LIMITED_SLICE' : process.argv.includes('--label-lifecycle-gate') ? 'LABEL_LIFECYCLE_NATIVE_GATE_NOT_OAUTH' : process.argv.includes('--sql-query-portal') ? 'SQL_QUERY_REAL_OAUTH_SEEDED_VOLUME' : process.argv.includes('--fixed-tree-portal') ? 'FIXED_TREE_REAL_OAUTH' : process.argv.includes('--workspace-portal') ? 'WORKSPACE_AGGREGATION_REAL_OAUTH' : process.argv.includes('--pages-eligibility-portal') ? 'PAGES_PUBLIC_ELIGIBILITY_REAL_OAUTH_NATIVE_HTTP' : process.argv.includes('--codeowner-protection-portal') ? 'CODEOWNER_PROTECTION_NATIVE_AND_REAL_OAUTH_SIGNATURE_NOT_GO' : process.argv.includes('--advanced-protection-gate') ? 'ADVANCED_PROTECTION_NATIVE_GATE_ONLY' : process.argv.includes('--pr-review-comments-portal') ? 'PR_SUBMITTED_COMMENTS_NATIVE_AND_REAL_OAUTH' : process.argv.includes('--pr-review-threads-gate') ? 'PR_SUBMITTED_COMMENTS_NATIVE_GATE_ONLY' : process.argv.includes('--pr-reviewer-requests-portal') ? 'PR_REVIEWER_REQUESTS_NATIVE_AND_REAL_OAUTH' : process.argv.includes('--pr-reviewer-requests-gate') ? 'PR_REVIEWER_REQUESTS_NATIVE_ONLY' : process.argv.includes('--fork-ancestry-portal') ? 'FORK_ANCESTRY_NATIVE_AND_REAL_OAUTH' : process.argv.includes('--fork-ancestry-gate') ? 'FORK_ANCESTRY_NATIVE_GATE_ONLY' : process.argv.includes('--version-lifecycle-portal') ? 'VERSION_LIFECYCLE_NATIVE_AND_REAL_OAUTH' : process.argv.includes('--version-lifecycle-gate') ? 'VERSION_LIFECYCLE_NATIVE_ONLY' : process.argv.includes('--account-portal') ? 'ACCOUNT_NATIVE_AND_REAL_OAUTH' : process.argv.includes('--account-gate') ? 'ACCOUNT_NATIVE_GATE_ONLY' : forkDiffOnly ? 'FORK_DIFF_REAL_PORTAL_OAUTH' : process.argv.includes('--management-portal') ? 'MANAGEMENT_NATIVE_AND_REAL_PORTAL_OAUTH' : process.argv.includes('--management-gate') ? 'MANAGEMENT_NATIVE_SERVICE_GATE' : process.argv.includes('--repository-lifecycle') ? 'REPOSITORY_LIFECYCLE_NATIVE_OAUTH_AND_OFFLINE_RECOVERY' : process.argv.includes('--campus-portal') ? 'CAMPUS_REAL_GITEA_AND_ISOLATED_PAGES' : archivePortal ? 'REPOSITORY_ARCHIVE_NATIVE_AND_PORTAL' : archiveGate ? 'REPOSITORY_ARCHIVE_NATIVE_GATE_ONLY' : lifecycleOnly ? 'AUTO_PR_LIFECYCLE_PORTAL_ONLY' : reopenOnly ? 'AUTO_PR_REOPEN_PORTAL_ONLY' : appendOnly ? 'AUTO_PR_APPEND_PORTAL_ONLY' : gitLeaseOnly ? 'GIT_LEASE_NATIVE_GATE_ONLY' : dualModeOnly ? 'DUAL_MODE_PORTAL_ONLY' : process.argv.includes('--organizations-portal') ? 'ORGANIZATION_NATIVE_AND_PORTAL' : (process.argv.includes('--organizations-gate') || process.argv.includes('--organizations-portal')) ? 'ORGANIZATION_NATIVE_GATE_ONLY' : process.argv.includes('--notifications-portal') ? 'NOTIFICATION_NATIVE_AND_PORTAL' : process.argv.includes('--notifications-gate') ? 'NOTIFICATION_NATIVE_GATE_ONLY' : process.argv.includes('--releases-gate') ? 'RELEASE_NATIVE_GATE_ONLY' : process.argv.includes('--subscriptions-v2-gate') ? 'SUBSCRIPTIONS_V2_NATIVE_ONLY' : process.argv.includes('--subscriptions-gate') ? 'SUBSCRIPTIONS_NATIVE_GATE_ONLY' : process.argv.includes('--issue-metadata-gate') ? 'ISSUE_METADATA_NATIVE_GATE_ONLY' : process.argv.includes('--issue-label-boundaries') ? 'ISSUE_LABEL_BOUNDARIES_ONLY' : process.argv.includes('--issue-label-gate') ? 'ISSUE_LABEL_NATIVE_GATE_ONLY' : process.argv.includes('--fork-sync-gate') ? 'FORK_SYNC_NATIVE_GATE_ONLY' : process.argv.includes('--fork-review-gate') ? 'FORK_REVIEW_NATIVE_GATE_ONLY' : 'COMPLETE_INTEGRATION' }, null, 2));
  if (gitLeaseOnly) console.log('Git lease gate only: inspect GO/NO_GO in git-lease-capabilities.json; not product acceptance.');
  console.log((process.argv.includes('--fork-network-gate') || process.argv.includes('--pr-thread-reply-gate') || process.argv.includes('--fork-review-isolation-gate') || process.argv.includes('--fork-sync-write-gate') || process.argv.includes('--wiki-git-restore-gate') || process.argv.includes('--issue-template-sources-gate') || process.argv.includes('--organization-self-exit-gate') || process.argv.includes('--release-asset-delete-gate') || process.argv.includes('--issue-batch-plan-gate') || process.argv.includes('--project-unassigned-gate') || process.argv.includes('--project-planning-gate') || process.argv.includes('--project-membership-gate') || process.argv.includes('--project-custom-fields-gate') || process.argv.includes('--project-logic-gate') || process.argv.includes('--project-view-gate') || process.argv.includes('--issue-batch-gate') || process.argv.includes('--comment-search-gate') || process.argv.includes('--issue-template-config-gate') || process.argv.includes('--issue-form-presentation-gate') || process.argv.includes('--contribution-heatmap-gate') || process.argv.includes('--project-metadata-filter-gate') || process.argv.includes('--project-board-filter-gate') || process.argv.includes('--draft-milestones-gate') || process.argv.includes('--team-reviewer-gate') || process.argv.includes('--search-filters-gate') || process.argv.includes('--fork-content-gate') || process.argv.includes('--public-activity-gate') || process.argv.includes('--wiki-unicode-write-gate') || process.argv.includes('--template-metadata-gate') || process.argv.includes('--wiki-unicode-read-gate') || process.argv.includes('--markdown-issue-apply-gate') || process.argv.includes('--issue-form-submit-gate') || process.argv.includes('--public-social-counts-gate') || process.argv.includes('--column-permutation-gate') || process.argv.includes('--public-social-lists-gate') || process.argv.includes('--issue-forms-gate') || process.argv.includes('--notification-count-gate') || process.argv.includes('--wiki-rename-gate') || process.argv.includes('--project-column-default-gate') || process.argv.includes('--release-asset-upload-gate') || process.argv.includes('--release-asset-rename-gate') || process.argv.includes('--project-card-order-gate') || process.argv.includes('--project-column-order-gate') || process.argv.includes('--project-card-detachment-gate') || process.argv.includes('--release-assets-gate') || process.argv.includes('--pull-search-gate') || process.argv.includes('--wiki-revision-gate') || process.argv.includes('--project-card-placement-gate') || process.argv.includes('--project-columns-gate') || process.argv.includes('--projects-management-gate') || process.argv.includes('--projects-read-gate') || process.argv.includes('--issue-templates-gate') || process.argv.includes('--issue-search-gate') || process.argv.includes('--social-lists-gate') || process.argv.includes('--wiki-history-gate') || process.argv.includes('--file-blame-gate') || process.argv.includes('--wiki-gate') || process.argv.includes('--social-gate') || process.argv.includes('--issue-governance-gate') || process.argv.includes('--advanced-protection-gate') || process.argv.includes('--pr-review-threads-gate') || process.argv.includes('--pr-reviewer-requests-gate') || process.argv.includes('--fork-ancestry-gate') || process.argv.includes('--version-lifecycle-gate') || process.argv.includes('--account-gate') || (process.argv.includes('--organizations-gate') || process.argv.includes('--organizations-portal')) || process.argv.includes('--notifications-portal') || process.argv.includes('--notifications-gate') || process.argv.includes('--releases-gate') || process.argv.includes('--subscriptions-v2-gate') || process.argv.includes('--subscriptions-gate') || process.argv.includes('--fork-sync-gate') || process.argv.includes('--issue-label-gate') || process.argv.includes('--issue-label-boundaries') || process.argv.includes('--issue-metadata-gate')) ? `隔离原生探测执行完成；GO/NO_GO见能力报告，非产品验收：${path.join(work, 'report.json')}` : `隔离验证全部通过；报告：${path.join(work, 'report.json')}`);
} finally {
  // Only the child created above is stopped. Existing portal/Gitea processes are untouched.
  if (child.exitCode === null && child.signalCode === null) { const ended = new Promise<void>(resolve => child.once('exit', () => resolve())); child.kill(); await ended; }
  writeFileSync(path.join(work, 'candidate.json'), JSON.stringify({ binarySha256: createHash('sha256').update(readFileSync(exe)).digest('hex'), nativeCommit: nativeThreadCandidate ? 'cc923bbb55d63489c850cd31a930add2cbfd1a57' : null, pid: child.pid, stopped: child.exitCode !== null || child.signalCode !== null, nativeThreadCandidate }, null, 2));
}

