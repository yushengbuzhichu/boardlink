import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtemp,readFile,readdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {root} from '../src/library.mjs';
import {runKeying} from '../src/keying-io.mjs';
import {keyHTML,keyingFiles,replayKeyEvent} from '../src/keying-report.mjs';
import {assessKeying} from '../src/keying.mjs';
import {requireFieldBuild} from '../src/keying-build.mjs';
import {inspectSystem} from '../src/system.mjs';

const run=(...args)=>spawnSync(process.execPath,['bin/boardlink.mjs','keying',...args],{cwd:root,encoding:'utf8',windowsHide:true});
const read=async p=>JSON.parse(await readFile(p,'utf8'));
const temp=()=>mkdtemp(join(tmpdir(),'bl-keys-'));

test('command writes a replayable independent target only with verified constraints, exposes all three exit classes',async()=>{
  const base=await temp(),out=join(base,'out');
  for(const bad of [['panel','--native'],['field','--fix'],['field','--scenario','bad'],['field','--fix','--build','--out',out],
    ['field','--budget','0'],['field','--order','3'],['panel','--scenario','service'],['panel','--use','2'],['field','--fix','--use','9','--out',out]])
    assert.equal(run(...bad).status,1,bad.join(' '));
  assert.equal(run('field').status,0);
  assert.equal(run('field','--scenario','service').status,2);
  assert.equal(run('field','--budget','1').status,3);
  const made=run('field','--scenario','service','--fix','--out',out,'--json');
  assert.equal(made.status,0,made.stderr);
  const report=JSON.parse(made.stdout),f=await read(join(out,'report.json'));
  assert.deepEqual(f,report);
  assert.deepEqual(requireFieldBuild(f).map(t=>t.family),['bni-c']);
  const mismatch=structuredClone(f);mismatch.profile.seats[0].pin1='top';
  assert.throws(()=>requireFieldBuild(mismatch),/孔序/);
  assert.equal(await readFile(join(out,'index.html'),'utf8'),keyHTML(report));
  assert.equal(run(join(out,'system.json'),'--profile',join(out,'keying.json')).status,0);
  assert.equal(run(join(out,'system.json'),'--profile',join(out,'original-keying.json')).status,2);
  // An updated declaration applied to the old schematic is not an updated board.
  assert.equal(run('field','--profile',join(out,'keying.json')).status,1);
  assert.equal(run('field','--out',out).status,1);assert.deepEqual(await read(join(out,'report.json')),f);
  const no=join(base,'no');
  assert.equal(run('field','--scenario','bench','--fix','--out',no).status,2);
  const files=await readdir(no);assert.ok(!files.includes('changes.csv')&&!files.includes('original-keying.json'));
  assert.equal((await read(join(no,'report.json'))).search.minimumPairs,1);
});

test('all nine panel mistakes replay through the unmodified whole-system checker and an explicit choice resolves a tie',async()=>{
  const base=await temp(),out=join(base,'out');
  const {report:r,files}=await runKeying('panel',{out,fix:true});
  assert.equal(r.applied,true);assert.equal(r.current.counts.risks,0);
  assert.equal(files['changes.csv'].trimEnd().split('\n').length,3);
  assert.equal(files['events.csv'].trimEnd().split('\n').length,10);
  assert.equal(files['original-matrix.csv'].trimEnd().split('\n').length,7);
  assert.equal((await readdir(join(out,'replay'))).length,9);
  for(let i=0;i<9;i++){
    const system=await read(join(out,'replay','0'+(i+1)+'.json')),calc=inspectSystem(system);
    assert.deepEqual(calc,replayKeyEvent(r,i).current);
    assert.equal(calc.counts.conflict,r.before.events[i].conflicts);assert.equal(calc.status,'conflict');
  }
  assert.throws(()=>replayKeyEvent(r,9));
  const k=structuredClone(r.originalProfile);k.seats[3].allowed=['psi-a','psi-b','psi-c'];
  const definition=join(base,'choices.json');await writeFile(definition,JSON.stringify(k),{flag:'wx'});
  const first=await runKeying('panel',{profile:definition,out:join(base,'tie'),fix:true});
  assert.equal(first.report.search.count,'2');assert.ok(!first.report.applied&&!first.files['changes.csv']);
  const second=await runKeying('panel',{profile:definition,out:join(base,'select'),fix:true,use:'2'});
  assert.equal(second.report.status,'pass');assert.equal(second.report.selected,2);assert.equal(second.report.search.parts,4);
  assert.deepEqual(second.report.current.seats.filter(t=>t.port.startsWith('PANEL/')).map(t=>t.board.key).sort(),['A','B','C']);
});

test('export reads project names as text and neutralizes formula-shaped references and JSON input',async()=>{
  const {report:r}=await runKeying('panel',{});
  const {project:p,profile:k}=r;k.title='</title><img src=evil onerror=print()>';
  p.harnesses[0].id='+EVAL';const bad=assessKeying(p,k),files=keyingFiles(bad);
  assert.doesNotMatch(files['index.html'],/<img|<script/);
  assert.match(files['index.html'],/&lt;img/);assert.match(files['seats.csv'],/"'\+EVAL:A"/);
  assert.match(files['events.csv'],/"'\+EVAL:B"/);assert.match(files['matrix.csv'],/"'\+EVAL:B"/);
});
