import type { RepositorySort, RepositoryFilter } from '../shared/contracts';
import { normalizeCollege } from '../shared/repository-catalog';
import { PortalError } from './domain';

const invalidQuery = () => new PortalError(400, 'INVALID_DISCOVERY_QUERY', '项目排序或筛选参数无效。');

function optionalString(raw: unknown, max: number): string {
  if (raw === undefined) return '';
  if (typeof raw !== 'string' || raw.length > max || /[\x00-\x1f\x7f]/.test(raw)) throw invalidQuery();
  return raw.trim();
}

export function discoveryOptions(query: Record<string, unknown>): {
  sort: RepositorySort; filter: RepositoryFilter; language?: string; topic?: string; college?: string;
} {
  const sort = query.sort ?? 'updated', filter = query.filter ?? 'all';
  if (typeof sort !== 'string' || !['updated', 'stars', 'created', 'alpha'].includes(sort) || typeof filter !== 'string' || !['all', 'owned', 'starred'].includes(filter)) throw invalidQuery();
  const language = optionalString(query.language, 40);
  const topic = optionalString(query.topic, 50);
  const rawCollege = optionalString(query.college, 40);
  const college = rawCollege ? normalizeCollege(rawCollege) : '';
  if (college === null) throw invalidQuery();
  return {
    sort: sort as RepositorySort,
    filter: filter as RepositoryFilter,
    ...(language ? { language } : {}),
    ...(topic ? { topic } : {}),
    ...(college ? { college } : {}),
  };
}
