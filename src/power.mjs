import {connectionGraph,inspectSystem,normalizeSystem} from './system.mjs';
import {record,clean} from './netlist.mjs';
import {solveDC} from './dc.mjs';
import {assignTerminals,reviewContacts,contactScope} from './contact-current.mjs';
import {conductor,contact,fields,wireFields,requireValue as need} from './power-wire.mjs';

export const powerSchema='boardlink-power/1';
export const powerScope='稳态直流模型，负载从 0 到声明上限独立变化。板内同网等电位，固定插合单独计阻。未计 PCB 铜箔、接地寄生路径、启动浪涌、自热反馈和信号波形。未声明的单芯限流未检查，结果不代表实物上电许可。';
const pinNode=p=>p.unit+'/'+p.net;
const own=(row,k)=>Object.hasOwn(row,k)?row[k]:undefined;
const table=(row,k)=>{
  const x=own(row,k);
  need(x===undefined||record(x),k+' 须为按编号索引的对象');
  return x??{};
};
const bad=x=>x< -1e-7;
const asStatus=problems=>problems.length?'conflict':'pass';
const keys=(rows,allowed,title)=>{
  for(const k of Object.keys(rows))need(allowed.has(k),title+' 无对应对象 '+k);
};
const checkedPins=(g,k,role,title)=>{
  const p=g.vertices.get(k);
  need(p&&role.includes(p.role)&&p.net,title+' 的针脚或功能不符 '+k);
  return p;
};
function bounds(pin,raw){
  const x=raw??pin.logic;
  need(x,pin.id+' 缺少高低电平阈值');
  fields(x,['lowMax','highMin'],pin.id);
  const {lowMax,highMin}=x;
  need(Number.isFinite(lowMax)&&Number.isFinite(highMin)&&lowMax<highMin,pin.id+' 逻辑阈值须为 V，低电平上限小于高电平下限');
  if(pin.logic)need(pin.logic.lowMax===lowMax&&pin.logic.highMin===highMin,pin.id+' 的逻辑阈值与装配声明不一致');
  return {lowMax,highMin};
}
function uniqueWires(request,edges,title){
  need(Array.isArray(request)&&request.length<=128,title+' 请给出至多 128 根线芯');
  const ids=new Set(edges.filter(e=>e.kind==='wire').map(e=>e.id));
  for(const id of request)need(ids.has(id),title+' 找不到供电或回流线芯 '+id);
  need(new Set(request).size===request.length,title+' 线芯编号重复');
  return request.slice();
}

