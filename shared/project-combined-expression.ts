import type { ProjectViewExpression } from './project-view-expression';
import type { ProjectFieldExpression } from './project-custom-fields';

type Leaf<T> = Exclude<T, { all: unknown } | { any: unknown } | { not: unknown }>;
export type ProjectCombinedExpression = Leaf<ProjectViewExpression> | Leaf<ProjectFieldExpression>
  | { all: ProjectCombinedExpression[] } | { any: ProjectCombinedExpression[] } | { not: ProjectCombinedExpression };
