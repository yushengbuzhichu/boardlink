import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {root} from '../src/library.mjs';
import {example} from '../src/io.mjs';
import {normalizeProject,inspect} from '../src/engine.mjs';
import {planConnection,emptyPair} from '../src/connect.mjs';
import {connectInput,connectionFiles} from '../src/connect-io.mjs';
import {connectionSummary,connectionHTML} from '../src/connect-report.mjs';
import {scanInterfaces} from '../src/interfaces.mjs';
const data=async file=>JSON.parse(await readFile(join(root,'examples',file),'utf8'));
const sig=(number,role,net,required=true,extra={})=>({number:String(number),role,net,required,
  ...(['tx','rx','in','out'].includes(role)?{voltage:[3.3,3.3]}:{}),...extra});
const board=(ref,pins)=>({name:ref,ref,pins});
const setup=(left,right)=>emptyPair('配线复核',board('J1',left),board('CN1',right));
const target=p=>p.links.map(w=>w.a+'-'+w.b);
const field=async()=>({spec:await data('connect/field.json'),sources:{
  left:{netlist:await data('stations/netlists/master.json')},right:{netlist:await data('stations/netlists/end.json')}}});
test('9 对 6 选针只接驱动功能，两个 GND 等效且分占不同孔位，少一条回线时精确指出缺口',async()=>{
  const r=await connectInput('drive'),bad=await connectInput('drive8');
  assert.equal(r.status,'pass');assert.equal(r.pair.mode,'selective');
  assert.deepEqual(target(r.pair),['1-2','2-1','3-4','4-3','5-5','9-6']);
  assert.deepEqual(r.pair.spare.a.map(x=>x.pin),['6','7','8']);assert.equal(r.pair.equivalentGroups,1);
  assert.equal(inspect(r.project).current.status,'pass');
  assert.equal(r.pair.minimumCores,6);
  assert.match(connectionSummary(r),/A 端本次留空/);
  assert.deepEqual(r.pair.options[1].targets,['1','6']);
  assert.equal(bad.status,'conflict');assert.equal(bad.project,undefined);
  assert.match(connectionSummary(bad),/GND 缺 1 个触点/);
  const files=connectionFiles(r);assert.deepEqual(JSON.parse(files['project.json']),r.project);
  assert.deepEqual(Object.keys(connectionFiles(bad)),['connection.json','connection.html']);
});
test('双站从收发器与供电引脚反查 30 对端口，不按同号 J3 或相同针数猜测',async()=>{
  const r=await connectInput('field');
  assert.deepEqual([r.left.components,r.right.components,r.combinations,r.matched],[30,29,30,1]);
  assert.deepEqual([r.choice.from,r.choice.to],['J2','J1']);
  assert.equal(r.pair.equivalentGroups,2);assert.equal(r.pair.mode,'straight');
  assert.equal(r.left.ports.find(x=>x.ref==='J3').missing,5);
  assert.match(connectionHTML(r),/U2\.6/);assert.match(connectionHTML(r),/D1_POS/);
  const bad=await connectInput('field',{from:'J3',to:'J3'});
  assert.equal(bad.status,'conflict');assert.ok(!bad.project);
  await assert.rejects(()=>connectInput('field',{from:'J99'}),/候选/);
  assert.doesNotMatch(JSON.stringify(r),/\.eprj3|netlists\//);
});
test('插座改版、重复可用接口和芯片替代都必须重新确认，重新编号后仍能追到目标',async()=>{
  const {spec,sources}=await field();
  const list=sources.left.netlist.components,plug=list.find(x=>x.designator==='J2');
  plug.designator='XS78';
  assert.equal(scanInterfaces(spec,sources).choice.from,'XS78');
  list.push({...structuredClone(plug),designator:'K-ALT'});
  spec.left.refs=['XS78','K-ALT'];
  const both=scanInterfaces(spec,sources);
  assert.equal(both.state,'choose');assert.equal(both.matched,2);assert.ok(!both.project);
  assert.equal(scanInterfaces(spec,sources,{from:'K-ALT'}).status,'pass');
  list.find(x=>x.designator==='U2').name='OTHER';
  assert.throws(()=>scanInterfaces(spec,sources),/型号/);
  list.find(x=>x.designator==='U2').name='SN65HVD3082EP';
  list.find(x=>x.designator==='U2').pins.find(x=>x.number==='6').net='CHANGED';
  assert.throws(()=>scanInterfaces(spec,sources),/实际网络/);
});
test('不把电气歧义当成最少改动问题，可用指定针号或功能标识消除歧义',()=>{
  const a=['a','b'].map(n=>sig(n,'out','NET_'+n)),b=['18','20'].map(n=>sig(n,'in','N'+n));
  const p=setup([...a,sig(9,'gnd','G')],[...b,sig('05','gnd','GND')]);
  p.wires=[{id:'x',a:'a',b:'18'},{id:'y',a:'b',b:'20'}];
  const ambiguous=planConnection(p);
  assert.equal(ambiguous.state,'ambiguous');assert.ok(!ambiguous.project);
  assert.deepEqual(ambiguous.options[0],{a:'a',targets:['18','20']});
  const confirmed=planConnection(p,{fixed:[{a:'a',b:'20'}]});
  assert.equal(confirmed.state,'ready');assert.deepEqual(target(confirmed),['a-20','b-18','9-05']);
  assert.equal(confirmed.project.wires[0].id,'x');
  for(const [i,x] of p.left.pins.slice(0,2).entries())x.service='CH'+i;
  p.right.pins[1].service='CH0';p.right.pins[0].service='CH1';
  assert.deepEqual(target(planConnection(p)),target(confirmed));
  p.wires[0].locked=true;
  assert.equal(planConnection(p).state,'blocked');
  assert.throws(()=>planConnection(p,{fixed:[{a:'a',b:'20'}]}),/锁定/);
});
test('同网耦合禁止把两个输出合并，逐针有候选但总数不足时给出可复算集合',()=>{
  const a=[sig(1,'out','A'),sig(2,'out','B')],b=[sig(1,'in','C'),sig(2,'in','C')];
  const r=planConnection(setup(a,b),{externalReturn:true});
  assert.equal(r.state,'blocked');assert.equal(r.witness.kind,'net');
  assert.match(r.problems[0].message,/独立板内网络/);
  const s=planConnection(setup(a,b.slice(0,1)),{externalReturn:true});
  assert.equal(s.witness.kind,'pin');assert.equal(s.witness.required.length,2);assert.equal(s.witness.available.length,1);
  const d=setup([sig(1,'gnd','G'),sig(2,'tx','G')],[sig(1,'gnd','H'),sig(2,'rx','I')]);
  assert.equal(planConnection(d).problems[0].code,'NET_DECLARATION');
});
test('拒绝负裕量、未知参数、缺失回路、差分缺腿、空任务与伪造外部回路',async()=>{
  const low=await connectInput('B01');assert.equal(low.state,'blocked');
  assert.ok(low.details[0].candidates[0].why.some(w=>w.code==='VOLTAGE_RANGE'));
  const unknown=await connectInput('C05');assert.equal(unknown.state,'incomplete');assert.ok(!unknown.project);
  const noGnd=setup([sig(1,'tx','TX')],[sig(9,'rx','RX')]);
  assert.equal(planConnection(noGnd).problems[0].code,'RETURN_PATH');
  assert.equal(planConnection(noGnd,{externalReturn:true}).state,'ready');
  assert.throws(()=>planConnection(noGnd,{externalReturn:1}),/布尔值/);
  const diff=setup([sig(1,'diff+','P')],[sig(2,'diff+','Q')]);
  assert.equal(planConnection(diff).problems[0].code,'PAIR_INCOMPLETE');
  const empty=setup([sig(1,'gnd','G',false)],[sig(2,'gnd','H',false)]);
  assert.equal(planConnection(empty).problems[0].code,'NO_GOAL');
  empty.left.pins[0].required=null;
  assert.equal(planConnection(empty).problems[0].code,'REQUIRED_UNKNOWN');
  const {project:p}=await example('C01');
  p.left.pins[1].logic={lowMax:0.5,highMin:2.3};p.right.pins[1].logic={lowMax:0.8,highMin:2.8};
  assert.equal(planConnection(p).state,'blocked');
});
test('等效回线保留原装和物理锁定，允许 B 端单独空位，有效输入不可变',()=>{
  const p=setup([sig(1,'gnd','G'),sig(2,'gnd','G')],[sig(1,'gnd','H'),sig(2,'gnd','H'),sig('K','nc','MODE',false)]);
  p.wires=[{id:'P',a:'1',b:'2',locked:true},{id:'K',a:null,b:'K',locked:true},{id:'Q',a:'2',b:'1'}];
  const before=structuredClone(p),r=planConnection(p);
  assert.deepEqual(p,before);assert.deepEqual(r.project,normalizeProject(p));
  assert.equal(r.state,'ready');assert.equal(r.equivalentGroups,0);
  assert.equal(planConnection(p,{fixed:[{a:'2',b:null}]}).state,'blocked');
  assert.throws(()=>planConnection(p,{fixed:[{a:'X',b:'1'}]}),/不存在/);
  assert.throws(()=>planConnection(p,{fixed:[{a:'2'}]}),/指定/);
});
test('64 针完整匹配不枚举阶乘，全部等效孔位可追溯，超范围停止',()=>{
  const pins=Array.from({length:64},(_,i)=>sig(i+1,'gnd','G'));
  const p=setup(pins,pins),r=planConnection(p);
  assert.equal(r.state,'ready');assert.equal(r.options.length,64);
  assert.equal(r.options[0].targets.length,64);assert.equal(r.mode,'straight');
  p.left.pins.push(sig(65,'gnd','G'));assert.throws(()=>planConnection(p),/64/);
});
test('CLI 按结论返回 0、2、3、1，导出不会把 HTML 作为用户标记执行',async()=>{
  for(const [key,code] of [['drive',0],['drive8',2],['C05',3],['C01',1]]){
    const cmd=spawnSync(process.execPath,['bin/boardlink.mjs','connect',key,'--json',...(code===1?['--from','J2']:[])],
      {cwd:root,windowsHide:true,encoding:'utf8'});
    assert.equal(cmd.status,code,cmd.stderr);
    if(code!==1)assert.equal(JSON.parse(cmd.stdout).status,({0:'pass',2:'conflict',3:'pending'})[code]);
  }
  const {project:p}=await example('C01');p.title='<script>alert(1)</script>';
  p.left.name='<img onerror=alert(1)>';assert.doesNotMatch(connectionHTML(planConnection(p)),/<script|<img/);
});
