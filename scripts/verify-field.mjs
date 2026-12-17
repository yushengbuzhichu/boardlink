// Repeatable acceptance of the power, trunk and mechanical-key workflows.
// Software injection and editor receipts are kept separate from physical tests.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {readFile} from 'node:fs/promises';
import {root} from '../src/library.mjs';
import {loadSystem} from '../src/system-io.mjs';
import {inspectSystem} from '../src/system.mjs';
import {assessPower,powerCases,casePassed} from '../src/power-review.mjs';
import {loadBus,readBusJSON} from '../src/rs485-load.mjs';
import {assessBus} from '../src/rs485-review.mjs';
import {busFiles} from '../src/rs485-export.mjs';
import {meterTicket,readTicket} from '../src/rs485-ticket.mjs';
import {runKeying} from '../src/keying-io.mjs';
import {adoptKeying} from '../src/keying.mjs';
import {replayKeyEvent} from '../src/keying-report.mjs';
import {snapshot} from '../src/eda.mjs';

export const fieldChecks=['P01','F01','F02','F03','K01','K02'];
export const fieldLiveChecks=['L02','L03'];
export const fieldFullChecks=['G03','G04'];
const example=(...parts)=>join(root,'examples',...parts);
const trunk=async scenario=>(await loadBus('field',{scenario})).kit;
const readings=name=>readBusJSON(example('stations','readings',name+'.json'));
const polarities=r=>r.bus.reach.map(t=>t.polarity);
const millivolts=x=>Number(x.toFixed(2));

