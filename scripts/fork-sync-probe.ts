// Probe evidence only; no portal feature, permissions or synchronization behavior is implemented here.
export interface SyncComparisonObservation {
  status: number; valid: boolean; matchesExpected: boolean; total?: number; commits?: string[]; reason?: string;
}
export function inspectSyncComparison(status: number, raw: unknown, expected: readonly string[]): SyncComparisonObservation {
  const reject = (reason: string): SyncComparisonObservation => ({ status, valid: false, matchesExpected: false, reason });
  if (status !== 200) return reject('HTTP_NOT_200');
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return reject('INVALID_COMPARE_SHAPE');
  const x = raw as { total_commits?: unknown; commits?: unknown };
  if (typeof x.total_commits !== 'number' || !Number.isSafeInteger(x.total_commits) || x.total_commits < 0 || !Array.isArray(x.commits) || x.total_commits !== x.commits.length) return reject('INCOMPLETE_COMMIT_SET');
  const commits: string[] = [];
  for (const item of x.commits) {
    if (!item || typeof item !== 'object' || typeof item.sha !== 'string' || !/^[a-f0-9]{40}$/.test(item.sha) || commits.includes(item.sha)) return reject('INVALID_COMMIT_IDENTITY');
    commits.push(item.sha);
  }
  const matchesExpected = [...commits].sort().join(',') === [...expected].sort().join(',');
  return { status, valid: true, total: x.total_commits, commits, matchesExpected, ...(!matchesExpected ? { reason: 'UNEXPECTED_COMMIT_SET' } : {}) };
}
