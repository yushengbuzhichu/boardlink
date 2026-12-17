import {inspectSystem} from './system.mjs';
import {matingReview} from './connectors.mjs';
import {keyingInput,checkSeat} from './keying-sites.mjs';
import {eventResult} from './keying-replay.mjs';
import {solveKeyGraph} from './keying-plan.mjs';

export const keyScope='仅核对清单所列板座、线壳、孔序与可达范围。已装型号、线束伸展、锁定、外径及工艺须实物确认。异键依据限同系列同针数的厂商图纸。换型建议不代表已更改 PCB、完成试插、载流验证或取得上电许可。';
const level=states=>states.includes('conflict')?'conflict':states.includes('pending')?'pending':'pass';
const sameSelectableGroup=(a,b)=>a.board.mate===b.board.mate||
  !!a.board.group&&a.board.group===b.board.group&&a.board.count===b.board.count;
const compact=t=>({family:t.family,model:t.model,mate:t.mate,key:t.key??null,color:t.color??null,source:t.source,
  pin1:t.pin1,wireCheck:t.wireCheck,count:t.count,group:t.group??null});
const siteRow=s=>({port:s.port,plug:s.endpoint.plug,board:compact(s.board),housing:s.plug.mate,
  fits:s.fits,permitted:s.permitted,options:s.choices.map(c=>c.family),reach:s.reach,locked:s.lockBoard||s.lockPlug});

function inspect(ctx,{simulate=true}={}){
  const {seats,project}=ctx;
  const base=inspectSystem(project);
  const intended=seats.every(s=>s.fits),mismatched=seats.filter(t=>!t.fits).map(t=>t.port);
  const restricted=seats.filter(t=>!t.permitted).map(t=>t.port);
  const wirePending=seats.filter(t=>t.board.wireCheck!=='dimensions-checked').map(t=>t.port);
  const limit=simulate&&intended?Math.min(512,Math.floor(1500000/(Object.keys(base.pins).length+base.counts.wires))):0;
  const matrix=[],pairs=[],events=[];
  let eventTotal=0;
  const replay=(a,b,swap)=>{
    const index=eventTotal++;
    if(index>=limit)return null;
    events.push(eventResult(ctx,a,b,swap));
    return index;
  };
  const byPort=new Map(seats.map((t,i)=>[t.port,i]));
  for(const [i,a] of seats.entries())for(const port of a.reach){
    const j=byPort.get(port),b=seats[j],check=matingReview([a.plug,b.board]);
    const relation=check.status==='keyed'?'blocked':check.status==='interchangeable'?'fits':'unknown';
    const event=relation==='fits'?replay(a,b,false):null;
    matrix.push({from:a.port,to:b.port,plug:a.endpoint.plug,relation,event});
  }
  for(const [i,a] of seats.entries())for(let j=i+1;j<seats.length;j++){
    const b=seats[j],ab=a.reach.includes(b.port),ba=b.reach.includes(a.port);
    if(!ab&&!ba)continue;
    const known=sameSelectableGroup(a,b),both=ab&&ba&&a.plug.mate===b.board.mate&&b.plug.mate===a.board.mate;
    const wrong=ab&&a.plug.mate===b.board.mate||ba&&b.plug.mate===a.board.mate;
    pairs.push({i,j,a:a.port,b:b.port,ab,ba,known,wrong,swap:both?replay(a,b,true):null});
  }
  const blocked=matrix.filter(x=>x.relation==='blocked').length,unknown=matrix.filter(x=>x.relation==='unknown').length;
  const risks=matrix.length-blocked-unknown;
  const status=level([base.status,risks||mismatched.length||restricted.length?'conflict':'pass',
    unknown||wirePending.length?'pending':'pass']);
  return {status,seats:seats.map(siteRow),mismatched,restricted,wirePending,excluded:ctx.excluded,
    electrical:{status:base.status,counts:base.counts,assumesIntended:true},matrix,pairs,events,
    counts:{seats:seats.length,excluded:ctx.excluded.length,reachable:matrix.length,blocked,risks,unknown,
      riskPairs:pairs.filter(p=>p.wrong).length,events:eventTotal,replayed:events.length}};
}

