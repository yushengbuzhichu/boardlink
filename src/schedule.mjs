/**
 * Exact multicover of hypothesis pairs by passive continuity observations.
 * A list may contain the same two probes more than once, as separate readings.
 * Distance 1 distinguishes noiseless model states, distance 2 detects one
 * inversion, distance 3 corrects one inversion. No claim for a shared probe bias.
 */
const choose2=n=>n*(n-1)/2;
const subset=(a,b)=>a.every(x=>b.includes(x));
function guardMatrix(m){
  if(!Array.isArray(m?.hypotheses)||!m.hypotheses.length||!Array.isArray(m.tests))throw Error('缺少测试矩阵');
  const n=m.hypotheses.length;
  if(n>240||m.tests.length>900||choose2(n)*m.tests.length>5_000_000)throw Error('精确固定表超过计算规模，请减少故障类型或拆分子系统');
  if(new Set(m.hypotheses).size!==n)throw Error('假设名称必须唯一');
  const keys=new Set();
  for(const t of m.tests){
    if(typeof t.bits!=='string'||t.bits.length!==n||/[^01]/.test(t.bits)||![0,1].includes(t.phase)||
       typeof t.id!=='string'||keys.has(t.id))throw Error('测点编号或签名不合法');
    keys.add(t.id);
  }
}

/** Row A contained in B makes B redundant. Empty cuts indicate intrinsically
 * indistinguishable hypotheses; retain a witness and solve only across classes.
 */
function constraints(m){
  const sets=[],n=m.hypotheses.length;
  const same=new Map();
  for(let i=0;i<n;i++){
    const signature=m.tests.map(t=>t.bits[i]).join('');
    if(!same.has(signature))same.set(signature,[]);
    same.get(signature).push(i);
  }
  const groups=[...same.values()];
  for(let i=0;i<groups.length;i++)for(let j=0;j<i;j++){
    const a=groups[i][0],b=groups[j][0],cover=[];
    for(let k=0;k<m.tests.length;k++)if(m.tests[k].bits[a]!==m.tests[k].bits[b])cover.push(k);
    sets.push({cover,pair:[a,b]});
  }
  sets.sort((a,b)=>a.cover.length-b.cover.length);
  const essential=[],byElement=new Map();
  let work=0;
  for(const row of sets){
    let redundant=false;
    for(const k of row.cover){
      const entries=byElement.get(k);
      if(!entries)continue;
      for(const prior of entries){
        if(++work>3_000_000)throw Error('测量约束过多，请拆分子系统');
        if(subset(prior.cover,row.cover)){redundant=true;break;}
      }
      if(redundant)break;
    }
    if(redundant)continue;
    essential.push(row);
    const key=row.cover[0];
    if(!byElement.has(key))byElement.set(key,[]);
    byElement.get(key).push(row);
  }
  return {groups,essential};
}
function decompose(rows,n){
  const cols=Array.from({length:n},()=>[]);
  rows.forEach(({cover},i)=>{for(const k of cover)cols[k].push(i);});
  // Unlimited remeasurement with unit cost allows replacing a test by a
  // superset. For identical sets keep the first canonical measurement only.
  const keep=cols.map((a,i)=>a.length>0&&!cols.some((b,j)=>i!==j&&
    (a.length<b.length||a.length===b.length&&j<i)&&subset(a,b)));
  const options=rows.map(r=>r.cover.filter(k=>keep[k]));
  const visited=new Set(),parts=[];
  for(let i=0;i<rows.length;i++){
    if(visited.has(i))continue;
    const local=[i];visited.add(i);
    for(const r of local)for(const j of options[r])for(const neighbor of cols[j]){
      if(!visited.has(neighbor)){visited.add(neighbor);local.push(neighbor);}
    }
    local.sort((a,b)=>options[a].length-options[b].length||a-b);
    if(local.length>100)throw Error('单个耦合分量超过 100 个约束，暂不返回未经证明的最优表');
    if(local.some(r=>!options[r].length))throw Error('不可满足的测试约束');
    const sets=new Map();
    for(const r of local)for(const j of options[r])if(!sets.has(j))sets.set(j,cols[j].map(x=>local.indexOf(x)));
    parts.push({rows:local,choices:local.map(x=>options[x]),sets});
  }
  return {parts,retained:keep.filter(Boolean).length};
}
function solvePart(part,d,guard){
  const {rows,choices,sets}=part,memo=new Map();
  function search(rem){
    const first=rem.findIndex(n=>n>0);
    if(first===-1)return {cost:0};
    const key=rem.join('');
    if(memo.has(key))return memo.get(key);
    if(++guard.states>guard.max)throw Error('已达到精确求解搜索上限，未给出最优性结论');
    let best;
    for(const test of choices[first]){
      const next=rem.slice();
      for(const j of sets.get(test))if(next[j]>0)next[j]--;
      const tail=search(next),cost=1+tail.cost;
      if(!best||cost<best.cost)best={cost,test,tail};
    }
    memo.set(key,best);return best;
  }
  const first=search(Array(rows.length).fill(d)),selection=[];
  for(let step=first;step.cost;step=step.tail)selection.push(step.test);
  return {selection,states:memo.size};
}

