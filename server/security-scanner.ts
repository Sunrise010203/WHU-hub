import type { SecurityReport } from '../shared/contracts';
import { PortalError, validPath, type ProjectSnapshot } from './domain';
import { withinDeadline } from './project-context';

const ignored = /(?:^|\/)(?:\.git|node_modules|vendor|dist|build|coverage|\.runtime|\.venv|venv)(?:\/|$)/i;
const dependencyManifest = /(?:^|\/)(?:package(?:-lock)?\.json|requirements(?:[-.][a-z0-9_-]+)?\.txt|pyproject\.toml|Cargo\.toml|go\.mod|pom\.xml|build\.gradle|Gemfile|composer\.json|poetry\.lock|uv\.lock|Pipfile\.lock)$/i;
const rules = [
  { id: 'github-token', pattern: /\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g },
  { id: 'private-key', pattern: /-----BEGIN (?:[A-Z0-9]+ )?PRIVATE KEY-----/g },
  { id: 'aws-access-key', pattern: /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g },
  { id: 'provider-api-key', pattern: /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}\b/g },
  { id: 'credential-assignment', pattern: /\b(?:api[_-]?key|access[_-]?token|auth[_-]?token|password|client[_-]?secret)\s*["']?\s*[:=]\s*["']([A-Za-z0-9/+_.=-]{12,})["']/gi },
  { id: 'dotenv-credential', pattern: /(?:^|\n)[ \t]*(?:[a-z0-9_]*(?:api_key|access_token|auth_token|password|client_secret))[ \t]*=[ \t]*[A-Za-z0-9/+_.=-]{12,}(?=[ \t]*(?:#|\r?$))/gim },
  { id: 'credential-url', pattern: /https?:\/\/[^\s/@:]+:[^\s/@]{6,}@/gi }
];
type Package = { name: string; ecosystem: 'npm' | 'PyPI'; version: string };
const pinned = /^\d+\.\d+(?:\.\d+)?(?:[a-zA-Z0-9.+_-]*)$/;
function packagesFrom(files: Map<string, string>): Package[] {
  const packages = new Map<string, Package>();
  const add = (name: string, version: unknown, ecosystem: Package['ecosystem']) => {
    if (!/^(?:@[a-z0-9_.-]+\/)?[a-z0-9_.-]+$/i.test(name) || name.length > 200 || typeof version !== 'string' || version.length > 100 || !pinned.test(version)) throw new Error('unresolved dependency');
    packages.set(`${ecosystem}:${name}:${version}`, { name, version, ecosystem });
    if (packages.size > 100) throw new Error('dependency budget');
  };
  for (const [path, text] of files) {
    if (/(?:^|\/)package-lock\.json$/.test(path)) {
      const lock = JSON.parse(text);
      if (![2, 3].includes(lock.lockfileVersion) || !lock.packages || typeof lock.packages !== 'object' || Array.isArray(lock.packages)) throw new Error('unsupported lock');
      for (const [location, raw] of Object.entries(lock.packages)) {
        if (!location) continue;
        const value = raw as { name?: string; version?: string; link?: boolean };
        if (!value || value.link || !location.includes('node_modules/')) throw new Error('unresolved workspace');
        add(value.name || location.slice(location.lastIndexOf('node_modules/') + 13), value.version, 'npm');
      }
    } else if (/(?:^|\/)requirements(?:[-.][a-z0-9_-]+)?\.txt$/i.test(path)) {
      for (const line of text.replace(/\\\r?\n/g, ' ').split(/\r?\n/)) {
        const input = line.trim(); if (!input || input.startsWith('#')) continue;
        const match = /^([a-z0-9_.-]+)(?:\[[a-z0-9_,.-]+\])?==([^\s;]+)(?:\s*(?:;[^\n]*|--hash=sha256:[a-f0-9]+(?:\s+--hash=sha256:[a-f0-9]+)*))?$/i.exec(input);
        if (!match) throw new Error('unpinned requirement');
        add(match[1].toLowerCase().replace(/[-_.]+/g, '-'), match[2], 'PyPI');
      }
    }
  }
  for (const path of files.keys()) {
    const folder = path.includes('/') ? path.slice(0, path.lastIndexOf('/') + 1) : '';
    if (/(?:^|\/)package\.json$/.test(path)) {
      const manifest = JSON.parse(files.get(path)!);
      const names = Object.keys({ ...manifest.dependencies, ...manifest.devDependencies, ...manifest.optionalDependencies });
      const text = files.get(`${folder}package-lock.json`);
      if (manifest.workspaces || names.length && !text) throw new Error('missing lock or unresolved workspace');
      if (names.length) { const lock = JSON.parse(text!); if (names.some(name => !lock.packages?.[`node_modules/${name}`])) throw new Error('incomplete lock'); }
    }
    if (/(?:^|\/)(?:Cargo\.toml|go\.mod|pom\.xml|build\.gradle|Gemfile|composer\.json|poetry\.lock|uv\.lock|Pipfile\.lock)$/.test(path)) throw new Error('unsupported ecosystem');
    if (/(?:^|\/)pyproject\.toml$/.test(path) && ![...files.keys()].some(key => key.startsWith(folder) && /requirements(?:[-.][a-z0-9_-]+)?\.txt$/i.test(key))) throw new Error('missing pinned Python dependencies');
  }
  return [...packages.values()];
}
async function queryOsv(packages: Package[], fetcher: typeof fetch) {
  const response = await fetcher('https://api.osv.dev/v1/querybatch', { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000), headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ queries: packages.map(({ name, version, ecosystem }) => ({ package: { name, ecosystem }, version })) }) });
  if (!response.ok) { await response.body?.cancel(); throw new Error('dependency service unavailable'); }
  const reader = response.body?.getReader(), chunks: Uint8Array[] = []; let bytes = 0;
  if (reader) for (;;) { const chunk = await reader.read(); if (chunk.done) break; bytes += chunk.value.byteLength; if (bytes > 512 * 1024) { await reader.cancel(); throw new Error('response too large'); } chunks.push(chunk.value); }
  const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (!Array.isArray(data.results) || data.results.length !== packages.length) throw new Error('invalid dependency response');
  return packages.flatMap((pkg, i) => {
    const result = data.results[i];
    if (!result || typeof result !== 'object' || Array.isArray(result) || result.next_page_token || result.vulns !== undefined && !Array.isArray(result.vulns)) throw new Error('incomplete dependency response');
    const ids = (result.vulns || []).map((v: { id?: unknown }) => { if (typeof v.id !== 'string' || !/^[a-z0-9][a-z0-9:._-]{1,120}$/i.test(v.id)) throw new Error('invalid vulnerability'); return v.id; });
    return ids.length ? [{ ...pkg, ids }] : [];
  });
}
export async function scanSnapshot(snapshot: ProjectSnapshot, commitSha: string, allowDependencies: boolean, fetcher: typeof fetch = fetch, beforeQuery: () => Promise<void> = async () => {}): Promise<SecurityReport> {
  const report: SecurityReport = { commitSha, scannedFiles: 0, scannedBytes: 0, secrets: { state: 'success', findings: [], warnings: [] }, dependencies: { state: 'success', packages: 0, findings: [], warnings: [] } };
  const incomplete = (message: string) => { report.secrets.warnings.push(message); report.dependencies.warnings.push(message); };
  if (snapshot.truncated || snapshot.entries.length > 1000) incomplete('仓库文件清单超过 1000 项，扫描不完整。');
  const dependencyFiles = new Map<string, string>(), signal = AbortSignal.timeout(30_000);
  for (const entry of snapshot.entries.slice(0, 1000)) {
    validPath(entry.path, false);
    if (entry.type === 'dir' || ignored.test(entry.path)) continue;
    if (entry.type !== 'file') { incomplete('符号链接/子模块没有扫描，不能认定完整。'); continue; }
    if (entry.size > 256 * 1024 || report.scannedBytes + entry.size > 2 * 1024 * 1024) { incomplete('文件超过 256 KiB 或总读取超过 2 MiB，扫描不完整。'); continue; }
    const file = await withinDeadline(snapshot.readFile(entry.path), signal);
    if (file.commitSha !== commitSha || file.path !== entry.path) throw new PortalError(502, 'SCAN_VERSION', '扫描文件与固定提交不一致。');
    const bytes = Math.max(file.size, Buffer.byteLength(file.content || ''));
    if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > 256 * 1024 || report.scannedBytes + bytes > 2 * 1024 * 1024 || file.truncated) { incomplete('实际内容超过读取预算，扫描不完整。'); continue; }
    report.scannedFiles++; report.scannedBytes += bytes;
    if (file.binary || file.content === null) {
      if (dependencyManifest.test(entry.path)) report.dependencies.warnings.push('依赖清单不是可读取的完整文本。');
      if (!file.binary) incomplete('文件缺少可读取内容，扫描不完整。');
      continue;
    }
    for (const rule of rules) {
      rule.pattern.lastIndex = 0;
      for (const match of file.content.matchAll(rule.pattern)) {
        if (report.secrets.findings.length >= 100) { incomplete('发现项达到 100 条上限。'); break; }
        report.secrets.findings.push({ rule: rule.id, path: entry.path, line: file.content.slice(0, match.index).split('\n').length });
      }
    }
    if (dependencyManifest.test(entry.path)) dependencyFiles.set(entry.path, file.content);
  }
  report.secrets.state = report.secrets.findings.length ? 'failure' : report.secrets.warnings.length ? 'error' : 'success';
  try {
    const packages = packagesFrom(dependencyFiles); report.dependencies.packages = packages.length;
    if (report.dependencies.warnings.length) throw new Error('incomplete snapshot');
    if (packages.length && !allowDependencies) throw new Error('OSV not enabled');
    if (packages.length) { await beforeQuery(); report.dependencies.findings = await queryOsv(packages, fetcher); }
    else report.dependencies.warnings.push('未发现受支持清单中的锁定依赖；不代表其他生态或未声明依赖已受检。');
    report.dependencies.state = report.dependencies.findings.length ? 'failure' : 'success';
  } catch {
    report.dependencies.state = 'error';
    report.dependencies.warnings.push('依赖检查未完整完成：需要支持的完整锁文件（npm v2/v3 或固定 Python requirements）、最多 100 个依赖，以及获准且可用的 OSV 查询。不支持/未配置/服务失败均不算通过。');
  }
  report.secrets.warnings = [...new Set(report.secrets.warnings)]; report.dependencies.warnings = [...new Set(report.dependencies.warnings)];
  return report;
}
