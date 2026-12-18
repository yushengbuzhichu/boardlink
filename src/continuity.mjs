import {sourceView,continuity,unusedContacts,recordHash} from './repair.mjs';

export const continuityNotice='只测完全断电、两端均已从设备拔下、内部没有电子元件的无源一对一线束。按模壳标记确认孔号和测量方向。无探测条件时保留未测，切勿把空白当作断开。';
const pointName=p=>p.side+'.'+p.pin;
const pairKey=(a,b)=>a<b?a*128+b:b*128+a;
export async function incomingPlan(data,harness,{populated=false}={}){
  if(typeof populated!=='boolean')throw Error('请确认是否仅测已接触点');
  const v=sourceView(data,harness);
  if(Math.max(v.a.length,v.b.length)>64)throw Error('成品线验收支持每端 1 至 64 个孔位');
  const rows=v.wires.filter(w=>w.a!=null&&w.b!=null).map(w=>({core:w.id,a:w.a,target:w.b,locked:!!w.locked}));
  if(!rows.length)throw Error('请选择至少有一芯两端接通的目标接法');
  const all=new Map();
  for(const [side,pins] of [['A',v.a],['B',v.b]])for(const p of pins)all.set(side+'.'+p.number,p);
  for(const w of v.wires)if(w.a!==null&&!all.has('A.'+w.a)||w.b!==null&&!all.has('B.'+w.b))
    throw Error('接线引用了已移除的针号，请先核对两块板的版本');
  const unused=unusedContacts(v,rows);
  const included=populated?[]:unused;
  const points=[...rows.map(w=>'A.'+w.a),...rows.map(w=>'B.'+w.target),...included.map(pointName)].map((id,i)=>
    ({id,side:id[0],pin:id.slice(2),net:all.get(id).net,role:all.get(id).role,spare:i>=2*rows.length}));
  const index=new Map(points.map((p,i)=>[p.id,i]));
  const tests=continuity(rows,included).map(t=>({...t,i:index.get(t.p),j:index.get(t.q)}));
  const reps=new Set([...rows.map(w=>'A.'+w.a),...included.map(pointName)]);
  const screen=tests.filter(t=>t.connected||reps.has(t.p)&&reps.has(t.q)).map(t=>t.seq);
  const form={format:'boardlink-incoming/1',project:v.project,harness:v.harness,populated};
  const sha256=await recordHash(form);
  return {...form,sha256,reference:'IQ-'+sha256.slice(0,20).toUpperCase(),from:v.from,to:v.to,
    title:v.project.title,design:v.status,designConflicts:v.conflicts,points,rows,tests,screen,
    excluded:populated?unused.map(pointName):[],notice:continuityNotice};
}

export function checkBits(plan,bits){
  if(typeof bits!=='string'||bits.length!==plan.tests.length||/[^01?]/.test(bits))throw Error('读数必须与当前表格的所有测点逐行对应，未测请用 ?');
  return bits;
}
export const blankReadings=plan=>'?'.repeat(plan.tests.length);
const groupType=(ids,points,expected)=>{
  if(ids.length===1)return points[ids[0]].spare?'spare':'isolated';
  if(ids.length>2)return 'bridge';
  if(ids.some(i=>points[i].spare))return 'spareLinked';
  if(points[ids[0]].side===points[ids[1]].side)return 'sameSide';
  return expected.has(pairKey(...ids))?'ok':'cross';
};
export const groupNames={spare:'预留孔独立',isolated:'应接触点孤立',bridge:'多点连通',spareLinked:'预留孔误接',
  sameSide:'同端互通',ok:'按图连通',cross:'跨端错位'};

