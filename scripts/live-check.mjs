/** Integration test with a real, already running JLCEDA Pro desktop. */
import {mkdir,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {deepStrictEqual,equal,ok} from 'node:assert/strict';
import {example} from '../src/io.mjs';
import {root,rigLibrary} from '../src/library.mjs';
import {readProject} from '../src/eda.mjs';
import {readNetlist} from '../src/netlist.mjs';
import {inspect} from '../src/engine.mjs';
import {assembleRig} from '../src/rig.mjs';
import {inspectSystem} from '../src/system.mjs';
import {planIsolation} from '../src/diagnosis.mjs';

const dir=resolve(process.argv[2]??'reports/live-'+Date.now());
await mkdir(dir,{recursive:true});
const write=async(name,value)=>writeFile(join(dir,name),JSON.stringify(value,null,2)+'\n',{flag:'wx'});
const work=join(dir,'copies');
const offline=await example('C03');
const live=await example('C03',{native:true,work});
const report=inspect(live.project);
deepStrictEqual(report.current,inspect(offline.project).current);
for(const p of Object.values(live.proofs)){
  equal(p.sessionClosed,true);equal(p.consistent,true);deepStrictEqual(p.before,p.after);
}
await write('B03.json',{case:'B03',verdict:'pass',method:'CLI vs JLCEDA',matching:true,
  current:report.current,nativeProofs:live.proofs});
console.log('B03  工程直读与离线网表一致，4 芯逐项相同，前后 SHA-256 一致');
const kit=rigLibrary(),expected=inspectSystem(assembleRig(kit,'v2')),proofs={};
for(const id of Object.keys(kit.netlists)){
  const index=join(root,'examples/system/eda',id,'BL-'+id+'.eprj3');
  const r=await readProject(index,{work,views:{drc:true,...(id==='motor-v2'?{ref:'J30',number:'1',expectedNet:'GND'}:{})}});
  deepStrictEqual(readNetlist(r.text),readNetlist(kit.netlists[id]));
  equal(r.views.schematic.check.passed,true);equal(r.views.pcb.check.passed,true);
  for(const type of ['schematic','pcb']){
    const shot=r.views[type].image;
    ok(shot.startsWith('data:image/png;base64,'));
    await writeFile(join(dir,id+'-'+type+'.png'),Buffer.from(shot.split(',')[1],'base64'),{flag:'wx'});
  }
  if(id==='motor-v2')equal(r.views.pcb.point.netMatches,true);
  kit.netlists[id]=JSON.parse(r.text);
  const {schematic,pcb}=r.views;
  proofs[id]={...r.proof,schematic:schematic.check,pcb:pcb.check,pin:schematic.point,pad:pcb.point};
  console.log(id+'  原理图与 PCB 检查均通过，网表匹配，原文件未改动');
}
const current=inspectSystem(assembleRig(kit,'v2'));
deepStrictEqual(current,expected);
const p=planIsolation(assembleRig(kit,'v1'),{hidden:['HUB']});
equal(p.best.cost,3);equal(p.isolated.classes,126);
await write('native-system.json',{method:'JLCEDA CLI → schematic → connectivity → diagnostics',
  offlineMatch:true,findings:current.findings,counts:current.counts,proofs,diagnosticClasses:p.isolated.classes,
  release:p.best.release,levels:p.levels});
console.log('整机  19 芯、4 板、3 项冲突，网表回放等价，原生重算可区分 '+p.isolated.classes+' 个状态');
