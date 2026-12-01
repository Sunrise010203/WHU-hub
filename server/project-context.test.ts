import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBranchProjectContext, buildProjectContext, isProjectTextPath } from './project-context';
import { fileResponse, type ProjectSnapshot } from './domain';

const commit = 'a'.repeat(40);
function snapshot(files: Record<string, string | Buffer>, truncated = false) {
  const reads: string[] = [];
  const value: ProjectSnapshot = {
    entries: Object.entries(files).map(([path, content]) => ({ path, name: path.split('/').pop()!, type: 'file', size: Buffer.byteLength(content) })), truncated,
    readFile: async path => { reads.push(path); const bytes = Buffer.from(files[path]); return fileResponse(path, commit, bytes, bytes.length, ''); }
  };
  return { value, reads };
}

test('project retrieval reads across files, retains pinned source lines and useful overview', async () => {
  const { value, reads } = snapshot({
    'README.md': '# Example\nHTTP authentication example',
    'package.json': '{"name":"example"}',
    'src/main.ts': 'import { authenticate } from "./auth";\nauthenticate();',
    'src/auth.ts': 'export function authenticate() {\n  return validateToken();\n}',
    'tests/auth.test.ts': 'test("authenticate", () => {});'
  });
  const result = await buildProjectContext(value, commit, 'src/main.ts', 'authenticate 如何被调用？');
  assert.ok(reads.includes('src/auth.ts') && reads.includes('tests/auth.test.ts'));
  assert.ok(result.snippets.some(source => source.path === 'src/auth.ts' && source.startLine === 1 && source.endLine === 3 && source.content.includes('validateToken')));
  assert.ok(result.snippets.some(source => source.path === 'README.md'));
  assert.equal(result.report.scannedFiles, 5);
  assert.equal(result.report.limited, false);
});

test('bounded branch search prioritizes explicitly named branches and reports omitted versions', async () => {
  const target = 'f'.repeat(40);
  const heads = { main: commit, ...Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`topic-${i}`, i.toString(16).padStart(40, '0')])), 'team/late-branch': target };
  const requested: string[] = [];
  const result = await buildBranchProjectContext(async sha => {
    requested.push(sha);
    const { value } = snapshot(sha === target ? { 'branch-notes.txt': 'Feature details' } : {});
    return { ...value, readFile: async path => ({ ...await value.readFile(path), commitSha: sha }) };
  }, heads, 'main', commit, '', '读取 team/late-branch 的内容', AbortSignal.timeout(1000));
  assert.equal(requested.length, 16);
  assert.deepEqual(result.branchCoverage, { listed: 22, searched: 16 });
  assert.equal(result.report.limited, true);
  assert.deepEqual(result.snippets.map(({ branches, commitSha }) => [branches, commitSha]), [[['team/late-branch'], target]]);
});

test('sensitive, generated, binary and link paths never reach file reads or model manifest', async () => {
  const denied = ['.env', '.env.local', 'nested/.env.production', '.env/credentials.ts', '.npmrc', '.ssh/id_rsa', 'secrets/token.json', 'keys/api.json', 'credentials.json', 'server/private.pem', 'node_modules/pkg/index.js', 'dist/index.js', 'package-lock.json', 'docs/photo.png'];
  const { value, reads } = snapshot(Object.fromEntries([...denied.map(path => [path, 'DO_NOT_SEND']), ['src/safe.ts', 'export const safe = true;']]));
  value.entries.push({ path: 'src/link.ts', name: 'link.ts', type: 'symlink', size: 0 }, { path: 'vendor', name: 'vendor', type: 'submodule', size: 0 });
  const result = await buildProjectContext(value, commit, '.env', '项目是什么？');
  assert.deepEqual(reads, ['src/safe.ts']);
  assert.deepEqual(result.paths, ['src/safe.ts']);
  assert.ok(!JSON.stringify(result).includes('DO_NOT_SEND'));
  assert.equal(result.currentPath, null);
  assert.equal(result.report.excludedFiles, denied.length + 2);
  for (const path of denied) assert.equal(isProjectTextPath(path), false, path);
});

test('retrieval reports incomplete coverage and bounds reads, snippets and context bytes', async () => {
  const { value, reads } = snapshot(Object.fromEntries(Array.from({ length: 120 }, (_, i) => [`src/file-${i}.ts`, ('needle ' + i + '\n').repeat(4000)])), true);
  const result = await buildProjectContext(value, commit, '', 'needle');
  assert.ok(reads.length <= 80);
  assert.ok(result.report.scannedBytes <= 512 * 1024);
  assert.ok(result.snippets.length <= 12);
  assert.ok(result.snippets.reduce((size, item) => size + Buffer.byteLength(item.content), 0) <= 32 * 1024);
  assert.equal(result.report.limited, true);
  assert.ok(result.report.omittedFiles > 0);
});

test('retrieval skips binary and large files and fails closed on mismatched versions or invalid paths', async () => {
  const { value, reads } = snapshot({ 'large.ts': 'x'.repeat(129 * 1024), 'binary.txt': Buffer.from([0, 255]), 'safe.ts': 'safe' });
  const result = await buildProjectContext(value, commit, '', '说明项目');
  assert.ok(!reads.includes('large.ts'));
  assert.deepEqual(result.snippets.map(item => item.path), ['safe.ts']);
  assert.equal(result.report.omittedFiles, 2);
  const invalid = snapshot({ 'safe.ts': 'safe' }).value;
  const read = invalid.readFile;
  invalid.readFile = async path => ({ ...await read(path), commitSha: 'b'.repeat(40) });
  await assert.rejects(buildProjectContext(invalid, commit, '', '解释'), /版本/);
  invalid.entries[0].path = '../escape.ts';
  await assert.rejects(buildProjectContext(invalid, commit, '', '解释'));
});

test('retrieval deadline rejects instead of hanging on a slow repository read', async () => {
  const { value } = snapshot({ 'safe.ts': 'safe' });
  value.readFile = () => new Promise(() => {});
  await assert.rejects(buildProjectContext(value, commit, '', '解释', AbortSignal.timeout(20)), /超时/);
});

test('binary reads consume the same scan byte budget as text', async () => {
  const { value, reads } = snapshot(Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`src/data-${i}.txt`, Buffer.alloc(128 * 1024)])));
  const result = await buildProjectContext(value, commit, '', 'data');
  assert.equal(reads.length, 4);
  assert.equal(result.report.scannedBytes, 512 * 1024);
  assert.equal(result.snippets.length, 0);
  assert.equal(result.report.omittedFiles, 10);
});

test('retrieved line ranges exactly identify the matching original source window', async () => {
  const lines = Array.from({ length: 200 }, (_, i) => i === 164 ? 'export const specialFunction = true;' : `// line ${i + 1}`);
  const { value } = snapshot({ 'src/feature.ts': lines.join('\n') });
  const result = await buildProjectContext(value, commit, '', 'specialFunction 的用途？');
  const source = result.snippets[0];
  assert.ok(source.startLine <= 165 && source.endLine >= 165);
  assert.equal(source.content, lines.slice(source.startLine - 1, source.endLine).join('\n'));
  assert.equal(result.report.limited, true);
});

test('empty files are not presented as usable code context', async () => {
  const { value } = snapshot({ 'src/empty.ts': ' \n\t' });
  const result = await buildProjectContext(value, commit, '', '解释项目');
  assert.deepEqual(result.snippets, []);
  assert.equal(result.report.omittedFiles, 1);
});
