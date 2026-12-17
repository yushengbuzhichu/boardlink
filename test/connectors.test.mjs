import {test} from 'node:test';
import assert from 'node:assert/strict';
import {connectorCatalog,connectorOptions,terminal,selectConnectors,choicesOf} from '../src/connectors.mjs';
import {layoutAdapter} from '../src/layout.mjs';
import {auditCopper} from '../src/copper.mjs';
import {checkProcess,routingComparison} from '../src/fabrication.mjs';

test('只枚举手册已收录的板端型号，区分 XH 两针孔与常规孔及不同节距',()=>{
  assert.equal(connectorCatalog.length,14);
  for(const [family,n,model,mate,pitch,hole,article] of [
    ['xa',6,'B06B-XASK-1','XAP-06V-1',2.5,.95],['ph',6,'B6B-PH-K-S','PHR-6',2,.75],['xh',2,'B2B-XH-A','XHP-2',2.5,1],
    ['xh',16,'B16B-XH-A','XHP-16',2.5,.95],['vh',10,'B10P-VH','VHR-10N',3.96,1.7],
    ['mkds',6,'MKDS 1,5/6-5,08',null,5.08,1.3,'1710726'],['mkds',12,'MKDS 1,5/12-5,08',null,5.08,1.3,'1715828']
  ]){
    const t=terminal('J51',n,family);
    assert.equal(t.model,model);assert.equal(t.item,article??'');if(mate)assert.equal(t.mate,mate);
    assert.equal(t.pitchMm,pitch);assert.equal(t.holeMm,hole);
    assert.ok(Math.abs(t.drill*.0254-hole)<.00002);
  }
  for(const [n,id] of [[11,'mkds'],[11,'vh'],[16,'mkds'],[16,'vh']]){
    assert.ok(!connectorOptions(n).some(c=>c.id===id));
    assert.throws(()=>terminal('J51',n,id),/没有收录/);
  }
  for(const choices of [null,'ph',[],{J50:'ph'},{J51:'invalid'},{J51:'ph:left'},{J52:'mkds:bottom:more'},
    {J52:{family:'ph',path:'x'}},{J51:{family:'xh',awg:'24'}},{J52:{family:'header',od:1.7}},
    {J51:{family:'ph',od:NaN}},{J52:'vh:'}]){
    assert.throws(()=>selectConnectors(4,choices));
  }
});
test('压接端子按系列、线规与绝缘外径联合筛选，不默认选定或放行',()=>{
  const x={family:'ph',awg:28,od:.85};
  const list=terminal('J51',4,x);
  assert.equal(list.contacts.length,3);assert.equal(list.wireCheck,'pending');
  const contact='SPH-004T-P0.5S';
  for(const [awg,od] of [[32,.5],[28,.9]]){
    const t=terminal('J51',4,{family:'ph',awg,od,contact});assert.equal(t.wireCheck,'dimensions-checked');
  }
  assert.equal(terminal('J51',4,{family:'ph',contact}).wireCheck,'pending');
  for(const change of [{od:1.2},{awg:26},{family:'xh'},{contact:'other'}])
    assert.throws(()=>terminal('J51',4,{...x,contact,...change}),/压接/);
  assert.throws(()=>terminal('J52',4,{family:'vh',awg:22,od:1}),/匹配/);
  assert.throws(()=>terminal('J52',4,{family:'xh',awg:30,od:1.9}),/匹配/);
  for(const family of ['ph','xh','vh','xa'])for(const c of connectorCatalog.find(k=>k.id===family).contacts){
    for(const [awg,od] of [[c.awgMax,c.odMax],[c.awgMin,c.odMin]]){
      const t=terminal('J52',8,{family,awg,od,contact:c.part});assert.equal(t.wireCheck,'dimensions-checked');
    }
  }
});
test('全部已收录端子独立选配、旋转与扇出，逐针验证外形、节距与路径',()=>{
  const order=[4,8,1,3,6,2,7,5];
  for(const a of connectorOptions(8))for(const b of connectorOptions(8))
    for(const x of ['top','bottom'])for(const y of ['top','bottom']){
      const options={traceWidth:28,connectors:{J51:a.id+':'+x,J52:b.id+':'+y}};
      const l=layoutAdapter(order,options),audit=auditCopper(l);
      assert.equal(checkProcess(l,audit).trackMil,28);assert.equal(audit.connected,8);
      assert.equal(routingComparison(l,layoutAdapter(order,{...options,reference:true})).sameOutline,true);
      for(const [i,c] of l.components.entries()){
        const s=[a,b][i],up=[x,y][i]==='top';
        assert.equal(c.spec.family,s.id);assert.equal(c.angle,up?180:0);
        for(const p of c.pads){
          assert.ok(Math.abs((p.y-c.y)*.0254-(4.5-p.number)*s.pitch*(up?1:-1))<.00002);
          assert.ok(Math.abs(p.drill*.0254-c.spec.holeMm)<.00002);
        }
      }
      const [left,right]=l.components;
      for(const [i,output] of order.entries()){
        assert.equal(left.pads[i].net,right.pads[output-1].net);
        assert.equal(l.routes[i].to,output);
        assert.equal(l.routes[i].from,i+1);
      }
      assert.deepEqual(l.connectors,choicesOf(selectConnectors(8,options.connectors)));
    }
});
test('工艺审核独立拒绝错型号、错角度、错孔径和外壳越界',()=>{
  const board=layoutAdapter([2,1,3],{connectors:{J51:'ph',J52:'xh:bottom'}});
  for(const mutate of [b=>b.components[0].pads[0].drill++,b=>b.components[1].angle=180,
    b=>b.components[0].x=10,b=>b.connectors.J52.family='ph',b=>b.components[0].pads[0].y+=.1]){
    const l=structuredClone(board);mutate(l);assert.throws(()=>auditCopper(l));
  }
  const flipped=layoutAdapter([4,3,2,1],{connectors:{J52:'header:bottom'}});
  assert.equal(flipped.metrics.vias,0);assert.equal(flipped.metrics.segments,4);
});

