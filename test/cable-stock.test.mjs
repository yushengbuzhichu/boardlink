import {test} from 'node:test';
import assert from 'node:assert/strict';
import {connectInput} from '../src/connect-io.mjs';
import {normalizeStock,compareStock,stockHTML} from '../src/cable-stock.mjs';

const drive=(await connectInput('drive')).project;
const base=(id,order,extra={})=>({id,name:id,map:{format:'boardlink-pin-map/1',order,outputs:6},
  left:{family:'xa-boss',count:9,pin1:'top'},right:{family:'bni-c',count:6,pin1:'bottom'},
  source:'user',sealed:false,repinnable:false,reversible:false,mating:'confirmed',...extra});

test('库存比对按物理孔位选择直用、封胶转接和缺芯拒绝',()=>{
  const stock=normalizeStock({format:'boardlink-cable-stock/1',items:[
    base('direct',[2,1,4,3,5,null,null,null,6]),
    base('sealed',[1,2,4,3,5,null,null,null,6],{source:'demo',sealed:true,mating:'unknown'}),
    base('missing',[2,1,4,3,5,null,null,null,null],{sealed:true})
  ]});
  const report=compareStock(drive,stock);
  assert.deepEqual(report.target.order,[2,1,4,3,5,null,null,null,6]);
  assert.equal(report.items[0].result.action,'direct');
  assert.equal(report.items[1].result.action,'bridge-review');
  assert.equal(report.items[1].result.adapter.map.order[0],2);
  assert.equal(report.items[2].result.action,'unusable');
  assert.deepEqual(report.items[2].result.missing,[9]);
  assert.equal(report.chosen,'direct');
  assert.match(stockHTML(report),/成品线库存比对/);
});

test('库存档案拒绝端子针数与映射不一致或重复编号',()=>{
  assert.throws(()=>normalizeStock({format:'boardlink-cable-stock/1',items:[
    base('bad',[2,1,4,3,5,null,null,null,6],{left:{family:'xa-boss',count:8,pin1:'top'}})
  ]}),/针数与映射/);
  assert.throws(()=>normalizeStock({format:'boardlink-cable-stock/1',items:[
    base('same',[2,1,4,3,5,null,null,null,6]),base('same',[2,1,4,3,5,null,null,null,6])
  ]}),/重复/);
});
