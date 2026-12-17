import {routeThroughBoard} from '../src/through-route.mjs';
import assert from 'node:assert/strict';
let seed=485;
const rand=n=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)>>>8)%n;
let tested=0,holes=0,conductors=0,vias=0;
for(let i=0;i<100;i++){
  const matrix=Array.from({length:6},(_,i)=>i);
  const mix=()=>{const a=matrix.slice();for(let k=5;k;k--){const j=rand(k+1);[a[k],a[j]]=[a[j],a[k]];}return a};
  const parts=[matrix,mix(),mix()].map((order,j)=>({ref:'J'+(j+1),pads:order.map((v,k)=>({
    number:k+1,net:'N'+v,x:150+540*j,y:150+150*k,diameter:54,drill:32}))}));
  const board={parts,width:1400,height:1050,clearance:12,step:10};
  const r=routeThroughBoard(board);
  // Reconstruct all routes without using segment distance or net union in
  // the continuous audit. Every trace is sampled along the underlying grid.
  const at=new Map(),layers=[1,2],key=(x,y,l)=>[x,y,l].join('/');
  function link(x,y,layer,n){
    const k=key(x,y,layer);
    if(at.has(k))assert.equal(at.get(k).net,n);
    else at.set(k,{net:n,dest:[]});
    return k;
  }
  function join(a,b){at.get(a).dest.push(b);at.get(b).dest.push(a);}
  for(const p of [...parts.flatMap(t=>t.pads),...r.vias])join(...layers.map(l=>link(p.x,p.y,l,p.net)));
  for(const t of r.tracks){
    const steps=Math.max(Math.abs(t.x1-t.x2),Math.abs(t.y1-t.y2))/10;
    let q;
    for(let j=0;j<=steps;j++){
      const k=link(t.x1+Math.sign(t.x2-t.x1)*10*j,t.y1+Math.sign(t.y2-t.y1)*10*j,t.layer,t.net);
      if(q)join(k,q);q=k;
    }
  }
  for(const p of parts[0].pads){
    const start=key(p.x,p.y,1),seen=new Set([start]);
    for(const k of seen){
      assert.equal(at.get(k).net,p.net);
      for(const w of at.get(k).dest)seen.add(w);
    }
    for(const q of parts.flatMap(t=>t.pads))assert.equal(seen.has(key(q.x,q.y,1)),p.net===q.net);
    assert.equal(seen.size,[...at.values()].filter(x=>x.net===p.net).length);
    conductors++;
  }
  holes+=r.audit.pads;vias+=r.vias.length;tested++;
}
console.log({tested,holes,conductors,vias,initialSeed:485});
