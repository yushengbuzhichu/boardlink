// Costs are nonnegative integers. A null entry is a forbidden connection.
// A private dummy column/row absorbs each optional unused contact. Matching
// the remaining dummy rows to dummy columns completes the square assignment.
// Real endpoints are never shared, even when one connector is much larger.
export function coverContacts(needA,needB,cost){
  const m=needA.length,n=needB.length,size=m+n;
  if(size>128||cost.length!==m||cost.some(row=>row.length!==n||
    row.some(c=>c!==null&&(!Number.isSafeInteger(c)||c<0||c>1e8))))throw Error('触点匹配矩阵无效');
  const matrix=Array.from({length:size},(_,i)=>Array.from({length:size},(_,j)=>{
    if(i<m&&j<n)return cost[i][j]??Infinity;
    if(i>=m&&j>=n)return 0;
    return i<m?(j===n+i&&!needA[i]?0:Infinity):(i===m+j&&!needB[j]?0:Infinity);
  }));
  // Hungarian primal-dual algorithm. Column zero is a temporary root.
  const u=new Float64Array(size+1),v=new Float64Array(size+1);
  const owner=new Int32Array(size+1),previous=new Int32Array(size+1);
  for(let i=1;i<=size;i++){
    owner[0]=i;
    const slack=new Float64Array(size+1).fill(Infinity),used=new Uint8Array(size+1);
    let start=0;
    do{
      used[start]=1;
      const row=owner[start];
      let delta=Infinity,next=0;
      for(let j=1;j<=size;j++)if(!used[j]){
        const gap=matrix[row-1][j-1]-u[row]-v[j];
        if(gap<slack[j]){slack[j]=gap;previous[j]=start;}
        if(slack[j]<delta){delta=slack[j];next=j;}
      }
      if(!Number.isFinite(delta))return {feasible:false,witness:shortage(needA,needB,cost)};
      for(let j=0;j<=size;j++){
        if(used[j]){u[owner[j]]+=delta;v[j]-=delta;}
        else slack[j]-=delta;
      }
      start=next;
    }while(owner[start]);
    do{
      const j=previous[start];owner[start]=owner[j];start=j;
    }while(start);
  }
  const chosen=Array(m).fill(null);
  for(let j=0;j<n;j++)if(owner[j+1]<=m)chosen[owner[j+1]-1]=j;

  // Contract each matched pair. A tight edge is in some optimum exactly
  // when its reverse is reachable by tight edges (an alternating cycle).
  // Include the private unmatched edge: a pin can be optional in one
  // optimum and participate in another. Dummy-only tie permutations vanish.
  const tight=(i,j)=>matrix[i][j]===u[i+1]+v[j+1];
  const paths=matrix.map((row,i)=>{
    const seen=new Uint8Array(size);
    for(let j=0;j<size;j++)if(tight(i,j))seen[owner[j+1]-1]=1;
    return seen;
  });
  for(let k=0;k<size;k++)for(const to of paths)if(to[k]){
    for(let j=0;j<size;j++)to[j]|=paths[k][j];
  }
  const allowed=(i,j)=>tight(i,j)&&!!paths[owner[j+1]-1][i];
  const optionsA=needA.map(()=>[]),optionsB=needB.map(()=>[]);
  for(let i=0;i<m;i++)for(let j=0;j<n;j++)if(allowed(i,j)){
    optionsA[i].push(j);optionsB[j].push(i);
  }
  for(let i=0;i<m;i++)if(allowed(i,n+i))optionsA[i].push(null);
  for(let j=0;j<n;j++)if(allowed(m+j,j))optionsB[j].push(null);
  return {feasible:true,cost:chosen.reduce((s,j,i)=>s+(j===null?0:cost[i][j]),0),chosen,optionsA,optionsB};
}

// On failure, name a deficient set of mandatory endpoints and its entire
// neighbourhood. If separate matchings saturate A and B, their alternating
// paths can be combined, so at least one side must have such a set.
function shortage(needA,needB,edges){
  function check(side,need,n,edge){
    const owner=Array(n).fill(null);
    for(let i=0;i<need.length;i++)if(need[i]){
      const seen=new Set(),near=new Set();
      function visit(a){
        if(seen.has(a))return false;
        seen.add(a);
        for(let b=0;b<n;b++){
          if(near.has(b)||!edge(a,b))continue;
          near.add(b);
          if(owner[b]===null||visit(owner[b])){owner[b]=a;return true;}
        }
        return false;
      }
      if(!visit(i))return {side,required:[...seen],available:[...near],missing:seen.size-near.size};
    }
  }
  return check('A',needA,needB.length,(i,j)=>edges[i][j]!=null)??
    check('B',needB,needA.length,(j,i)=>edges[i][j]!=null);
}
