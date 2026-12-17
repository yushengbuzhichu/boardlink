import {preparePower,powerCase,powerReport} from './power.mjs';
import {fields,conductor,nominalArea,requireValue as need} from './power-wire.mjs';
import {clean} from './netlist.mjs';
import {normalizeSystem} from './system.mjs';
import {terminal,matchesWire} from './connectors.mjs';
import {rateEnds} from './contact-current.mjs';

export const stockSchema='boardlink-stock/1';
export const stockScope='只比较指定部位的加粗候选，线长、端接电阻、温度和原支路限流约束保持不变。按改动根数最少、额外标称铜体积最小排序。压接件按所填的候选型号筛选，未从网表推断实物型号。下单前核对压接工艺、连接器降额、空间、线束弯曲与实测线阻。';
const asList=(v,cap,msg)=>{
  need(Array.isArray(v)&&v.length>0&&v.length<=cap,msg+' 数量须为 1–'+cap);
  return v;
};
function threshold(n,description){
  need(Number.isFinite(n)&&n>=0&&n<=1e5,description+' 须为非负 mV 数值');
  return n;
}
function choices(project,model,s){
  fields(s,['schema','title','reserveMv','logicReserveMv','stock','groups'],'备料清单');
  need(s.schema===stockSchema,'需要 boardlink-stock/1 格式的备料清单');
  const title=clean(s.title,'备料名称',120),materials=new Map(),eligible=[],rejected=[],seen=new Set(),housings=new Map();
  const reserveMv=threshold(s.reserveMv,'负载电压储备'),logicReserveMv=threshold(s.logicReserveMv,'逻辑电平储备');
  need(!logicReserveMv||model.probes.length,'要求逻辑电平储备时请指定收发信号阈值');
  for(const row of asList(s.stock,32,'候选线材')){
    fields(row,['id','awg','odMm','maxMa','dcr20'],'候选线材');
    const id=clean(row.id,'线材编号',60);
    need(typeof row.id==='string'&&/^[\p{L}\p{N}_+-]+$/u.test(id)&&row.id===id&&!materials.has(id),'线材编号重复或无效');
    need(Number.isFinite(row.odMm)&&row.odMm>0&&row.odMm<=10,id+' 须提供绝缘外径 mm');
    nominalArea(row.awg);
    const params={awg:row.awg,maxMa:row.maxMa,...(Object.hasOwn(row,'dcr20')?{dcr20:row.dcr20}:{})};
    conductor({...params,lengthMm:1,endsMohm:[0,0],temperatureC:20},id);
    materials.set(id,{id,params,odMm:row.odMm});
  }
  function endpoint(name,end,i){
    fields(end,['family','contact'],name+' 压接件');
    const [id,ref]=name.split('/');
    const count=project.boards.find(b=>b.id===id).ports.find(p=>p.ref===ref).pins.length;
    need(typeof end.contact==='string'&&end.contact,name+' 请指定压接件型号');
    const spec=terminal(i?'J52':'J51',count,{family:end.family,contact:end.contact});
    need(!housings.has(name)||housings.get(name)===spec.model,name+' 不同线芯不能指定互相矛盾的板座');
    housings.set(name,spec.model);
    return {port:name,model:spec.model,mate:spec.mate,contact:end.contact,range:spec.contacts.find(t=>t.part===end.contact)};
  }
  for(const group of asList(s.groups,32,'线材可替换分组')){
    fields(group,['cable','cores','candidates','ends'],'替换分组');
    const h=project.harnesses.find(h=>h.id===group.cable&&h.kind!=='mating');
    need(h,'指定的线束不存在或属于固定插合');
    const candidates=asList(group.candidates,8,h.id+' 候选线材');
    need(new Set(candidates).size===candidates.length&&candidates.every(k=>materials.has(k)),h.id+' 候选线材重复或未列入备料');
    need(Array.isArray(group.ends)&&group.ends.length===2,h.id+' 须明确两端的压接件');
    const ends=group.ends.map((e,i)=>endpoint(i?h.to:h.from,e,i));
    for(const core of asList(group.cores,32,h.id+' 可换线芯')){
      const id=h.id+':'+core,ix=model.edges.findIndex(b=>b.id===id),edge=model.edges[ix];
      need(typeof core==='string'&&edge?.kind==='wire'&&!seen.has(id),id+' 不是有效的供电或回流芯，或已重复分组');
      seen.add(id);
      if(edge.terminals)need(ends.every((t,i)=>t.model===edge.terminals[i].model&&t.contact===edge.terminals[i].contact),
        id+' 备料压接件或板座与载流核对的端子声明不一致');
      const options=[];
      for(const candidate of candidates){
        const {params,odMm}=materials.get(candidate),{awg}=params;
        const denied=reason=>rejected.push({id,candidate,reason});
        if(edge.locked){denied('锁定芯不可改');continue;}
        if(edge.awg===null){denied('缺少原线规，无法比较加粗量');continue;}
        if(awg>=edge.awg){denied('不是更粗的线规');continue;}
        if(edge.specified&&!Object.hasOwn(params,'dcr20')){denied('原线指定了实际电阻，候选也须提供 20 °C 线阻');continue;}
        const mismatch=ends.filter(e=>!matchesWire(e.range,awg,odMm));
        if(mismatch.length){denied(mismatch.map(e=>e.port+' '+e.contact).join('、')+' 不匹配线规或绝缘外径');continue;}
        const maxMa=Math.min(edge.maxMa??Infinity,params.maxMa);
        const override={...params,maxMa,...(edge.terminals||edge.odMm!==undefined?{odMm}:{})};
        const material=conductor({...override,lengthMm:edge.lengthMm,temperatureC:edge.temperatureC,endsMohm:edge.endsMohm},id);
        if(edge.terminals){
          try{material.terminals=rateEnds(edge.terminals,material);}
          catch(err){denied(err.message);continue;}
        }
        if(material.mohm>=edge.mohm){denied('候选导体没有降低支路电阻');continue;}
        const addedMm3=(nominalArea(awg)-nominalArea(edge.awg))*edge.lengthMm;
        const change={id,from:edge.a,to:edge.b,candidate,oldAwg:edge.awg,awg,odMm,oldMohm:edge.mohm,
          mohm:material.mohm,lengthMm:edge.lengthMm,addedMm3,maxMa,ends:ends.map(({range,...e})=>e)};
        options.push({ix,override,material,change});
      }
      if(options.length)eligible.push({id,options});
    }
  }
  need(seen.size<=32,'一次最多指定 32 根备选线芯');
  eligible.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  return {title,reserveMv,logicReserveMv,eligible,rejected};
}
const rank=({addedMm3,changes})=>[addedMm3,changes.map(c=>c.id+'='+c.candidate).join(',')];
const better=(a,b)=>{
  if(!b)return true;
  const [x,i]=rank(a),[y,j]=rank(b);
  return Math.abs(x-y)>1e-8?x<y:i<j;
};

