export interface WikiPageSummary { name: string; title: string; commitSha: string }
export interface WikiPageContent extends WikiPageSummary { body: string }
export type WikiIndex = { revision: string; nonAtomic: true } & ({ available: true; complete: true; pages: WikiPageSummary[] } | { available: false; complete: false; pages: null });
export interface WikiPageSnapshot { page: WikiPageContent; revision: string; nonAtomic: true; historyRetainedOnDelete: true }
export interface WikiDeletion { name: string; deleted: true; historyRetained: true; nonAtomic: true }
export interface WikiPageHistory { name: string; currentCommitSha: string; complete: true; commits: Array<{ sha: string; message: string }>; nonAtomic: true }
