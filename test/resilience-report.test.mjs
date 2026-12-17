import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {mkdtemp,readFile} from 'node:fs/promises';
import {root,rigLibrary} from '../src/library.mjs';
import {assembleRig} from '../src/rig.mjs';
import {resilienceCSV,resilienceHTML,resilienceReport,resilienceSummary} from '../src/resilience-report.mjs';

const kit=rigLibrary(),rig=v=>assembleRig(kit,v);
const pair={from:'CTRL/J10.2',to:'DRV/J30.2'};
test('整机电气结论与两点容错目标分开评定，不把异常短接、固定连接或断路标成通过',()=>{
  const old=resilienceReport(rig('v1'),pair),ok=resilienceReport(rig('redundant'),pair);
  assert.equal(old.electrical.status,'pass');assert.equal(old.status,'conflict');
  assert.equal(ok.status,'pass');assert.equal(ok.goal.coreStatus,'pass');
  assert.equal(resilienceReport(rig('redundant'),{...pair,bundles:1}).status,'conflict');
  const bad=resilienceReport(rig('overload'),{...pair,cores:0});
  assert.equal(bad.goal.targetStatus,'pass');assert.equal(bad.status,'conflict');
  const fixed=resilienceReport(rig('v1'),{from:'DRV/J30.2',to:'DRV/J30.6'});
  assert.equal(fixed.status,'pending');assert.match(resilienceSummary(fixed),/固定插合/);
  const open=resilienceReport(rig('v1'),{from:'CTRL/J10.1',to:pair.to,cores:0});
  assert.equal(open.status,'conflict');assert.match(resilienceHTML(open),/原装两点已不通/);
  for(const goals of [{cores:0.5},{bundles:201},{cores:-1},{bundles:'1'}])
    assert.throws(()=>resilienceReport(rig('v1'),{...pair,...goals}),/整数/);
});
test('逐芯和整束重放表单独记录，报告转义用户内容，CSV 不允许公式起始符',()=>{
  const p=rig('redundant');p.title='</title><script>bad()</script>';p.harnesses[0].id='+MAIN';
  const r=resilienceReport(p,pair),html=resilienceHTML(r),csv=resilienceCSV(r);
  assert.doesNotMatch(html,/<script>/);assert.match(html,/&lt;script&gt;/);
  assert.match(html,/2 条不共用线芯的路径/);
  assert.match(csv,/"'\+MAIN:2"/);assert.doesNotMatch(csv,/"\+MAIN/);
  assert.equal(csv.trim().split('\r\n').length,1+20+3+2);
  assert.equal((csv.match(/"失联"/g)??[]).length,4);
  const old=resilienceReport(rig('v1'),pair);
  assert.match(resilienceSummary(old),/H1:2/);
  assert.match(resilienceHTML(old),/单束拔除即失联/);
});
test('CLI 断线审查可复读导出的原装输入，按目标返回退出状态，已有目录禁止复用',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'bl-cores-')),out=join(dir,'report');
  const run=(...args)=>spawnSync(process.execPath,['bin/boardlink.mjs','resilience',...args],{cwd:root,encoding:'utf8',windowsHide:true});
  const p=['--from',pair.from,'--to',pair.to];
  for(const opts of [[],['--from',pair.from],[...p,'--cores','1.0'],[...p,'--bundles','-1'],[...p,'--fix']])
    assert.equal(run('v1',...opts).status,1);
  assert.equal(run('v1',...p).status,2);
  assert.equal(run('v1',...p,'--cores','0').status,0);
  assert.equal(run('v1','--from','DRV/J30.2','--to','DRV/J30.6').status,3);
  const a=run('redundant',...p,'--out',out,'--json');
  assert.equal(a.status,0,a.stderr);
  const r=JSON.parse(a.stdout);
  assert.deepEqual(JSON.parse(await readFile(join(out,'report.json'),'utf8')),r);
  assert.equal(await readFile(join(out,'outages.csv'),'utf8'),resilienceCSV(r));
  assert.equal(await readFile(join(out,'index.html'),'utf8'),resilienceHTML(r));
  assert.deepEqual(JSON.parse(run(join(out,'system.json'),...p,'--json').stdout),r);
  assert.equal(run('redundant',...p,'--bundles','1').status,2);
  assert.equal(run('redundant',...p,'--out',out).status,1);
});