export async function fieldAcceptance({cli,log}){
  const profile=await readBusJSON(example('system/power/rover.json')),stock=await readBusJSON(example('system/power/stock.json'));
  const watch=['H1:2','H1:9','H2:2','H2:6'];
  const power=assessPower((await loadSystem('redundant')).project,{...profile,watch},{stock,fix:true,scan:true});
  assert.equal(power.before.status,'conflict');assert.ok(power.plan.exact&&power.applied&&power.status==='pass');
  const changes=power.plan.changes.map(t=>t.id);
  assert.deepEqual(changes,['H1:1','H2:1','H2:2']);
  const good=powerCases(power).filter(casePassed);
  assert.deepEqual(good.map(t=>t.id??'normal'),['normal',...watch]);
  const margin=millivolts(Math.min(...good.map(t=>t.marginMv)));
  assert.equal(margin,10.60);
  log('P01','九芯回地与供电','至少换 3 芯，指定 5 个工况达标','正常及指定 4 个单断通过，最差裕量 +'+margin.toFixed(2)+' mV',
    {changes,watch,marginMv:margin,additionalOpen:power.trials.filter(t=>t.state==='open').map(t=>t.id)});

  const swapped=assessBus(await trunk('crossed'),{fix:true});
  const locked=assessBus(await trunk('sealed'),{fix:true});
  assert.deepEqual(polarities(swapped.before),['straight','reversed','straight']);
  assert.deepEqual(polarities(swapped.current),['straight','straight','straight']);
  assert.equal(swapped.plan.moves,4);assert.ok(swapped.applied&&swapped.status==='pass');
  assert.ok(!locked.applied&&!locked.plan.ready&&locked.status==='conflict');
  assert.ok(!Object.hasOwn(await busFiles(await trunk('sealed'),locked),'work-order.csv'));
  const sag=cli(2,'rs485','field','--scenario','sag').current.power;
  assert.equal(sag.nominal.status,'pass');assert.equal(sag.trials.length,8);
  assert.ok(sag.trials.every(t=>t.status==='conflict'));
  const worst=millivolts(Math.min(...sag.trials.map(t=>t.marginMv)));assert.equal(worst,-72.59);
  log('F01','两段反接与单断欠压','找出中间反向，封胶时不得签发改线工单','移动 4 个触点后同向。降压工况 8 个指定单断均欠压',
    {original:polarities(swapped.before),after:polarities(swapped.current),moves:swapped.plan.moves,sealed:locked.status,sagWorstMv:worst});

  const mid=await trunk('misplaced'),initialReadings=await readings('misplaced');
  const first=assessBus(mid,{observations:await readings('first')}).current.survey;
  const second=assessBus(mid,{observations:initialReadings}).current.survey;
  const reject=assessBus(await trunk('normal'),{observations:await readings('inconsistent')}).current.survey;
  assert.equal(first.candidates.length,2);assert.equal(second.state,'unique');assert.deepEqual(second.candidates,['1,1,0']);
  assert.deepEqual([second.fixed.pairs,second.fixed.distinguishable,second.fixed.ambiguous],[190,187,3]);
  assert.equal(reject.state,'inconsistent');assert.deepEqual(reject.joint.excluded,['1,0,1']);
  log('F02','断电测阻定位','模拟测阻由两种缩至一种，拒绝无法同时成立的读数','20 种装法中 187 / 190 对可分，联合排除 1 种',
    {source:'simulation',first:first.candidates,second:second.candidates,excluded:reject.joint.excluded});

  const retest=await readings('normal'),result=assessBus(mid,{fix:true,initialReadings,retest});
  const files=await busFiles(mid,result),receipt=await meterTicket(result.current);
  assert.ok(result.applied&&result.status==='pass'&&files['work-order.csv']);
  const returned=await readFile(example('stations','readings','returned-normal.csv'),'utf8');
  assert.deepEqual(readTicket(receipt,returned),retest);
  assert.throws(()=>readTicket(receipt,files['original-meter-return.csv']),/装配/);
  const invalid=assessBus(mid,{fix:true,initialReadings,retest:await readings('inconsistent')});
  assert.ok(invalid.applied&&invalid.status==='conflict'&&!(await busFiles(mid,invalid))['work-order.csv']);
  log('F03','返工回填与复测','原装旧表须拒收，矛盾复测暂停签发','返工表匹配，旧表拒收，异常复测未出工单',
    {source:'simulation',original:(await meterTicket(result.before)).id,retested:receipt.id});

  const panel=cli(2,'keying','panel'),v=panel.current;
  assert.equal(v.electrical.status,'pass');
  assert.deepEqual([v.counts.riskPairs,v.counts.risks,v.counts.replayed],[3,6,9]);
  const leads=v.events.map(t=>t.lead.code);
  assert.equal(leads.filter(t=>t==='POWER_SHORT').length,6);assert.equal(leads.filter(t=>t==='VOLTAGE_RANGE').length,3);
  for(const [i,event] of v.events.entries()){
    const r=inspectSystem(replayKeyEvent(panel,i).project);
    assert.equal(r.counts.conflict,event.conflicts);assert.ok(r.findings.some(t=>t.code===event.lead.code));
  }
  const path=v.events[1].lead.path;assert.deepEqual(path,['SUP/P1.1','PANEL/J3.1','PANEL/J2.2','SUP/P2.2']);
  const after=adoptKeying(panel,1);
  assert.equal(after.search.parts,4);assert.equal(after.current.counts.blocked,6);
  log('K01','共地面板错座','电气预期通过，逐项重放 6 次单插和 3 次互换','6 项首要风险为短路，3 项电压越界。换 4 件后阻挡 6 个方向',
    {source:'declarations',path,leads,changes:panel.search.choices[0].changes});

  const service=(await runKeying('field',{scenario:'service'})).report;
  const installed=cli(0,'keying','field'),bench=cli(2,'keying','field','--scenario','bench');
  const frozen=cli(2,'keying','field','--scenario','locked'),repaired=adoptKeying(service,1);
  assert.equal(installed.current.counts.blocked,2);
  assert.deepEqual([service.current.counts.riskPairs,service.search.parts,service.search.count],[1,2,'1']);
  assert.equal(repaired.current.counts.blocked,6);assert.equal(repaired.current.counts.risks,0);
  const edits=service.search.choices[0].changes;
  assert.deepEqual(edits.map(t=>[t.port,t.newModel,t.newHousing]),[['LINE/J2','B06B-BNIEK-C-1','BNIRP-06V-C-E']]);
  assert.deepEqual([bench.search.minimumPairs,bench.search.count,frozen.search.minimumPairs],[1,'4',1]);
  assert.throws(()=>adoptKeying(bench,1),/不能采用/);
  log('K02','检修范围与机械键','三只同台换 2 件，四只同台至少隔离 1 对','三只同台有唯一方案，四只同台有 4 种并列，固定线壳仍需隔离',
    {edits,service:repaired.current.counts,bench:{pairs:bench.search.minimumPairs,count:bench.search.count}});
}