export function planMargins(cases,goal){
  const scores=[];
  for(const r of cases){
    if(r.state!=='solved')return {pass:false,reason:'open',open:r.open};
    if(r.status!=='pass')return {pass:false,reason:r.issues[0].code,open:r.open};
    const voltage=r.marginMv;
    const logic=r.signals.length?Math.min(...r.signals.map(t=>t.marginMv)):null;
    if(voltage+1e-7<goal.reserveMv)return {pass:false,reason:'voltageReserve',open:r.open};
    if(logic!==null&&logic+1e-7<goal.logicReserveMv)return {pass:false,reason:'logicReserve',open:r.open};
    scores.push({open:r.open,weakest:r.weakest,voltage,logic});
  }
  return {pass:true,scores};
}
const scenarios=(model,open)=>[[],...model.spec.watch.map(k=>[k]),...(open.length?[open]:[])];
const included=r=>[r.nominal,...r.trials.filter(t=>t.required),...(r.selected?[r.selected]:[])];

// Enumerate complete layers by number of changed cores. A feasible leaf
// does not imply minimum added metal, so exhaust ties before certifying it.
// Neither current sharing nor ground shift is monotone under local swaps.
export function planPower(data,config,stock,{open=[],budget=12000}={}){
  const project=normalizeSystem(data),model=preparePower(project,config);
  need(!model.blocked,'整机电气检查未通过，无法选择替换线材');
  need(Array.isArray(open),'同时断开目标须为列表');
  need(Number.isInteger(budget)&&budget>=1&&budget<=50000,'搜索预算须为 1–50000 的整数');
  const {title,reserveMv,logicReserveMv,eligible,rejected}=choices(project,model,stock);
  const tasks=scenarios(model,open),goal={reserveMv,logicReserveMv};
  const result={format:'boardlink-power-plan/1',title,scope:stockScope,goal,scenarios:tasks,budget,
    eligible:eligible.map(e=>({id:e.id,candidates:e.options.map(t=>t.change.candidate)})),
    rejected,checked:0,layers:[],exact:true,feasible:false};
  const original=tasks.map(off=>powerCase(model,off));
  const impossible=original.find(r=>r.state==='open');
  if(impossible)return {...result,state:'disconnected',witness:{open:impossible.open,affected:impossible.affected}};
  const picked=[],working={...model,edges:model.edges.slice()};
  let best=null;
  function search(start,remaining,layer){
    if(!result.exact)return;
    if(remaining){
      for(let j=start;j<=eligible.length-remaining&&result.exact;j++){
        for(const item of eligible[j].options){
          picked.push(item);working.edges[item.ix]={...model.edges[item.ix],...item.material};
          search(j+1,remaining-1,layer);
          working.edges[item.ix]=model.edges[item.ix];picked.pop();
          if(!result.exact)return;
        }
      }
      return;
    }
    if(result.checked>=budget){result.exact=false;return;}
    result.checked++;layer.checked++;
    const cases=[];
    for(const off of tasks){
      const r=powerCase(working,off);
      if(!planMargins([r],goal).pass)return;
      cases.push(r);
    }
    layer.feasible++;
    const changes=picked.map(p=>p.change);
    const candidate={changes,addedMm3:changes.reduce((n,c)=>n+c.addedMm3,0),
      scores:planMargins(cases,goal).scores,parts:picked.slice()};
    if(better(candidate,best))best=candidate;
  }
  for(let count=0;count<=eligible.length;count++){
    const layer={changes:count,checked:0,feasible:0};result.layers.push(layer);
    search(0,count,layer);layer.complete=result.exact;
    if(!result.exact||best)break;
  }
  if(!best)return {...result,state:result.exact?'infeasible':'incomplete'};
  const proposed=structuredClone(model.spec);
  for(const item of best.parts){
    const id=item.change.id;
    proposed.cores[id]={...proposed.cores[id],...item.override};
  }
  // Re-parse the actual replacement profile and replay all goals independently.
  const after=powerReport(project,proposed,{open});
  const verified=planMargins(included(after),goal);
  need(after.status==='pass'&&verified.pass&&verified.scores.length===tasks.length,'候选改线独立重算不一致，不提供改线结果');
  return {...result,state:result.exact?(best.changes.length?'optimal':'unchanged'):'incomplete',
    feasible:true,changes:best.changes,addedMm3:best.addedMm3,profile:proposed,scores:verified.scores};
}
