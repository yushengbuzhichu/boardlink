import assert from 'node:assert/strict';
import {test} from 'node:test';
import {layoutAdapter} from '../src/layout.mjs';
import {generateAdapter} from '../src/generate-adapter.mjs';
import {auditCopper} from '../src/copper.mjs';
import {auditNative} from '../src/audit-native.mjs';
import {checkProcess,routingComparison,processProfile} from '../src/fabrication.mjs';

test('同板框、同线宽、同针序对照，密集排列避免不必要的跨层，直接分层不退化',()=>{
  const reverse=Array.from({length:16},(_,i)=>16-i);
  for(const [order,oldCount,count] of [[[4,3,2,1],8,3],[[4,8,1,3,6,2,7,5],14,8],[reverse,32,15],[[2,1,4,3,5,6],0,0]]){
    const base=layoutAdapter(order,{reference:true}),l=layoutAdapter(order);
    const c=routingComparison(l,base);
    assert.deepEqual(l.components,base.components);
    assert.equal(c.sameOutline,true);
    assert.equal(c.savedVias,oldCount-count);assert.equal(l.vias.length,count);
    assert.ok(count>=c.channelLowerBound);assert.ok(oldCount===0||c.savedMm>0);
    assert.equal(auditCopper(l).connected,order.length);assert.equal(auditCopper(base).connected,order.length);
    const p=generateAdapter(order);
    assert.equal(p.written.process.profile,processProfile.id);
    assert.ok(p.written.process.silk.minFontMil*.0254>=1);
    assert.ok(p.written.process.silk.minStrokeMil*.0254>=.1);
    assert.ok(p.written.process.silk.estimatedPadGapMil*.0254>=.15);
    assert.ok(p.written.process.drillGapMil*.0254>=.45);
  }
});
test('根据所有排列的阻挡关系独立复核通道过孔下界',()=>{
  for(const order of [[3,2,1],[4,3,2,1],[4,1,5,3,2],[4,8,1,3,6,2,7,5]]){
    const b=layoutAdapter(order);
    const list=b.routes.filter(t=>t.from!==t.to);
    let minimum=Infinity;
    function search(left,right){
      if(right.length){
        for(const j of right)search([...left,j],right.filter(x=>x!==j));
        return;
      }
      const covers=(t,y)=>Math.min(t.start,t.end-50)<=y&&y<=Math.max(t.start,t.end-50);
      const total=left.reduce((n,t,i)=>n+
        Number(left.slice(0,i).some(u=>covers(u,t.start)))+
        Number(left.slice(i+1).some(u=>covers(u,t.end-50))),0);
      minimum=Math.min(minimum,total);
    }
    search([],list);
    assert.equal(minimum,b.zones[0].lowerBound);
  }
});
test('工艺预检对同网孔距、转角、焊环与丝印做独立校验',()=>{
  const b=layoutAdapter([4,3,2,1]),audit=auditCopper(b);
  const rule=mutate=>{
    const x=structuredClone(b);mutate(x);return ()=>checkProcess(x,audit);
  };
  assert.throws(rule(x=>Object.assign(x.vias[1],x.vias[0])),/孔壁/);
  assert.throws(rule(x=>x.components[0].pads[0].diameter=58),/焊环/);
  assert.throws(rule(x=>x.vias[0].drill=9),/钻径/);
  assert.throws(rule(x=>x.tracks.push({layer:1,width:20,x1:83,y1:49,x2:138,y2:49},{layer:1,width:20,x1:138,y1:49,x2:138,y2:99})),/直角/);
  assert.throws(rule(x=>x.tracks.push({layer:1,width:20,x1:83,y1:49,x2:138,y2:49},{layer:1,width:20,x1:138,y1:49,x2:128,y2:59})),/锐角/);
  const g=generateAdapter(b.order),key='pcb/PCB1.epcb2';
  const old=g.files[key];
  for(const [text,pattern] of [['"fontSize":28',/字号/],['"strokeWidth":3',/线粗/],['"x":1',/板边/],['"x":340,"y":550',/露铜/]]){
    g.files[key]=old.split('\n').map(line=>{
      if(!line.includes('"text":"BOARDLINK"'))return line;
      const i=line.indexOf('||'),v=JSON.parse(line.slice(i+2,-1));
      Object.assign(v,JSON.parse('{'+text+'}'));return line.slice(0,i+2)+JSON.stringify(v)+'|';
    }).join('\n');
    assert.throws(()=>auditNative(g,b.order,b.traceWidth),pattern);
  }
});
