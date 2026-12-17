import {test} from 'node:test';
import assert from 'node:assert/strict';
import {terminal,connectorOptions,selectConnectors,matingReview,connectorCSV} from '../src/connectors.mjs';
import {layoutAdapter} from '../src/layout.mjs';
import {generateAdapter} from '../src/generate-adapter.mjs';
import {auditCopper} from '../src/copper.mjs';
import {auditNative} from '../src/audit-native.mjs';
import {verifyConnectorPads} from '../src/verify-generated.mjs';
import {electricalPcbNetlist,cleanAdapterNetlist} from '../src/adapter-io.mjs';

const order=[2,1,4,3,5,6],connectors={J51:'bni-a:top',J52:'bni-b:bottom'};
test('单排 BNI 与 PSI 只列厂家表内的组合，异键和带柱为两个条件',()=>{
  const rows=[
    ['bni-a',6,'B06B-BNISK-A-1','BNIRP-06V-A-S'],['bni-b',6,'B06B-BNIMK-B-1','BNIRP-06V-B-M'],
    ['bni-c',6,'B06B-BNIEK-C-1','BNIRP-06V-C-E'],['psi-a',2,'B02B-PSILE-A1','PSIP-02V-LE-A'],
    ['psi-b',3,'B03B-PSIY-B1','PSIP-03V-Y-B'],['psi-c',4,'B04B-PSIR-C1','PSIP-04V-R-C'],
    ['xa-boss',6,'B06B-XASK-1-A','XAP-06V-1']];
  for(const [family,n,m,h] of rows){
    const t=terminal('J51',n,family);assert.equal(t.model,m);assert.equal(t.mate,h);
    if(family.startsWith('bni'))assert.equal(t.retainer,'BNIS-06V');
  }
  for(const [group,counts] of [['BNI',[2,3,6]],['PSI',[2,3,4]]]){
    for(let n=2;n<=16;n++){
      const options=connectorOptions(n).filter(t=>t.group===group);
      assert.equal(options.length,counts.includes(n)?3:0);
      for(const a of options)for(const b of options){
        const review=matingReview(selectConnectors(n,{J51:a.id,J52:b.id+':bottom'}));
        assert.equal(review.status,a.key===b.key?'interchangeable':'keyed');
      }
    }
  }
  assert.equal(matingReview(selectConnectors(6,{J51:'xa',J52:'xa-boss'})).status,'interchangeable');
  assert.equal(matingReview(selectConnectors(2,{J51:'bni-a',J52:'psi-b'})).status,'different');
  const csv=connectorCSV(selectConnectors(6,connectors));
  assert.match(csv,/"A","本色","BNIS-06V","1.75","2.7","1.4"/);
  assert.match(csv,/"B","绿","BNIS-06V","1.75","-2.7","-1.4"/);
  for(const awg of [20,22,24]){
    assert.equal(terminal('J51',6,{family:'bni-a',awg,od:1.3,contact:'SBNI-01T-P0.5'}).wireCheck,'dimensions-checked');
  }
  for(const awg of [19,21,23,25])assert.throws(()=>terminal('J51',6,{family:'bni-b',awg}),/匹配/);
});
test('图纸孔位随整个封装旋转，重新写出工程后保留孔位与电气针号',()=>{
  for(const [family,n,dx,dy,drill] of [['bni-c',6,2.7,1.4,1.75],['psi-c',4,4.5,1.65,1.35],['xa-boss',15,-1.6,1.6,1.25]]){
    const p=Array.from({length:n},(_,i)=>n-i);
    for(const angle of ['top','bottom']){
      const g=generateAdapter(p,{traceWidth:28,connectors:{J51:family+':'+angle,J52:family+':'+angle}});
      assert.equal(g.written.pins,n*2);assert.equal(g.written.process.mechanicalHoles,2);
      assert.ok(g.written.process.holeToCopperMil>=12);
      for(const c of g.layout.components){
        const [h]=c.mechanical,a=c.pads[0],s=angle==='top'?1:-1;
        assert.ok(Math.abs((h.x-a.x)*.0254-s*dx)<.00003);
        assert.ok(Math.abs((h.y-a.y)*.0254-s*dy)<.00003);
        assert.ok(Math.abs(h.drill*.0254-drill)<.00002);
      }
    }
  }
});
test('同时篡改两侧库记录时仍拒绝定位孔漏钻、镜像、错镀、错网、铜环或偏孔',()=>{
  const b=generateAdapter(order,{connectors});
  for(const mutation of [()=>null,h=>h.centerX*=-1,h=>h.centerY++,h=>h.plated=true,h=>h.num='7',h=>h.netName='GND',
    h=>h.hole.width++,h=>h.defaultPad.width++,h=>h.padOffsetY=1,h=>h.layerId=1]){
    const g=structuredClone(b);
    for(const f of ['pcb/PCB1.epcb2','sch/Interface/P1.esch2']){
      let changed=false;
      g.files[f]=g.files[f].split('\n').map(line=>{
        if(changed||!line.includes('"type":"PAD"')||!line.includes('"plated":false'))return line;
        const i=line.indexOf('||'),v=JSON.parse(line.slice(i+2,-1));changed=true;
        return mutation(v)===null?null:line.slice(0,i+2)+JSON.stringify(v)+'|';
      }).filter(l=>l!==null).join('\n');
      assert.ok(changed);
    }
    assert.throws(()=>auditNative(g,order,20,connectors));
  }
  const board=layoutAdapter(order,{connectors});
  const h=board.components[0].mechanical[0];board.tracks.push({net:board.tracks[0].net,layer:1,width:20,x1:h.x-2,x2:h.x+2,y1:h.y,y2:h.y});
  assert.throws(()=>auditCopper(board),/距铜/);
});
test('只有空号、无网、非金属化且与实际焊盘一一对应的 PCB 空项可排除',()=>{
  const b=layoutAdapter(order,{connectors});
  const data={version:'2.0.0',components:{}},pads=[];
  for(const c of b.components){
    const pinInfoMap={'':{name:'',number:'',net:''}};
    for(const p of c.pads){
      const n=String(p.number);pinInfoMap[n]={name:'',number:n,net:p.net};
      pads.push({ref:c.ref,number:n,net:p.net,plated:true,layer:12,x:p.x,y:p.y,shape:['ELLIPSE',p.diameter,p.diameter],hole:['ROUND',p.drill]});
    }
    const [h]=c.mechanical;
    pads.push({ref:c.ref,number:'',net:'',plated:false,layer:12,x:h.x,y:h.y,shape:['ELLIPSE',h.drill,h.drill],hole:['ROUND',h.drill]});
    data.components[c.ref]={props:{Designator:c.ref},pinInfoMap};
  }
  const raw=JSON.stringify(data);
  assert.throws(()=>cleanAdapterNetlist(raw));
  assert.deepEqual(verifyConnectorPads(b,pads),pads);
  assert.deepEqual(electricalPcbNetlist(raw,pads).components.map(c=>c.pins.length),[6,6]);
  for(const fn of [p=>p.pop(),p=>p.push(p.at(-1)),p=>p.at(-1).net='GND',p=>p.at(-1).plated=true,
    p=>p.at(-1).layer=2,p=>p.at(-1).shape[2]++,p=>p.at(-1).hole[0]='SLOT',p=>p.at(-1).number='7']){
    const q=structuredClone(pads);fn(q);assert.throws(()=>verifyConnectorPads(b,q));
    assert.throws(()=>electricalPcbNetlist(raw,q));
  }
  const q=structuredClone(pads);q.at(-1).x++;assert.throws(()=>verifyConnectorPads(b,q),/定位孔/);
  data.components.J51.pinInfoMap[''].net='LIVE';
  assert.throws(()=>electricalPcbNetlist(JSON.stringify(data),pads),/定位孔/);
});

