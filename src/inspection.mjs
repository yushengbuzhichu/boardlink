import {SCHEMA,inspect,pinFunction} from './engine.mjs';
import {SYSTEM_SCHEMA,projectContinuity,inspectSystem} from './system.mjs';
import {recordHash,repinOrder} from './repair.mjs';
import {incomingPlan,analyzeReadings,checkBits,blankReadings,simulateCable,scenarios} from './continuity.mjs';

const side=id=>id.slice(2);
const fixedPin=(a,b)=>a==null||b==null;
const lineOf=(p,id)=>p.schema===SCHEMA?p.wires:p.harnesses.find(h=>h.id===id).wires;
function recover(plan,result){
  if(!result.consistent||!result.complete||result.groups.some(g=>!['ok','cross','spare'].includes(g.kind)))return null;
  const table=new Map(result.groups.filter(g=>g.kind!=='spare').map(g=>[side(g.points[0]),side(g.points[1])]));
  const actual=structuredClone(plan.project),wires=lineOf(actual,plan.harness);
  const changes=[];
  for(const w of wires){
    if(fixedPin(w.a,w.b))continue;
    const to=table.get(w.a);
    if(!to)throw Error('读数没有覆盖现有线芯');
    if(w.b!==to)changes.push({core:w.id,a:w.a,actual:to,expected:w.b,locked:!!w.locked});
    w.b=to;
  }
  return {actual,changes};
}
function describe(snapshot){
  return {status:snapshot.status,findings:snapshot.findings.map(x=>({code:x.code,level:x.level,title:x.title,detail:x.detail,
    path:x.path.map(p=>p.pin),rows:x.path.flatMap(p=>p.via?.type==='observed'?[p.via.tag]:[])}))};
}
// Duplicate pins on one source rail represent a single supply. Map exotic
// connector names to private board IDs only for the graph, restore original
// numbers on every displayed path. No virtual board enters the user project.
function asSystem(plan){
  const alias=new Map(),saved=new Map();
  const boards=['left','right'].map((k,i)=>{
    const side=i?'B':'A',b=plan.project[k],nets=new Set();
    const pins=b.pins.map((pin,j)=>{
      const number=String(j+1),from=side+'.'+pin.number,to=side+'/J.'+number;
      saved.set(to,from);alias.set(from,side+'.'+number);
      const sig=JSON.stringify([pin.net,pinFunction(pin)]);
      const duplicate=pin.net&&nets.has(sig)&&['supply','load','tx','out','in','rx'].includes(pin.role);nets.add(sig);
      return duplicate?{number,net:pin.net,role:'passive',required:pin.required}:{...pin,number};
    });
    return {id:side,name:b.name,ports:[{ref:'J',pins}]};
  });
  const project={schema:SYSTEM_SCHEMA,title:plan.title,boards,harnesses:[{id:'AB',from:'A/J',to:'B/J',
    wires:plan.rows.map((w,i)=>({id:String(i+1),a:side(alias.get('A.'+w.a)),b:side(alias.get('B.'+w.target))}))}]};
  const tests=plan.tests.map(t=>({...t,p:alias.get(t.p),q:alias.get(t.q)}));
  return {project,tests,revert:p=>saved.get(p)??p};
}
function impact(plan,bits,recovered){
  if(plan.project.schema===SCHEMA&&recovered){
    const {current}=inspect(recovered.actual);
    return {status:current.status,findings:current.rows.flatMap(r=>r.items.filter(t=>t.level!=='pass').map(t=>
      ({code:t.code,level:t.level,title:t.message,detail:t.message,path:[...(r.a?['A.'+r.a.number]:[]),...(r.b?['B.'+r.b.number]:[])],
        rows:plan.tests.filter(x=>x.p==='A.'+r.a?.number&&x.q==='B.'+r.b?.number).map(t=>t.seq)})))};
  }
  const pair=plan.project.schema===SCHEMA;
  const {project,tests,revert}=pair?asSystem(plan):{project:plan.project,tests:plan.tests,revert:p=>p};
  const view=describe(projectContinuity(project,plan.harness,tests,bits));
  for(const f of view.findings){
    f.path=f.path.map(revert);
    if(pair)f.detail=f.detail.replace(/[AB]\/J\.\d+/g,revert);
  }
  if(recovered&&inspectSystem(recovered.actual).status!==view.status)throw Error('读数回放与重建线序的整机复查结论不一致');
  return view;
}
export function assessCable(plan,bits){
  const r=analyzeReadings(plan,bits),actual=recover(plan,r);
  const installed=r.complete&&r.consistent?impact(plan,bits,actual):null;
  const changes=actual?.changes??[];
  const barrier=!r.consistent?'先复核矛盾读数和夹具，不能据此判断实物故障':
    !r.complete?'先补齐所有读数，不能根据局部导通推算线序':
    !r.wrong.length?'所有已纳入的测点都与目标一致，无需退针':
    plan.excluded.length?'存在未纳入的预留孔，先检查全部孔位再考虑返工':
    !actual?'存在孤立触点、预留孔误接或桥接。请检查端子、夹具和线材，不能只靠退针修复':
    plan.design!=='pass'?'目标装配仍有冲突或待确认项，请先修正两块板的接法':
    changes.some(w=>w.locked)?'错位涉及锁定端子，请核对来料或另行适配，不可直接退针':null;
  return {...r,installed,changes,canRepin:!barrier,barrier};
}

