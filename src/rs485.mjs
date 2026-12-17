import {bindBus,legLabels,transport} from './rs485-source.mjs';
import {inspectSystem,traceSystem} from './system.mjs';

export const busScope='受检范围为无源双线直通干线，每站一个显式收发器，端点并联电阻。线缆长度、双绞关系、装配状态与供电能力由用户声明。未计隔离、偏置、分裂或交流终端、寄生路径、共模、反射、时序和协议。不代表实物通信或上电许可。';
const leg=(port,k)=>port.pins.filter(t=>t.leg===k);
const unit=port=>port.split('/')[0];
const addUp=rows=>rows.reduce((s,c)=>s+c.lengthM,0);
const slug=pin=>pin?pin.number:'—';
const status=issues=>issues.some(t=>t.level==='conflict')?'conflict':issues.length?'pending':'pass';

function trunk(b,issue){
  const ids=b.nodes.map(n=>n.id);
  const adj=new Map(ids.map(k=>[k,[]]));
  for(const cable of b.cables){
    const a=unit(cable.from),z=unit(cable.to);
    adj.get(a).push({id:z,cable});adj.get(z).push({id:a,cable});
    if(a===z)issue('LOOPBACK',cable.id,'同一块板的接口首尾相接，无法作为干线段');
  }
  const ends=[],groups=[],seen=new Set();
  for(const id of ids){
    const degree=adj.get(id).length;
    if(degree===1)ends.push(id);
    if(degree===0)issue('ISOLATED',id,'此站没有接入主干');
    if(degree>2)issue('BRANCH',id,'连接了 '+degree+' 段电缆，需要核对分支或有源中继');
    if(seen.has(id))continue;
    const block=[id];seen.add(id);
    for(let j=0;j<block.length;j++)for(const n of adj.get(block[j]))if(!seen.has(n.id)){
      seen.add(n.id);block.push(n.id);
    }
    groups.push(block);
  }
  if(groups.length>1)issue('DISCONNECTED','干线','各段只形成 '+groups.length+' 组独立连接');
  const cycles=b.cables.length-ids.length+groups.length;
  if(cycles>0)issue('LOOP','干线','存在 '+cycles+' 个独立环路，无法按线形主干确认终端');
  const linear=groups.length===1&&!cycles&&ends.length===2;
  const path=[],links=[];
  if(linear){
    const source=b.nodes.find(n=>n.board.ports.some(p=>p.pins.some(t=>t.role==='supply')))?.id;
    let here=ends.includes(source)?source:ends[0],previous=null;
    while(here){
      path.push(here);
      const next=adj.get(here).find(q=>q.id!==previous);
      if(!next)break;
      links.push(next.cable.id);previous=here;here=next.id;
    }
  }
  return {linear,ends,path,links,groups,cycles,lengthM:addUp(b.cables),degree:Object.fromEntries(ids.map(id=>[id,adj.get(id).length]))};
}

function inspectSegment(b,cable,issue){
  const {id,from,to}=cable,A=b.ports.get(from),B=b.ports.get(to);
  const rows=cable.wires.map(w=>{
    const a=A.pins.find(t=>t.number===w.a),z=B.pins.find(t=>t.number===w.b);
    return {...w,source:a.leg,destination:z?.leg??null,aNet:a.net,bNet:z?.net??null,
      compatible:!!z&&transport(a.leg,z.leg)};
  });
  const data=rows.filter(r=>['p','n'].includes(r.source));
  const cross=data.length===2&&data.every(w=>['p','n'].includes(w.destination)&&w.destination!==w.source);
  const switched=rows.filter(r=>!r.compatible&&r.destination!==null&&r.destination!=='other'&&r.source!=='other');
  if(cross)issue('CROSSED',id,'两条差分芯正负对调，核对 '+from+' 与 '+to+' 的收发器真值表','conflict',data.map(w=>id+':'+w.id));
  for(const r of switched)if(!cross||!data.includes(r))issue('MISWIRE',id+':'+r.id,
    from+'.'+r.a+' '+legLabels[r.source]+' 接入 '+to+'.'+r.b+' '+legLabels[r.destination],'conflict',[id+':'+r.id]);
  if(rows.some(r=>r.b===null)||A.pins.length!==rows.length||B.pins.length!==rows.length)
    issue('INCOMPLETE',id,'此段有空位或断芯，换序不能补齐缺失的连接');
  if(!rows.some(w=>w.source==='g'&&w.destination==='g'))issue('NO_COMMON',id,'没有直通的公共参考线');
  let pairState='unknown',pair=null;
  if(data.length===2&&data.every(w=>w.pair)){
    if(data[0].pair!==data[1].pair){
      pairState='split';issue('SPLIT_PAIR',id,'差分正、负端分别在线对 '+data[0].pair+' 和 '+data[1].pair+'，通断检查可能仍然正常');
    }else if(rows.filter(w=>w.pair===data[0].pair).length!==2){
      pairState='ambiguous';issue('PAIR_SIZE',id,'数据对编号对应的线芯数不为 2');
    }else {pairState='paired';pair=data[0].pair;}
  }else issue('PAIR_UNKNOWN',id,'没有完整的双绞对编号，无法从网表推断实际绞合','pending');
  if(pair&&cable.dataPairs&&!cable.dataPairs.includes(pair))
    issue('PAIR_GRADE',id,'当前使用的 '+pair+' 未列入已核对的数据线对');
  for(const w of rows)if(w.allowed&&(!w.allowed.includes(w.source)||w.destination&&!w.allowed.includes(w.destination)))
    issue('CORE_ROLE',id+':'+w.id,'线芯用途超出已声明范围，请复核线径和用途','conflict',[id+':'+w.id]);
  const polarity=cross?'reversed':data.length===2&&data.every(w=>w.compatible)?'straight':'unknown';
  return {id,from,to,lengthM:cable.lengthM,loopOhm:cable.loopOhm,dataPairs:cable.dataPairs,rows,pair,pairState,polarity};
}

