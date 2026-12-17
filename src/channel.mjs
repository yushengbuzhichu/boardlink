/** Optimize a two-layer routing channel. Each bottom-layer interval has a
 * candidate entry row on its left and a staggered exit row on its right.
 * A through-hole connector can launch on either layer, so only an obstructed
 * approach requires a via. No ratlines, scoring by bitmap, or CAD heuristics.
 */
const less=(a,b)=>a.low-b.low||a.high-b.high||a.t.from-b.t.from;
const overlaps=(a,b)=>a.low<=b.high&&a.high>=b.low;
function minimumColumns(items){
  const ends=[];
  for(const r of items.slice().sort(less)){
    let k=ends.findIndex(end=>end<r.low);
    if(k===-1)k=ends.length;
    ends[k]=r.high;r.compact=k;
  }
  return ends.length;
}
function viaCost(row,earlier,later){
  return Number(!!(row.left&earlier))+Number(!!(row.right&later));
}
function schedule(rows){
  const full=(1<<rows.length)-1;
  // Every earlier interval is to the left of the next one. A transition's
  // complete via cost depends only on the set of earlier rows, not its order.
  const costs=new Uint8Array(full+1),parent=new Uint8Array(full+1);
  for(let done=1;done<=full;done++){
    let best=255;
    for(let m=done;m;m&=m-1){
      const i=31-Math.clz32(m&-m),before=done^(1<<i);
      const cost=costs[before]+viaCost(rows[i],before,full^done);
      if(cost<best){best=cost;parent[done]=i;}
    }
    costs[done]=best;
  }
  const order=[];
  for(let m=full;m;){
    const i=parent[m];order.push(i);m^=1<<i;
  }
  return {order:order.reverse(),cost:costs[full],states:full+1};
}

function assign(rows,order){
  let seen=0,count=0,vias=0;
  const placement=Array(rows.length);
  for(const i of order){
    let column=0;
    const row=rows[i];
    for(let m=row.neighbors&seen;m;m&=m-1)column=Math.max(column,placement[31-Math.clz32(m&-m)].column+1);
    const viaIn=!!(row.left&seen),viaOut=!!(row.right&~seen);
    placement[i]={column,viaIn,viaOut};count=Math.max(count,column+1);seen|=1<<i;
    vias+=Number(viaIn)+Number(viaOut);
  }
  return {placement,count,vias};
}

export function optimizeChannel(list,{reference=false}={}){
  const moved=list.filter(t=>t.from!==t.to).map(t=>({
    t,low:Math.min(t.start,t.end-50),high:Math.max(t.start,t.end-50),left:0,right:0,neighbors:0
  }));
  const width=minimumColumns(moved);
  const original=2*moved.length;
  if(reference){
    for(const r of moved)Object.assign(r.t,{column:r.compact,viaIn:true,viaOut:true});
    return {columns:width,original,vias:original};
  }
  for(const r of moved)for(let j=0;j<moved.length;j++){
    const other=moved[j];if(other===r)continue;
    if(overlaps(r,other))r.neighbors|=1<<j;
    if(other.low<=r.t.start&&r.t.start<=other.high)r.left|=1<<j;
    if(other.low<=r.t.end-50&&r.t.end-50<=other.high)r.right|=1<<j;
  }
  const opt=schedule(moved);
  const compact=moved.map((_,i)=>i).sort((i,j)=>moved[i].compact-moved[j].compact);
  const candidates=[opt.order,compact,compact.slice().reverse()].map(order=>assign(moved,order));
  // The via-minimum permutation can be wider. A compact candidate and its
  // reversal always fit the reference envelope. Never silently expand it.
  const result=candidates.filter(x=>x.count<=width).sort((a,b)=>a.vias-b.vias||a.count-b.count)[0];
  for(const [i,r] of moved.entries())Object.assign(r.t,result.placement[i]);
  return {columns:result.count,original,vias:result.vias,lowerBound:opt.cost,states:opt.states};
}
