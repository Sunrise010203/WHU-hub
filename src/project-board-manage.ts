import type { ProjectCard, ProjectCardPlacementManagement, ProjectColumnMetadata, ProjectColumnsManagement, ProjectCreationContext, ProjectManagement } from '../shared/projects';
import { positiveId } from './admin-reads';
import { ApiFailure } from './api';
import { checkedProject, checkedProjectCatalog } from './project-board-read';

export type CardAction = { kind: 'card'; detach?: boolean; number?: number; card?: ProjectCard };
export type BoardAction = { kind: 'project' } | { kind: 'column'; columnId?: number } | { kind: 'default' } | { kind: 'order' } | CardAction;
export const validVersion = (value: unknown) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
export const boardChanged = (error: unknown) => error instanceof ApiFailure && error.status === 409;
export const boardFlagOff = (error: unknown, code: string) => error instanceof ApiFailure && error.status === 503 && error.code === code;
export const invalidManagement = () => Error('服务器返回的看板或任务身份与本次操作不一致。');
export function managementText(value: string, max: number, multiline = false) {
  const bytes = new TextEncoder().encode(value);
  return bytes.length <= max && new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes) === value
    && !(multiline ? /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/ : /[\x00-\x1f\x7f-\x9f]/).test(value);
}

export function checkCatalogContext(value: ProjectCreationContext) {
  const { projects } = checkedProjectCatalog({ projects: value?.projects, complete: true, nonAtomic: value?.nonAtomic });
  if (!validVersion(value.revision)) throw invalidManagement();
  return { projects, revision: value.revision, nonAtomic: true as const };
}
export function checkProjectContext(value: ProjectManagement, id?: number) {
  const project = checkedProject(value?.project);
  if (!validVersion(value.revision) || value.nonAtomic !== true || id !== undefined && project.id !== id) throw invalidManagement();
  return { project, revision: value.revision, nonAtomic: true as const };
}
export function checkColumn(value: ProjectColumnMetadata) {
  if (!value || !positiveId(value.id) || typeof value.title !== 'string' || !managementText(value.title, 1024) ||
    typeof value.color !== 'string' || value.color !== '' && !/^#[a-fA-F0-9]{6}$/.test(value.color) ||
    typeof value.default !== 'boolean' || !Number.isInteger(value.sorting) || value.sorting < -128 || value.sorting > 127) throw invalidManagement();
  return value;
}
export function checkColumnContext(value: ProjectColumnsManagement, id: number) {
  const base = checkProjectContext(value, id);
  if (base.project.state !== 'open') throw invalidManagement();
  if (!Array.isArray(value.columns) || value.columns.length > 20 || new Set(value.columns.map(column => checkColumn(column).id)).size !== value.columns.length) throw invalidManagement();
  return { ...base, columns: value.columns };
}
export function checkProjectCard(value: ProjectCard, number: number, card?: ProjectCard) {
  if (!value || !positiveId(value.id) || value.number !== number || card && (value.id !== card.id || value.kind !== card.kind)
    || !['issue', 'pull'].includes(value.kind) || !['open', 'closed'].includes(value.state) || typeof value.title !== 'string' || !managementText(value.title, 1024)
    || typeof value.updatedAt !== 'string' || !Number.isFinite(Date.parse(value.updatedAt))) throw invalidManagement();
  return value;
}
export function checkCardContext(value: ProjectCardPlacementManagement, projectId: number, number: number, expected?: ProjectCard) {
  const base = checkProjectContext(value, projectId), card = checkProjectCard(value.card, number, expected);
  if (base.project.state !== 'open' || !Array.isArray(value.columns) || value.columns.length > 20 ||
    value.columns.some(column => !positiveId(column?.id) || typeof column.title !== 'string' || !managementText(column.title, 1024)) ||
    new Set(value.columns.map(column => column.id)).size !== value.columns.length ||
    value.columnId !== null && !value.columns.some(column => column.id === value.columnId)) throw invalidManagement();
  return { ...base, card, columns: value.columns, columnId: value.columnId };
}
