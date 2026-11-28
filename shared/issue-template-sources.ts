export interface IssueTemplateSources {
  defaultBranch: string;
  commitSha: string;
  treeSha: string;
  files: Array<{ path: string; sha: string; size: number; source: string; nativeListed: boolean }>;
  // Present candidate paths only, in observed native priority order. Not a semantic selection proof.
  configCandidates: string[];
  // Present legacy paths in native fallback order. Not a valid-template selection proof.
  legacyCandidates: string[];
  revision: string;
  scope: 'candidate-directories-and-legacy';
  complete: true;
  nonAtomic: true;
}
