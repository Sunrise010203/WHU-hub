export interface CodeownerProtection {
  repoId: number; branch: string; head: string; codeOwnerReviews: boolean; requireSignedCommits: boolean;
  codeowners: { path: '.gitea/CODEOWNERS'; commitSha: string; content: string };
  safeguards: { approvals: number; contexts: string[]; statusChecks: boolean; dismissStaleApprovals: true; blockRejectedReviews: true; blockOfficialRequests: boolean; blockOutdatedBranch: boolean; directPush: false; forcePush: false; adminBypass: false };
  revision: string;
}
export interface CodeownerProtectionChange {
  branch: string; head: string; codeOwnerReviews: boolean; expectedRevision: string; nonAtomic: true; confirm: true;
}
