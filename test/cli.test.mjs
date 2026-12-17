import test from 'node:test';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { root } from '../src/library.mjs';

const run=(...args)=>spawnSync(process.execPath,['bin/boardlink.mjs',...args],{cwd:root,encoding:'utf8',windowsHide:true});
test('定位输入按位号和针号分隔，参数错误不触发客户端',()=>{
  assert.match(run('focus','sample.eprj3','--pin','J30').stderr,/位号/);
  const bad=spawnSync(process.execPath,['bin/boardlink.mjs','focus','sample.eprj3','--pin','J30.1','--out','unused'],{
    cwd:root,encoding:'utf8',env:{...process.env,BOARDLINK_EDA:'relative'},windowsHide:true});
  assert.match(bad.stderr,/绝对路径/);
});
test('整机子命令对锁定、旧版线序、修复和未知预算分别判定',()=>{
  const bad=run('system','v2','--solve','H2','--json');
  assert.equal(bad.status,2,bad.stderr);assert.equal(JSON.parse(bad.stdout).repair.checked,720);
  const fix=run('system','v2','--solve','H2','--fix','--json');
  assert.equal(fix.status,0,fix.stderr);assert.equal(JSON.parse(fix.stdout).before.counts.conflict,3);
  assert.equal(run('system','locked','--solve','H2','--fix').status,1);
  assert.equal(run('system','unknown').status,3);
});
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
