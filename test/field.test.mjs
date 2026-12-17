import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {inspect} from '../src/engine.mjs';
const p=JSON.parse(readFileSync(new URL('../examples/field/sps30.json',import.meta.url)));
test('R01 真实传感器换线，SEL 必须浮空，逻辑裕量与最大耐压独立',()=>{
  const r=inspect(p).current;
  assert.equal(r.status,'conflict');
  assert.equal(r.rows[3].items[0].code,'NC_CONNECTED');
  assert.match(r.rows[1].items[0].message,/0.29 V.*0.59 V/);
  assert.match(r.rows[2].items[0].message,/0.9 V.*0.4 V/);
  assert.equal(r.rows[2].status,'pending');
  const q=structuredClone(p);q.wires[3].b=null;
  assert.equal(inspect(q).current.status,'pending');
  q.left.pins[1].logic.highMin=2.2;
  assert.equal(inspect(q).current.rows[1].status,'conflict');
  assert.equal(inspect(q).current.rows[1].items[0].code,'LOGIC_MARGIN');
});
