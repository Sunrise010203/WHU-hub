export interface IssueSearchHit {
  repository: { id: number; owner: string; name: string };
  id: number; number: number; title: string; state: 'open' | 'closed'; updatedAt: string;
}
export interface IssueSearchPage { issues: IssueSearchHit[]; page: number; hasMore: boolean; nonAtomic: true }
export interface PullSearchHit extends IssueSearchHit { merged: boolean }
export interface PullSearchPage { pulls: PullSearchHit[]; page: number; hasMore: boolean; nonAtomic: true }
