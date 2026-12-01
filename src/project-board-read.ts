import type { ProjectBoard, ProjectCatalog, RepositoryProject } from '../shared/projects';

const invalid = () => Error('看板返回不完整，未显示无法核验的内容。');
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid();
  return value as Record<string, unknown>;
}
function id(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) throw invalid();
  return value;
}
function text(value: unknown, max: number, multiline = false): string {
  if (typeof value !== 'string' || new TextEncoder().encode(value).length > max || new TextDecoder().decode(new TextEncoder().encode(value)) !== value || (multiline ? /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/ : /[\x00-\x1f\x7f-\x9f]/).test(value)) throw invalid();
  return value;
}
function state(value: unknown): 'open' | 'closed' {
  if (value !== 'open' && value !== 'closed') throw invalid();
  return value;
}
export function checkedProject(value: unknown): RepositoryProject {
  const p = object(value);
  return { id: id(p.id), title: text(p.title, 1024), description: text(p.description, 16384, true), state: state(p.state) };
}
function complete(value: unknown) {
  const result = object(value);
  if (result.complete !== true || result.nonAtomic !== true) throw invalid();
  return result;
}
export function checkedProjectCatalog(value: unknown): ProjectCatalog {
  const result = complete(value);
  if (!Array.isArray(result.projects) || result.projects.length > 100) throw invalid();
  const projects = result.projects.map(checkedProject);
  if (new Set(projects.map(p => p.id)).size !== projects.length) throw invalid();
  return { projects, complete: true, nonAtomic: true };
}
export function checkedProjectBoard(value: unknown, wanted: number): ProjectBoard {
  const result = complete(value), p = checkedProject(result.project);
  if (p.id !== wanted || !Array.isArray(result.columns) || result.columns.length > 20) throw invalid();
  const ids = new Set<number>(), numbers = new Set<number>(), columns = new Set<number>();
  const parsed = result.columns.map(raw => {
    const col = object(raw), columnId = id(col.id), color = text(col.color, 7);
    if (columns.has(columnId) || color !== '' && !/^#[a-fA-F0-9]{6}$/.test(color) || typeof col.default !== 'boolean' || typeof col.sorting !== 'number' || !Number.isInteger(col.sorting) || col.sorting < -128 || col.sorting > 127 || !Array.isArray(col.cards) || col.cards.length > 100) throw invalid();
    columns.add(columnId);
    const cards = col.cards.map(rawCard => {
      const card = object(rawCard), cardId = id(card.id), number = id(card.number), updatedAt = text(card.updatedAt, 100);
      if (ids.has(cardId) || numbers.has(number) || card.kind !== 'issue' && card.kind !== 'pull' || !Number.isFinite(Date.parse(updatedAt))) throw invalid();
      ids.add(cardId); numbers.add(number);
      return { id: cardId, number, title: text(card.title, 1024), state: state(card.state), kind: card.kind as 'issue' | 'pull', updatedAt };
    });
    return { id: columnId, title: text(col.title, 1024), color, default: col.default, sorting: col.sorting, cards };
  });
  if (ids.size > 100) throw invalid();
  return { project: p, columns: parsed, complete: true, nonAtomic: true };
}
