import type { IssueLabel, IssueMilestone, MeResponse, MilestoneManagementSnapshot, Repository, RepositoryLabelSnapshot } from '../shared/contracts';
import type { RepositoryLabelCatalogSnapshot } from '../shared/issue-advanced-labels';
import { positiveId } from './admin-reads';
import { API, ApiFailure, request } from './api';
import type { WorkflowTarget } from './workflow-write';

export type DefinitionKind = 'label' | 'milestone';
export type DefinitionSnapshot = { path: string; basis: RepositoryLabelSnapshot | MilestoneManagementSnapshot; advanced: boolean };
export type DefinitionDraft = { name: string; description: string; color: string; exclusive: boolean; archived: boolean; dueDate: string };
const invalid = () => Error('服务返回的定义无法核对。');
const revision = (value: unknown) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const bytes = (value: string) => new TextEncoder().encode(value).length;

export const validLabel = (label: IssueLabel) => !!label && positiveId(label.id) && typeof label.name === 'string' && !!label.name
  && typeof label.color === 'string' && /^[a-f0-9]{6}$/.test(label.color) && typeof label.description === 'string'
  && typeof label.exclusive === 'boolean' && typeof label.archived === 'boolean';
export const ordinaryLabel = (label: IssueLabel) => !label.exclusive && !label.archived && !/\/|::/.test(label.name);
export const validMilestone = (item: IssueMilestone) => !!item && positiveId(item.id) && typeof item.title === 'string' && !!item.title
  && typeof item.description === 'string' && ['open', 'closed'].includes(item.state)
  && Number.isSafeInteger(item.openIssues) && item.openIssues >= 0 && Number.isSafeInteger(item.closedIssues) && item.closedIssues >= 0;
const date = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && value >= '1970-01-01'
  && Number.isFinite(Date.parse(value + 'T00:00:00Z')) && new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value;
export const featureOff = (error: unknown, code: string) => error instanceof ApiFailure && error.code === code && error.status === 503;
const absent = (error: unknown) => error instanceof ApiFailure && error.status === 404 && error.code === 'NOT_FOUND';
export const labelCatalogUnavailable = (error: unknown) => absent(error) || error instanceof ApiFailure && error.status === 422 && error.code === 'LABEL_CATALOG_UNSUPPORTED';

export function checkLabelCatalog(value: RepositoryLabelCatalogSnapshot, repo: Repository) {
  if (!value || value.repositoryId !== repo.id || !positiveId(value.ownerId) || repo.ownerId != null && value.ownerId !== repo.ownerId
    || !['User', 'Organization', 'Bot'].includes(value.ownerType) || repo.ownerType != null && (repo.ownerType === 'organization') !== (value.ownerType === 'Organization')
    || !revision(value.revision) || value.complete !== true || value.nonAtomic !== true || !Array.isArray(value.items) || value.items.length > 200
    || value.items.some(row => !validLabel(row?.label) || (row.source?.kind === 'repository' ? row.source.id !== repo.id : row.source?.kind !== 'organization' || value.ownerType !== 'Organization' || row.source.id !== value.ownerId))
    || new Set(value.items.map(row => row.label.id)).size !== value.items.length) throw invalid();
  return value;
}

export function checkDefinition(value: DefinitionSnapshot['basis'], kind: DefinitionKind, id?: number) {
  if (!value || value.nonAtomic !== true || value.deletionDetachesAll !== true || !revision(value.revision)) throw invalid();
  if (kind === 'label') {
    if (!('label' in value) || !validLabel(value.label) || id !== undefined && value.label.id !== id) throw invalid();
  } else if (!('milestone' in value) || !validMilestone(value.milestone) || value.milestone.id !== id
    || !(value.milestone.dueDate === null ? value.milestone.dueOn === null : typeof value.milestone.dueDate === 'string' && date(value.milestone.dueDate)
      && typeof value.milestone.dueOn === 'string' && value.milestone.dueOn.startsWith(value.milestone.dueDate + 'T') && Number.isFinite(Date.parse(value.milestone.dueOn)))) throw invalid();
  return value;
}

