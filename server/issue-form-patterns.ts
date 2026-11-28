import { spawn } from 'node:child_process';
import { PortalError } from './domain';

interface PatternCheck { pattern: string; value?: string }
const unavailable = () => new PortalError(503, 'ISSUE_FORM_RULE_UNAVAILABLE', '表单规则验证资源暂不可用，无法确认规则结果。');
const unsupported = () => new PortalError(422, 'UNSUPPORTED_ISSUE_FORM_RULE', '表单包含无效或不支持的正则规则。');
const limit = () => new PortalError(413, 'ISSUE_FORM_RULE_LIMIT', '表单规则或答案超过验证容量。');
// Fixed executable source only. Patterns/answers travel over stdin, never code,
// command-line arguments, environment variables, logs or inherited credentials.
const program = `
const fs = require('node:fs');
const checks = JSON.parse(fs.readFileSync(0, 'utf8'));
try {
  const valid = checks.map(check => {
    const expression = new RegExp('^(?:' + check.pattern + ')$', 'v');
    return check.value === undefined || expression.test(check.value);
  });
  process.stdout.write(JSON.stringify({valid}));
} catch { process.stdout.write(JSON.stringify({invalid:true})); }
`;
let active = 0;

// A disposable process isolates V8 regexp execution/OOM from the request thread.
// Heap/output/time/concurrency are bounded; this is not an OS memory sandbox.
export async function evaluateIssueFormPatterns(checks: PatternCheck[]): Promise<boolean[]> {
  if (!checks.length) return [];
  if (checks.length > 30 || checks.some(check => typeof check.pattern !== 'string' || Buffer.byteLength(check.pattern) > 2048 || check.value !== undefined && (typeof check.value !== 'string' || Buffer.byteLength(check.value) > 8192))) throw limit();
  const input = JSON.stringify(checks); if (Buffer.byteLength(input) > 262144) throw limit();
  if (active >= 2) throw unavailable();
  active++;
  try {
    return await new Promise<boolean[]>((resolve, reject) => {
      const child = spawn(process.execPath, ['--max-old-space-size=32', '--input-type=commonjs', '-e', program], { windowsHide: true, shell: false, env: process.platform === 'win32' && process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}, stdio: ['pipe', 'pipe', 'pipe'] });
      let failed = false, output = Buffer.alloc(0), errorBytes = 0;
      const stop = () => { failed = true; child.kill('SIGKILL'); };
      const timer = setTimeout(stop, 1000);
      child.on('error', () => { failed = true; });
      child.stdin.on('error', stop);
      child.stdout.on('data', (bytes: Buffer) => { if (output.length + bytes.length > 4096) stop(); else output = Buffer.concat([output, bytes]); });
      child.stderr.on('data', (bytes: Buffer) => { errorBytes += bytes.length; if (errorBytes > 4096) stop(); });
      child.on('close', code => {
        clearTimeout(timer);
        if (failed || code !== 0) { reject(unavailable()); return; }
        let result: any;
        try { result = JSON.parse(output.toString('utf8')); } catch { reject(unavailable()); return; }
        if (result?.invalid === true) { reject(unsupported()); return; }
        if (!result || !Array.isArray(result.valid) || result.valid.length !== checks.length || result.valid.some((value: unknown) => typeof value !== 'boolean')) { reject(unavailable()); return; }
        resolve(result.valid);
      });
      child.stdin.end(input);
    });
  } finally { active--; }
}
