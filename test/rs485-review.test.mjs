import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtemp,readFile,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {root} from '../src/library.mjs';
import {loadBus,readBusJSON} from '../src/rs485-load.mjs';
import {readingSchema} from '../src/rs485-kit.mjs';
import {assessBus,busSummary} from '../src/rs485-review.mjs';
import {busFiles,busWorkOrder} from '../src/rs485-export.mjs';
import {busHTML} from '../src/rs485-html.mjs';

const field=async scenario=>(await loadBus('field',{scenario})).kit;
const obs=readings=>({schema:readingSchema,source:'simulation',readings});
const csvSize=(s,n)=>{
  const rows=s.trim().split('\r\n');
  assert.ok(rows.every(row=>row.split('","').length===n));
  return rows.length-1;
};

test('report can distinguish declarations, single probe, contradictory observations and simulated retest',async()=>{
  const k=await field('misplaced'),first=assessBus(k,{observations:obs({CTRL:60.79})});
  assert.equal(first.status,'conflict');assert.equal(first.current.readingStatus,'pending');
  assert.equal(first.current.survey.remaining.id,'LINE');assert.equal(first.plan.ready,false);
  assert.match(busSummary(first),/建议再测 LINE/);
  const probes=obs({CTRL:60.79,END:66.49}),r=assessBus(k,{observations:probes});
  assert.equal(r.status,'conflict');assert.equal(r.current.readingStatus,'pass');assert.equal(r.plan.ready,true);
  assert.match(busHTML(r),/模拟读数/);assert.match(busHTML(r),/CTRL \+ LINE/);
  assert.throws(()=>assessBus(k,{observations:probes,fix:true}),/不能/);
  const broken=await field('crossed');
  for(const invalid of [null,obs({X:1}),obs({CTRL:''}),obs({END:-1})])
    assert.throws(()=>assessBus(broken,{observations:invalid}));
  const good=await field('normal'),bad=assessBus(good,{observations:probes});
  assert.equal(bad.current.bus.status,'pass');assert.equal(bad.status,'conflict');assert.match(busHTML(bad),/读数与声明装配不符/);
  const both=assessBus(good,{observations:obs({CTRL:61.24,END:63.05})});
  assert.equal(both.status,'conflict');assert.match(busHTML(both),/联合排除 1 种/);
  assert.equal(assessBus(good,{observations:obs({CTRL:61.4})}).status,'pending');
  assert.equal(assessBus(good,{observations:obs({CTRL:62.15,END:62.15})}).status,'pass');
});

test('a passed electrical repair cannot override load targets, an unsupported model or stale lengths',async()=>{
  const k=await field('crossed');k.config.stations[0].feed.voltage[0]=9.7;
  const r=assessBus(k,{fix:true});
  assert.equal(r.applied,false);assert.equal(r.status,'conflict');assert.equal(r.plan.ready,false);
  assert.equal(r.current.power.state,'blocked');assert.throws(()=>busWorkOrder(r.plan));
  assert.ok(!Object.hasOwn(await busFiles(k,r),'work-order.csv'));
  const m=await field('normal');m.power.cables.W2.lengthMm=18000;
  assert.throws(()=>assessBus(m),/长度/);
  delete m.power;delete m.config.cables[0].loopOhm;
  const limited=assessBus(m);assert.equal(limited.current.survey.state,'blocked');assert.equal(limited.status,'pending');
  delete m.meter;assert.equal(assessBus(m).status,'pass');
  assert.throws(()=>assessBus(m,{observations:obs({END:60})}));
});