export async function correctiveOrder(plan,bits,{anchorA=false,origin='entered',unit=''}={}){
  if(anchorA!==true)throw Error('请确认 A 端为线芯识别基准，并核对 B 端可退针');
  const fresh=await incomingPlan(plan.project,plan.harness,{populated:plan.populated});
  if(plan.sha256!==fresh.sha256||plan.reference!==fresh.reference)throw Error('选中装配已变化，请重新验收');
  const result=assessCable(fresh,bits);
  if(!result.canRepin)throw Error(result.barrier);
  const {actual}=recover(fresh,result);
  return repinOrder(actual,fresh.project,fresh.harness,{origin,unit,reference:fresh.reference,
    readingsHash:await recordHash({designHash:fresh.sha256,origin,unit,bits})});
}

const label='boardlink-inspection/1';
export const sourceText={entered:'用户提供的读数',demo:'模拟读数'};
export const states={match:'通断表与图纸一致',different:'接线与图纸不符',deviation:'已发现不符，仍有未测',
  inconsistent:'读数矛盾，请先复测',pending:'等待补测',screened:'快筛一致，仍需全测'};
export const observationNote='结果仅反映提供的二值通断数据。不能证明读数来源、实际故障位置、接触电阻、绝缘、压接质量或载流能力。变化也可能由探针、夹具或操作引起。';
function summarize(plan,bits,prior){
  const r=analyzeReadings(plan,bits),change=[];
  if(prior)for(const [i,now] of [...bits].entries()){
    const then=prior[i];
    if(then!=='?'&&now!=='?'&&now!==then)change.push(i+1);
  }
  return {state:r.state,measured:r.measured,wrong:r.wrong.length,changes:change};
}
export function compareRounds(plan,prior,bits){
  checkBits(plan,bits);
  const rows=prior.map(a=>checkBits(plan,a.readings));
  rows.push(bits);
  const changed=[],flaps=[];
  for(const t of plan.tests){
    const states=rows.map(x=>x[t.seq-1]).filter(v=>v!=='?');
    const count=states.slice(1).filter((v,i)=>v!==states[i]).length;
    if(count)changed.push(t.seq);
    if(count>1)flaps.push(t.seq);
  }
  const summaries=rows.map((b,i)=>summarize(plan,b,rows[i-1]));
  const repeat=summaries.at(-1).state==='match'&&summaries.slice(0,-1).some(x=>x.wrong)&&summaries.at(-2)?.state!=='match';
  return {rounds:summaries,changed,flaps,repeat};
}
export async function inspectionRecord(plan,bits,{prior=[],origin='entered',scenario=null,unit=''}={}){
  checkBits(plan,bits);
  if(!Array.isArray(prior)||prior.length>=32)throw Error('每份记录最多保留 32 轮，请另建档案');
  if(!Object.hasOwn(sourceText,origin)||origin==='entered'&&scenario!==null||
    origin==='demo'&&scenario!==null&&(!Object.hasOwn(scenarios,scenario)||simulateCable(plan,scenario)!==bits))
    throw Error('读数类型或模拟工况不一致');
  if(typeof unit!=='string'||unit.length>64||/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(unit))throw Error('请使用不超过 64 字的样件编号');
  const history=[];
  for(const h of prior){
    if(h.reference!==plan.reference||h.unit!==unit||h.origin!==origin||typeof h.sha256!=='string')throw Error('不能合并其他图纸、不同样件或不同读数来源的记录');
    const {sha256,...rest}=h;
    if(rest.previous!==(history.at(-1)?.sha256??null)||await recordHash(rest)!==sha256)throw Error('历史读数摘要或顺序不符');
    if(h.scenario!==null&&(origin!=='demo'||!Object.hasOwn(scenarios,h.scenario)||simulateCable(plan,h.scenario)!==h.readings))
      throw Error('历史演示工况与读数不符');
    checkBits(plan,h.readings);history.push(h);
  }
  const item={reference:plan.reference,unit,origin,scenario,previous:history.at(-1)?.sha256??null,readings:bits};
  const last={...item,sha256:await recordHash(item)};
  const result=assessCable(plan,bits),trend=compareRounds(plan,prior,bits);
  const status=result.status==='conflict'||plan.design==='conflict'||result.installed?.status==='conflict'?'conflict':
    result.status!=='pass'||plan.design!=='pass'||result.installed?.status!=='pass'||trend.repeat||plan.excluded.length?'pending':'pass';
  return {format:label,project:plan.project,harness:plan.harness,populated:plan.populated,designHash:plan.sha256,
    origin,unit,reference:plan.reference,design:plan.design,status,result,trend,rounds:[...history,last],scope:observationNote};
}

export async function verifyInspection(record,expected){
  if(record?.format!==label||!Array.isArray(record.rounds)||!record.rounds.length||record.rounds.length>32)throw Error('请选择板间通成品线验收记录');
  const plan=await incomingPlan(record.project,record.harness,{populated:record.populated});
  if(expected&&plan.sha256!==expected.sha256)throw Error('该文件与当前目标装配不一致，请检查工程、线序和测点范围');
  const last=record.rounds.at(-1);
  const recomputed=await inspectionRecord(plan,last.readings,{prior:record.rounds.slice(0,-1),unit:record.unit,origin:record.origin,scenario:last.scenario});
  for(const key of Object.keys(recomputed)){
    if(JSON.stringify(record[key])!==JSON.stringify(recomputed[key]))throw Error('验收记录内容或摘要不一致，请按原始读数重新复核');
  }
  return {plan,record:recomputed};
}
export function emptyInspection(plan){return assessCable(plan,blankReadings(plan));}