function choiceOf(ctx,indices){
  const changes=[],seats=ctx.seats.map((s,i)=>{
    const desired=s.choices[indices[i]],original=ctx.profile.seats[i];
    if(desired.parts)changes.push({port:s.port,plug:s.endpoint.plug,oldModel:s.board.model,newModel:desired.model,
      oldHousing:s.plug.mate,newHousing:desired.key,boardChange:s.board.model!==desired.model,
      plugChange:s.plug.mate!==desired.key,cost:desired.cost,parts:desired.parts});
    return {...original,family:desired.family,housing:desired.key};
  });
  return {profile:{...ctx.profile,seats},changes};
}

export function assessKeying(project,profile,{models,budget,limit=6}={}){
  const ctx=keyingInput(project,profile,{models}),before=inspect(ctx);
  const edges=before.pairs.filter(p=>p.known).map(p=>[p.i,p.j]);
  const result=solveKeyGraph(ctx.seats.map(t=>t.choices),edges,{budget,limit});
  const {witnesses,...search}=result;
  const choices=witnesses.map((indices,index)=>{
    const v=choiceOf(ctx,indices),target=keyingInput(ctx.project,v.profile),after=inspect(target,{simulate:false});
    checkSeat(!after.mismatched.length&&!after.restricted.length&&after.counts.riskPairs===result.minimumPairs,'键位重放与约束不符');
    checkSeat(v.changes.reduce((t,x)=>t+x.cost,0)===result.cost&&v.changes.reduce((t,x)=>t+x.parts,0)===result.parts,
      '换件数与目标不符');
    const isolate=after.pairs.filter(p=>p.wrong).map(({a,b,ab,ba})=>({a,b,ab,ba}));
    return {id:index+1,...v,isolate,status:after.status,counts:after.counts};
  });
  const blocks=[];
  if(search.state==='limited')blocks.push('计算预算不足，未给出最优结论。可先缩小联检范围或提高预算。');
  if(search.state==='infeasible')blocks.push('无法同时满足板座、线壳锁定和允许型号。核对 '+search.blocked.map(i=>ctx.seats[i].port).join('、'));
  if(search.state==='separation')blocks.push('仅靠换键无法全部隔离。已知配对中至少还需隔离 '+search.minimumPairs+' 对板座，再按新可达条件复查。');
  if(before.counts.unknown)blocks.push('存在缺少防互插证据的配对，不能根据料号差异推断物理互斥。');
  if(before.wirePending.length)blocks.push('压接件、线规或绝缘外径尚未核实。');
  if(before.electrical.status!=='pass')blocks.push('预期接法未通过整机电气复查，变更机械键不能修正线序。');
  if(search.count&&BigInt(search.count)>1n)blocks.push('存在并列最优方案，须明确选择后重新核对。');
  const ready=!!choices[0]?.changes.length&&!blocks.length&&choices[0].status==='pass';
  const status=level([before.status,search.state==='limited'?'pending':'pass']);
  return {format:'boardlink-keying-review/1',title:ctx.profile.title,scope:keyScope,status,project:ctx.project,
    profile:ctx.profile,current:before,search:{...search,choices,ready,blocks},applied:false};
}

export function adoptKeying(report,id){
  // Recompute from the starting data. Do not trust a serialized plan,
  // requested replacement cost, or externally supplied pass flag.
  const original=assessKeying(report.project,report.profile,{budget:report.search?.plan?.budget,limit:16});
  const option=original.search.choices.find(x=>x.id===id);
  checkSeat(option&&option.changes.length&&option.status==='pass'&&!option.isolate.length,
    '不能采用该方案，须先解决未核实项、隔离限制或电气冲突');
  const checked=assessKeying(original.project,option.profile,{budget:original.search.plan.budget});
  checkSeat(checked.status==='pass'&&checked.search.parts===0&&checked.search.minimumPairs===0,'目标选型复核未通过');
  return {...original,status:checked.status,applied:true,selected:id,before:original.current,
    current:checked.current,originalProfile:original.profile,profile:checked.profile};
}