test('each export distinguishes the original and returned copy, never produces a work order on a sealed conflict',async()=>{
  const k=await field('crossed'),r=assessBus(k,{fix:true}),files=await busFiles(k,r);
  assert.equal(r.before.status,'conflict');assert.equal(r.status,'pass');assert.ok(r.applied);
  assert.equal(Object.keys(files).length,14);
  assert.equal(csvSize(files['contacts.csv'],17),12);assert.equal(csvSize(files['work-order.csv'],12),4);
  assert.equal(csvSize(files['meter-sheet.csv'],9),3);assert.equal(csvSize(files['ranges.csv'],12),60);
  assert.equal(csvSize(files['findings.csv'],6),4);
  assert.deepEqual(JSON.parse(files['original-kit.json']),k);assert.deepEqual(JSON.parse(files['kit.json']),await field('normal'));
  assert.equal(assessBus(JSON.parse(files['kit.json'])).status,'pass');
  assert.match(files['index.html'],/原装诊断/);assert.match(files['index.html'],/返工副本/);
  const sealed=await field('sealed'),q=assessBus(sealed,{fix:true}),f=await busFiles(sealed,q);
  assert.equal(q.applied,false);assert.equal(q.status,'conflict');assert.ok(!f['work-order.csv']&&!f['proposed-kit.json']);
  assert.match(f['index.html'],/未签发工单/);
  const sag=await field('sag');assert.match(busHTML(assessBus(sag)),/未通过 8 项/);
});

test('reports encode text and shield spreadsheet formulas on user-defined pins and cores',async()=>{
  const k=await field('normal');
  k.config.title='<img src=x onerror=boom>';k.config.stations[0].name='</b><script>bad()</script>';
  k.config.cables[0].wires[2].pair=k.config.cables[0].wires[3].pair='+D';k.config.cables[0].dataPairs=['+D'];
  const files=await busFiles(k,assessBus(k));assert.doesNotMatch(files['index.html'],/<script>|<img/);
  assert.match(files['index.html'],/&lt;script&gt;/);assert.match(files['contacts.csv'],/"'\+D"/);
});

test('rs485 CLI exercises all status codes, fresh output, simulation input and isolated kit replay',async()=>{
  const run=(...args)=>spawnSync(process.execPath,['bin/boardlink.mjs','rs485',...args],{cwd:root,encoding:'utf8',windowsHide:true,maxBuffer:8*1024**2});
  const base=await mkdtemp(join(tmpdir(),'bl-bus-')),out=join(base,'out'),probe='examples/stations/readings/';
  for(const a of [['--scenario','nope'],['--fix'],['--fix','--read',probe+'normal.json','--out',out],['--order','1']])
    assert.equal(run('field',...a).status,1);
  assert.equal(run('field','--read',probe+'inconsistent.json').status,2);
  assert.equal(run('field','--read',probe+'normal.json').status,0);
  const csv=probe+'returned-normal.csv',fresh=join(base,'observation');
  assert.equal(run('field','--read',csv,'--out',fresh).status,0);
  assert.equal(run(join(fresh,'kit.json'),'--read',join(fresh,'meter-return.csv')).status,0);
  assert.equal(run('field','--read',join(fresh,'meter-sheet.csv')).status,1);
  for(const scenario of ['misplaced','sag','crossed'])assert.equal(run('field','--scenario',scenario,'--read',csv).status,1);
  assert.equal(run('field','--read',probe+'ambiguous.json').status,3);
  assert.equal(run('field','--scenario','sag').status,2);
  assert.equal(run('field','--scenario','sealed','--fix','--out',join(base,'stop')).status,2);
  const changed=run('field','--scenario','split','--fix','--out',out,'--json');
  assert.equal(changed.status,0,changed.stderr);
  const report=JSON.parse(changed.stdout);assert.deepEqual(report,await readBusJSON(join(out,'report.json')));
  assert.equal((await readdir(out)).length,14);
  assert.equal(await readFile(join(out,'index.html'),'utf8'),busHTML(report));
  const replay=run(join(out,'kit.json'),'--json');assert.equal(replay.status,0,replay.stderr);
  assert.deepEqual(JSON.parse(replay.stdout).current,report.current);
  assert.equal(run(join(out,'original-kit.json')).status,2);
  assert.equal(run('field','--out',out).status,1);assert.deepEqual(await readBusJSON(join(out,'report.json')),report);
  assert.equal(run(join(out,'kit.json'),'--native').status,1);
  const ambiguous=run('field','--scenario','misplaced','--read',probe+'first.json');
  assert.equal(ambiguous.status,2);assert.match(ambiguous.stdout,/建议再测 LINE/);
});
