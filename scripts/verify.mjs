/** Manual acceptance run. No credentials, network services, npm packages or
 * global installation required. Live editor calls are explicitly opt-in. */
import assert from 'node:assert/strict';
import {parseArgs} from 'node:util';
import {spawnSync} from 'node:child_process';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {root,rigLibrary} from '../src/library.mjs';
import {escapeHTML as E,RELEASE,toCSV} from '../src/report.mjs';
import {inspect} from '../src/engine.mjs';
import {snapshot} from '../src/eda.mjs';
import {assembleRig} from '../src/rig.mjs';
import {campaign} from '../src/campaign.mjs';
import {fixedPlan} from '../src/fixed.mjs';
import {resilienceReport} from '../src/resilience-report.mjs';
import {designInputs} from '../src/design-io.mjs';
import {matingReview} from '../src/connectors.mjs';
import {normalizeStock,compareStock} from '../src/cable-stock.mjs';
import {fieldChecks,fieldFullChecks,fieldLiveChecks,fieldAcceptance,liveFieldAcceptance,fullFieldAcceptance} from './verify-field.mjs';

const {values:opts}=parseArgs({options:{native:{type:'boolean'},full:{type:'boolean'},out:{type:'string'},help:{type:'boolean'}}});
if(opts.help){
  console.log('node scripts/verify.mjs [--full] [--native] [--out 新目录]\n默认离线复测。--full 增加几何遍历和独立穷举，--native 实读专业版工程并生成转接板、异键中间站，再按交付清单回读。');
  process.exit(0);
}
const live=Boolean(opts.native),full=Boolean(opts.full),start=Date.now();
const dir=opts.out?resolve(opts.out):live?join(root,'reports','acceptance-'+start):null;
if(opts.out!==undefined&&!opts.out.trim()){console.error('请指定新的输出目录');process.exit(1);}
if(dir)try{await mkdir(dirname(dir),{recursive:true});await mkdir(dir);}catch(e){
  console.error(e.code==='EEXIST'?'输出目录已存在，请指定新目录，原文件未覆盖。':'无法创建输出目录，请检查路径与写入权限。');
  process.exit(1);
}
const planned=['T01','C01','C02','C03','C04','C05','B01','B02','B03','S01','S02','S03','S04',
  'S05',...fieldChecks,...(live?['L01',...fieldLiveChecks]:[]),...(full?['G01','G02',...fieldFullChecks]:[])];
const run={format:'boardlink-acceptance/1',release:RELEASE,createdAt:new Date(start).toISOString(),
  node:process.versions.node,live,full,planned,items:[],passed:false};
