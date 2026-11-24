export interface PublicContributions {
  scope: 'confirmed-portal-issue-pr-creations';
  timezone: 'Asia/Shanghai';
  from: string;
  through: string;
  days: Array<{ date: string; count: number | null }>;
}
