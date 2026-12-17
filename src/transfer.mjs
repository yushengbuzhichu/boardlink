import {transferProblem} from './system.mjs';

const bit=i=>(1<<i)>>>0;
const sumBits=a=>a.reduce((s,b)=>(s|b)>>>0,0);
const asc=(a,b)=>a-b;
function indices(set){
  const out=[];
  for(let s=set;s;s=(s&(s-1))>>>0)out.push(31-Math.clz32(s&-s));
  return out;
}

/** Exact frontier DP. A state owns the remaining B contacts and the partition
 * of copper components still reachable by a future edge. Once a group closes,
 * check it once and forget it. Closed paths never influence future group tests.
 * This is also valid when the same return appears on both sides or there is
 * another route between them. At 16 contacts there are at most 32 initial nets.
 */
export function solveTransfer(data,harness){
  const {left,right,fixedOK,accept,verify}=transferProblem(data,harness);
  const n=left.length,L=left.map(bit),R=right.map(bit),full=bit(n)-1;
  const leftRest=Array.from({length:n+1},(_,i)=>sumBits(L.slice(i)));
  const rightRest=new Uint32Array(full+1);
  for(let m=1;m<=full;m++)rightRest[m]=rightRest[m&(m-1)]|R[31-Math.clz32(m&-m)];
  const memo=new Map(),valid=new Map(),closed=new Set();
  let states=0,edges=0;
  function passes(mask){
    if(!valid.has(mask)){
      if(valid.size>=150000)throw Error('耦合网络分组过多，未完成精确求解，不能自动制板');
      valid.set(mask,accept(indices(mask)));
    }
    return valid.get(mask);
  }
  const done={ways:1,best:1,cost:0};
  const none={ways:0,best:0,cost:Infinity};
  function visit(i,mask,partition){
    if(!mask)return done;
    const key=partition.length?mask+'|'+partition.join(','):mask;
    const saved=memo.get(key);
    if(saved)return saved;
    if(++states>250000)throw Error('耦合网络状态过多，未完成精确求解，不能自动制板');
    let ways=0,best=0,cost=Infinity,chosen,tail;
    for(let m=mask;m;m&=m-1){
      edges++;
      const j=31-Math.clz32(m&-m),remaining=mask^bit(j);
      let merged=(L[i]|R[j])>>>0;
      const next=[];
      for(const group of partition){
        if(group&merged)merged=(merged|group)>>>0;
        else next.push(group);
      }
      const open=merged&(leftRest[i+1]|rightRest[remaining]);
      if(open){
        next.push(merged);if(next.length>1)next.sort(asc);
      }else if(!passes(merged))continue;
      const child=visit(i+1,remaining,next);
      if(!child.ways)continue;
      // Visited prefixes have already passed all closed groups. A feasible
      // suffix proves this closure belongs to at least one full solution.
      if(!open)closed.add(merged);
      ways+=child.ways;
      const moves=child.cost+Number(i!==j);
      if(moves<cost){cost=moves;best=child.best;chosen=j;tail=child;}
      else if(moves===cost)best+=child.best;
    }
    const result=ways?{ways,best,cost,chosen,tail}:none;
    memo.set(key,result);return result;
  }
  const winner=fixedOK?visit(0,full,[]):none;
  let plan=null;
  if(winner.ways){
    const chosen=[];
    for(let node=winner;node!==done;node=node.tail)chosen.push(node.chosen);
    plan=verify(chosen);
  }
  // Different permutations of physically common returns can have exactly
  // the same electrical meaning. Distinct unions that overlap cannot occur
  // in one partition, and therefore certify a choice of electrical functions.
  const owners=new Map();
  for(const group of closed)for(const k of indices(group)){
    if(!owners.has(k))owners.set(k,new Set());
    owners.get(k).add(group);
  }
  const ambiguous=k=>(owners.get(k)?.size??0)>1;
  const uncertain=left.flatMap((k,i)=>ambiguous(k)||ambiguous(right[i])?[i]:[]);
  return {method:'frontier',coveredOrders:left.reduce((s,_,i)=>s*(i+1),1),states,edges,groups:valid.size,
    equivalent:winner.ways>0&&!uncertain.length,uncertain,
    feasible:winner.ways,bestCount:winner.best,minMoves:winner.ways?winner.cost:null,plan};
}
