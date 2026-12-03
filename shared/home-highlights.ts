export interface HighlightRepository {
  id: number;
  owner: string;
  name: string;
  commit: string;
}

export interface HomeHighlights {
  recommended: Array<HighlightRepository & { approvedAt: string }>;
  mostStarred: Array<HighlightRepository & { stars: number }>;
  mostDownloaded: Array<HighlightRepository & { downloads: number }>;
}
