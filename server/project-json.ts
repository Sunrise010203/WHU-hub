import { metadataInvalid } from './issue-metadata';

export function projectJson(raw: unknown): unknown {
  if (typeof raw !== 'string' || Buffer.byteLength(raw) > 4096 || Buffer.from(raw).toString('utf8') !== raw) throw metadataInvalid();
  let value: unknown; try { value = JSON.parse(raw); } catch { throw metadataInvalid(); }
  const tokens = /"(?:\\.|[^"\\])*"|[{}]/g, objects: Set<string>[] = []; let token: RegExpExecArray | null;
  while ((token = tokens.exec(raw)) !== null) {
    if (token[0] === '{') objects.push(new Set()); else if (token[0] === '}') objects.pop();
    else if (raw.slice(tokens.lastIndex).trimStart().startsWith(':')) { const key: string = JSON.parse(token[0]), keys = objects[objects.length - 1]; if (keys.has(key)) throw metadataInvalid(); keys.add(key); }
  }
  return value;
}
