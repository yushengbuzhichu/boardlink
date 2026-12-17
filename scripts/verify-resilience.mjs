// Independent cut enumeration on five copper islands. Every undirected
// simple graph is evaluated with three distinct assignments to harnesses.
import {auditResilience} from '../src/resilience.mjs';
import assert from 'node:assert/strict';
const nodes=[0,1,2,3,4];
const candidates=nodes.flatMap(a=>nodes.filter(b=>b>a).map(b=>[a,b]));
const nets=a=>a.map((i,k)=>({number:String(k+1),net:'N'+i,role:'passive'}));
let cases=0,open=0,shared=0,max=0;
for(let mask=0;mask<1024;mask++)for(let rule=0;rule<3;rule++){
  const edges=candidates.flatMap(([a,b],i)=>(mask>>i)&1?
    [{a,b,h:rule===0?i:rule===1?(i%3):(a+b)%4}]:[]);
  // The empty graph has a local jumper to meet the physical input schema.
  if(!edges.length)edges.push({a:3,b:3,h:0});
  const ports=[{ref:'TP',pins:nets(nodes)}],harnesses=[];
  for(const group of new Set(edges.map(e=>e.h))){
    const rows=edges.filter(e=>e.h===group);
    ports.push({ref:'A'+group,pins:nets(rows.map(e=>e.a))},{ref:'B'+group,pins:nets(rows.map(e=>e.b))});
    harnesses.push({id:'H'+group,from:'B/A'+group,to:'B/B'+group,wires:rows.map((_,i)=>({a:i+1,b:i+1}))});
  }
  const data={schema:'boardlink-system/1',boards:[{id:'B',name:'五节点',ports}],harnesses};
  const score=auditResilience(data,'B/TP.1','B/TP.5');
  let core=Infinity,cable=Infinity;
  // Endpoints 0 and 4 stay on opposite sides. Assign the other three freely.
  for(let k=0;k<8;k++){
    const bits=k*2+1;
    const boundary=edges.filter(({a,b})=>(bits>>a&1)!==(bits>>b&1));
    core=Math.min(core,boundary.length);
    cable=Math.min(cable,new Set(boundary.map(e=>e.h)).size);
  }
  assert.equal(score.minimumCores,core,'core graph '+mask+' grouping '+rule);
  assert.equal(score.bundles?.upper??0,cable,'bundle graph '+mask+' grouping '+rule);
  if(core)assert.ok(score.bundles.exact);
  if(core===0)open++;
  if(core>1&&cable===1)shared++;
  max=Math.max(max,core);cases++;
}
console.log(JSON.stringify({graphs:1024,groupings:3,cases,partitions:cases*8,open,
  survivesOneCoreButNotOneBundle:shared,maximumCores:max,matched:true},null,2));
