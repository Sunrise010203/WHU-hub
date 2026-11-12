// Prepare the local trial adapter only; this script never builds or publishes it.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = path.resolve(process.argv[2] || path.join(root, '.runtime/online-test-20261106/site/cloud/portal.ts'));
const original = fs.readFileSync(target, 'utf8');
if (original.includes('body = parseTrialRequestBody(path, raw)')) {
  if (!original.includes('import { parseTrialRequestBody }')) throw Error('Incomplete trial-body patch');
  console.log('Trial logout adapter is already patched.');
} else {
  const before = "try { body = JSON.parse(raw); } catch { return fail(400, 'INVALID_JSON', '提交格式无效。'); }";
  if (!original.includes(before)) throw Error('Unexpected adapter version; inspect it before applying a patch.');
  let helper = path.relative(path.dirname(target), path.join(root, 'ops/trial-request-body')).replaceAll('\\', '/');
  if (!helper.startsWith('.')) helper = './' + helper;
  fs.writeFileSync(target, `import { parseTrialRequestBody } from '${helper}';\n` + original.replace(before, before.replace('JSON.parse(raw)', 'parseTrialRequestBody(path, raw)')));
  console.log('Local trial logout prepared; deployment unchanged.');
}
