import {test} from 'node:test';
import assert from 'node:assert/strict';
import {loadBus,fieldFile,netSignature} from '../src/rs485-load.mjs';
import {portableKit,fieldScenarios,fieldScenario,readObservations,readingSchema} from '../src/rs485-kit.mjs';
import {inspectBus} from '../src/rs485.mjs';
import {repairBus} from '../src/rs485-repair.mjs';
import {powerReport} from '../src/power.mjs';

test('relative bindings, sanitized portable data and seven distinct field scenarios',async()=>{
  const root=await loadBus(fieldFile),a=await loadBus('field');
  assert.deepEqual(root,a);assert.equal(a.proofs,null);assert.deepEqual(portableKit(a.kit),a.kit);
  const frozen=structuredClone(a.kit);
  for(const scenario of Object.keys(fieldScenarios)){
    const k=fieldScenario(a.kit,scenario),r=inspectBus(k.config,k.netlists),p=repairBus(k.config,k.netlists);
    assert.deepEqual((await loadBus('field',{scenario})).kit,k);
    assert.equal(r.status,['sag','normal'].includes(scenario)?'pass':'conflict');
    const v=powerReport(r.project,k.power);
    if(scenario==='sag'){
      assert.equal(v.nominal.status,'pass');assert.equal(v.failed.length,8);
      assert.ok(Math.abs(v.nominal.loads.at(-1).minV-9.089332744)<1e-8);
    }
    if(scenario==='sealed'){assert.equal(p.state,'blocked');continue;}
    assert.equal(p.verified.status,'pass');
    const fixed=powerReport(p.verified.project,k.power);
    assert.equal(fixed.status,scenario==='sag'?'conflict':'pass');
    assert.equal(fixed.trials.length,scenario==='split'?7:8);
  }
  assert.deepEqual(a.kit,frozen);
  await assert.rejects(loadBus(fieldFile,{scenario:'crossed'}),/仅适用于/);
  await assert.rejects(loadBus('field',{scenario:'toString'}),/预置工况/);
});

test('signature ignores editor metadata and order, detects changed values, networks and models',async()=>{
  const {netlists:{CTRL}}=(await loadBus('field')).kit;
  const mutate=f=>{const b=structuredClone(CTRL);f(b.components);return netSignature(b);};
  const sig=netSignature(CTRL);
  assert.equal(mutate(a=>a.reverse().forEach(c=>c.pins.reverse())),sig);
  assert.equal(mutate(a=>a[0].editorMetadata='ignored'),sig);
  assert.notEqual(mutate(a=>a[0].pins[0].net='ALT'),sig);
  assert.notEqual(mutate(a=>a.find(c=>c.designator==='R3').value='121R'),sig);
  assert.notEqual(mutate(a=>a.find(c=>c.designator==='U2').name='X'),sig);
});

test('portable inputs carry no local bindings and observation examples are marked as simulations',async()=>{
  const {kit}=await loadBus('field');
  assert.throws(()=>portableKit({...kit,bindings:{}}));assert.throws(()=>portableKit({...kit,netlists:{}}));
  const raw={schema:readingSchema,source:'simulation',readings:{END:60}};
  assert.deepEqual(readObservations(raw),raw);
  for(const changed of [{source:'verified'},{readings:{}},{schema:'other'},{comment:'extra'}])
    assert.throws(()=>readObservations({...raw,...changed}));
});
