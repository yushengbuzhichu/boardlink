import {readNetlist,clean,natural} from './netlist.mjs';
import {inspectSystem,normalizeSystem} from './system.mjs';
import {solveTransfer} from './transfer.mjs';
import {mapContacts} from './pin-map.mjs';

const mapPart=c=>[c.ref,c.pins.map(p=>[p.number,p.net])];
function readPorts(record){
  if(record?.stale)throw Error('样板工程与存档不同，请从专业版重新读取');
  if(!record?.schematic||!record?.pcb)throw Error('需要原理图和 PCB 两份网表');
  const schematic=readNetlist(record.schematic),pcb=readNetlist(record.pcb);
  if(schematic.warnings.length||pcb.warnings.length)throw Error('转接板网表有无法识别的器件，不能证明仅使用无源直连');
  const same=JSON.stringify(schematic.components.map(mapPart))===JSON.stringify(pcb.components.map(mapPart));
  if(!same)throw Error('转接板原理图与 PCB 的逐针网络不一致');
  if(schematic.components.length!==2)throw Error('只支持恰有两个连接器的无源一对一转接板');
  const {input='J51',output='J52'}=record;
  const a=schematic.components.find(c=>c.ref===input),b=schematic.components.find(c=>c.ref===output);
  if(!a||!b||a===b)throw Error('转接板端口定义不唯一');
  return {a,b,input,output};
}
function requireChecks(record){
  if(record.checks?.schematic?.passed!==true||record.checks.schematic.count!==0||
    record.checks.pcb?.passed!==true||record.checks.pcb.count!==0)throw Error('该转接板没有两项零违规的原生检查记录');
}
/** An empty net is accepted only at a specifically declared spare. Count
 * physical pads on both sides before recovering the transfer by connectivity.
 * Unspecified adapter candidates still have to pass the full permutation test. */
export function inspectMappedAdapter(record,request){
  const {a,b,input,output}=readPorts(record),{pairs,spares,counts}=mapContacts(request);
  if(input!=='J51'||output!=='J52')throw Error('转接端口与指定方向不同');
  const active=[a,b].map((c,i)=>{
    if(c.pins.length!==counts[i]||c.pins.some((p,j)=>p.number!==String(j+1)))throw Error(c.ref+' 实际针数或针号与目标不符');
    const nets=new Map();
    for(const pin of c.pins){
      const name=c.ref+'.'+pin.number;
      if(spares.includes(name)){
        if(pin.net!=='')throw Error(name+' 预留脚意外接入网络');
      }else{
        if(!pin.net||nets.has(pin.net))throw Error(name+' 空网或合并针');
        nets.set(pin.net,pin.number);
      }
    }
    return nets;
  });
  const order=pairs.map(({from,to})=>{
    const net=a.pins[from-1].net;
    if(active[1].get(net)!==String(to))throw Error(input+'.'+from+' 没有导通到指定目标端');
    return {from:String(from),to:String(to),net};
  });
  requireChecks(record);
  return {input,output,order,spares};
}

