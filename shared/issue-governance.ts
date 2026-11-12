export interface RelatedIssue { id: number; number: number; title: string; state: 'open' | 'closed'; updatedAt: string }
export interface IssueRelations { issue: RelatedIssue; dependencies: RelatedIssue[]; blocks: RelatedIssue[]; complete: true; nonAtomic: true }
export interface IssueGovernance { issue: RelatedIssue; locked: boolean; pinned: boolean; pins: RelatedIssue[]; revision: string; nonAtomic: true }