/** Minimum number of measurements, for exactly these available tests.
 * The optimality witness gives all disjoint subproblems and their minima.
 */
export function compileSchedule(matrix,{distance=1,stateLimit=180000}={}){
  guardMatrix(matrix);
  if(![1,2,3,5].includes(distance))throw Error('支持的目标距离为 1、2、3 或 5');
  if(!Number.isInteger(stateLimit)||stateLimit<1||stateLimit>500000)throw Error('状态上限无效');
  const guard={states:0,max:stateLimit};
  const {groups,essential}=constraints(matrix);
  const {parts,retained}=decompose(essential,matrix.tests.length);
  const certificate=[],selected=[];
  for(const p of parts){
    const a=solvePart(p,distance,guard);
    selected.push(...a.selection);
    certificate.push({witnesses:p.rows.map(i=>essential[i].pair),tests:p.sets.size,
      minimum:a.selection.length,states:a.states});
  }
  selected.sort((a,b)=>matrix.tests[a].phase-matrix.tests[b].phase||a-b);
  const counts=new Map();
  const tests=selected.map((i,index)=>{
    const t=matrix.tests[i];
    const repetition=(counts.get(i)??0)+1;counts.set(i,repetition);
    return {seq:index+1,id:t.id,a:t.a,b:t.b,phase:t.phase,repetition,bits:t.bits};
  });
  const hypotheses=matrix.hypotheses.slice(),signatures=hypotheses.map((_,i)=>tests.map(t=>t.bits[i]).join(''));
  const result={format:'boardlink-fixed-probes/1',distance,hypotheses,classes:groups.length,
    groups:groups.map(g=>g.map(i=>hypotheses[i])),unresolvedPairs:groups.reduce((a,g)=>a+choose2(g.length),0),
    total:tests.length,distinct:counts.size,phaseCounts:[0,1].map(phase=>tests.filter(t=>t.phase===phase).length),
    tests,signatures,proof:{pairCount:choose2(hypotheses.length),candidateCuts:matrix.tests.length,
      essentialRows:essential.length,retained,states:guard.states,components:certificate}};
  const audit=validateSchedule(matrix,result);
  return {...result,audit};
}

export function validateSchedule(matrix,schedule){
  guardMatrix(matrix);
  const known=new Map(matrix.tests.map(t=>[t.id,t]));
  if(!Array.isArray(schedule.tests)||schedule.tests.length!==schedule.total||
    JSON.stringify(matrix.hypotheses)!==JSON.stringify(schedule.hypotheses))throw Error('测试表与假设清单不一致');
  let phase=0;
  const codes=matrix.hypotheses.map(()=>''),source=matrix.hypotheses.map((_,i)=>matrix.tests.map(t=>t.bits[i]).join(''));
  for(const [idx,item] of schedule.tests.entries()){
    const t=known.get(item.id);
    if(!t||item.bits!==t.bits||t.a!==item.a||t.b!==item.b||t.phase!==item.phase||item.seq!==idx+1||
       phase>t.phase)throw Error('测试表行与实际可用测点不匹配');
    phase=t.phase;
    for(let j=0;j<codes.length;j++)codes[j]+=t.bits[j];
  }
  if(JSON.stringify(codes)!==JSON.stringify(schedule.signatures))throw Error('测试表签名损坏');
  let min=Infinity,checked=0,unresolved=0;
  const histogram={};
  for(let i=0;i<codes.length;i++)for(let j=0;j<i;j++){
    let h=0;for(let k=0;k<codes[i].length;k++)h+=Number(codes[i][k]!==codes[j][k]);
    if(source[i]===source[j]){if(h)throw Error('等价类不应发生分裂');unresolved++;continue;}
    if(h<schedule.distance)throw Error('测试表的区分距离未达目标');
    histogram[h]=(histogram[h]??0)+1;
    min=Math.min(min,h);checked++;
  }
  if(unresolved!==schedule.unresolvedPairs||new Set(codes).size!==schedule.classes)throw Error('可区分类数与矩阵不一致');
  return {checked,unresolved,minimumDistance:Number.isFinite(min)?min:null,histogram};
}