function checkedSources(proofs){
  assert.deepEqual(Object.keys(proofs).sort(),['CTRL','END','LINE']);
  for(const p of Object.values(proofs))assert.ok(p.sourceUnchanged&&p.projectSha256===p.afterSha256&&
    p.consistent&&p.sessionClosed&&p.offlineMatch);
  return Object.fromEntries(Object.entries(proofs).map(([k,p])=>[k,p.projectSha256]));
}
export async function liveFieldAcceptance({cli,log,dir}){
  console.log('正在依次读取原装三站并生成中间站异键工程…');
  const out=join(dir,'keys'),args=['--native','--work',join(dir,'copies')];
  const r=cli(0,'keying','field','--scenario','service','--fix','--build','--out',out,...args);
  const before=checkedSources(r.nativeProofs),b=r.built;
  assert.equal(b.boards.length,1);const board=b.boards[0];
  const actual=await snapshot(join(out,board.entry));
  assert.equal(board.sha256,actual.sha256);assert.equal(b.sources.LINE,board.sha256);
  const evidence=await readBusJSON(join(out,'evidence/relay-checks.json'));
  assert.deepEqual(actual,evidence.proof.before);assert.deepEqual(actual,evidence.proof.after);
  assert.ok(evidence.proof.sessionClosed&&evidence.proof.consistent&&evidence.proof.sourceUnchanged);
  assert.deepEqual(board.drc,evidence.drc);assert.ok(Object.values(board.drc).every(d=>d.passed&&d.count===0));
  assert.equal(board.station,'LINE');assert.equal(b.models['LINE/J2'],'B06B-BNIEK-C-1');
  const p=board.proof;assert.ok(p.geometryUnchanged);
  assert.deepEqual([p.components,p.pads,p.segments,p.vias,p.networks],[29,115,213,6,33]);
  assert.deepEqual(b.unchanged,{system:true,power:true,meter:true});
  log('L02','本次专业版换键','读取三份原装工程，改版中间站并核对两侧网表','J2 由 B 换 C，两项 DRC 为 0。115 焊盘、213 段走线、6 个过孔几何不变',
    {before,board,unchanged:b.unchanged});

  console.log('正在从交付清单重新打开三份工程，与生成结果交叉复核…');
  const returned=cli(0,'keying',join(out,'field.json'),'--profile',join(out,'keying.json'),...args);
  const sources=checkedSources(returned.nativeProofs);assert.deepEqual(sources,b.sources);
  assert.equal(sources.CTRL,before.CTRL);assert.equal(sources.END,before.END);assert.notEqual(sources.LINE,before.LINE);
  assert.deepEqual(returned.profile,r.profile);assert.deepEqual(returned.current,r.current);
  assert.equal(returned.search.parts,0);assert.equal(returned.current.counts.blocked,6);
  log('L03','独立重开交付工程','三份新绑定均与本次文件摘要相符，复算无需再换件','三站均可重读，6 个可达错误方向均由异键阻挡',
    {sources,counts:returned.current.counts});
}

export function fullFieldAcceptance({node,log}){
  const pins=JSON.parse(node(['scripts/verify-bus-repair.mjs']));
  assert.ok(pins.matched&&pins.blocked>0&&pins.ties>0);assert.equal(pins.checked,74704896);
  log('G03','双端换针穷举','两端分别排列，独立核对最少移动与并列情况',pins.cases+' 组，共 74,704,896 种组合一致',pins);
  const keys=JSON.parse(node(['scripts/verify-keying.mjs']));
  assert.ok(keys.matched);assert.deepEqual([keys.cases,keys.assignments,keys.tied,keys.separationNeeded],[1400,1780361,283,590]);
  log('G04','多座键位穷举','逐个核对最少残留座对、成本、换件数与并列数','1,400 组、1,780,361 种分配一致，含 283 组并列解',keys);
}
