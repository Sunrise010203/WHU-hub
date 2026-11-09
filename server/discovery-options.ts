import type { RepositorySort, RepositoryFilter } from '../shared/contracts';
import { PortalError } from './domain';
export function discoveryOptions(query: Record<string, unknown>): { sort: RepositorySort; filter: RepositoryFilter } {
  const sort = query.sort ?? 'updated', filter = query.filter ?? 'all';
  if (typeof sort !== 'string' || !['updated', 'stars', 'created', 'alpha'].includes(sort) || typeof filter !== 'string' || !['all', 'owned', 'starred'].includes(filter)) throw new PortalError(400, 'INVALID_DISCOVERY_QUERY', '项目排序或筛选参数无效。');
  return { sort: sort as RepositorySort, filter: filter as RepositoryFilter };
}