import {verifyConnectorPads} from '../src/verify-generated.mjs';
import {connectorArgument,connectorCSV,matingReview} from '../src/connectors.mjs';
test('专业版独立回读不得遗漏额外焊盘、孔形、铜盘第二轴、镀层和坐标类型',()=>{
  const l=layoutAdapter([3,1,2],{connectors:{J51:'ph',J52:'vh:bottom'}});
  const pads=l.components.flatMap(c=>c.pads.map(p=>({ref:c.ref,number:String(p.number),net:p.net,
    x:p.x,y:Math.round(p.y*10)/10,hole:['ROUND',p.drill],shape:['ELLIPSE',p.diameter,p.diameter],plated:true,layer:12})));
  assert.deepEqual(verifyConnectorPads(l,pads.toReversed()),pads.toReversed());
  for(const mutate of [p=>p.push({...p[1],ref:'J53'}),p=>p.pop(),p=>p[0]=p[1],p=>p[2].ref='J53',
    p=>p[2].number=3,p=>p[3].number='04',p=>p[0].x=String(p[0].x),p=>p[0].net='BAD',
    p=>p[2].y+=.21,p=>p[0].shape[2]++,p=>p[3].hole[0]='SLOT',p=>p[2].hole[1]++,
    p=>p[0].layer=1,p=>p[0].plated=false,p=>p[1].shape[0]='RECT',p=>p[0].hole=null]){
    const x=structuredClone(pads);mutate(x);assert.throws(()=>verifyConnectorPads(l,x),/专业版/);
  }
});
test('CLI 线端键必须唯一且有效，螺钉型号中的逗号保持在同一 CSV 单元格',()=>{
  const xa=connectorArgument('xa:bottom,awg=24,od=1.2,contact=SXA-001T-P0.6');
  assert.deepEqual(xa,{family:'xa',pin1:'bottom',awg:24,od:1.2,contact:'SXA-001T-P0.6'});
  for(const value of ['xa:,awg=23','xa,awg=24,awg=22','xa,od=1.1e0','xa,awg=24.5','xa,od=1.2,contact=',
    'ph,unknown=1','ph,awg=23,od=1','xh,od=1.3,contact=SXA-001T-P0.6','ph,','xh,awg=0x18']){
    assert.throws(()=>terminal('J51',6,connectorArgument(value)));
  }
  const pair=selectConnectors(6,{J51:xa,J52:'mkds'});
  assert.equal(matingReview(pair).status,'manual');
  const csv=connectorCSV(pair);
  assert.match(csv,/"MKDS 1,5\/6-5,08","1710726"/);
  assert.match(csv,/"SXA-001T-P0\.6","6","24","1\.2"/);
  assert.equal(matingReview(selectConnectors(6,{J51:xa,J52:'xa:top'})).status,'interchangeable');
  assert.equal(matingReview(selectConnectors(6,{J51:xa,J52:'xh'})).status,'different');
});