/** Extract a complete one-to-one transfer from a standalone candidate. */
export function inspectAdapter(record){
  const {a,b,input,output}=readPorts(record);
  const unique=part=>part.pins.every(p=>p.net)&&new Set(part.pins.map(p=>p.net)).size===part.pins.length;
  if(!unique(a)||!unique(b)||a.pins.length!==b.pins.length)throw Error('存在空网、合并针或针数不同，无法作为一对一转接板');
  const order=a.pins.map(pin=>{
    const via=b.pins.find(p=>p.net===pin.net);
    if(!via)throw Error(input+'.'+pin.number+' 没有导通到目标端');
    return {from:pin.number,to:via.number,net:pin.net};
  });
  requireChecks(record);
  const passive=c=>({ref:c.ref,pins:c.pins.map(p=>({...p,role:'passive',required:true}))});
  return {id:clean(record.id,'转接板编号'),name:clean(record.name,'转接板名'),source:record.sha256,
    input,output,order,ports:[passive(a),passive(b)],checks:record.checks};
}
function newId(base,entries){
  const taken=new Set(entries.map(o=>o.id));
  let k=base;
  for(let i=2;taken.has(k);i++)k=base+i;
  return k;
}
function endpoint(system,key){
  const [unit,ref]=key.split('/');
  return system.boards.find(b=>b.id===unit)?.ports.find(p=>p.ref===ref);
}
function sameNumbers(part,pins){
  const a=part.pins.map(p=>p.number).sort(natural.compare),b=pins.slice().sort(natural.compare);
  return a.length===b.length&&a.every((n,i)=>n===b[i]);
}
export function insertAdapter(data,harness,record){
  const s=normalizeSystem(data),h=s.harnesses.find(x=>x.id===harness);
  if(!h||h.kind==='mating')throw Error('待适配线束不存在');
  const m=inspectAdapter(record);
  const target=h.to;
  if(h.wires.some(w=>w.b===null))throw Error('断开的线芯不能由无源转接补齐');
  if(!sameNumbers(m.ports[0],h.wires.map(w=>w.b))||!sameNumbers(endpoint(s,target),m.ports[1].pins.map(p=>p.number))){
    throw Error('转接板与旧线束或目标端口的针号集合不同');
  }
  const id=newId('ADP',s.boards),link=newId('MATE',s.harnesses);
  const old=JSON.stringify(h.wires);
  // Keep cable terminals untouched. The extra identity link represents the
  // adapter's target-side contact pair, not a second repair of the old harness.
  h.to=id+'/'+m.input;
  s.boards.push({id,name:m.name,ports:m.ports,source:m.source});
  s.harnesses.push({id:link,kind:'mating',from:id+'/'+m.output,to:target,
    wires:m.ports[1].pins.map(pin=>({id:pin.number,a:pin.number,b:pin.number,locked:true}))});
  const project=normalizeSystem(s);
  if(JSON.stringify(project.harnesses.find(x=>x.id===harness).wires)!==old)throw Error('旧线束意外发生变化');
  const current=inspectSystem(project);
  const paths=h.wires.map(w=>{
    const row=m.order.find(pair=>pair.from===w.b);
    const pins=[h.from+'.'+w.a,h.to+'.'+w.b,id+'/'+m.output+'.'+row.to,target+'.'+row.to];
    return {core:w.id,locked:w.locked,pins:pins.map(pin=>({pin,net:current.pins[pin].net}))};
  });
  return {project,current,board:id,mating:link,adapter:m.id,oldTarget:target,order:m.order,paths,lockedPreserved:true};
}
export function adapterTarget(data,harness){
  const system=normalizeSystem(data),h=system.harnesses.find(x=>x.id===harness);
  const result=solveTransfer(system,harness);
  // The interface is indexed by the old B-end pins, not by A-end order.
  const pairs=result.plan?.map((w,i)=>({from:h.wires[i].b,to:w.b})).sort((a,b)=>natural.compare(a.from,b.from));
  return {pairs,checked:result.coveredOrders,feasible:result.feasible,minChanges:result.minMoves,bestCount:result.bestCount,
    method:result.method,states:result.states,groups:result.groups,equivalent:result.equivalent,
    uncertain:result.uncertain.map(i=>h.wires[i].id)};
}
export function reviewAdapters(data,harness,records,{design=true}={}){
  const system=normalizeSystem(data),base=inspectSystem(system);
  const h=system.harnesses.find(h=>h.id===harness);
  if(!h||h.kind==='mating')throw Error('请选择目标线束');
  if(!Array.isArray(records)||!records.length)throw Error('没有可供比较的转接板');
  const candidates=records.map(r=>{
    const item={id:r.id,name:r.name,live:!!r.live,checks:r.checks,projectSha256:r.projectSha256,proof:r.proof,
      input:r.input??'J51',output:r.output??'J52'};
    try{
      const x=insertAdapter(system,harness,r);
      const {current:c}=x;
      return {...item,status:c.status,counts:c.counts,order:x.order,findings:c.findings,
        lockedPreserved:true,board:x.board,mating:x.mating,sha256:r.sha256};
    }catch(e){return {...item,status:'rejected',reason:e.message};}
  });
  let target=null,designNote;
  if(design){
    try{target=adapterTarget(system,harness);}
    catch(e){designNote=e.message+'。现有样板仍可逐一验证。';}
  }
  const passed=candidates.filter(c=>c.status==='pass');
  return {format:'boardlink-adapter-review/1',title:system.title,harness,from:h.from,to:h.to,oldWires:h.wires,
    base:{status:base.status,counts:base.counts,findings:base.findings},candidates,target,designNote,
    accepted:passed.map(x=>x.id),scope:'只核对无源一对一针脚连通与整机声明。插头配合、针号视角、机械干涉、载流和温升仍需独立验证。'};
}
export function adapterSummary(review){
  const {target}=review;
  return [review.title+'　·　'+review.harness+' 保留原线束　'+review.from+' → '+review.to,
    '原装 '+review.base.counts.conflict+' 项冲突，'+review.base.counts.pending+' 项待确认',
    target?'连通分区求解覆盖 '+target.checked+' 种映射，'+target.feasible+' 种可行'+
      (target.pairs?'，候选 '+target.pairs.map(x=>x.from+'→'+x.to).join(' / '):'，没有满足声明的无源换序'):review.designNote,
    ...review.candidates.map(c=>c.name+'　'+(c.reason?'排除 · '+c.reason:
      (c.status==='pass'?'通过':c.status==='conflict'?'冲突':'待确认')+' · '+c.order.map(x=>x.to).join(',')+
      ' · '+(c.findings.map(f=>f.code).join('/')||'旧线芯与锁定保持不变'))),review.scope].filter(Boolean).join('\n');
}