// Bind a supply to its own reference, and each load to its local return.
// Names of nets across boards are never treated as electrical connections.
function electricalModel(project,g,config){
  fields(config,['schema','title','returns','cables','cores','mating','signals','watch','terminals'], '供电配置');
  need(config.schema===powerSchema,'需要 boardlink-power/1 格式的供电配置');
  const spec={schema:powerSchema,title:clean(config.title??'线束供电工况','工况名称',120),
    returns:{...table(config,'returns')},cables:structuredClone(table(config,'cables')),
    cores:structuredClone(table(config,'cores')),mating:structuredClone(table(config,'mating')),
    signals:structuredClone(config.signals===undefined?[]:config.signals),watch:[]};
  const component=new Map(),relevant=new Set(),used=new Set(),loads=[],probes=[];
  for(const c of g.components)for(const p of c.pins)component.set(p.id,c);
  const local=p=>{
    const key=own(spec.returns,p.id);
    need(typeof key==='string',p.id+' 未指定本板回流参考针');
    const ref=checkedPins(g,key,['gnd'],p.id+' 回流参考');
    need(ref.unit===p.unit,p.id+' 必须使用本板已声明的地针');
    relevant.add(component.get(ref.id));used.add(p.id);return ref;
  };
  for(const c of g.components){
    const ends=c.pins.filter(p=>p.role==='load'&&g.attached.has(p.id));
    if(!ends.length)continue;
    const supplies=c.pins.filter(p=>p.role==='supply');
    need(supplies.length===1,'每个电源网络必须只有一个源端');
    const src=supplies[0],ref=local(src);
    need(src.voltage?.[0]>0&&src.maxMa!==null,src.id+' 需要正直流输出范围和电流上限');
    relevant.add(c);
    for(const p of ends){
      const ret=local(p);
      need(p.voltage&&p.drawMa!==null,p.id+' 需要输入范围和负载电流');
      loads.push({id:p.id,source:pinNode(src),positive:pinNode(p),negative:pinNode(ret),ref:pinNode(ref),ma:p.drawMa,
        sourcePin:src.id,sourceReturn:ref.id,loadReturn:ret.id,sourceV:src.voltage,allowedV:p.voltage});
    }
    // A second declared load on the same copper still draws current
    // even when its own optional connector pin has no attached wire.
    need(c.pins.filter(p=>p.role==='load').length===ends.length,'请明确同网未插接负载的电流后再分析');
  }
  need(loads.length>0,'没有已声明的直流供电回路');
  need(loads.length===project.boards.flatMap(b=>b.ports).flatMap(p=>p.pins).filter(p=>p.role==='load').length,
    '存在未接入电源网络的负载，请明确装配后再分析');
  need(Array.isArray(spec.signals)&&spec.signals.length<=512,'信号压差检查须是列表，至多 512 对');
  for(const row of spec.signals){
    fields(row,['from','to','driver','receiver'],'信号检查');
    const driver=checkedPins(g,row.from,['tx','out'],'信号输出'),receiver=checkedPins(g,row.to,['rx','in'],'信号输入');
    need(component.get(driver.id)===component.get(receiver.id),'待复核的收发两针在原装配中未连通');
    const a=local(driver),b=local(receiver);
    probes.push({id:driver.id+' → '+receiver.id,from:pinNode(a),to:pinNode(b),fromPin:a.id,toPin:b.id,
      driver:bounds(driver,row.driver),receiver:bounds(receiver,row.receiver)});
  }
  keys(spec.returns,used,'回流声明');
  const wires=g.wires.filter(w=>w.b!==null&&relevant.has(component.get(w.a)));
  const contacts=g.contacts.filter(w=>relevant.has(component.get(w.a)));
  keys(spec.cables,new Set(wires.map(w=>w.cable)),'线束参数');
  keys(spec.cores,new Set(wires.map(w=>w.id)),'逐芯参数');
  keys(spec.mating,new Set(contacts.map(w=>w.cable)),'固定插合');
  for(const [id,v] of Object.entries(spec.cables))fields(v,wireFields,id);
  for(const [id,v] of Object.entries(spec.cores))fields(v,wireFields,id);
  const edges=[...wires,...contacts].map((w,i)=>{
    const kind=i<wires.length?'wire':'mating';
    const a=g.vertices.get(w.a),b=g.vertices.get(w.b);
    need(a.net&&b.net,w.id+' 缺少本板网络');
    const net=component.get(w.a).pins.some(p=>p.role==='supply')?'feed':'return';
    let material;
    if(kind==='wire'){
      const common=own(spec.cables,w.cable),override=own(spec.cores,w.id);
      need(common||override,w.id+' 缺少线束参数');
      if(override&&Object.hasOwn(override,'awg')&&common&&Object.hasOwn(common,'dcr20'))
        need(Object.hasOwn(override,'dcr20')||common.awg===override.awg,w.id+' 换线规时请明确新的 20 °C 线阻');
      material=conductor({...common,...override},w.id);
    }else material=contact(own(spec.mating,w.cable),w.id);
    return {...w,kind,net,from:pinNode(a),to:pinNode(b),...material};
  });
  if(Object.hasOwn(config,'terminals')){
    spec.terminals=structuredClone(table(config,'terminals'));
    assignTerminals(project,edges,spec.terminals);
  }
  spec.watch=uniqueWires(config.watch===undefined?[]:config.watch,edges,'单芯容错目标');
  return {spec,edges,loads,probes};
}

export function preparePower(data,config){
  const project=normalizeSystem(data),c=inspectSystem(project);
  const header={format:'boardlink-power-report/1',title:project.title,scope:powerScope,
    sources:project.boards.map(({id,source})=>({id,sha256:source??null})),
    electrical:{status:c.status,counts:c.counts,codes:c.findings.map(f=>f.code),budgets:c.budgets}};
  if(c.status!=='pass')return {header,blocked:true};
  return {header,blocked:false,...electricalModel(project,connectionGraph(project),config)};
}

