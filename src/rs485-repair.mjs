import {inspectBus} from './rs485.mjs';
import {check,legLabels} from './rs485-source.mjs';

export const repairScope='仅为断电返工建议。保留线芯、绞对、两端锁定与已声明用途，只在已确认的数据线对中选取正负芯。换位前复核线规、电流、端子适配和插合面。装配建议只改变副本中的实装清单，未改变 PCB、实物或测量记录。';
const compare=(a,b)=>a.moves-b.moves||a.movesA-b.movesA;
const zero=()=>({moves:0,movesA:0,ways:1n,roles:[]});
function retain(bag,key,x){
  const old=bag.get(key);
  if(!old||compare(x,old)<0)bag.set(key,x);
  else if(!compare(x,old))old.ways+=x.ways;
}

// Fix a physical twisted pair and one of its two orientations. For each
// remaining core keep only the cheapest assignments of a given feed count.
// Every contact already serving its required role can stay simultaneously,
// since the old pin assignments are injective at both ends. All other pins
// of the same role form a free pool. This is exact for the stated objective.
function assign(rows,p,n,numV){
  let layer=new Map([[0,zero()]]);
  for(const w of rows){
    const next=new Map();
    const choices=w===p?['p']:w===n?['n']:['g','v'];
    for(const role of choices){
      const a=Number(w.source!==role),b=Number(w.destination!==role);
      if(w.lockA&&a||w.lockB&&b||w.allowed&&!w.allowed.includes(role))continue;
      for(const [v,prev] of layer){
        const count=v+Number(role==='v');if(count>numV)continue;
        retain(next,count,{moves:prev.moves+a+b,movesA:prev.movesA+a,ways:prev.ways,roles:[...prev.roles,role]});
      }
    }
    layer=next;
  }
  return layer.get(numV);
}

function place(rows,roles,side){
  const k=side==='a'?'source':'destination',free=new Map();
  for(const [i,w] of rows.entries())if(w[k]!==roles[i]){
    if(!free.has(w[k]))free.set(w[k],[]);
    free.get(w[k]).push(w[side]);
  }
  return rows.map((w,i)=>w[k]===roles[i]?w[side]:free.get(roles[i]).shift());
}

function cycles(moves){
  const pending=new Map(moves.map(m=>[m.from,m])),out=[];
  while(pending.size){
    const start=pending.keys().next().value,group=[];
    let pin=start;
    do{
      const m=pending.get(pin);
      check(m,'换针循环不完整');
      group.push(m);pending.delete(pin);pin=m.to;
    }while(pin!==start);
    out.push(group);
  }
  return out;
}

export function planSegment(s){
  const {rows,id}=s;
  const count=(key,value)=>rows.filter(w=>w[key]===value).length;
  const blocked=reason=>({id,state:'blocked',reason});
  if(rows.some(w=>w.b===null||w.source==='other'||w.destination==='other'))
    return blocked('存在断芯或用途不明的针，不能靠换位解决');
  if(['source','destination'].some(k=>count(k,'p')!==1||count(k,'n')!==1||!count(k,'g'))||
     count('source','v')!==count('destination','v'))return blocked('端口的差分针、供电针或地针数量不匹配');
  // With no list, keep only the original intact A-side data pair.
  const pairs=s.dataPairs??(s.pairState==='paired'?[s.pair]:[]);
  if(!pairs.length)return blocked('没有可确认的数据线对，请核对实物绞合并声明 dataPairs');
  const result=new Map();let tried=0,feasible=0;
  for(const key of pairs){
    const a=rows.filter(w=>w.pair===key);
    if(a.length!==2)continue;
    for(const [p,n] of [a,[a[1],a[0]]]){
      const x=assign(rows,p,n,count('source','v'));tried++;
      if(!x)continue;
      feasible++;retain(result,0,{...x,pair:key});
    }
  }
  const best=result.get(0);
  if(!best)return {...blocked('已确认的线对、线芯用途或锁定触点使所有方向无解，需复核或更换线束'),tried,feasible};
  const a=place(rows,best.roles,'a'),b=place(rows,best.roles,'b');
  const proposed=rows.map((w,i)=>({id:w.id,a:a[i],b:b[i],role:best.roles[i]}));
  const groups=[];
  for(const side of ['a','b']){
    const moves=rows.flatMap((w,i)=>w[side]===proposed[i][side]?[]:[{
      cable:id,port:side==='a'?s.from:s.to,side:side.toUpperCase(),core:w.id,from:w[side],to:proposed[i][side],
      pair:w.pair,role:best.roles[i],label:legLabels[best.roles[i]]
    }]);
    for(const group of cycles(moves))groups.push(group);
  }
  check(groups.flat().length===best.moves,'换针数复核失败');
  return {id,state:best.moves?'planned':'unchanged',tried,feasible,pair:best.pair,moves:best.moves,
    movesA:best.movesA,roleAssignments:best.ways.toString(),groups,proposed};
}

