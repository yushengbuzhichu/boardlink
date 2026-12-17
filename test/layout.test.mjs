import {test} from 'node:test';
import assert from 'node:assert/strict';
import {layoutAdapter,pinOrder} from '../src/layout.mjs';
import {auditCopper,segmentDistance} from '../src/copper.mjs';

test('不同相邻换位可完全分层，直通网不加过孔，针一同向',()=>{
  const l=layoutAdapter(['2','1',4,3,5,6]);
  assert.deepEqual(l.metrics,{nets:6,segments:14,vias:0,lengthMm:86.504,widthMm:20.828,heightMm:25.4});
  assert.deepEqual(l.components.map(c=>c.pads[0].y),[750,750]);
  assert.deepEqual(l.routes.map(x=>x.layer),[1,2,1,2,1,1]);
  assert.equal(auditCopper(l).clearanceMil,40);
  assert.throws(()=>auditCopper(l,[1,2,3,4,5,6]),/映射/);
});

test('逆序段与普通段独立布线，任一过孔或铜段丢失都中止',()=>{
  const base=layoutAdapter([3,2,1,5,4,8,7,6]);
  assert.deepEqual(base.zones.map(z=>z.method),['channel','ordered','channel']);
  assert.equal(auditCopper(base).viaCount,2);
  assert.equal(auditCopper(layoutAdapter(base.order,{reference:true})).viaCount,8);
  for(const key of ['tracks','vias'])for(let i=0;i<base[key].length;i++){
    const l=structuredClone(base);l[key].splice(i,1);
    assert.throws(()=>auditCopper(l),/断|端点/);
  }
  for(const mutate of [
    b=>b.vias[0].x++,b=>b.vias[0].drill=33,b=>b.tracks[0].layer=3-b.tracks[0].layer,
    b=>b.tracks[0].x1=0,b=>b.tracks[1].net=b.tracks.at(-1).net,
    b=>b.components[1].pads[2].y++,b=>b.components[1].angle=0,
    b=>b.tracks.push({...b.tracks[0],x1:51,y1:100,x2:62,y2:100})
  ]){
    const l=structuredClone(base);mutate(l);assert.throws(()=>auditCopper(l));
  }
});
test('铜体间距按线宽、圆形过孔、同层相交与共线重叠计算',()=>{
  const s=(x1,y1,x2,y2)=>({x1,y1,x2,y2});
  const a=s(0,0,10,10);
  assert.equal(segmentDistance(a,s(0,10,10,0)),0);
  assert.equal(segmentDistance(a,s(5,5,15,15)),0);
  assert.equal(segmentDistance(a,s(10,20,10,20)),10);
  assert.equal(segmentDistance(s(0,0,2,0),s(5,4,5,4)),5);
  const l=layoutAdapter([2,1]);
  l.tracks.find(t=>t.layer===2&&t.y1!==t.y2).layer=1;
  assert.throws(()=>auditCopper(l),/短路/);
});
test('任意排列的输入边界及间距最不利的宽线',()=>{
  for(const x of [null,[],[1],[1,1],[1,3],[0,1],['01',2],[true,2],[1,[2]],Array(4),Array(17).fill(1)]){
    assert.throws(()=>pinOrder(x));
  }
  for(const traceWidth of [11,29,15.2,'17',NaN])assert.throws(()=>layoutAdapter([1,2],{traceWidth}));
  for(let n=2;n<=16;n++){
    const input=Array.from({length:n},(_,i)=>n-i);
    for(const traceWidth of [12,20,28]){
      const b=layoutAdapter(input,{traceWidth});
      const a=auditCopper(b,input);
      assert.equal(a.connected,n);assert.ok(a.clearanceMil>=12);
      assert.deepEqual(layoutAdapter(input,{traceWidth}),b);
    }
  }
});
