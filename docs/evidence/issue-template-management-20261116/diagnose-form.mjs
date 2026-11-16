import { spawn, spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
const root=process.cwd(),work=path.join(root,'.runtime/phase2-isolated-1794830860503'),exe=path.join(root,'.runtime/native-gitea/gitea-28.2.0-windows-amd64.exe');
const git=spawnSync('where.exe',['git.exe'],{encoding:'utf8',windowsHide:true}).stdout.trim().split(/\r?\n/)[0],env={...process.env,PATH:`${path.resolve(path.dirname(git),'../bin')};${process.env.PATH}`},common=['--work-path',work,'--config',path.join(work,'app.ini')];
const probe=await fetch('http://127.0.0.1:4580/api/healthz').then(()=>true,()=>false);if(probe)throw Error('Test port in use; not touched');
const child=spawn(exe,['web',...common],{cwd:work,env,stdio:'ignore',windowsHide:true});
try {
 const result=spawnSync(exe,['admin','user','generate-access-token','--username','sandbox-alice','--token-name','diagnostic-source-read','--scopes','write:user,write:repository,write:issue,read:organization','--raw',...common],{cwd:work,env,encoding:'utf8',windowsHide:true});if(result.status!==0)throw Error('Own-fixture diagnostic token failed');const token=result.stdout.trim().split(/\r?\n/).at(-1);
 let row;for(let n=0;n<80;n++){try{const r=await fetch('http://127.0.0.1:4580/api/v1/repos/sandbox-alice/template-management/issue_templates',{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(2000)});if(r.status===200){row=await r.json();break;}}catch{}await new Promise(r=>setTimeout(r,500));}
 if(!row)throw Error('Own-fixture diagnostic unavailable');
 writeFileSync('.runtime/b-completion/issue-template-management-20261116/native-form-diagnostic.json',JSON.stringify({ownDisposableWork:work,terminalAttemptRestartedForReadOnlyDiagnosis:true,rows:row},null,2));
 console.log(JSON.stringify(row.find(r=>r.file_name.endsWith('form.yaml')).body,null,2));
} finally {child.kill();await new Promise(resolve=>child.once('exit',resolve));}
