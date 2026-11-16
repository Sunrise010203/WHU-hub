export interface WikiHistoricalBody {
  name: string; title: string; commitSha: string; body: string; currentCommitSha: string; wikiHeadSha: string;
  revision: string; nonAtomic: true; historyRetained: true;
}
export interface WikiRestoreResult {
  name: string; restoredFrom: string; baseSha: string; commitSha: string; treeSha: string;
  nonAtomic: true; historyRetained: true;
}
