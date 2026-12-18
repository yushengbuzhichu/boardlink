import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {enteredMap,pinOrder,mapContacts,pinMap} from '../src/pin-map.mjs';
import {generateAdapter} from '../src/generate-adapter.mjs';
import {auditNative} from '../src/audit-native.mjs';
import {auditCopper} from '../src/copper.mjs';
import {buildDesign} from '../src/design-io.mjs';
import {inspectMappedAdapter,inspectAdapter} from '../src/adapter.mjs';
import {verifyConnectorPads} from '../src/verify-generated.mjs';

const input=enteredMap('2,1,4,3,5,NC,NC,NC,6','6');
const options={connectors:{J51:'xa-boss:top',J52:'bni-c:bottom'}};
const sample=generateAdapter(input,options);
const mirror=layout=>({version:'2.0',components:layout.components.map(c=>({
  designator:c.ref,pins:c.pads.map(p=>({number:String(p.number),net:p.net}))}))});
const copy=()=>{
  const check={count:0,passed:true};
  return {id:'test',name:'test',schematic:mirror(sample.layout),pcb:mirror(sample.layout),
    checks:{schematic:{...check},pcb:{...check}}};
};

test('显式给出两端大小，区分输出尾部留空、非法缺项和老式全排列',()=>{
  assert.deepEqual(pinOrder(['2',1]),[2,1]);
  assert.throws(()=>pinOrder(['2',null]));
  assert.deepEqual(mapContacts(input).spares,['J51.6','J51.7','J51.8']);
  assert.deepEqual(mapContacts(enteredMap('NC 3 1',5)).spares,['J51.1','J52.2','J52.4','J52.5']);
  for(const [s,n] of [['NC,2'],['2,,1',3],['1,1',3],['0,1',2],['1,4',3],['1,01',2],['NC,NC',2],
    ['2,3','03'],['1,3',17],['1,2','2e0'],['2,',4]])assert.throws(()=>enteredMap(s,n));
  for(const x of [{...input,outputs:'6'},{...input,extra:1},{...input,order:Array(3)},{...input,order:[true,1]}])
    assert.throws(()=>pinMap(x));
});

test('九转六仅布六个网络，三个预留焊盘和两个定位孔均独立复查',()=>{
  const {layout:l,written:w}=sample;
  assert.equal(w.pins,15);assert.equal(w.schematicWires,6);assert.equal(w.copper.connected,6);
  assert.equal(w.copper.mechanicalHoles,2);assert.deepEqual(w.copper.isolated,w.noConnect);
  assert.deepEqual(l.routes.map(r=>[r.from,r.to]),[[1,2],[2,1],[3,4],[4,3],[5,5],[9,6]]);
  assert.deepEqual(l.components[0].pads.filter(p=>!p.net).map(p=>p.number),[6,7,8]);
  for(const i of [5,6,7]){
    const f=structuredClone(l);f.components[0].pads[i].net='LEAK';assert.throws(()=>auditCopper(f),/预留/);
  }
  const x=structuredClone(l),p=x.components[0].pads[5];
  x.tracks.push({layer:1,width:x.traceWidth,net:l.tracks[0].net,x1:p.x,y1:p.y,x2:p.x+60,y2:p.y});
  assert.throws(()=>auditCopper(x),/短路|预留/);
  for(const label of ['NO_CONNECT','PAD_NET']){
    const files={...sample.files};
    for(const k of ['pcb/PCB1.epcb2','sch/Interface/P1.esch2'])files[k]=label==='NO_CONNECT'?
      files[k].replace('"key":"NO_CONNECT","value":"yes"','"key":"NO_CONNECT","value":"no"'):
      files[k].replace('"padNet":""','"padNet":"L01_R02"');
    assert.throws(()=>auditNative({entry:sample.entry,files},input,20,l.connectors),/标识|网络/);
  }
});
test('不得从一份缺针网表或两个一致的错误网表推断预留孔',()=>{
  assert.throws(()=>inspectAdapter(copy()),/空网|针数/);
  assert.equal(inspectMappedAdapter(copy(),input).order.length,6);
  for(const edit of [
    r=>r.pcb.components[0].pins.pop(),r=>r.checks.pcb.count++,
    r=>r.pcb.components[0].pins[5].net='FLOAT',
    r=>{for(const p of [r.schematic,r.pcb])p.components[0].pins[5].net='FLOAT';},
    r=>{for(const p of [r.schematic,r.pcb])p.components[0].pins.splice(5,1);},
    r=>{for(const p of [r.schematic,r.pcb])p.components[0].pins[0].net='';},
    r=>{for(const p of [r.schematic,r.pcb])p.components[1].pins[1].net='L02_R01';}
  ]){
    const r=copy();edit(r);assert.throws(()=>inspectMappedAdapter(r,input));
  }
  const l=generateAdapter(enteredMap('3,NC,1',5)).layout;
  const pads=l.components.flatMap(c=>c.pads.map(p=>({ref:c.ref,number:String(p.number),x:p.x,y:p.y,layer:12,plated:true,
    net:p.net,shape:['ELLIPSE',p.diameter,p.diameter],hole:['ROUND',p.drill]})));
  assert.equal(verifyConnectorPads(l,pads).length,8);
  pads[1].net='FLOAT';assert.throws(()=>verifyConnectorPads(l,pads),/焊盘/);
});
test('装配材料按有线芯的孔计压接件，单列外壳仍保留全针数',async()=>{
  const tmp=await mkdtemp(join(tmpdir(),'bl-sparse-'));
  const root=join(tmp,'cable');
  const a=await buildDesign(root,{order:input,draft:true,connectors:{J51:{family:'xa-boss',awg:24,od:1.2,contact:'SXA-001T-P0.6'},J52:'bni-c'}});
  assert.equal(a.report.connectors.J51.count,9);
  assert.equal(a.report.connectors.J52.count,6);
  assert.match(await readFile(join(root,'connectors.csv'),'utf8'),/"SXA-001T-P0\.6","6","24"/);
  assert.deepEqual((await readFile(join(root,'spares.csv'),'utf8')).trim().split('\r\n').slice(1),['J51,6,NC','J51,7,NC','J51,8,NC']);
  assert.match(a.files['index.html'],/预留针脚/);assert.match(a.files['index.html'],/× 6/);
});