function termination(b,topology,issue){
  const active=b.bridges.filter(t=>t.fitted),unknown=active.filter(t=>t.ohm===null);
  const known=active.filter(t=>t.ohm!==null),zero=known.some(t=>t.ohm===0);
  const within=x=>Math.abs(x-b.impedanceOhm)<=b.impedanceOhm*b.tolerancePct/100+1e-10;
  const rows=b.nodes.map(n=>{
    const at=known.filter(t=>t.station===n.id),maybe=unknown.filter(t=>t.station===n.id);
    const required=topology.linear?topology.ends.includes(n.id):null;
    if(required&&at.length===0&&maybe.length===0)issue('TERM_MISSING',n.id,'主干端点缺少并联终端，请核对未装元件或外接终端');
    if(required===false&&at.length)issue('TERM_INSIDE',n.id,'中间站存在跨线电阻 '+at.map(t=>t.ref).join('、')+'，应核对其用途和位置');
    if(at.length>1)issue('TERM_MULTIPLE',n.id,'此站有 '+at.length+' 只跨线电阻，可能重复终接');
    for(const v of maybe)issue('TERM_UNKNOWN',n.id+'/'+v.ref,'跨接器件的直流终端作用不明，请查料号、阻值及是否实装','pending');
    for(const v of at)if(!within(v.ohm))issue(v.ohm===0?'TERM_SHORT':'TERM_VALUE',n.id+'/'+v.ref,
      '阻值 '+v.ohm+' Ω，目标 '+b.impedanceOhm+' Ω ±'+b.tolerancePct+'%');
    return {id:n.id,required,known:at,unknown:maybe,omitted:b.bridges.filter(t=>t.station===n.id&&!t.fitted)};
  });
  const equivalentOhm=unknown.length||!known.length?null:zero?0:1/known.reduce((s,t)=>s+1/t.ohm,0);
  return {rows,known:known.length,unknown:unknown.length,impedanceOhm:b.impedanceOhm,tolerancePct:b.tolerancePct,
    equivalentOhm,positionOK:topology.linear&&!unknown.length&&rows.every(t=>t.known.length===Number(t.required)&&t.known.every(v=>within(v.ohm)))};
}

export function inspectBus(config,netlists){
  const b=bindBus(config,netlists),issues=[];
  const issue=(code,at,detail,level='conflict',wires=[])=>issues.push({code,at,level,detail,wires});
  const topology=trunk(b,issue);
  const stations=b.nodes.map(n=>{
    const pins=n.contacts.map(c=>{
      const plus=leg(c,'p'),minus=leg(c,'n'),grounds=leg(c,'g'),other=leg(c,'other');
      if(plus.length!==1||minus.length!==1)issue('PORT_LEGS',c.port,'接口应有且只有一对直达收发器正、负端的针');
      if(!grounds.length)issue('GROUND_PIN',c.port,'无连接至收发器公共地的针脚');
      if(other.length)issue('UNMAPPED',c.port,'存在未识别功能的针 '+other.map(p=>p.number).join('、'),'pending');
      return {port:c.port,model:c.model,positive:slug(plus[0]),negative:slug(minus[0]),common:grounds.map(p=>p.number),
        feed:leg(c,'v').map(p=>p.number)};
    });
    return {id:n.id,name:n.name,chip:n.chip,ports:pins,powerPin:n.powerPin};
  });
  const segments=b.cables.map(h=>inspectSegment(b,h,issue));
  const terms=termination(b,topology,issue);
  const electrical=inspectSystem(b.project);
  const reach=[];
  if(topology.linear){
    const start=topology.path[0];
    let inverted=false,known=true,metres=0;
    for(const [i,k] of topology.path.entries()){
      if(i){
        const link=segments.find(t=>t.id===topology.links[i-1]);
        known&&=link.polarity!=='unknown';metres+=link.lengthM;
        if(link.polarity==='reversed')inverted=!inverted;
      }
      const a=stations.find(t=>t.id===start).ports[0],p=stations.find(t=>t.id===k).ports[0];
      const from=a.port+'.'+a.positive,to=p.port+'.'+(inverted?p.negative:p.positive);
      const trace=known&&a.positive!=='—'&&p.positive!=='—'&&p.negative!=='—'?traceSystem(b.project,from,to):[];
      reach.push({id:k,metres,polarity:trace.length?inverted?'reversed':'straight':'unknown',trace});
    }
  }
  const all=[...issues,...electrical.findings];
  return {format:'boardlink-rs485-report/1',title:b.title,scope:busScope,status:status(all),project:b.project,
    topology,stations,segments,terms,reach,issues,electrical:{status:electrical.status,counts:electrical.counts,
      findings:electrical.findings,budgets:electrical.budgets}};
}
