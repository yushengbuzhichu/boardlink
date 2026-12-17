import {test} from 'node:test';
import assert from 'node:assert/strict';
import {designRequest,verifyInsertion} from '../src/synthesis.mjs';
import {example} from '../src/io.mjs';
import {adapterLibrary} from '../src/adapter-io.mjs';
import {assembleRig} from '../src/rig.mjs';
import {rigLibrary} from '../src/library.mjs';
import {inspectSystem} from '../src/system.mjs';
const kit=rigLibrary(),stored=adapterLibrary();
const board=id=>stored.find(s=>s.id===id);
const rig=v=>assembleRig(kit,v);
test('双板按旧线束的 B 端针号寻址，回读输入输出，原装线芯保持不变',async()=>{
  for(const [key,order] of [['C02',[4,3,2,1]],['C03',[1,3,2,4]],['C04',[2,1,3,4]]]){
    const p=(await example(key)).project;
    const old=structuredClone(p),request=designRequest(p);
    assert.deepEqual(request.order,order);
    p.wires.reverse();assert.deepEqual(designRequest(p).order,order);
    p.wires.reverse();assert.deepEqual(old,p);
    if(key==='C04'){
      const r=verifyInsertion(request,board('bridge-4'));
      assert.equal(r.kind,'pair');assert.equal(r.current.status,'pass');
      assert.deepEqual(r.original,old);assert.deepEqual(r.paths.map(p=>p.b),order.map(String));
      assert.throws(()=>verifyInsertion({...request,order:[4,3,2,1]},board('bridge-4')),/已失效/);
    }else assert.throws(()=>verifyInsertion(request,board('bridge-4')),/目标不符/);
  }
  for(const key of ['C01','C05','B01','B02']){
    const {project}=await example(key);assert.throws(()=>designRequest(project));
  }
});
test('原装六芯全锁，反求目标，双网表复原后五板三束 19 芯复核通过',()=>{
  const p=rig('sealed'),req=designRequest(p,'H2');
  assert.deepEqual(req.order,[2,1,4,3,5,6]);
  assert.equal(req.search.feasible,2);assert.equal(req.search.equivalent,true);
  assert.equal(req.before.counts.conflict,3);
  assert.throws(()=>verifyInsertion(req,board('signal-6')),/目标不符/);
  const result=verifyInsertion(req,board('bridge-6'));
  assert.equal(result.current.status,'pass');
  assert.equal(result.current.counts.wires,19);assert.equal(result.current.counts.contacts,6);
  assert.deepEqual(result.project.harnesses[1].wires,p.harnesses[1].wires);
  assert.equal(inspectSystem(p).status,'conflict');
  assert.throws(()=>designRequest(result.project,'MATE'),/实际线束/);
  for(const v of ['overload','unknown','crossed','v1'])assert.throws(()=>designRequest(rig(v),'H2'));
});
test('有唯一最低改动仍无法证明通道意图时不自动出板',()=>{
  const pins=(role,services)=>services.map((service,i)=>({number:String(i+1),role,net:'N'+i,service,voltage:[0,3.3],required:true}));
  const s={schema:'boardlink-system/1',boards:[
    {id:'L',name:'发送',ports:[{ref:'J1',pins:pins('out',['A','B','C','D'])}]},
    {id:'R',name:'接收',ports:[{ref:'J2',pins:pins('in',['B','A','',''])}]}
  ],harnesses:[{id:'H',from:'L/J1',to:'R/J2',wires:[1,2,3,4].map(v=>({a:v,b:v}))}]};
  assert.throws(()=>designRequest(s,'H'),/通道声明/);
  s.boards[1].ports[0].pins=pins('in',['B','A','C','D']);
  assert.deepEqual(designRequest(s,'H').order,[2,1,3,4]);
  s.harnesses[0].wires[0].b=null;assert.throws(()=>designRequest(s,'H'),/断芯/);
});
