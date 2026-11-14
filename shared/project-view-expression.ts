export type ProjectViewExpression =
  | { all: ProjectViewExpression[] }
  | { any: ProjectViewExpression[] }
  | { not: ProjectViewExpression }
  | { field: 'labels' | 'assignees' | 'milestone'; op: 'any' | 'all'; ids: number[] }
  | { field: 'labels' | 'assignees' | 'milestone'; op: 'none' }
  | { field: 'kind'; value: 'issue' | 'pull' }
  | { field: 'state'; value: 'open' | 'closed' }
  | { field: 'columnId'; value: number }
  | { field: 'title'; value: string };
