import assert from 'node:assert/strict';
import {connectorOptions} from '../src/connectors.mjs';
import {layoutAdapter} from '../src/layout.mjs';
import {auditCopper} from '../src/copper.mjs';
import {checkProcess,routingComparison} from '../src/fabrication.mjs';

let seed=0x510052;
const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
const results=[];
for(let n=2;n<=16;n++){
  const list=connectorOptions(n);
  let checked=0,minGap=Infinity,maxPositionError=0,withBore=0,minBoreGap=Infinity;
  const seq=Array.from({length:n},(_,i)=>i+1);
  const mixed=seq.slice();
  for(let i=n-1;i>0;i--){
    const j=Math.floor(random()*(i+1));[mixed[i],mixed[j]]=[mixed[j],mixed[i]];
  }
  const orders=[...new Map([seq,seq.slice().reverse(),mixed].map(o=>[o.join(),o])).values()];
  for(const a of list)for(const b of list)for(const x of ['top','bottom'])for(const y of ['top','bottom']){
    const connectors={J51:a.id+':'+x,J52:b.id+':'+y};
    for(const order of orders)for(const traceWidth of [12,28]){
      const job={traceWidth,connectors},board=layoutAdapter(order,job);
      const audit=auditCopper(board,order);
      const base=layoutAdapter(order,{...job,reference:true});
      assert.ok(routingComparison(board,base).sameOutline);
      assert.equal(audit.connected,n);checkProcess(board,audit);
      if(audit.mechanicalHoles){
        withBore++;
        minBoreGap=Math.min(minBoreGap,audit.holeToCopperMil);
      }
      for(const [i,c] of board.components.entries()){
        const s=[a,b][i],dir=[x,y][i]==='top'?1:-1;
        // Independent offsets from the component-side mounting figures,
        // expressed in board axes after turning pin 1 to the top.
        const expected=s.group==='BNI'?[2.7,1.4,1.75]:s.group==='PSI'?[4.5,1.65,1.35]:s.id==='xa-boss'?[-1.6,1.6,1.25]:null;
        assert.equal(c.mechanical.length,expected?1:0);
        if(expected){
          const [peg]=c.mechanical,[pin]=c.pads;
          assert.ok(Math.abs((peg.x-pin.x)*.0254-dir*expected[0])<.00003);
          assert.ok(Math.abs((peg.y-pin.y)*.0254-dir*expected[1])<.00003);
          assert.ok(Math.abs(peg.drill*.0254-expected[2])<.00002);
          assert.equal(peg.plated,false);
        }
        for(const p of c.pads){
          const expected=dir*((n+1)/2-p.number)*s.pitch;
          const error=Math.abs((p.y-c.y)*.0254-expected);
          maxPositionError=Math.max(maxPositionError,error);
          assert.ok(error<.00002);
        }
      }
      const [l,r]=board.components;
      for(const [i,k] of order.entries())assert.equal(l.pads[i].net,r.pads[k-1].net);
      minGap=Math.min(minGap,audit.clearanceMil);checked++;
    }
  }
  results.push({pins:n,families:list.length,pairs:list.length**2,orientations:4,orders:orders.length,checked,
    minGapMil:minGap,withBore,minBoreGapMil:withBore?minBoreGap:null,maxPositionErrorMm:Number(maxPositionError.toFixed(8))});
}
console.log(JSON.stringify({scope:'offline copper and connector geometry',widthsMil:[12,28],
  checked:results.reduce((s,r)=>s+r.checked,0),results},null,2));
