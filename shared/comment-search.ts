export interface CommentSearchHit {
  repository: { id: number; owner: string; name: string };
  id: number;
  discussion: { id: number; number: number; kind: 'issues' | 'pulls'; title: string; state: 'open' | 'closed'; merged?: boolean };
  author: { id: number; login: string };
  body: string;
  createdAt: string;
  updatedAt: string;
}
export interface CommentSearchResult {
  comments: CommentSearchHit[];
  repositories: number[];
  scannedComments: number;
  complete: true;
  nonAtomic: true;
}
