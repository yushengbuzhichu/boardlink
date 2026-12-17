import {test} from 'node:test';
import assert from 'node:assert/strict';
import {campaign,reproduceMutation} from '../src/campaign.mjs';
import {inspectSystem} from '../src/system.mjs';
import {rigLibrary} from '../src/library.mjs';
import {assembleRig} from '../src/rig.mjs';

test('S07 对全体 72 种单点变体逐一核对独立预期',()=>{
  const base=assembleRig(rigLibrary(),'v1');
  const {cases,...counts}=campaign(base);
  assert.deepEqual(counts,{total:72,opens:19,swaps:53,conflicts:71,pending:0,equivalent:1,unchangedTopology:3,review:0});
  assert.equal(new Set(cases.map(v=>v.id)).size,72);
  for (const item of cases){
    // Only cores 2 & 6 of H2 share ground on both ends. Every open is prohibited.
    const expect=item.id==='H2-swap-2-6'?'pass':'conflict';
    assert.equal(item.status,expect,item.id);
    assert.equal(inspectSystem(reproduceMutation(base,item)).status,expect);
    if(item.mode==='open')assert.ok(item.codes.includes('REQUIRED_OPEN'));
    if(['H2-open-2','H2-open-6'].includes(item.id)){
      assert.equal(item.topologySame,true);
      assert.equal(item.equivalent,false);
    }
  }
  assert.equal(inspectSystem(base).status,'pass');
});
test('故障注入拒绝以有错的线束为基准',()=>{
  assert.throws(()=>campaign(assembleRig(rigLibrary(),'v2')),/基准/);
});
