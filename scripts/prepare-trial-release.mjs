// Prepare artifacts locally. This script never calls a cloud API.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const out=path.resolve(root,process.argv[2]||'.runtime/trial-release');
if(!out.startsWith(path.join(root,'.runtime')+path.sep))throw Error('Release artifacts must stay in workspace .runtime');
const site=path.join(root,'.runtime/online-test-20261106/site');
const previous=path.join(root,'.runtime/cloudbase-test-20261106/functions/whu-trial');
const require=createRequire(path.join(site,'package.json'));
const {build}=require('esbuild');
if(require('esbuild/package.json').version!=='0.28.0')throw Error('Review compiler version before changing release pipeline');
const web=path.join(out,'web');
const result=spawnSync(process.execPath,[path.join(root,'scripts/build-trial-web.mjs'),web],{cwd:root,stdio:'inherit',windowsHide:true});
if(result.status!==0)process.exit(result.status||1);
const stage=path.join(out,'function'); fs.mkdirSync(stage,{recursive:true});
const version=fs.readFileSync(path.join(root,'src/environment.ts'),'utf8').match(/TRIAL_VERSION = '([^']+)'/)[1];
let portal=fs.readFileSync(path.join(site,'cloud/portal.ts'),'utf8').replace(/const VERSION = '[^']+';/,`const VERSION = '${version}';`);
// The pinned trial adapter already provides complete commit snapshots, while
// the newer upload client requests them through the fixed-tree read endpoint.
// Keep this addition read-only; do not enable changes or auto-PR writes.
const fixedTreeAnchor='    const basic = path.match(';
if(portal.split(fixedTreeAnchor).length!==2)throw Error('Review pinned trial bridge before adding fixed-tree');
portal=portal.replace(fixedTreeAnchor,`    const fixed = path.match(/^\\/api\\/portal\\/v1\\/repos\\/(\\d+)\\/fixed-tree$/);
    if (method === 'GET' && fixed) {
      if (Object.keys(query).some(key => key !== 'commit')) return fail(400, 'INVALID_QUERY', '请仅指定完整提交编号。');
      const id = num(fixed[1], 0, Number.MAX_SAFE_INTEGER), user = identity(), commit = validCommit(query.commit);
      await adapter.repo(user, id);
      const snapshot = await adapter.snapshot(user, id, commit);
      if (snapshot.truncated || !Array.isArray(snapshot.entries) || snapshot.entries.length >= 1000) return fail(422, 'FIXED_TREE_INCOMPLETE', '项目清单不完整或达到网页修改上限，请使用 Git。');
      const paths = new Set();
      for (const entry of snapshot.entries) {
        validPath(entry.path, false);
        if (paths.has(entry.path)) return fail(502, 'INVALID_RESPONSE', '代码服务返回了重复的项目路径。');
        paths.add(entry.path);
      }
      return reply({ commitSha: commit, complete: true, entries: snapshot.entries });
    }
`+fixedTreeAnchor);
await build({stdin:{contents:portal,resolveDir:path.join(site,'cloud'),sourcefile:'portal.ts',loader:'ts'},outfile:path.join(stage,'portal.cjs'),platform:'node',format:'cjs',target:'node20',bundle:true});
fs.writeFileSync(path.join(stage,'portal-html.cjs'),'exports.PORTAL_HTML='+JSON.stringify(fs.readFileSync(path.join(web,'index.html'),'utf8'))+';');
for(const name of ['index.js','pg-adapter.cjs'])fs.copyFileSync(path.join(previous,name),path.join(stage,name));
fs.copyFileSync(path.join(root,'ops/trial-handler.cjs'),path.join(stage,'handler.cjs'));
fs.copyFileSync(path.join(root,'ops/trial-static.cjs'),path.join(stage,'trial-static.cjs'));
fs.writeFileSync(path.join(stage,'allowed-sql.json'),JSON.stringify([...new Set([...portal.matchAll(/DB\.prepare\('([^']+)'\)/g)].map(match=>match[1]))],null,2));
fs.cpSync(web,path.join(stage,'public'),{recursive:true});
console.log(JSON.stringify({prepared:true,version,stage,cloudChanged:false}));