function population(draft,before,block){
  const actions=[],{impedanceOhm:target,tolerancePct:pct}=before.terms;
  const eligible=t=>t.ohm!==null&&Math.abs(t.ohm-target)<=target*pct/100+1e-10;
  for(const row of before.terms.rows){
    const id=row.id,station=draft.stations.find(t=>t.id===id);
    if(row.unknown.length){block(id,'跨线器件作用不明，不能把它当作可拆终端');continue;}
    const matched=row.known.filter(eligible);
    const keep=row.required?(matched.find(t=>t.kind==='resistor')??matched[0]):null;
    const fit=row.required&&!keep?row.omitted.find(t=>t.kind==='resistor'&&eligible(t)):null;
    if(row.required&&!keep&&!fit){block(id,'没有可复用的合规格终端或预留位，需确认物料及接入方式');continue;}
    for(const t of row.known)if(t!==keep){
      if(t.kind==='external')draft.external=draft.external.filter(x=>!(x.station===id&&x.id===t.ref));
      else station.unfitted=[...(station.unfitted??[]),t.ref];
      actions.push({station:id,ref:t.ref,ohm:t.ohm,action:t.kind==='external'?'unplug':'omit'});
    }
    if(fit){
      station.unfitted=station.unfitted.filter(x=>x!==fit.ref);
      actions.push({station:id,ref:fit.ref,ohm:fit.ohm,action:'populate'});
    }
  }
  return actions;
}

export function repairBus(config,netlists){
  const before=inspectBus(config,netlists),draft=structuredClone(config);
  const blocks=[],block=(at,detail)=>blocks.push({at,detail});
  const base={format:'boardlink-rs485-plan/1',scope:repairScope,before:before.status,blocks};
  const stop=()=>({...base,state:'blocked',proposed:null,verified:null,segments:[],actions:[],groups:[],moves:null});
  if(!before.topology.linear)block('主干','需先处理环路、分支或断开的站点');
  for(const i of before.issues)if(['PORT_LEGS','GROUND_PIN','UNMAPPED','INCOMPLETE'].includes(i.code))block(i.at,i.detail);
  if(blocks.length)return stop();
  const segments=before.segments.map(planSegment);
  for(const t of segments)if(t.state==='blocked')block(t.id,t.reason);
  const actions=population(draft,before,block);
  if(blocks.length)return stop();
  for(const [i,h] of draft.cables.entries())for(const [j,w] of h.wires.entries()){
    const q=segments[i].proposed[j],source=before.segments[i].rows[j];
    check(q.id===source.id&&(!source.lockA||source.a===q.a)&&(!source.lockB||source.b===q.b),'不允许移动锁定的触点');
    w.a=q.a;w.b=q.b;
  }
  const after=inspectBus(draft,netlists);
  if(after.status!=='pass'){
    for(const f of after.issues)block(f.at,f.detail);
    for(const f of after.electrical.findings)block(f.path[0]?.pin??'整机',f.detail);
    return stop();
  }
  const groups=segments.flatMap(t=>t.groups),moves=groups.flat().length;
  return {...base,state:moves||actions.length?'planned':'unchanged',segments,actions,groups,moves,
    movesA:segments.reduce((n,x)=>n+x.movesA,0),roleAssignments:segments.reduce((n,x)=>n*BigInt(x.roleAssignments),1n).toString(),
    proposed:draft,verified:after};
}
