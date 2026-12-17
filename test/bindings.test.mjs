import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {library,rigLibrary,root} from '../src/library.mjs';
import {matchBoard,draftBoard,bindingManifest,emptySystem,newHarness,patchAssembly} from '../src/bindings.mjs';
import {assembleRig} from '../src/rig.mjs';
import {inspectSystem,normalizeSystem} from '../src/system.mjs';
import {loadSystem} from '../src/system-io.mjs';
import {readNetlist} from '../src/netlist.mjs';
const rig=rigLibrary(),v1=assembleRig(rig,'v1'),src=id=>({netlist:rig.netlists[id],sha256:rig.sources[id]});

test('P01 同一清单可在四份真实导出上重组 38 针，匹配独立组装结果',async()=>{
  const file=join(root,'examples/system/live-assembly.json');
  const config=JSON.parse(await readFile(file,'utf8'));
  const {entries,template}=bindingManifest(config);
  assert.equal(entries.length,4);assert.deepEqual(inspectSystem(template),inspectSystem(v1));
  const {project}=await loadSystem(file);
  assert.deepEqual(project,v1);
  assert.equal(inspectSystem(project).status,'pass');
  assert.throws(()=>bindingManifest({...config,bindings:{NEW:{project:'foo.eprj3'}}}),/未定义/);
  assert.throws(()=>bindingManifest({...config,bindings:{CTRL:{project:'foo.net'}}}),/工程索引/);
});
test('P02 改版拒绝默用旧方向与额定值，用户复核模式只保留未变针脚声明',()=>{
  const before=structuredClone(v1),entry={DRV:src('motor-v2')};
  assert.throws(()=>patchAssembly(v1,entry),/DRV\/J30.1/);
  const {project,changes}=patchAssembly(v1,entry,{allowDrift:true});
  assert.deepEqual(changes.map(c=>c.pin),['DRV/J30.1','DRV/J30.2','DRV/J30.3','DRV/J30.4']);
  const pins=project.boards.find(b=>b.id==='DRV').ports[0].pins;
  for(const p of pins.slice(0,4)){
    assert.equal(p.role,'unknown');assert.equal(p.required,null);assert.equal(p.maxMa,null);
    assert.equal(p.drawMa,null);assert.equal(p.voltage,null);assert.equal(p.service,'');
  }
  assert.equal(pins[4].role,'in');assert.equal(pins[5].role,'gnd');
  assert.notEqual(inspectSystem(project).status,'pass');assert.deepEqual(v1,before);
});
test('P03 真实针号重排不导致误报，针脚删除和位号消失都必须处理',()=>{
  const src0=src('motor-v1'),raw=readNetlist(src0.netlist);
  const data={components:raw.components.map(c=>({designator:c.ref,pins:c.pins.slice().reverse()}))};
  const drv=v1.boards.find(b=>b.id==='DRV');
  const selected={...src0,netlist:data};
  assert.deepEqual(matchBoard(drv,selected).changes,[]);
  data.components.find(c=>c.designator==='J30').pins.pop();
  assert.equal(matchBoard(drv,selected).changes[0].kind,'removed');
  assert.throws(()=>patchAssembly(v1,{DRV:selected},{allowDrift:true}),/端点不存在/);
  data.components=data.components.filter(c=>c.designator!=='J30');
  assert.throws(()=>matchBoard(drv,selected),/缺少原有连接器/);
});
test('P04 从空白添加自有网表，不推断角色，反序线束按端口连接',()=>{
  const data=library(),s=emptySystem();
  for(const [id,key] of [['CPU','controller'],['DRIVE','driver-v1']]){
    s.boards.push(draftBoard(readNetlist(data.netlists[key]),{id,name:id,refs:[data.boards[key].ref],source:data.sources[key].sha256}));
  }
  const h=newHarness(s,{id:'W1',from:'CPU/J1',to:'DRIVE/J2',order:'reverse'});
  assert.deepEqual(h.wires.map(w=>w.b),['4','3','2','1']);
  s.harnesses.push(h);
  assert.equal(inspectSystem(normalizeSystem(s)).status,'pending');
  assert.throws(()=>newHarness(s,{id:'W2',from:'CPU/J1',to:'DRIVE/J2'}),/占用|使用/);
  assert.throws(()=>newHarness(s,{id:'W2',from:'CPU/J1',to:'CPU/J1'}),/不同/);
});
