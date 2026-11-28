import type { IssueLabel } from './contracts';

export interface OrganizationLabelSnapshot {
  org: { id: number; login: string }; label: IssueLabel; revision: string;
  nonAtomic: true; deletionDetachesAll: true;
}
export interface OrganizationLabelCatalog {
  org: { id: number; login: string }; items: IssueLabel[]; complete: true;
  revision: string; nonAtomic: true;
}
