import { createHmac, timingSafeEqual } from 'node:crypto';
import { prepareDiff, redact } from './ai-collaboration';
import { safeText, snapshotPath } from './coding-agent';
import { mapPull, requireSameRepoPull } from './collaboration';
import { missing, PortalError } from './domain';
import { newName } from './refs';
import type { CloudPull } from './cloud-agent-store';

export const positive = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
export const invalidCloud = () => new PortalError(400, 'INVALID_CLOUD_AGENT_INPUT', '请核对当前仓库、精确版本及确认选项。');
export const changedCloud = () => new PortalError(409, 'CLOUD_AGENT_CHANGED', '仓库、任务或版本已变化，请重新预览。');
export function pullSelection(raw: any, repo: number, number: number): CloudPull {
  const pull = mapPull(raw);
  requireSameRepoPull(pull, repo);
  if (!positive(raw.id) || pull.number !== number || pull.state !== 'open' || pull.merged) throw changedCloud();
  return { id: raw.id, number, headRepo: pull.headRepoId, baseRepo: pull.baseRepoId, base: newName(pull.base), head: newName(pull.head), baseSha: pull.baseSha, headSha: pull.headSha };
}
export function signedPullEvent(raw: Buffer, signature: unknown, event: unknown, secret: string, repo: number) {
  if (typeof signature !== 'string' || !/^[a-f0-9]{64}$/.test(signature) ||
    !timingSafeEqual(Buffer.from(signature, 'hex'), createHmac('sha256', secret).update(raw).digest())) throw missing();
  if (event !== 'pull_request') return null;
  let input: any;
  try { input = JSON.parse(raw.toString('utf8')); } catch { throw invalidCloud(); }
  if (input?.repository?.id !== repo) throw missing();
  // Gitea emits "synchronized" when the PR's head branch changes.
  if (!['opened', 'synchronized'].includes(input.action)) return null;
  if (!positive(input.number)) throw invalidCloud();
  return pullSelection(input.pull_request, repo, input.number);
}

interface Evidence { path: string; line: number; text: string }
export function reviewEvidence(diff: string): Evidence[] {
  const observations: Evidence[] = [];
  for (const chunk of prepareDiff(diff).chunks) {
    try { snapshotPath(chunk.path); } catch { continue; }
    const lines = chunk.text.split('\n');
    if (lines[0] !== 'diff --git a/' + chunk.path + ' b/' + chunk.path ||
      !lines.includes('+++ b/' + chunk.path) ||
      lines.slice(1, lines.findIndex(l => l.startsWith('@@ '))).some(l => /^(?:rename |copy |(?:new|old|deleted file) mode (?:120000|160000))/.test(l))) continue;
    let line = 0, remaining = 0;
    for (const text of lines) {
      const start = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(text);
      if (start) { line = Number(start[1]); remaining = Number(start[2] ?? 1); continue; }
      if (!remaining || !positive(line) || !['+', ' '].includes(text[0])) continue;
      const value = text.slice(1).replace(/\r$/, '');
      if (text[0] === '+' && value.trim() && value.length <= 500 && !value.includes('[REDACTED]') && safeText(value)) observations.push({ path: chunk.path, line, text: value });
      line++; remaining--;
      if (observations.length >= 250) return observations;
    }
  }
  return observations;
}
export function reviewFindings(answer: string, evidence: Evidence[]) {
  const parsed: unknown = JSON.parse(answer);
  if (!Array.isArray(parsed) || parsed.length > 8) throw invalidCloud();
  const seen = new Set<string>();
  return parsed.flatMap(v => {
    if (!v || typeof v !== 'object' || Object.keys(v).sort().join() !== 'line,path,quote,suggestion' ||
      !safeText(v.suggestion) || !v.suggestion.trim() || v.suggestion.length > 500) return [];
    const match = evidence.find(e => e.path === v.path && e.line === v.line && e.text === v.quote);
    if (!match) return [];
    const key = match.path + ':' + match.line, suggestion = redact(v.suggestion).text.trim();
    if (!suggestion || seen.has(key)) return [];
    seen.add(key);
    return [{ ...match, suggestion }];
  });
}

// Model output lives in a code block without mentions, raw HTML, images or links.
export function reviewBody(id: string, pull: CloudPull, findings: ReturnType<typeof reviewFindings>) {
  const literal = (value: string) => value.replace(/[\r\n]+/g, ' ').replace(/@/g, '＠');
  return [
    'WHU-hub 自动审查 · 人工核对后再采纳（非批准、未运行测试）',
    'Base: ' + pull.baseSha + ' · Head: ' + pull.headSha,
    '<!-- whuhub-cloud-review:' + id + ' -->',
    ...findings.map(f => '    ' + f.path + ':' + f.line + '\n    ' + literal(f.text) + '\n    建议：' + literal(f.suggestion))
  ].join('\n\n');
}
