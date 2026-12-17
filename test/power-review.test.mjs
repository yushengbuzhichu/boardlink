import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {mkdtemp,readFile,writeFile,readdir} from 'node:fs/promises';
import {root,rigLibrary} from '../src/library.mjs';
import {assembleRig} from '../src/rig.mjs';
import {powerHTML} from '../src/power-html.mjs';
import {assessPower,powerSummary,powerCSV,currentCSV,wirePlanCSV,casePassed,powerCases} from '../src/power-review.mjs';
const path=id=>join(root,'examples/system/power',id+'.json');
const load=async file=>JSON.parse(await readFile(file,'utf8'));
const kit=rigLibrary(),rig=(id='redundant')=>assembleRig(kit,id);
const goal='H1:2,H1:9,H2:2,H2:6';
const input=async()=>({...await load(path('rover')),watch:goal.split(',')});
const csvSize=(csv,n)=>{
  const rows=csv.trim().split('\r\n');
  assert.ok(rows.every(row=>row.split('","').length===n),'incorrect number of CSV fields');
  return rows.length-1;
};
test('原装、建议、已采用三种状态分开，额外断路不计入指定目标，报告与导出行数可核',async()=>{
  const p=rig(),s=await input(),stock=await load(path('stock'));
  const a=assessPower(p,s),b=assessPower(p,s,{stock}),c=assessPower(p,s,{stock,fix:true,scan:true});
  assert.equal(a.status,'conflict');assert.equal(b.status,'conflict');assert.equal(b.applied,false);
  assert.equal(b.plan.state,'optimal');assert.equal(c.status,'pass');assert.equal(c.applied,true);
  assert.equal(c.before.status,'conflict');assert.deepEqual(c.before.profile,s);
  assert.equal(powerCases(c).filter(casePassed).length,5);
  assert.match(powerSummary(b),/未更改配置/);assert.match(powerSummary(c),/10.60 mV/);
  assert.match(powerHTML(c),/改线后复算/);assert.match(powerHTML(c),/额外排查/);
  assert.equal(csvSize(wirePlanCSV(c.plan),19),3);assert.equal(csvSize(currentCSV(c),22),46);
  // Five solved states × 3 loads. Six other faults isolate 2,1,1,1,2,1 loads.
  assert.deepEqual(c.trials.filter(t=>t.state==='open').map(t=>t.affected.length),[2,1,1,1,2,1]);
  assert.equal(csvSize(powerCSV(c),17),23);
  const limited=assessPower(p,s,{stock,fix:true,budget:41});
  assert.equal(limited.plan.state,'incomplete');assert.ok(!limited.applied);
  assert.throws(()=>wirePlanCSV(limited.plan),/没有/);
  const disconnected=assessPower(p,s,{stock,fix:true,open:['H1:2','H1:9']});
  assert.equal(disconnected.status,'conflict');assert.equal(disconnected.applied,false);
  assert.match(powerHTML(disconnected),/加粗仍然断路/);assert.match(powerSummary(disconnected),/回路断开/);
  const blocked=assessPower(rig('unknown'),s,{stock});
  assert.equal(csvSize(powerCSV(blocked),17),1);assert.match(powerHTML(blocked),/未计算压降/);
});
test('储备不够也要拦截，未计算支路上限及标记字符须如实显示',async()=>{
  const p=rig(),s=await input(),stock=await load(path('stock'));
  s.watch=[];stock.reserveMv=12;
  const r=assessPower(p,s,{stock});
  assert.equal(r.nominal.status,'pass');assert.equal(r.status,'conflict');
  assert.match(powerHTML(r),/电压储备不足/);
  p.title='</title><script>boom</script>';s.title='<img src=x onerror=alert(1)>';
  p.harnesses[0].id='+MAIN';s.cables['+MAIN']=s.cables.H1;delete s.cables.H1;
  delete s.cables['+MAIN'].maxMa;
  const x=assessPower(p,s,{scan:true}),html=powerHTML(x);
  assert.doesNotMatch(html,/<script>|<img/);assert.match(html,/&lt;img/);
  assert.match(html,/条支路未设上限/);assert.match(currentCSV(x),/"'\+MAIN:2"/);
  assert.doesNotMatch(powerCSV(x),/"\+MAIN/);
  assert.throws(()=>assessPower(p,s,{stock:null}));
});
test('命令行导出、独立重放与错误边界',async()=>{
  const tmp=await mkdtemp(join(tmpdir(),'bl-power-')),out=join(tmp,'fixed'),base=join(tmp,'base');
  const run=(key,...args)=>spawnSync(process.execPath,['bin/boardlink.mjs','power',key,...args],
    {cwd:root,encoding:'utf8',windowsHide:true,maxBuffer:8*1024**2});
  const p=['--profile',path('rover')],q=[...p,'--stock',path('stock'),'--watch',goal];
  for(const opts of [[],[...q,'--fix'],[...p,'--fix','--out',out],[...p,'--budget','10'],
    [...q,'--budget','-1'],[...p,'--watch','H2:2,H2:2'],[...p,'--disconnect','H1:3'],[...p,'--watch','H1:2,']])
    assert.equal(run('redundant',...opts).status,1);
  assert.equal(run('v2',...p).status,2);assert.equal(run('unknown',...p).status,3);
  assert.equal(run('v1',...p).status,2);assert.equal(run('redundant',...p).status,0);
  assert.equal(run('redundant',...p,'--disconnect','H1:2,H1:9').status,2);
  assert.equal(run('redundant',...q,'--out',base).status,2);
  const result=run('redundant',...q,'--fix','--out',out,'--scan','--json');
  assert.equal(result.status,0,result.stderr);
  const r=JSON.parse(result.stdout);assert.deepEqual(await load(join(out,'report.json')),r);
  assert.equal(await readFile(join(out,'index.html'),'utf8'),powerHTML(r));
  assert.equal(await readFile(join(out,'wire-changes.csv'),'utf8'),wirePlanCSV(r.plan));
  assert.deepEqual(await load(join(base,'proposed-profile.json')),await load(join(out,'profile.json')));
  assert.deepEqual(await load(join(base,'profile.json')),await load(join(out,'before-profile.json')));
  assert.ok(!(await readdir(base)).includes('before-profile.json'));
  const rerun=run(join(out,'system.json'),'--profile',join(out,'profile.json'),'--stock',join(out,'stock.json'),'--scan','--json');
  assert.equal(rerun.status,0,rerun.stderr);assert.deepEqual(JSON.parse(rerun.stdout).nominal,r.nominal);
  const stub=join(tmp,'invalid.json');await writeFile(stub,'null',{flag:'wx'});
  assert.equal(run('redundant',...p,'--stock',stub).status,1);
  assert.equal(run('v1',...p,'--out',out).status,1);
  assert.deepEqual(await load(join(out,'report.json')),r);
});
