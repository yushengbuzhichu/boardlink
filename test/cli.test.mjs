import test from 'node:test';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { root } from '../src/library.mjs';

const run=(...args)=>spawnSync(process.execPath,['bin/boardlink.mjs',...args],{cwd:root,encoding:'utf8',windowsHide:true});
test('命令行三种判定和输入错误有独立的退出码',()=>{
  for(const [id,exit] of [['C01',0],['C02',2],['C03',2],['C04',2],['C05',3],['B01',2],['B02',2]]) {
    const result=run('demo',id,'--json');
    assert.equal(result.status,exit,result.stderr);
    assert.equal(JSON.parse(result.stdout).project.schema,'boardlink/1');
  }
  assert.equal(run('demo','C06').status,1);
  assert.equal(run('demo','C05','--fix').status,1);
  assert.equal(run('demo','C01','--order','1,1,2,3').status,1);
  assert.equal(run('demo','C01','--unknown').status,1);
});
test('实际清单沿用线束、手工改线和建议修复都可复查',()=>{
  const old=run('check','examples/input.json','--json');
  assert.deepEqual(JSON.parse(old.stdout).diff.newConflicts.map(c=>c.id),['1','2']);
  for(const args of [['--fix'],['--order','2,1,3,4']]) {
    const r=run('check','examples/input.json','--json',...args);
    assert.equal(r.status,0,r.stderr);
    assert.equal(JSON.parse(r.stdout).review.changes.resolved.length,2);
  }
});
