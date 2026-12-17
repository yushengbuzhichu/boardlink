import test from 'node:test';
import assert from 'node:assert/strict';
import { readNetlist, selectBoard } from '../src/netlist.mjs';

const fixture = {version:'2.0.0', components: {
  gge12: {props:{Designator:'J4'}, pinInfoMap:{
    x:{number:'10',net:'GND'}, y:{number:'2',net:'TX'}, 'A1':{net:'VIN'}, '01':{net:''}
  }}
}};

test('真实字段 pinInfoMap，保留补零针号、空网络与字母针号', () => {
  const n = readNetlist('\ufeff' + JSON.stringify(fixture));
  assert.deepEqual(n.components[0].pins.map(p => p.number), ['01','2','10','A1']);
  assert.equal(n.components[0].pins[0].net,'');
  assert.equal(n.components[0].pins[1].role,'unknown');
  assert.equal(n.components[0].pins[1].required,null);
});
test('声明绑定到针号，不会因为 TX 这样的网名擅自通过', () => {
  const n=readNetlist(fixture);
  const conf={name:'板',ref:'J4',declarations:{'2':{net:'TX',role:'tx',required:true}}};
  assert.equal(selectBoard(n,conf).pins[1].role,'tx');
  assert.equal(n.components[0].pins[1].role,'unknown');
  assert.throws(()=>selectBoard(n,{...conf,declarations:{'2':{net:'RX'}}}),/不符/);
  assert.throws(()=>selectBoard(n,{...conf,declarations:{'1':{}}}),/不存在/);
  assert.throws(()=>selectBoard(n,{...conf,ref:'P2'}),/找不到/);
});
test('兼容数组，拒绝缺号、重复、损坏输入', () => {
  const component={designator:'X1',pins:[{number:1,net:'GND'}]};
  assert.equal(readNetlist({components:[component]}).components[0].pins[0].number,'1');
  assert.throws(()=>readNetlist({components:[component,component]}),/重复/);
  assert.throws(()=>readNetlist({components:[{...component,pins:[{}]}]}),/针号/);
  assert.throws(()=>readNetlist({components:[{...component,pins:[...component.pins,...component.pins]}]}),/重复/);
  for (const bad of ['<xml>', 'null', '{}', '{"components":{}}']) assert.throws(()=>readNetlist(bad));
});
