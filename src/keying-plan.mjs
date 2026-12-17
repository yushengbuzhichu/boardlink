// Exact min-sum variable elimination for a small set of mechanical keys.
// Each reachable pair contributes once, even if both directions can mate.
// Cost is lexicographic: residual pairs, replacement cost, changed parts.
// A factor counts ALL equal minima with BigInt. Only a few witnesses are kept.
const requirePlan=(ok,msg)=>{if(!ok)throw Error('键位求解 · '+msg);};
const compare=(a,b)=>a.pairs-b.pairs||a.cost-b.cost||a.parts-b.parts;
const zero=()=>({pairs:0,cost:0,parts:0,count:1n});
function add(a,b){
  a.pairs+=b.pairs;a.cost+=b.cost;a.parts+=b.parts;a.count*=b.count;
}
function index(scope,ranks,values){
  let i=0;
  for(const v of scope)i=i*ranks[v]+values[v];
  return i;
}
function assign(scope,ranks,values,i){
  for(let j=scope.length-1;j>=0;j--){
    const v=scope[j];values[v]=i%ranks[v];i=Math.floor(i/ranks[v]);
  }
}

// Eliminate a variable with a small remaining frontier. Account for
// nonuniform list sizes and fill edges. Check the whole order BEFORE
// allocating any exponential tables, including those on complete graphs.
function schedule(ranks,edges,budget){
  const graph=new Map(ranks.map((_,i)=>[i,new Set()]));
  for(const [a,b] of edges){graph.get(a).add(b);graph.get(b).add(a);}
  const steps=[];let checked=0,width=0,cells=0;
  while(graph.size){
    let pick;
    for(const [v,adj] of graph){
      const ns=Array.from(adj).sort((a,b)=>a-b);
      const rows=ns.reduce((a,n)=>Math.min(a*ranks[n],budget+1),1);
      let fill=0;
      for(let i=1;i<ns.length;i++)for(let j=0;j<i;j++)if(!graph.get(ns[i]).has(ns[j]))fill++;
      const visits=rows*ranks[v];
      if(!pick||visits<pick.visits||visits===pick.visits&&(fill<pick.fill||fill===pick.fill&&ns.length<pick.ns.length))
        pick={v,ns,rows,fill,visits};
    }
    if(checked+pick.visits>budget)return {complete:false,budget,planned:checked,stoppedAt:pick.v,frontier:pick.ns.length};
    const {v,ns}=pick;
    cells+=pick.rows;checked+=pick.visits;width=Math.max(width,ns.length);
    graph.delete(v);
    for(const n of ns){
      graph.get(n).delete(v);
      for(const other of ns)if(other!==n)graph.get(n).add(other);
    }
    steps.push(pick);
  }
  return {complete:true,budget,checked,width,cells,steps};
}

export function solveKeyGraph(domains,edges,{budget=350000,limit=6}={}){
  requirePlan(Array.isArray(domains)&&domains.length>=1&&domains.length<=64,'需要 1–64 个插座');
  requirePlan(Number.isInteger(budget)&&budget>0&&budget<=2000000,'计算预算须为 1–2000000 的整数');
  requirePlan(Number.isInteger(limit)&&limit>=1&&limit<=16,'返回方案数须为 1–16');
  const ranks=domains.map(d=>{
    requirePlan(Array.isArray(d)&&d.length<=3,'一个座最多三个候选键');
    requirePlan(d.every(x=>typeof x?.key==='string'&&x.key.length&&x.key.length<=80&&
      Number.isInteger(x.cost)&&x.cost>=0&&x.cost<=2000000&&Number.isInteger(x.parts)&&x.parts>=0&&x.parts<=2)&&
      new Set(d.map(x=>x.key)).size===d.length,'候选键重复或费用无效');
    return d.length;
  });
  const pairs=new Set();
  requirePlan(Array.isArray(edges)&&edges.length<=2016,'错座对数超限');
  for(const edge of edges){
    requirePlan(Array.isArray(edge)&&edge.length===2&&edge.every(n=>Number.isInteger(n)&&n>=0&&n<ranks.length)
      &&edge[0]!==edge[1],'可达边引用无效');
    const id=edge.slice().sort((a,b)=>a-b).join(',');
    requirePlan(!pairs.has(id),'同一对板座只计一次');pairs.add(id);
  }
  const blocked=ranks.flatMap((d,i)=>d?[]:[i]);
  if(blocked.length)return {state:'infeasible',blocked,exact:true,count:'0',witnesses:[]};
  const plan=schedule(ranks,edges,budget);
  if(!plan.complete)return {state:'limited',exact:false,plan,witnesses:[]};
  const values=new Uint8Array(ranks.length),trail=[],total=zero();
  // A binary factor lives until its first endpoint is removed.
  let factors=edges.map(([a,b])=>({scope:[a,b],rows:domains[a].flatMap(x=>domains[b].map(y=>
    ({...zero(),pairs:Number(x.key===y.key)})))}));
  for(const {v,ns,rows} of plan.steps){
    const used=factors.filter(f=>f.scope.includes(v));
    factors=factors.filter(f=>!f.scope.includes(v));
    const table=new Array(rows),masks=new Uint8Array(rows);
    for(let i=0;i<rows;i++){
      assign(ns,ranks,values,i);
      let best=null,mask=0;
      for(let q=0;q<ranks[v];q++){
        values[v]=q;
        const {cost,parts}=domains[v][q],candidate={pairs:0,cost,parts,count:1n};
        for(const f of used)add(candidate,f.rows[index(f.scope,ranks,values)]);
        const cmp=best?compare(candidate,best):-1;
        if(cmp<0){best=candidate;mask=1<<q;}
        else if(cmp===0){best.count+=candidate.count;mask|=1<<q;}
      }
      table[i]=best;masks[i]=mask;
    }
    trail.push({v,ns,masks});
    if(ns.length)factors.push({scope:ns,rows:table});
    else add(total,table[0]);
  }
  const witnesses=[];
  function replay(i){
    if(i<0){witnesses.push([...values]);return;}
    const {v,ns,masks}=trail[i],mask=masks[index(ns,ranks,values)];
    for(let q=0;q<ranks[v]&&witnesses.length<limit;q++)if(mask>>q&1){values[v]=q;replay(i-1);}
  }
  replay(trail.length-1);
  for(const assignment of witnesses){
    const tally=assignment.reduce((t,q,i)=>{
      const x=domains[i][q];t.cost+=x.cost;t.parts+=x.parts;return t;
    },zero());
    tally.pairs=edges.filter(([i,j])=>domains[i][assignment[i]].key===domains[j][assignment[j]].key).length;
    requirePlan(compare(tally,total)===0,'重放结果与目标不一致');
  }
  return {state:total.pairs?'separation':'solved',exact:true,
    minimumPairs:total.pairs,cost:total.cost,parts:total.parts,count:total.count.toString(),witnesses,
    plan:{checked:plan.checked,width:plan.width,cells:plan.cells,budget,order:plan.steps.map(s=>s.v)}};
}
