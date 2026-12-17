import {normalizeSystem,cablesOf} from './system.mjs';
import {terminal,connectorOptions} from './connectors.mjs';
import {record,clean} from './netlist.mjs';

export const keyingSchema='boardlink-keying/1';
export const checkSeat=(ok,msg)=>{if(!ok)throw Error('防错座 · '+msg);};
const fields=(v,names,label)=>{
  checkSeat(record(v),label+' 需要对象');
  for(const k of Object.keys(v))checkSeat(names.includes(k),label+' 未知字段 '+k);
};
const list=(xs,values,label)=>{
  checkSeat(Array.isArray(xs)&&xs.length<=values.length&&xs.every(v=>values.includes(v))&&new Set(xs).size===xs.length,
    label+' 有未知或重复项');
  return xs.slice();
};
const price=(v,label)=>{
  checkSeat(v===undefined||Number.isInteger(v)&&v>=0&&v<=1000000,label+' 必须为 0–1000000 的整数');
  return v??1;
};
const lock=v=>{
  checkSeat(v===undefined||typeof v==='boolean','锁定状态须为布尔值');
  return v===true;
};
export function socketSpec(port,n,choice){
  try{
    const spec=terminal('J51',n,choice);
    return {...spec,ref:port};
  }catch(e){throw Error('防错座 · '+e.message.replace(/^J51/,port));}
}

export function cableEnds(project){
  const ports=new Map(project.boards.flatMap(b=>b.ports.map(p=>[b.id+'/'+p.ref,p.pins.map(t=>t.number)])));
  return cablesOf(project).flatMap(h=>['from','to'].map(side=>{
    const port=h[side],pins=ports.get(port);
    return {port,cable:h.id,side,plug:h.id+':'+(side==='from'?'A':'B'),pins};
  }));
}

export function identifySeat(port,n,model){
  const found=connectorOptions(n).filter(f=>f.kind==='crimp').map(f=>socketSpec(port,n,{family:f.id})).find(s=>s.model===model);
  checkSeat(found,port+' 的板座型号未收录或针数不符，请核实电气针脚与板端料号');
  return found;
}

export function keyingInput(input,config,{models}={}){
  const project=normalizeSystem(input),ends=cableEnds(project);
  fields(config,['schema','title','seats'],'配对清单');
  checkSeat(config.schema===keyingSchema&&Array.isArray(config.seats)&&config.seats.length>=2&&config.seats.length<=64,
    '需要 '+keyingSchema+' 格式、2–64 个板座');
  const ports=config.seats.map(s=>s?.port);
  checkSeat(new Set(ports).size===ports.length,'同一板座不能重复声明');
  const seats=config.seats.map(raw=>{
    fields(raw,['port','family','pin1','contact','awg','od','housing','reach','cavities','allowed','lockBoard','lockPlug','boardCost','plugCost'],'板座');
    const port=raw.port,endpoint=ends.find(t=>t.port===port);
    checkSeat(endpoint&&typeof port==='string','请选择真实线束占用的接口 '+String(port));
    const {pins}=endpoint,n=pins.length;
    checkSeat(n>=2&&n<=16,port+' 针数不在已收录的板座范围内');
    const cavities=list(raw.cavities??pins.map((_,i)=>String(i+1)),pins,port+' 孔位与板端针号映射');
    checkSeat(cavities.length===n,port+' 需逐孔填写全部针号');
    const reach=list(raw.reach??ports.filter(p=>p!==port),ports.filter(p=>p!==port),port+' 可够到的其他板座');
    const {family,pin1,contact,awg,od}=raw,board=socketSpec(port,n,{family,pin1,contact,awg,od});
    checkSeat(board.kind==='crimp',port+' 需选用有配套线壳的压接系列，排针或螺钉端子须另查');
    if(models)checkSeat(Object.hasOwn(models,port)&&board.model===models[port],port+' 声明板座与原理图料号不一致');
    const options=board.group?connectorOptions(n).filter(f=>f.group===board.group).map(f=>
      socketSpec(port,n,{...board.choice,family:f.id})):[board];
    const plug=options.find(t=>t.mate===raw.housing);
    checkSeat(plug,port+' 请填写本系列相同针数的实际配套线壳料号，未收录的跨系列配对须人工核对');
    const allowed=raw.allowed===undefined?options.map(t=>t.family):list(raw.allowed,options.map(t=>t.family),port+' 允许系列与键位');
    checkSeat(allowed.length,port+' 至少保留一个允许型号');
    const boardCost=price(raw.boardCost,'板座变更成本'),plugCost=price(raw.plugCost,'线壳变更成本');
    const lockBoard=lock(raw.lockBoard),lockPlug=lock(raw.lockPlug);
    const choices=options.filter(t=>allowed.includes(t.family)&&(!lockBoard||t.family===board.family)&&(!lockPlug||t.mate===plug.mate)).map(t=>{
      const a=t.family!==board.family,b=t.mate!==plug.mate;
      return {key:t.mate,cost:(a?boardCost:0)+(b?plugCost:0),parts:Number(a)+Number(b),family:t.family,model:t.model};
    }).sort((a,b)=>a.cost-b.cost||a.parts-b.parts||a.family.localeCompare(b.family,'en'));
    return {port,endpoint,cavities,reach,board,plug,allowed,lockBoard,lockPlug,boardCost,plugCost,choices,
      fits:board.mate===plug.mate,permitted:allowed.includes(board.family)};
  });
  const profile={schema:keyingSchema,title:clean(config.title??'线束防错座核对','防错座标题',120),seats:seats.map(s=>({
    port:s.port,...s.board.choice,housing:s.plug.mate,reach:s.reach,cavities:s.cavities,allowed:s.allowed,
    lockBoard:s.lockBoard,lockPlug:s.lockPlug,boardCost:s.boardCost,plugCost:s.plugCost}))};
  return {project,profile,seats,excluded:ends.map(t=>t.port).filter(p=>!ports.includes(p))};
}
