from pathlib import Path
import shutil
b=Path('.runtime/b-completion/project-field-batch-20261115')
# Apply only after the initial frozen verification process has exited.
shutil.copyfile(b/'source-manifest.json',b/'source-manifest-initial.json')
for name in ['unit-final.log','related.log','full-services.log','full-projects.log','types-final.log','build.log','workbench.log','browser-current.json','oauth.log']:
 shutil.copyfile(b/name,b/('initial-'+name))
p=Path('scripts/verify-project-field-batch-portal.ts');s=p.read_text(encoding='utf-8-sig')
a="  const issue=f.issues[0].number,pull=f.pull.number,changes="
before="  const manual=await make('Sprint','iteration',{iterations:[{name:'Leap sprint',startDate:'2028-02-29',endDate:'2028-03-03'}]}),recurring=await make('Cycle','recurring_iteration',{recurrence:{startDate:'2028-03-01',durationDays:2,gapDays:0}}),multi=await make('Tags','multi_select',{options:['One','Two']});\n"
assert a in s;s=s.replace(a,before+a)
s=s.replace("[due.id]:'2028-02-29'", "[due.id]:'2028-02-29',[manual.id]:manual.iterations[0].id,[recurring.id]:0,[multi.id]:multi.options.map((o:any)=>o.id)")
s=s.replace("[note.id]:'PR'}}];", "[note.id]:'PR',[manual.id]:manual.iterations[0].id,[recurring.id]:1,[multi.id]:[multi.options[1].id]}}];")
a="evidence.actualNonAdminWriter=true;"
b="assert.equal(r.cards[0].values[manual.id],manual.iterations[0].id);assert.equal(r.cards[1].values[recurring.id],1);assert.deepEqual(r.cards[0].values[multi.id],multi.options.map((o:any)=>o.id).sort());evidence.actualManualIteration=true;evidence.actualRecurringIteration=true;evidence.actualMultiSelect=true;"+a
assert a in s;s=s.replace(a,b)
p.write_text(s,encoding='utf-8')
