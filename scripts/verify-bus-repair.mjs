// Independent oracle. Enumerate BOTH pin permutations, without reducing
// identical pin functions, then filter the Cartesian product directly.
import assert from 'node:assert/strict';
import {planSegment} from '../src/rs485-repair.mjs';

const seed=12485;
let state=seed;
const random=n=>Math.floor((state=(Math.imul(state,1664525)+1013904223)>>>0)/2**32*n);
const shuffled=x=>{
  x=x.slice();
  for(let j=x.length-1;j>0;j--){const k=random(j+1);[x[j],x[k]]=[x[k],x[j]];}
  return x;
};
function perms(pool){
  if(!pool.length)return [[]];
  return pool.flatMap(k=>perms(pool.filter(j=>j!==k)).map(v=>[k,...v]));
}

function oracle(rows,pairs,options){
  let best=Infinity,left=Infinity,ways=new Set(),feasible=0,checked=0;
  const allowed=(i,role)=>!rows[i].allowed||rows[i].allowed.includes(role);
  const sides=(key,lock)=>options.map(order=>{
    const roles=order.map(i=>rows[i][key]);
    const moves=order.filter((v,i)=>v!==i).length;
    const ok=order.every((v,i)=>(v===i||!rows[i][lock])&&allowed(i,roles[i]));
    return {roles,moves,ok,signature:roles.join('')};
  });
  const A=sides('source','lockA'),B=sides('destination','lockB');
  for(const a of A)for(const b of B){
    checked++;
    if(!a.ok||!b.ok||a.signature!==b.signature)continue;
    const x=rows[a.roles.indexOf('p')].pair,y=rows[a.roles.indexOf('n')].pair;
    if(x!==y||!pairs.includes(x))continue;
    feasible++;
    const cost=a.moves+b.moves;
    if(cost<best||cost===best&&a.moves<left){best=cost;left=a.moves;ways.clear();}
    if(cost===best&&a.moves===left)ways.add(a.signature);
  }
  return {best,left,ways,feasible,checked};
}

let checked=0,cases=0,blocked=0,ties=0,feasible=0;
for(const legs of ['pngg','pnvg','pnvvgg','pnvggg','pngggg']){
  const n=legs.length,options=perms(Array.from({length:n},(_,i)=>i));
  for(let k=0;k<48;k++){
    const pair=shuffled(Array.from({length:n},(_,i)=>'P'+Math.floor(i/2)));
    const pairs=[...new Set(pair)].filter((_,i)=>i===0||random(2));
    const left=shuffled([...legs]),right=shuffled([...legs]);
    const rows=pair.map((p,i)=>({id:'w'+i,pair:p,a:'A'+i,b:'B'+i,source:left[i],destination:right[i],
      lockA:k%3===0?false:random(6)===0,lockB:k%3===0?false:random(6)===0,
      allowed:k%4===0&&random(4)===0?['v','g']:null}));
    const ref=oracle(rows,pairs,options),x=planSegment({id:'T',from:'X/J',to:'Y/J',rows,dataPairs:pairs});
    cases++;checked+=ref.checked;feasible+=ref.feasible;
    if(!ref.feasible){assert.equal(x.state,'blocked');blocked++;continue;}
    if(ref.ways.size>1)ties++;
    assert.equal(x.moves,ref.best);assert.equal(x.movesA,ref.left);
    assert.equal(x.roleAssignments,String(ref.ways.size));
    assert.ok(ref.ways.has(x.proposed.map(w=>w.role).join('')));
    for(const [key,leg,lock] of [['a','source','lockA'],['b','destination','lockB']]){
      assert.equal(new Set(x.proposed.map(w=>w[key])).size,n);
      for(const [i,w] of x.proposed.entries()){
        const original=rows.find(q=>q[key]===w[key]);
        assert.equal(original[leg],w.role);
        if(rows[i][lock])assert.equal(w[key],rows[i][key]);
      }
    }
  }
}
assert.ok(blocked&&ties&&feasible);
console.log(JSON.stringify({seed,cases,checked,feasible,blocked,ties,matched:true},null,2));