/** '?' is an explicit erasure. Return every candidate within the error budget.
 * Never promote a nearest signature outside the budget to a confirmed result.
 */
export function decodeSchedule(plan,readings,{errors=Math.floor((plan.distance-1)/2)}={}){
  if(typeof readings!=='string'||readings.length!==plan.total||/[^01?]/.test(readings))throw Error('读数须逐行填写 0、1 或 ?，总数应为 '+plan.total);
  if(!Number.isInteger(errors)||errors<0||errors>5)throw Error('错误预算必须为 0 至 5 的整数');
  const missing=Array.from(readings).filter(v=>v==='?').length;
  const rows=plan.signatures.map((code,i)=>{
    const recheck=[];
    for(let k=0;k<code.length;k++)if(readings[k]!=='?'&&readings[k]!==code[k])recheck.push(k+1);
    return {id:plan.hypotheses[i],distance:recheck.length,recheck};
  }).sort((a,b)=>a.distance-b.distance);
  const candidates=rows.filter(x=>x.distance<=errors),min=rows[0].distance;
  const nearest=rows.filter(r=>r.distance===min);
  const status=!candidates.length?'contradiction':candidates.length===1?'identified':'ambiguous';
  return {status,errors,missing,candidates,nearest,minimum:min,
    guaranteed:plan.classes===plan.hypotheses.length&&plan.audit.minimumDistance!=null&&2*errors+missing<plan.audit.minimumDistance};
}

export function sheetCSV(plan){
  const cell=v=>{
    let t=String(v??'');
    if(/^[\s\uFEFF]*[=+@\-＝＋＠－]/u.test(t))t="'"+t;
    return '"'+t.replaceAll('"','""')+'"';
  };
  const nominal=plan.hypotheses.indexOf('OK');
  return '\uFEFF'+[['序号','阶段','测点 A','测点 B','第几次','正常预期','实际读数'],
    ...plan.tests.map(t=>[t.seq,t.phase?'拆接后':'原装',t.a,t.b,t.repetition,nominal<0?'':t.bits[nominal],''])]
    .map(r=>r.map(cell).join(',')).join('\r\n')+'\r\n';
}

export function splitLine(line){
  const fields=[];let v='',quote=false;
  for(let i=0;i<line.length;i++){
    const c=line[i];
    if(c==='"'){
      if(quote&&line[i+1]==='"'){v+='"';i++;}else quote=!quote;
    }else if(c===','&&!quote){fields.push(v);v='';}
    else v+=c;
  }
  if(quote)throw Error('CSV 引号不完整');
  fields.push(v);return fields;
}
export function readSheet(text,plan){
  const clean=text.replace(/^\uFEFF/,'').trimEnd();
  if(!clean.includes(',')&&/^[01?\s]+$/.test(clean)){
    const compact=clean.replace(/\s/g,'');
    if(compact.length!==plan.total)throw Error('纯文本必须与当前测试表逐行对应，缺测写 ?');
    return compact;
  }
  const rows=clean.split(/\r?\n/).map(splitLine);
  const ref=sheetCSV(plan).slice(1).trimEnd().split(/\r?\n/).map(splitLine);
  if(rows.length!==ref.length)throw Error('表格行数不一致。请使用本方案导出的原表，不要排序或移除测点。');
  const results=[];
  for(let i=0;i<ref.length;i++){
    const actual=rows[i],expected=ref[i];
    if(actual.length!==expected.length||expected.slice(0,i===0?7:6).some((x,k)=>x!==actual[k])){
      throw Error('CSV 第 '+(i+1)+' 行与当前测点方案不一致，已拒绝错位数据');
    }
    if(!i)continue;
    const v=actual.at(-1).trim();
    if(!['','?','通','断','导通','不通','0','1'].includes(v))throw Error('第 '+i+' 条读数无效，仅允许 0、1、通、断或 ?');
    results.push(v==='?'||!v?'?':['通','导通','1'].includes(v)?'1':'0');
  }
  return results.join('');
}
export function filledSheetCSV(plan,observations){
  if(observations.length!==plan.total||/[^01?]/.test(observations))throw Error('读数格式错误');
  return sheetCSV(plan).split('\r\n').map((line,i)=>i&&line?line.slice(0,-2)+'"'+observations[i-1]+'"':line).join('\r\n');
}