function loadResult(l,r){
  const minV=l.sourceV[0]-r.drop.max/1000,maxV=l.sourceV[1]-r.drop.min/1000;
  const lowMarginMv=(minV-l.allowedV[0])*1000,highMarginMv=(l.allowedV[1]-maxV)*1000;
  const marginMv=Math.min(lowMarginMv,highMarginMv);
  const weak=lowMarginMv<=highMarginMv?'low':'high';
  const corner=r.contributions.filter(c=>weak==='low'?c.mv>1e-10:c.mv< -1e-10).map(c=>c.id);
  return {...l,...r,minV,maxV,lowMarginMv,highMarginMv,marginMv,weak,corner,status:bad(marginMv)?'conflict':'pass'};
}
function signalResult(p,r){
  if(!r.connected)return {...p,...r,status:'conflict'};
  // Voltage at the receiver = driver level + VdriverGND - VreceiverGND.
  const highMarginMv=1000*(p.driver.highMin-p.receiver.highMin)+r.offset.min;
  const lowMarginMv=1000*(p.receiver.lowMax-p.driver.lowMax)-r.offset.max;
  const marginMv=Math.min(highMarginMv,lowMarginMv);
  return {...p,...r,highMarginMv,lowMarginMv,marginMv,status:bad(marginMv)?'conflict':'pass'};
}
export function powerCase(model,disconnect=[]){
  need(!model.blocked,'整机电气检查未通过，不能判断线束压降');
  const open=uniqueWires(disconnect,model.edges,'模拟断开'),off=new Set(open);
  const edges=model.edges.filter(e=>!off.has(e.id));
  const r=solveDC(edges,model.loads,model.probes);
  if(r.state==='open')return {state:'open',open,affected:r.open,status:'conflict',
    issues:r.open.map(x=>({id:x.id,code:x.positive&&x.negative?'OPEN_BOTH':x.positive?'OPEN_FEED':'OPEN_RETURN'}))};
  const loads=r.loads.map((row,i)=>loadResult(model.loads[i],row));
  const branches=r.branches.map((row,i)=>{
    const e=edges[i],marginMa=e.maxMa===null?null:e.maxMa-row.peakMa;
    return {...e,...row,marginMa,status:marginMa===null?'unrated':bad(marginMa)?'conflict':'pass'};
  });
  const signals=r.probes.map((row,i)=>signalResult(model.probes[i],row));
  const issues=[];
  for(const l of loads){
    if(bad(l.lowMarginMv))issues.push({id:l.id,code:'UNDERVOLTAGE',marginMv:l.lowMarginMv});
    if(bad(l.highMarginMv))issues.push({id:l.id,code:'OVERVOLTAGE',marginMv:l.highMarginMv});
  }
  for(const b of branches)if(b.status==='conflict')issues.push({id:b.id,code:'CORE_OVERLOAD',marginMa:b.marginMa});
  for(const p of signals){
    if(!p.connected)issues.push({id:p.id,code:'NO_COMMON_REFERENCE'});
    else{
      if(bad(p.highMarginMv))issues.push({id:p.id,code:'LOGIC_HIGH',marginMv:p.highMarginMv});
      if(bad(p.lowMarginMv))issues.push({id:p.id,code:'LOGIC_LOW',marginMv:p.lowMarginMv});
    }
  }
  const contactReview=model.spec?.terminals?reviewContacts(branches):null;
  if(contactReview)issues.push(...contactReview.issues);
  const weakest=loads.reduce((a,b)=>a.marginMv<=b.marginMv?a:b);
  return {state:'solved',open,status:asStatus(issues),loads,signals,branches,issues,lossMw:r.lossMw,
    ...(contactReview?{contactReview}:{}),
    unrated:branches.filter(b=>b.status==='unrated').map(b=>b.id),
    weakest:weakest.id,marginMv:weakest.marginMv,audit:r.audit};
}

export function powerReport(data,config,{open=[],scan=false}={}){
  const model=preparePower(data,config);
  if(model.blocked)return {...model.header,state:'blocked',status:model.header.electrical.status};
  const nominal=powerCase(model),watch=model.spec.watch;
  const ids=scan?model.edges.filter(e=>e.kind==='wire').map(e=>e.id):watch;
  need(ids.length<=128,'逐芯重放最多 128 根，请缩小范围或指定容错目标');
  const trials=ids.map(id=>({id,required:watch.includes(id),...powerCase(model,[id])}));
  const selected=open.length?powerCase(model,open):null;
  const failed=trials.filter(r=>r.required&&r.status==='conflict').map(r=>r.id);
  const status=nominal.status==='conflict'||failed.length||selected?.status==='conflict'?'conflict':'pass';
  return {...model.header,state:'evaluated',status,profile:model.spec,nominal,selected,trials,failed,scan,
    ...(model.spec.terminals?{contactScope}:{})};
}
