import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';
import {mergeStates} from '../sync.mjs';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
function app(){
 const source=html.match(/<script>\s*([\s\S]*?)<\/script>/)[1];
 const sandbox=vm.createContext({console,Math,Date,Intl,URL,TextEncoder,window:{},localStorage:{getItem:()=>null,setItem:()=>{}}});
 new vm.Script(source);
 vm.runInContext(source.replace(/\binitialize\(\);\s*$/,''),sandbox);
 const run=expr=>vm.runInContext(expr,sandbox);
 run("db=fresh();stageId='0';mode='stage';");
 return {run};
}
test('Opening annotation exercise leaves all original scored stages and histories intact',()=>{
 const {run}=app();const count=run('STAGES.length');
 const before=run('JSON.stringify(selected().progress)');
 const view=run('renderStage()');
 assert.match(view,/Highlight &amp; comment/);assert.match(view,/annotationPassage/);
 assert.equal(count,16);assert.equal(run('completedCount(selected())'),0);assert.equal(run('totals(selected()).attempts'),0);
 assert.equal(run('JSON.stringify(selected().progress["1"])'),undefined);
 assert.equal(before,'{}');
});
test('Save, edit and soft-delete maintain exact source offsets and original essay',()=>{
 const {run}=app();run("selected().essay='Repeat phrase. Repeat phrase.';");
 run("annotationData(selected()).draft={start:15,end:28,quote:'Repeat phrase',comment:'Second occurrence'}");
 const id=run('writeAnnotation(selected())');assert.ok(id);
 assert.equal(run('activeAnnotations(selected())[0].start'),15);
 assert.equal(run('selected().essay'),'Repeat phrase. Repeat phrase.');
 assert.equal(run('linkedAnnotation(selected(),activeAnnotations(selected())[0])'),true);
 run("annotationData(selected()).draft={...activeAnnotations(selected())[0],editingId:activeAnnotations(selected())[0].id,comment:'Edited'}");
 assert.equal(run('writeAnnotation(selected())'),id);assert.equal(run('activeAnnotations(selected()).length'),1);
 assert.equal(run('activeAnnotations(selected())[0].comment'),'Edited');
 run('activeAnnotations(selected())[0].deleted=true');assert.equal(run('activeAnnotations(selected()).length'),0);
});
test('Passage supports overlapping highlights and escapes note/source markup',()=>{
 const {run}=app();run("selected().essay='abc <script> xyz';annotationData(selected()).entries=[{id:'one',start:0,end:5,quote:'abc <',comment:'<img>'},{id:'two',start:4,end:11,quote:'<script',comment:'note'}]");
 const output=run('renderAnnotationStage()');assert.match(output,/data-annotation-ids="one two"/);
 assert.ok(!output.includes('<script>'));assert.match(output,/&lt;img&gt;/);
 assert.match(output,/Go to comment 1/);assert.match(output,/Go to comment 2/);
 run("selected().essay='changed'");assert.equal(run('linkedAnnotation(selected(),activeAnnotations(selected())[0])'),false);
 assert.match(run('renderAnnotationStage()'),/Source text changed/);
});
test('Drafts and comments survive JSON reload and are kept separate for each essay',()=>{
 const {run}=app();run("annotationData(selected()).draft={quote:'a',comment:'unfinished'};db=JSON.parse(JSON.stringify(db));");
 assert.equal(run('annotationData(selected()).draft.comment'),'unfinished');
 run("db.essays.push({id:'another',essay:'Other essay',progress:{}});db.selectedId='another'");
 assert.equal(run('activeAnnotations(selected()).length'),0);
});
test('Cloud merging preserves notes from both devices, newer edits, removal tombstones and prior scores',()=>{
 const note=(id,comment,time,deleted=false)=>({id,start:0,end:4,quote:'Text',comment,createdAt:'2026-12-04T00:00:00Z',updatedAt:time,deleted});
 const state=entries=>({version:1,essays:[{id:'essay',title:'Title',essay:'Text '+('word '.repeat(30)),progress:{'1':{history:[{at:'2026-11-30',score:93,complete:true}],session:{drafts:{0:'old answer'},results:{}}},'0':{history:[],session:{drafts:{},results:{}},annotationNotebook:{entries,draft:{comment:'draft'},updatedAt:'2026-12-04'}}}}],selectedId:'essay'});
 const a=state([note('a','old','2026-12-04T01:00:00Z'),note('b','second','2026-12-04T01:00:00Z')]);
 const b=state([note('a','updated','2026-12-04T02:00:00Z'),note('c','third','2026-12-04T02:00:00Z'),note('b','second','2026-12-04T02:00:00Z',true)]);
 const out=mergeStates(a,b),entries=out.essays[0].progress['0'].annotationNotebook.entries;
 assert.equal(entries.length,3);assert.equal(entries.find(n=>n.id==='a').comment,'updated');assert.equal(entries.find(n=>n.id==='b').deleted,true);
 assert.equal(out.essays[0].progress['1'].history.length,1);assert.equal(out.essays[0].progress['1'].history[0].score,93);
 assert.equal(out.essays[0].progress['1'].session.drafts[0],'old answer');
});
