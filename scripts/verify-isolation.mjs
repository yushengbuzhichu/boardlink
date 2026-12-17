/**
 * Independent oracle for the public rig. Does not import the diagnostic solver,
 * its union-find implementation or its hypothesis builder. It constructs a physical
 * adjacency list and floods each connected component, then compares every probe pair.
 */
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {rigLibrary} from '../src/library.mjs';
import {assembleRig} from '../src/rig.mjs';

export function isolationOracle(rig,hidden=['HUB'],onVectors){
  const ends=[],joins=[],allPads=[],leads=[],h=[{id:'OK'}];
  for(const board of rig.boards){
    const nets=new Map();
    for(const port of board.ports) for(const p of port.pins){
      const id=board.id+'/'+port.ref+'.'+p.number;
      if(!hidden.includes(board.id))allPads.push(id);
      const peers=nets.get(p.net)??[];
      for(const other of peers)joins.push([id,other]);
      peers.push(id);nets.set(p.net,peers);
    }
  }
  for(const harness of rig.harnesses){
    ends.push(harness.id+'-A',harness.id+'-B');
    const group=[];
    for(const w of harness.wires) {
      const name=harness.id+':'+w.id;
      const lead={name,ends:[harness.id+'-A',harness.id+'-B'],
        plugs:[harness.id+'-A.'+w.a,harness.id+'-B.'+w.b],pads:[harness.from+'.'+w.a,harness.to+'.'+w.b]};
      h.push({id:'open/'+name,remove:name});
      for(const other of group) {
        const pair=other.name+'+'+name;
        h.push({id:'short/'+pair,bridge:[other.plugs[0],lead.plugs[0]]},
          {id:'swap/'+pair,replace:{[name]:other.plugs[1],[other.name]:lead.plugs[1]}});
      }
      group.push(lead);leads.push(lead);
    }
  }
  function vectors(release) {
    const mating=[],points=[...allPads];
    for(const wire of leads)for(let i=0;i<2;i++) {
      if(release.includes(wire.ends[i]))points.push(wire.plugs[i]);
      else mating.push([wire.plugs[i],wire.pads[i]]);
    }
    const results=h.map(evt=>{
      const adj=new Map();
      function link(a,b) {
        if(!adj.has(a))adj.set(a,[]);
        if(!adj.has(b))adj.set(b,[]);
        adj.get(a).push(b);adj.get(b).push(a);
      }
      for(const segment of joins)link(...segment);
      for(const segment of mating)link(...segment);
      if(evt.bridge)link(...evt.bridge);
      for(const w of leads)if(evt.remove!==w.name)link(w.plugs[0],evt.replace?.[w.name]??w.plugs[1]);
      const marks=new Map();
      for(const p of points) {
        if(marks.has(p))continue;
        const todo=[p];marks.set(p,p);
        for(let step=0;step<todo.length;step++){
          const v=todo[step];
          for(const u of adj.get(v)??[])if(!marks.has(u)){marks.set(u,p);todo.push(u);}
        }
      }
      const bytes=Buffer.alloc(Math.ceil(points.length*(points.length-1)/16));
      let bit=0;
      for(let i=0;i<points.length;i++)for(let j=0;j<i;j++,bit++) {
        if(marks.get(points[i])===marks.get(points[j]))bytes[bit>>3]|=1<<(bit&7);
      }
      return bytes.toString('base64');
    });
    onVectors?.({release,points,scenarios:h.map(x=>x.id),vectors:results});
    return results;
  }
  const first=vectors([]),rows=[];
  for(let mask=0;mask<2**ends.length;mask++){
    const release=ends.filter((_,i)=>(mask>>i)&1),next=mask?vectors(release):first;
    const states=new Set(),witness=[];
    let pairs=0;
    for(let i=0;i<h.length;i++){
      states.add(first[i]+'|'+next[i]);
      for(let j=0;j<i;j++)if(first[i]===first[j]&&next[i]===next[j]) {
        if(!witness.length)witness.push(h[j].id,h[i].id);
        pairs++;
      }
    }
    rows.push({mask,release,cost:release.length,classes:states.size,unresolvedPairs:pairs,witness,
      digest:createHash('sha256').update(JSON.stringify(next)).digest('hex')});
  }
  return {algorithm:'independent BFS + all unordered probe-pair bit vectors',hidden,ends,
    scenarios:h.map(x=>x.id),rows};
}
if (process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const out=isolationOracle(assembleRig(rigLibrary(),'v1'));
  if(process.argv[2])await writeFile(process.argv[2],JSON.stringify(out,null,2)+'\n',{flag:'wx'});
  console.log('独立核验 · '+out.scenarios.length+' 种状态 / '+out.rows.length+' 种接入组合');
  for(let cost=0;cost<=out.ends.length;cost++){
    const rows=out.rows.filter(r=>r.cost===cost);
    console.log('拆开 '+cost+' 端，检查 '+rows.length+' 组，最少仍有 '+Math.min(...rows.map(x=>x.unresolvedPairs))+' 对无法区分，完全区分方案 '+rows.filter(r=>r.unresolvedPairs===0).length+' 组');
  }
}
