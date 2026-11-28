import type { Repository } from '../shared/contracts';
import { PortalError } from './domain';

// Callers bind each read to their current principal and complete repository fingerprint.
export async function readForkLineage(upstream: Repository, source: Repository, read: (id: number) => Promise<{ repo: Repository; key: string }>): Promise<Array<[number, string]>> {
  const parents: Array<[number, string]> = [], seen = new Set([source.id]); let current = source;
  for (;;) {
    const parent = current.parentId;
    if (current.fork !== true || !Number.isSafeInteger(parent) || parent! <= 0 || seen.has(parent!) || current.visibility !== upstream.visibility) throw new PortalError(422, 'UNSUPPORTED_FORK_NETWORK', 'Fork父链不完整、存在循环或可见性不一致。');
    if (parent === upstream.id) return parents;
    if (parents.length >= 16) throw new PortalError(413, 'FORK_NETWORK_LIMIT', 'Fork父链超过完整核对预算。');
    seen.add(parent!); const node = await read(parent!);
    if (node.repo.id !== parent) throw new PortalError(502, 'INVALID_FORK_NETWORK', '原生父链仓库身份不完整。');
    parents.push([parent!, node.key]); current = structuredClone(node.repo);
  }
}
