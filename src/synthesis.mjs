import {SCHEMA,inspect,normalizeProject,suggest} from './engine.mjs';
import {inspectSystem,normalizeSystem} from './system.mjs';
import {adapterTarget,inspectAdapter,insertAdapter} from './adapter.mjs';
import {pinOrder} from './layout.mjs';

export const designScope='两端单列通孔端子，针 1 方向由选型指定，自顶层观察。仅解决无源一对一换序，机械配合、插头朝向、料号、键位、载流、温升、回流和信号完整性需工程复核。';
const counts=current=>current.counts??current.totals;
const identity=keys=>keys.every((k,i)=>k===i+1);
function complete(a,b,wires){
  if(a.length!==wires.length||b.length!==wires.length||wires.some(w=>w.a===null||w.b===null))
    throw Error('仅支持两端满接的等针数线束。无法用无源换序补齐断芯或改变针数。');
  pinOrder(wires.map(w=>w.b));
  if(a.some(p=>!p.net)||b.some(p=>!p.net))throw Error('接口网络没有完整标注');
}
export function designRequest(data,harness){
  let original,before,order,search,from,to;
  if(data.schema===SCHEMA){
    if(harness&&harness!=='AB')throw Error('双板装配只有 AB 线束');
    harness='AB';original=normalizeProject(data);
    const {left,right,wires}=original;
    from=left.name+'/'+left.ref;to=right.name+'/'+right.ref;
    complete(left.pins,right.pins,wires);
    before=inspect(original).current;
    if(before.status==='pass')throw Error('原装已经通过，无需生成转接板');
    // An adapter changes the path beyond the connector, never the locked
    // physical wire. Ignore movement locks only on this virtual mapping.
    const target=suggest({...original,wires:wires.map(w=>({...w,locked:false}))});
    if(!target)throw Error('缺少唯一且完整的双板映射。请检查接口声明、电压范围和并列通道。');
    order=Array(wires.length);
    for(const [i,row] of wires.entries())order[Number(row.b)-1]=target.wires[i].b;
    search={method:'matching',feasible:1,bestCount:1,minChanges:target.changed.length,equivalent:true};
  }else{
    original=normalizeSystem(data);
    const h=original.harnesses.find(h=>h.id===harness);
    if(!h||h.kind==='mating')throw Error('请选择待适配的实际线束');
    from=h.from;to=h.to;
    const pins=key=>{
      const [id,ref]=key.split('/');
      return original.boards.find(b=>b.id===id).ports.find(p=>p.ref===ref).pins;
    };
    complete(pins(from),pins(to),h.wires);
    before=inspectSystem(original);
    if(before.status==='pass')throw Error('原装已经通过，无需生成转接板');
    const {pairs,...result}=adapterTarget(original,harness);search=result;
    if(!pairs)throw Error('换序不能消除整机所有冲突和待确认项，请复核电压、负载及其余线束');
    if(!search.equivalent)throw Error('可行接法会连接不同的功能网络，请先核对线芯 '+search.uncertain.join('、')+' 的通道声明');
    if(search.bestCount!==1)throw Error('存在多组最少换序方案，需先确认针位');
    order=pairs.map(p=>p.to);
  }
  order=pinOrder(order);
  if(identity(order))throw Error('无需改变针序');
  return {format:'boardlink-synthesis/1',title:original.title,harness,from,to,order,search,
    before:{status:before.status,counts:counts(before)},original,scope:designScope};
}

/** Recalculate the transfer from native netlists and the original assembly.
 * In pair mode the effective endpoint relation is for electrical evaluation
 * only; no repinning of the original cable is implied. */
export function verifyInsertion(request,record){
  const fresh=designRequest(request.original,request.harness);
  if(JSON.stringify(request.order)!==JSON.stringify(fresh.order))throw Error('输入条件变化，目标映射已失效');
  const m=inspectAdapter(record);
  if(m.input!=='J51'||m.output!=='J52'||m.order.length!==fresh.order.length||
      m.order.some((p,i)=>p.from!==String(i+1)||p.to!==String(fresh.order[i])))throw Error('专业版实际读出的转接关系与目标不符');
  const {original,harness}=fresh;
  if(original.schema!==SCHEMA){
    const result=insertAdapter(original,harness,record);
    if(result.current.status!=='pass')throw Error('插入转接板后整机复核未通过');
    return {kind:'system',...result};
  }
  const paths=original.wires.map(w=>{
    const t=m.order[Number(w.b)-1];
    return {core:w.id,a:w.a,adapterIn:w.b,adapterOut:t.to,b:t.to,net:t.net};
  });
  const effective=normalizeProject({...original,wires:original.wires.map((w,i)=>({...w,b:paths[i].b}))});
  const current=inspect(effective).current;
  if(current.status!=='pass')throw Error('串接实际转接关系后双板复核未通过');
  return {kind:'pair',original,paths,effective,current,adapter:m.id};
}
