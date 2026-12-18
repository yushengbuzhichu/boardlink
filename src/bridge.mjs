import {inspect,SCHEMA,normalizeProject} from './engine.mjs';
import {mapFormat,mapContacts,pinMap} from './pin-map.mjs';
import {inspectMappedAdapter} from './adapter.mjs';
import {verifyInspection} from './inspection.mjs';

const must=(value,text)=>{if(!value)throw Error(text);};
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const label=p=>p.name+' / '+p.ref;
function physicalCount(port){
  const n=port.pins.length;
  must(n>=2&&n<=16,port.ref+' 有 '+n+' 针，自动出板支持每端 2 至 16 针');
  const nums=new Set(port.pins.map(p=>p.number));
  for(let i=1;i<=n;i++)must(nums.has(String(i)),port.ref+' 需按实体孔位从 1 连续编号，不能把列表序号当作针号');
  return n;
}
function validTarget(data){
  must(data?.schema===SCHEMA,'请选择已经复查通过的两块板');
  const {project,current}=inspect(data);
  must(current.status==='pass','双板目标仍有冲突或待确认项，请先确定端口、额定值和接法');
  must(current.totals.connected>0,'双板没有需要布线的连接');
  return {project,current,inputs:physicalCount(project.left),outputs:physicalCount(project.right)};
}
function relation(project,inputs,outputs){
  const order=Array(inputs).fill(null);
  for(const w of project.wires)if(w.a!==null&&w.b!==null)order[Number(w.a)-1]=Number(w.b);
  return pinMap({format:mapFormat,outputs,order});
}
/** The source of a bridge is a verified two-board target. The first contact
 * can be reached directly from A, or by following an existing passive cable.
 * A cable output that carries an unused A signal must end on an isolated pad. */
export function bridgeRequest(data,lead){
  const {project,current,inputs,outputs}=validTarget(data);
  const target=relation(project,inputs,outputs);
  const cable=lead?pinMap(lead.map):null;
  if(cable)must(cable.order.length===inputs,'成品线 A 端孔数与主板不符');
  const order=Array(cable?.outputs??inputs).fill(null),paths=[];
  for(const {from,to} of mapContacts(target).pairs){
    const entry=cable?cable.order[from-1]:from;
    must(entry!==null,'现有线束没有引出 A.'+from+'，无源板不能补齐断芯或缺线');
    const w=project.wires.find(w=>w.a===String(from));
    order[entry-1]=to;
    paths.push({core:w.id,a:w.a,adapterIn:String(entry),adapterOut:String(to),b:String(to),
      sourceNet:project.left.pins.find(p=>p.number===w.a).net,targetNet:project.right.pins.find(p=>p.number===w.b).net});
  }
  const {map,spares}=mapContacts({format:mapFormat,order,outputs});
  const mode=cable?'retained':'direct';
  return {format:'boardlink-bridge/1',mode,title:project.title,original:project,harness:'AB',
    from:label(project.left),to:label(project.right),map,order:map.order,spares,paths,
    ...(cable?{lead:{map:cable,source:lead.source}}:{}),
    before:lead?.before??{status:current.status,counts:current.totals},
    search:{method:cable?'compose':'confirmed',target},
    note:cable?'按 A 端到线束出口的实际孔位计算。成品线保持原样，J52 与 B 端同号相接。':
      '按已确认的两板接法出板。A 端与 J51、J52 与 B 端均按相同孔号连接。'};
}

export function inspectionBarrier(record){
  const r=record.result;
  if(record.project.schema!==SCHEMA)return '仅能从双板验收档案生成，整机封胶线请从整机页求解';
  if(record.design!=='pass')return '目标装配未通过，请先核对两块板';
  if(!r.consistent||!r.complete||r.groups.some(g=>!['ok','spare','cross'].includes(g.kind)))
    return '读数不完整、矛盾或存在孤立、预留孔误接、同端互通、桥接，不能靠换序板修复';
  if(!r.wrong.length)return '线序已符合图纸，无需另加换序板';
  if(record.populated&&(record.project.left.pins.length+record.project.right.pins.length>2*r.groups.length))
    return '有未纳入检查的预留孔，请按全孔范围重新核对';
  if(record.trend.changed.length)return '同一根线的读数发生过变化，请先排查接触和夹具，建立独立稳定的记录';
  return null;
}
export async function retainedRequest(input){
  const {plan,record}=await verifyInspection(input);
  const barrier=inspectionBarrier(record);
  must(!barrier,barrier);
  must(!plan.excluded.length,'有未纳入检查的预留孔，请按全孔范围重新核对');
  const {project,inputs,outputs}=validTarget(plan.project);
  const order=Array(inputs).fill(null);
  for(const g of record.result.groups)if(g.kind!=='spare'){
    const [a,b]=g.points;must(a.startsWith('A.')&&b.startsWith('B.'),'记录不是跨端一对一接法');
    order[Number(a.slice(2))-1]=Number(b.slice(2));
  }
  const actual=normalizeProject({...project,wires:project.wires.map(w=>w.a===null||w.b===null?w:
    {...w,b:String(order[Number(w.a)-1])})});
  const {current}=inspect(actual);
  must(record.result.installed.status===current.status,'按实际孔位复算与验收回放不符');
  const source={type:'inspection',origin:record.origin,unit:record.unit,reference:record.reference,
    round:record.rounds.length,readingsHash:record.rounds.at(-1).sha256};
  return bridgeRequest(project,{map:{format:mapFormat,order,outputs},source,before:{status:current.status,counts:current.totals}});
}

/** Trace the original A pins through the observed networks coming back from
 * the editor. Directly compare the composed map with the approved drawing as
 * a second criterion, even if two GND contacts are electrically equivalent. */
export function verifyBridge(request,record){
  const fresh=bridgeRequest(request.original,request.lead);
  must(equal(fresh.map,request.map)&&equal(fresh.paths,request.paths)&&fresh.mode===request.mode,
    '目标或成品线孔位变化，请重新生成');
  const read=inspectMappedAdapter(record,fresh.map);
  const {original,lead}=fresh;
  const paths=fresh.paths.map(p=>{
    const from=lead?String(lead.map.order[Number(p.a)-1]):p.a;
    const t=read.order.find(t=>t.from===from);
    must(t&&t.to===p.b,'实际转接未恢复指定针序 · A.'+p.a);
    return {...p,adapterIn:t.from,adapterOut:t.to,b:t.to,net:t.net};
  });
  const effective=normalizeProject({...original,wires:original.wires.map(w=>{
    const p=paths.find(p=>p.core===w.id);
    return p?{...w,b:p.b}:w;
  })});
  must(equal(original.wires,effective.wires),'串接后与目标图纸不同');
  const {current}=inspect(effective);
  must(current.status==='pass'&&current.totals.connected===paths.length,'串接后双板电气复核未通过');
  return {kind:'pair',original,paths,effective,current,adapter:record.id};
}
