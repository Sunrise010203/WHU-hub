import type { AiContextReport, AiSource } from '../shared/contracts';
import { PortalError, validPath, type ProjectSnapshot } from './domain';

const MAX_SCAN_BYTES = 512 * 1024, MAX_FILE_BYTES = 128 * 1024, MAX_CONTEXT_BYTES = 32 * 1024;
export interface ProjectContext {
  commit: string; currentPath: string | null; paths: string[];
  snippets: Array<AiSource & { content: string }>; report: AiContextReport;
  branchCoverage?: { listed: number; searched: number };
}
type Version = { commit: string; branches: string[]; snapshot: ProjectSnapshot };
const branchTerms = (question: string) => new Set(question.toLowerCase().split(/[\s`"'(),:;!?，。；：、（）？！？]+/));

export async function buildBranchProjectContext(read: (commit: string) => Promise<ProjectSnapshot>, heads: Record<string, string>, defaultBranch: string, commit: string, path: string, question: string, signal: AbortSignal) {
  const versions = new Map<string, string[]>([[commit, []]]);
  const query = branchTerms(question);
  const weight = (name: string) => query.has(name.toLowerCase()) ? 2 : name === defaultBranch ? 1 : 0;
  for (const [branch, sha] of Object.entries(heads)) {
    if (!versions.has(sha)) versions.set(sha, []);
    versions.get(sha)!.push(branch);
  }
  for (const names of versions.values()) names.sort((a, b) => weight(b) - weight(a));
  const candidates = [...versions].filter(([sha]) => sha !== commit).sort((a, b) => weight(b[1][0]) - weight(a[1][0]));
  const selected = [[commit, versions.get(commit)!] as const, ...candidates.slice(0, 15)];
  const snapshots: Version[] = [];
  for (let i = 0; i < selected.length; i += 4) {
    snapshots.push(...await Promise.all(selected.slice(i, i + 4).map(async ([sha, branches]) => ({ commit: sha, branches: branches.slice(0, 5), snapshot: await withinDeadline(read(sha), signal) }))));
  }
  const project = await searchProjectVersions(snapshots, commit, path, question, signal, query);
  project.branchCoverage = { listed: Object.keys(heads).length, searched: selected.reduce((sum, [, names]) => sum + names.length, 0) };
  if (selected.length < versions.size) {
    project.report.limited = true;
    project.report.reasons.push('分支版本超过本轮检索预算；可在问题中指定分支名');
  }
  return project;
}

export function isProjectTextPath(path: string): boolean {
  const parts = path.toLowerCase().split('/'), name = parts[parts.length - 1];
  if (parts.some(part => /^(?:\.git|\.env|\.ssh|\.aws|\.azure|\.gcp|\.kube|\.docker|node_modules|vendor|dist|build|coverage|\.next|\.nuxt|\.venv|venv|__pycache__|\.runtime|secrets?|credentials?|keys?)(?:$|\.)/.test(part))) return false;
  if (/^(?:\.env|\.npmrc|\.pypirc|\.netrc|\.git-credentials|id_rsa|id_ed25519)(?:$|\.)/.test(name) || /(?:secret|credential|private[._-]?key)/.test(name)) return false;
  if (/^(?:package-lock\.json|yarn\.lock|pnpm-lock\.yaml|cargo\.lock|poetry\.lock|uv\.lock)$/.test(name) || /(?:\.min\.(?:js|css)|\.map|\.lock)$/.test(name)) return false;
  return /\.(?:[cm]?[jt]sx?|py|pyi|go|rs|java|kt|kts|c|h|cpp|hpp|cs|php|rb|swift|scala|vue|svelte|html?|css|scss|less|sql|sh|bash|ps1|bat|cmd|md|mdx|rst|txt|json|ya?ml|toml|ini|cfg|xml|graphql|gql|proto|ipynb|r|jl|ex|exs|erl|hrl|hs|lua|dart|gradle|cmake)$/.test(name) || /^(?:readme|license|makefile|dockerfile|containerfile|cmakelists\.txt|\.gitignore|\.dockerignore|\.editorconfig|gemfile|procfile)$/.test(name);
}

export async function withinDeadline<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) throw new PortalError(504, 'AI_CONTEXT_TIMEOUT', '项目检索超时，请缩小问题后重试。');
  let abort!: () => void;
  try {
    return await Promise.race([work, new Promise<never>((_, reject) => {
      abort = () => reject(new PortalError(504, 'AI_CONTEXT_TIMEOUT', '项目检索超时，请缩小问题后重试。'));
      signal.addEventListener('abort', abort, { once: true });
    })]);
  } finally { signal.removeEventListener('abort', abort); }
}

export function buildProjectContext(snapshot: ProjectSnapshot, commit: string, currentPath: string, question: string, signal = AbortSignal.timeout(30_000)): Promise<ProjectContext> {
  return searchProjectVersions([{ snapshot, commit, branches: [] }], commit, currentPath, question, signal);
}

async function searchProjectVersions(versions: Version[], commit: string, currentPath: string, question: string, signal: AbortSignal, branches?: Set<string>): Promise<ProjectContext> {
  const reasons = new Set<string>();
  const entries = versions.flatMap(version => {
    if (version.snapshot.truncated || version.snapshot.entries.length > 1000) reasons.add('文件清单达到上限，未枚举整个项目');
    return version.snapshot.entries.slice(0, 1000).filter(entry => entry.type !== 'dir').map(entry => ({ ...entry, path: validPath(entry.path, false), version }));
  });
  const allowed = entries.filter(entry => entry.type === 'file' && isProjectTextPath(entry.path));
  const report: AiContextReport = { listedFiles: entries.length, scannedFiles: 0, scannedBytes: 0, excludedFiles: entries.length - allowed.length, omittedFiles: 0, contextFiles: 0, limited: false, reasons: [] };
  const lowerQuestion = question.toLowerCase();
  const terms = [...new Set([
    ...(lowerQuestion.match(/[a-z_][a-z_0-9]{2,}/g) || []),
    ...(lowerQuestion.match(/\p{Script=Han}+/gu) || []).flatMap(word => Array.from({ length: word.length - 1 }, (_, index) => word.slice(index, index + 2)))
  ])].slice(0, 64);
  const match = (text: string) => { const lower = text.toLowerCase(); return terms.reduce((sum, term) => sum + Number(lower.includes(term)), 0); };
  const priority = (path: string) => (path === currentPath ? 8 : 0) + (/^(?:readme(?:\.|$))/i.test(path) ? 5 : 0) + (/^(?:package\.json|pyproject\.toml|cargo\.toml|go\.mod|dockerfile)$/i.test(path) ? 3 : 0) + match(path) * 8;
  const branchMatch = (version: Version) => version.branches.some(branch => branches?.has(branch.toLowerCase())) ? 12 : 0;
  const rank = (entry: typeof allowed[number]) => priority(entry.path) + branchMatch(entry.version);
  allowed.sort((a, b) => rank(b) - rank(a) || a.path.localeCompare(b.path));
  const candidates: Array<AiSource & { content: string; score: number }> = [];
  const seen = new Set<string>();
  let reads = 0;
  for (const entry of allowed) {
    if (signal.aborted) throw new PortalError(504, 'AI_CONTEXT_TIMEOUT', '项目检索超时，请缩小问题后重试。');
    if (!Number.isSafeInteger(entry.size) || entry.size < 0) throw new PortalError(502, 'AI_CONTEXT_SIZE', '代码服务返回了无效的文件大小。');
    const blob = entry.version.snapshot.blobId?.(entry.path), key = `${entry.path}\0${blob}`;
    if (blob && seen.has(key)) continue;
    if (entry.size > MAX_FILE_BYTES || reads >= 80 || entry.size > MAX_SCAN_BYTES - report.scannedBytes) { report.omittedFiles++; continue; }
    if (blob) seen.add(key);
    reads++;
    const file = await withinDeadline(entry.version.snapshot.readFile(entry.path), signal);
    if (file.commitSha !== entry.version.commit || file.path !== entry.path) throw new PortalError(502, 'AI_CONTEXT_VERSION', '检索结果与请求的文件版本不一致。');
    const bytes = Buffer.byteLength(file.content || '', 'utf8');
    const readBytes = Math.max(file.size, bytes);
    if (!Number.isSafeInteger(readBytes) || readBytes < 0 || readBytes > MAX_SCAN_BYTES - report.scannedBytes) throw new PortalError(502, 'AI_CONTEXT_SIZE', '代码服务返回的文件大小与扫描预算不一致。');
    report.scannedFiles++; report.scannedBytes += readBytes;
    if (file.binary || file.truncated || file.content === null || !file.content.trim() || readBytes > MAX_FILE_BYTES) { report.omittedFiles++; continue; }
    const lines = file.content.split('\n');
    let start = 0, best = -1;
    for (let i = 0; i < lines.length; i += 40) {
      const score = match(lines.slice(i, i + 80).join('\n'));
      if (score > best) { best = score; start = i; }
    }
    let content = '', end = start;
    while (end < Math.min(start + 80, lines.length) && Buffer.byteLength(content + lines[end] + '\n', 'utf8') <= 6 * 1024) { content += (end === start ? '' : '\n') + lines[end]; end++; }
    if (end === start) { report.omittedFiles++; continue; }
    candidates.push({ path: file.path, startLine: start + 1, endLine: end, content, score: rank(entry) + best * 4,
      ...(branches && { commitSha: entry.version.commit, branches: entry.version.branches }) });
    if (start > 0 || end < lines.length) reasons.add('部分文件仅发送相关行片段');
  }
  candidates.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
  const snippets: ProjectContext['snippets'] = []; let contextBytes = 0;
  for (const { score: _, ...source } of candidates) {
    const bytes = Buffer.byteLength(source.content, 'utf8');
    if (snippets.length >= 12 || contextBytes + bytes > MAX_CONTEXT_BYTES) { reasons.add('模型上下文达到上限，仅发送排序靠前的片段'); continue; }
    snippets.push(source); contextBytes += bytes;
  }
  const paths: string[] = []; let pathBytes = 0;
  for (const path of new Set(allowed.map(entry => entry.path))) {
    const bytes = Buffer.byteLength(path, 'utf8') + 4;
    if (pathBytes + bytes > 8 * 1024) { reasons.add('模型中的文件清单达到大小上限'); break; }
    paths.push(path); pathBytes += bytes;
  }
  if (report.omittedFiles) reasons.add('部分文件因格式、大小或扫描预算被省略');
  report.contextFiles = snippets.length; report.limited = reasons.size > 0; report.reasons = [...reasons];
  return { commit, currentPath: allowed.some(entry => entry.version.commit === commit && entry.path === currentPath) ? currentPath : null, paths, snippets, report };
}