import {keyingOptions} from '../src/connectors.mjs';
test('异键建议按改动端数排序，保留封胶输入、已选压接件、线材与原方向',()=>{
  const blank=selectConnectors(6);
  assert.deepEqual(keyingOptions(blank),[]);
  const [newPair]=keyingOptions(blank,{fixedInput:false});
  assert.equal(newPair.id,'bni-a_bni-b');assert.equal(newPair.count,2);
  assert.equal(keyingOptions(selectConnectors(8),{fixedInput:false}).length,0);
  const b={family:'bni-c',pin1:'bottom',awg:22,od:1.5,contact:'SBNI-01T-P0.5'};
  const base=selectConnectors(6,{J51:b,J52:b});
  const [plan]=keyingOptions(base);
  assert.deepEqual(plan.changes,['J52']);assert.deepEqual(plan.choices.J51,b);
  assert.deepEqual(plan.choices.J52,{...b,family:'bni-a'});assert.equal(plan.count,1);
  assert.equal(matingReview(plan.specs).status,'keyed');assert.equal(matingReview(base).status,'interchangeable');
  assert.deepEqual(keyingOptions(plan.specs),[]);
  const wrong=selectConnectors(3,{J51:b,J52:{family:'ph',contact:'SPH-002T-P0.5S'}});
  assert.deepEqual(keyingOptions(wrong),[]);assert.deepEqual(keyingOptions(wrong,{fixedInput:false}),[]);
  const wires=selectConnectors(3,{J51:{family:'xh',awg:24,od:1.1},J52:'header'});
  assert.deepEqual(keyingOptions(wires,{fixedInput:false}),[]);
  const two=keyingOptions(selectConnectors(2,{J52:'psi-c'}),{fixedInput:false});
  assert.deepEqual(two.map(x=>[x.group,x.count]),[['PSI',1],['BNI',2]]);
});