const log=(id,name,expected,observed,details={})=>{
  assert.equal(id,planned[run.items.length]);
  run.items.push({id,name,expected,observed,details,passed:true});
  console.log('✓ '+id+'　'+name+'　'+observed);
};
function node(args,expected=0){
  const v=spawnSync(process.execPath,args,{cwd:root,encoding:'utf8',windowsHide:true,maxBuffer:64*1024*1024});
  if(v.error)throw v.error;
  if(v.status!==expected){
    const failed=v.stdout.split('\n').filter(l=>/^not ok/.test(l)).slice(0,8).join('\n');
    throw Error((args[0]==='--test'?'单元测试':args[1]??args[0])+' 预期退出 '+expected+'，实际 '+v.status+'\n'+
      (failed||v.stderr.trim()||v.stdout.slice(-800)));
  }
  return v.stdout;
}
const cli=(exit,...args)=>JSON.parse(node(['bin/boardlink.mjs',...args,'--json'],exit));
function suite(){
  const raw=node(['--test','--test-reporter=tap']);
  const metric=k=>Number(raw.match(new RegExp('^# '+k+' (\\d+)','m'))?.[1]);
  const tests=metric('tests'),passed=metric('pass');
  assert.ok(tests>0);assert.equal(tests,passed);
  for(const k of ['fail','cancelled','skipped','todo'])assert.equal(metric(k),0);
  log('T01','项目自动化测试','全部通过，无跳过',passed+' / '+tests+' 通过',{passed,tests});
}
async function acceptance(){
  const specs=[
    ['C01','正常直连',0,4,[],[]],
    ['C02','反接',2,4,['1','2','3','4'],['POWER_GROUND','TX_TX','RX_RX','POWER_GROUND']],
    ['C03','串口同向',2,4,['2','3'],['TX_TX','RX_RX']],
    ['C04','驱动改版',2,4,['1','2'],['POWER_SIGNAL','POWER_SIGNAL']],
    ['C05','缺少输入范围',3,4,['1'],['INPUT_VOLTAGE_UNKNOWN']],
    ['B01','电压越界',2,4,['1'],['VOLTAGE_RANGE']],
    ['B02','必接地线缺失',2,3,['4','b:4'],['REQUIRED_OPEN','REQUIRED_OPEN']]
  ];
  let c03;
  for(const [id,title,code,connected,ends,rules] of specs){
    const r=cli(code,'demo',id),c=r.current,rows=c.rows.filter(w=>w.status!=='pass');
    assert.equal(c.totals.connected,connected);assert.equal(c.status,({0:'pass',2:'conflict',3:'pending'})[code]);
    assert.deepEqual(rows.map(w=>w.id??w.key),ends);assert.deepEqual(rows.flatMap(w=>w.items.map(t=>t.code)),rules);
    let extra='';
    if(id==='C01'){
      const lines=toCSV(r).trimEnd().split('\r\n');
      assert.equal(lines.length,5);
      assert.deepEqual(lines.slice(1).map(l=>l.split(',')[0]),['"1"','"2"','"3"','"4"']);
      extra='，导出 4 行接线';
    }
    if(id==='C03')c03=c;
    if(id==='C04'){
      assert.deepEqual(r.diff.newConflicts.map(x=>x.id),['1','2']);
      const f=cli(0,'demo',id,'--fix');
      assert.deepEqual(f.project.wires.map(w=>w.b),['2','1','3','4']);assert.equal(f.current.totals.pass,4);
      extra='，改为 2134 后全部通过';
    }
    if(id==='C05'){
      r.project.right.pins.find(p=>p.number==='1').voltage=[4.75,5.25];
      assert.equal(inspect(r.project).current.status,'pass');extra='，补充 4.75–5.25 V 后通过';
    }
    const issue=rules.length?'异常位置 '+ends.join('、'):'四芯全部通过';
    log(id,title,issue+'，退出 '+code,'已接 '+connected+' 芯，冲突 '+c.totals.conflict+'，待确认 '+c.totals.pending+extra,
      {exit:code,ends,rules});
  }
  const b=live?cli(2,'demo','C03','--native','--work',join(dir,'copies')):JSON.parse(await readFile(join(root,'docs/evidence/B03.json'),'utf8'));
  assert.deepEqual(b.current,c03);
  assert.deepEqual(Object.keys(b.nativeProofs).sort(),['controller','driver-v1']);
  for(const [name,p] of Object.entries(b.nativeProofs)){
    assert.ok(p.sourceUnchanged&&p.consistent&&p.sessionClosed);
    assert.deepEqual(p.before,p.after);
    assert.deepEqual(p.before,await snapshot(join(root,'examples/eda',name,'BL-'+name+'.eprj3')));
  }
  log('B03',live?'本次专业版直读':'随包实读证据复核','C03 逐针结果一致、两份工程未变',
    '2 份输入摘要与回读一致，'+(live?'已关闭本次会话':'本次未调用客户端'),
    {mode:live?'live':'receipt',sha256:Object.fromEntries(Object.entries(b.nativeProofs).map(([k,v])=>[k,v.before.sha256]))});
  const kit=rigLibrary(),rig=v=>assembleRig(kit,v),base=rig('v1');
  const s=cli(0,'system','v2','--solve','H2','--fix');
  assert.equal(s.before.counts.conflict,3);assert.equal(s.current.status,'pass');assert.equal(s.repair.checked,720);
  assert.equal(s.repair.minMoves,4);assert.equal(s.repair.feasible,2);
  log('S01','四板装配换序','720 种中 2 种可行，最少移动 4 端','冲突 3 → 0，最少移动 '+s.repair.minMoves+' 端');
  const x=campaign(base);
  assert.deepEqual([x.total,x.conflicts,x.equivalent],[72,71,1]);
  const schedule=fixedPlan(base,{hidden:['HUB'],distance:3});
  assert.deepEqual([schedule.classes,schedule.total,schedule.audit.minimumDistance,schedule.audit.unresolved],[126,184,3,0]);
  log('S02','变体与测点','72 个变体，126 种状态可区分','71 个冲突、1 个等效，184 次测量，最小距离 3');
  const goal={from:'CTRL/J10.2',to:'DRV/J30.2'};
  const a=resilienceReport(base,goal),b9=resilienceReport(rig('redundant'),goal);
  assert.equal(a.analysis.minimumCores,1);assert.equal(b9.analysis.minimumCores,2);
  assert.deepEqual(b9.analysis.criticalCables,['H1','H2']);
  const brute=JSON.parse(node(['scripts/verify-resilience.mjs']));
  assert.equal(brute.cases,3072);assert.ok(brute.matched);
  log('S03','断芯与整束失效','新增回线后单芯冗余提高，仍共用 H1、H2','最少断芯 1 → 2，3,072 组独立核验一致',brute);
  const config={project:rig('sealed'),harness:'H2',connectors:{J51:'bni-a',J52:'bni-b:bottom'},traceWidth:28};
  const {generated:g}=designInputs(config);
  assert.deepEqual(g.layout.order,[2,1,4,3,5,6]);assert.equal(g.written.pins,12);
  assert.equal(g.written.process.mechanicalHoles,2);assert.ok(g.written.process.holeToCopperMil>=12);
  assert.equal(matingReview(Object.values(g.layout.connectorSpecs)).status,'keyed');
  log('S04','机械异键与自动布线','214356，12 个电气焊盘和 2 个非金属化孔',
    g.layout.metrics.segments+' 段铜线、'+g.layout.metrics.vias+' 个过孔，定位孔距铜 '+g.written.process.holeToCopperMil+' mil',
    {mode:'file',code:g.code,metrics:g.layout.metrics});
  const stock=normalizeStock(JSON.parse(await readFile(join(root,'examples/stock/drive-stock.json'),'utf8')));
  const reuse=compareStock(cli(0,'connect','drive').project,stock);
  assert.equal(reuse.items[0].result.action,'direct');
  assert.equal(reuse.items[1].result.action,'bridge-review');
  assert.equal(reuse.items[2].result.action,'unusable');
  assert.equal(reuse.items[2].result.missing[0],9);
  log('S05','成品线库存选择','直用、封胶转接和缺芯分别分流',
    '3 根声明库存分别为 direct、bridge-review、unusable',{chosen:reuse.chosen});
  await fieldAcceptance({cli,log});
  if(live){
    console.log('正在通过专业版实读四板和比较基准，生成 BNI A/B 转接板并回读…');
    const r=cli(0,'design','sealed','--harness','H2','--native','--trace','28','--j51','bni-a','--j52','bni-b:bottom',
      '--out',join(dir,'adapter'),'--work',join(dir,'copies'));
    assert.equal(r.status,'verified');assert.equal(r.code,g.code);
    assert.equal(r.checks.schematic.count,0);assert.equal(r.checks.pcb.count,0);
    assert.equal(r.connectorPads.length,12);assert.equal(r.locatingPads.length,2);
    assert.deepEqual([r.before.counts.conflict,r.after.counts.conflict,r.after.counts.pending],[3,0,0]);
    assert.ok(r.native.sourceUnchanged&&r.native.sessionClosed&&r.native.consistent);
    assert.deepEqual(Object.keys(r.sourceProofs).sort(),['control-8','hub-3','motor-v1','motor-v2','sense-5']);
    assert.ok(Object.values(r.sourceProofs).every(p=>p.offlineMatch&&p.sourceUnchanged&&p.consistent&&p.sessionClosed));
    log('L01','本次专业版出板','5 份输入与生成工程来源可追，两项 DRC 为 0','原装 3 项冲突 → 0，待确认 0，12 个电气焊盘和 2 个定位孔',
      {code:r.code,projectSha256:r.projectSha256,editor:r.native.editor,checks:r.checks,
        sourceSha256:Object.fromEntries(Object.entries(r.sourceProofs).map(([k,p])=>[k,p.before.sha256]))});
    await liveFieldAcceptance({cli,log,dir});
  }
  if(full){
    console.log('正在复核 2–16 芯的端子组合和两档走线宽度…');
    const connectors=JSON.parse(node(['scripts/verify-connectors.mjs']));
    assert.equal(connectors.checked,26344);
    const holes=connectors.results.reduce((s,r)=>s+r.withBore,0);assert.equal(holes,12504);
    log('G01','端子几何','26,344 组，逐针比对','通过 '+connectors.checked+' 组，带定位孔 '+holes+' 组',connectors);
    console.log('正在遍历 2–8 芯全部排列及 9–16 芯压力样例…');
    const geometry=JSON.parse(node(['scripts/verify-layout.mjs']));
    assert.equal(geometry.exhaustive,46232);assert.equal(geometry.stress,8000);
    log('G02','自动布线','两档线宽，46,232 种排列及 8,000 组压力样例','共 '+(geometry.exhaustive+geometry.stress)+' 组通过',geometry);
    fullFieldAcceptance({node,log});
  }
}
function html(){
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
  <title>板间通 · 本次验收记录</title><style>body{max-width:1080px;margin:32px auto;padding:0 18px;font:15px/1.6 "Microsoft YaHei",sans-serif;color:#183848}
  h1{font-size:24px}b{color:${run.passed?'#007661':'#a52818'}}table{border-collapse:collapse;width:100%;text-align:left}
  th,td{border-bottom:1px solid #d4e0e2;padding:9px 10px;vertical-align:top;overflow-wrap:anywhere}th{background:#edf6f4}tr{break-inside:avoid}
  td:first-child{font-family:monospace}a{color:#00685d}strong{color:#00685d}td:last-child{min-width:2em;color:#00685d}header{border-top:5px solid #08796c;padding-top:12px;color:#08796c;font-weight:700}
  @media screen and (max-width:640px){body{padding:0 14px;margin:16px 0}thead{display:none}tr{display:grid;grid-template-columns:45px 1fr 42px;padding:10px 0;border-bottom:1px solid #d4e0e2}td{border:0;padding:3px}td:nth-child(2){font-weight:bold}td:nth-child(3),td:nth-child(4){grid-column:1/-1}td:nth-child(3):before{content:'预期　';color:#587280}td:nth-child(4):before{content:'结果　';color:#587280}td:last-child{grid-column:3;grid-row:1}}
  @page{size:A4;margin:13mm}@media print{body{font-size:9pt;margin:0;padding:0}th,td{padding:5px}h1{font-size:16pt}}</style>
  <body><header>BOARDLINK　/　板间通　　软件验收</header><h1>本次验收　${run.items.length} / ${planned.length} 项符合预期</h1><b>${run.passed?'所选检查全部通过':'验收未完成或有失败，不能按通过采用'}</b>
  ${run.stoppedAt?'<p>中止于 '+E(run.stoppedAt)+'。请查看运行终端的错误信息，其余项目未完成。</p>':''}
  <p>${E(run.createdAt)}　·　Node.js ${E(run.node)}　·　${live?'专业版直读模式':'离线复测，未连接专业版'}　·　${full?'含几何与独立穷举':'常规检查'}</p>
  <table><thead><tr><th>编号</th><th>复核项</th><th>预期</th><th>本次结果</th><th>判断</th></tr></thead><tbody>
  ${run.items.map(v=>`<tr><td>${v.id}</td><td>${E(v.name)}</td><td>${E(v.expected)}</td><td>${E(v.observed)}</td><td>符合</td></tr>`).join('')}
  </tbody></table><p>“符合”指软件输出与预期相同，包括正确拦截的冲突案例。仅模拟电气规则与几何，不代表打样或上电验证。</p>
  <p><a href="acceptance.json">详细记录</a>${run.items.some(t=>t.id==='L01')?'　<a href="adapter/index.html">本次原生出板与双 DRC</a>':''}${run.items.some(t=>t.id==='L02')?'　<a href="keys/index.html">本次三站换键与实读</a>':''}</p></body></html>`;
}
try{
  console.log('板间通验收　'+(live?'专业版实读':'离线')+'　'+(full?'完整':'常规'));
  suite();await acceptance();assert.equal(run.items.length,planned.length);run.passed=true;
} catch(e){
  run.stoppedAt=planned[run.items.length]??'最终核对';
  console.error('验收中止于 '+run.stoppedAt+'，已通过 '+run.items.length+' 项。'+e.message);
  process.exitCode=1;
} finally{
  run.durationMs=Date.now()-start;
  if(dir){
    await writeFile(join(dir,'acceptance.json'),JSON.stringify(run,null,2)+'\n',{flag:'wx'});
    await writeFile(join(dir,'index.html'),html(),{flag:'wx'});
  }
}
if(run.passed)console.log('验收通过　'+run.items.length+' 项'+(dir?'　报告见输出目录 index.html':''));