function pathFor(repoId: number, kind: DefinitionKind, id: number, advanced: boolean) {
  return `/repos/${repoId}/${kind}s/${id}` + (kind === 'milestone' || advanced ? '/management' : '');
}
export async function readDefinition(repoId: number, kind: DefinitionKind, id: number, signal?: AbortSignal): Promise<DefinitionSnapshot> {
  const read = async (advanced: boolean) => {
    const path = pathFor(repoId, kind, id, advanced);
    const basis = checkDefinition(await request<DefinitionSnapshot['basis']>(API + path, signal, { cache: 'no-store' }), kind, id);
    if (!advanced && 'label' in basis && !ordinaryLabel(basis.label)) throw invalid();
    return { path, basis, advanced };
  };
  try { return await read(true); }
  catch (error) {
    if (kind !== 'label' || !featureOff(error, 'ISSUE_ADVANCED_LABELS_DISABLED')) throw error;
    return read(false);
  }
}

export function draftFrom(snapshot?: DefinitionSnapshot['basis']): DefinitionDraft {
  if (snapshot && 'milestone' in snapshot) return { name: snapshot.milestone.title, description: snapshot.milestone.description, dueDate: snapshot.milestone.dueDate ?? '', color: '', exclusive: false, archived: false };
  const label = snapshot?.label;
  return { name: label?.name ?? '', description: label?.description ?? '', color: label?.color ?? '3178c6', exclusive: label?.exclusive ?? false, archived: label?.archived ?? false, dueDate: '' };
}

export function definitionPayload(kind: DefinitionKind, draft: DefinitionDraft, advanced: boolean) {
  const name = draft.name.trim(), description = kind === 'label' && !advanced ? draft.description.trim() : draft.description;
  if (!name || bytes(name) > (kind === 'label' ? 50 : 100) || /[\x00-\x1f\x7f-\x9f]/.test(name)) return undefined;
  if (bytes(description) > (kind === 'label' ? 200 : 2000) || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/.test(description)) return undefined;
  if (kind === 'milestone') return !draft.dueDate || date(draft.dueDate) ? { title: name, description, dueDate: draft.dueDate || null } : undefined;
  if (!/^[a-f0-9]{6}$/i.test(draft.color) || !advanced && (/\/|::/.test(name) || /[\x00-\x1f\x7f]/.test(description))) return undefined;
  return { name, description, color: draft.color.toLowerCase(), ...(advanced ? { exclusive: draft.exclusive, archived: draft.archived } : {}) };
}

export const sameDefinition = (value: DefinitionSnapshot['basis'], payload: NonNullable<ReturnType<typeof definitionPayload>>) => {
  const definition = 'label' in value ? value.label : value.milestone;
  return Object.entries(payload).every(([key, field]) => Object.hasOwn(definition, key) && definition[key as keyof typeof definition] === field);
};

export async function recoverDefinition(me: MeResponse, repo: Repository, kind: DefinitionKind, marker: WorkflowTarget) {
  const id = marker.number, name = kind === 'label' ? '标签' : '里程碑';
  if (!positiveId(id) || !['advanced', 'ordinary'].includes(marker.reference ?? '') || !['edit', 'delete'].includes(marker.operation)) throw invalid();
  const path = pathFor(repo.id, kind, id, marker.reference === 'advanced');
  try {
    const current = draftFrom(checkDefinition(await request<DefinitionSnapshot['basis']>(API + path, undefined, { cache: 'no-store' }), kind, id));
    return `当前${name} #${id} 为「${current.name}」${kind === 'milestone' ? '，截止日 ' + (current.dueDate || '未设置') : '，颜色 #' + current.color}。说明为「${current.description || '空'}」。`;
  } catch (error) {
    if (!absent(error) || marker.operation !== 'delete') throw error;
    const [current, actor] = await Promise.all([
      request<Repository>(API + '/repos/' + repo.id, undefined, { cache: 'no-store' }),
      request<MeResponse>(API + '/me', undefined, { cache: 'no-store' }),
    ]);
    if (current.id !== repo.id || current.name !== repo.name || current.owner !== repo.owner || current.permissions?.write !== true || current.archived || current.issuesEnabled === false || actor.user?.id !== me.user?.id) throw invalid();
    return `当前项目中未找到原${name} #${id}。请按当前目录核对。`;
  }
}