// Stable DC continuity is an equivalence relation. Even a partial sequence
// has a consistent completion exactly when no observed open lies inside a
// connected component. Never synthesize measurements from that completion.
export function analyzeReadings(plan,bits){
  checkBits(plan,bits);
  const {tests,points}=plan,n=points.length,adj=points.map(()=>[]),missing=[],wrong=[];
  const expected=new Set(),direct=new Map();
  for(const t of tests){
    const value=bits[t.seq-1];
    if(t.connected)expected.add(pairKey(t.i,t.j));
    if(value==='?'){missing.push(t.seq);continue;}
    if((value==='1')!==t.connected)wrong.push(t.seq);
    if(value==='1'){
      adj[t.i].push([t.j,t.seq]);adj[t.j].push([t.i,t.seq]);
      direct.set(pairKey(t.i,t.j),t.seq);
    }
  }
  const component=new Int32Array(n).fill(-1),sets=[];
  for(let i=0;i<n;i++)if(component[i]===-1){
    const id=sets.length,queue=[i];component[i]=id;
    for(let k=0;k<queue.length;k++)for(const [j] of adj[queue[k]])if(component[j]===-1){
      component[j]=id;queue.push(j);
    }
    sets.push(queue.sort((a,b)=>a-b));
  }
  // One shortest-path tree per start point is sufficient even for dense
  // inconsistent data. Save actual row numbers, including the open chord.
  const trees=new Map();
  function shortest(i,j){
    if(!trees.has(i)){
      const path=Array(n),queue=[i];path[i]=[];
      for(let k=0;k<queue.length;k++)for(const [next,seq] of adj[queue[k]])if(!path[next]){
        path[next]=[...path[queue[k]],seq];queue.push(next);
      }
      trees.set(i,path);
    }
    return trees.get(i)[j];
  }
  const blocked=new Set(),cycles=[],recheck=new Map();
  for(const t of tests)if(bits[t.seq-1]==='0'){
    const i=component[t.i],j=component[t.j];
    if(i!==j){blocked.add(pairKey(i,j));continue;}
    const chain=shortest(t.i,t.j);
    cycles.push({open:t.seq,chain});
    for(const seq of [t.seq,...chain])recheck.set(seq,(recheck.get(seq)??0)+1);
  }
  cycles.sort((a,b)=>a.chain.length-b.chain.length||a.open-b.open);
  const revisit=[...recheck].map(([seq,count])=>({seq,count})).sort((a,b)=>b.count-a.count||a.seq-b.seq);
  const unknown=[],implied=[];
  for(const seq of missing){
    const t=tests[seq-1],a=component[t.i],b=component[t.j];
    if(a===b||blocked.has(pairKey(a,b)))implied.push(seq);else unknown.push(seq);
  }
  const consistent=!cycles.length,complete=!missing.length,exact=consistent&&complete;
  const screenMissing=plan.screen.filter(seq=>bits[seq-1]==='?');
  const coverage=consistent&&!wrong.length&&!unknown.length;
  const firstUnknown=unknown.find(seq=>tests[seq-1].connected)??unknown[0];
  const next=revisit[0]?.seq??firstUnknown??missing[0]??null;
  const result={total:tests.length,measured:tests.length-missing.length,missing,wrong,complete,consistent,
    status:!consistent||wrong.length?'conflict':complete?'pass':'pending',
    state:!consistent?'inconsistent':wrong.length?complete?'different':'deviation':complete?'match':coverage?'screened':'pending',
    screen:{size:plan.screen.length,missing:screenMissing,covered:coverage,inferred:consistent?implied.length:0},
    next,cycles,revisit,unknown:consistent?unknown.length:null,groups:[],openPairs:[]};
  if(!exact)return result;
  result.groups=sets.map(ids=>({kind:groupType(ids,points,expected),points:ids.map(i=>points[i].id),
    rows:ids.slice(1).map(j=>direct.get(pairKey(ids[0],j)))}));
  result.openPairs=tests.filter(t=>t.connected&&sets[component[t.i]].length===1&&sets[component[t.j]].length===1).map(t=>t.seq);
  return result;
}

// Demonstrations use separate case identifiers in every exported sheet.
export const scenarios=Object.freeze({intact:'按图连通',swap:'两芯压反',mixed:'错位、断开与多点互通',bridge:'两芯桥接',open:'单芯断开',
  contradiction:'读数自相矛盾',screen:'快速筛查一致'});
export function simulateCable(plan,scenario){
  if(!Object.hasOwn(scenarios,scenario))throw Error('未知演示，请选择 '+Object.keys(scenarios).join('、'));
  const n=plan.rows.length,min=({mixed:5,swap:2,bridge:2,contradiction:2})[scenario]??1;
  if(n<min)throw Error('本演示至少需要 '+min+' 根两端均已接入的线芯');
  const groups=plan.points.map((_,i)=>i>=n&&i<2*n?i-n:i);
  if(scenario==='swap'||scenario==='mixed')[groups[n],groups[n+1]]=[1,0];
  if(scenario==='open')groups[n]=groups.length;
  if(scenario==='mixed'){
    groups[n+2]=groups.length;
    groups[4]=groups[n+4]=3;
  }
  if(scenario==='bridge')groups[1]=groups[n+1]=0;
  const screen=new Set(plan.screen);
  const values=plan.tests.map(t=>scenario==='screen'&&!screen.has(t.seq)?'?':String(Number(groups[t.i]===groups[t.j])));
  if(scenario==='contradiction')values[plan.tests.findIndex(t=>t.i===0&&t.j===1)]='1';
  return values.join('');
}
