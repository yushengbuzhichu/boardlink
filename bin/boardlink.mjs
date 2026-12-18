#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { writeFile, readFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { RELEASE, buildReport, summary } from '../src/report.mjs';
import { inspect, normalizeProject, suggest, makeWires } from '../src/engine.mjs';
import { config, example, openInput, writeReport } from '../src/io.mjs';
import { doctor, readProject } from '../src/eda.mjs';
import { loadSystem,writeSystem } from '../src/system-io.mjs';
import { auditSystem,systemSummary } from '../src/system-report.mjs';
import { library } from '../src/library.mjs';
import {fixedPlan} from '../src/fixed.mjs';
import {sheetCSV,readSheet,decodeSchedule} from '../src/schedule.mjs';
import {reviewAdapters,insertAdapter,adapterSummary} from '../src/adapter.mjs';
import {loadAdapters} from '../src/adapter-io.mjs';

const usage = [
  '板间通 '+RELEASE+'　·　嘉立创 EDA 多板互联与线束检查工具',
  '用法  node bin/boardlink.mjs <命令> [参数]',
  '  serve [--port 4173] [--open]      本地可视化界面',
  '  list                              列出示例',
  '  demo C04 [--native] [--out 目录]   运行示例，可从真实工程重新提取',
  '  check 输入.json [--out 目录]       检查清单、配置或导出的 JSON 报告',
  '  pins 工程或网表 [--schematic 名称]  列出连接器和网名',
  '  extract 工程.eprj3 --out 网表.json  调用客户端导出原理图网表',
  '  doctor                            检查 EDA 连接',
  '  connect field [--native]             从器件引脚反查两块板的可用接口',
  '  connect drive [--out 新目录]         九针主控选出六针驱动实际所需的线芯',
  '  connect 双板或互联需求.json [--from J2 --to J1]  指定候选口、逐芯求解并复查',
  '  system v2 --solve H2 [--fix]       整机寻路、约束求解及复核',
  '  system redundant [--native]         九芯双回地装配复核',
  '  system v1 --batch --diagnose       故障注入与隔离规划（默认遮挡 HUB）',
  '  system 系统.json --hidden A,B       自定义系统与遮挡板卡列表',
  '  rs485 field [--native] [--scenario 工况]  读取收发器、线对、终端位置与供电',
  '    normal / crossed / sealed / split / misplaced / extra / sag',
  '  rs485 绑定或便携包.json [--meter 测阻.json] [--profile 供电.json]',
  '    [--read 回填.csv 或读数.json] [--out 新目录]  断电测阻推断与复测表',
  '    [--fix --out 新目录]             保存复算通过的副本，不沿用旧读数',
  '  keying field [--scenario installed|service|bench|locked]  检查多板插头误插',
  '  keying panel                        24 V、5 V、反序 12 V 共地面板',
  '  keying 整机或干线.json --profile 配对.json  按实际伸展范围复算误插后果',
  '    [--budget 350000] [--fix --out 新目录] [--use 方案序号]  最少换座与线壳',
  '    [--native --build]                仅 field，生成独立改版并回读',
  '  power 整机 --profile 供电.json [--native] [--scan]  计算压降、峰值与回地偏移',
  '    [--watch H1:2,H1:9] [--disconnect H1:2,H2:6]  逐一断开目标和同时断开的组合',
  '    [--stock 备料.json] [--budget 12000] [--fix --out 新目录]  搜索和复算换线方案',
  '  resilience v1 --from CTRL/J10.2 --to DRV/J30.2  检查断芯与拔束后的两点连通',
  '    [--cores 1] [--bundles 0] [--out 新目录]       分别要求能承受的故障数量',
  '  probe v1 --distance 3 --out 新目录  生成可纠正一次误记的固定测试表',
  '  probe v1 --distance 3 --read 文件   复核填写后的 CSV 或 01? 读数',
  '  adapter locked --harness H2        比对无源转接板，保留旧线束端子',
  '    [--use bridge-6] [--native] [--out 新目录]  只允许应用复查通过的样板',
  '  design sealed --harness H2 --out 新目录   自动合成、布线、原生回读并复查整机',
  '  design drive --direct --native --out 新目录  实读两板并按目标接法生成独立转接工程',
  '  design 验收记录.json --retain --out 新目录  保留完整成品线，在出口增加换序板',
  '  design C04 --out 新目录             双板自动生成转接工程并复核',
  '  design pins --order 4,3,2,1 --out 新目录  指定无源映射，无关联装配',
  '  design pins --order 2,1,4,3,5,NC,NC,NC,6 --outputs 6 --out 新目录  保留独立焊盘',
  '    [--j51 ph:top] [--j52 xh:bottom]  两端端子系列和针 1 方向',
  '    线端示例 --j51 xa:top,awg=24,od=1.2,contact=SXA-001T-P0.6',
  '  connectors 6 [--json]             按针数列出可选板端和线壳',
  '    [--trace 20] [--native] [--draft]     原生复核默认开启，草稿退出码 3',
  '  repair v2 --harness H2 --out 新目录  生成修正配置、退针步骤和复测表',
  '  repair C04 --out 新目录             双板或外部双板清单自动改线',
  '  incoming drive [--native] --out 新目录  按两板接法生成成品线验收表',
  '  incoming v1 --harness H2 [--unit 样件号] [--populated]  支持双板、整机与工单',
  '  incoming 验收记录.json --read 读数.csv [--repin --anchor-a --out 新目录]',
  '    --scenario intact|screen|swap|mixed|bridge|open|contradiction   独立模拟',
  '  reuse drive --stock 库存.json --out 新目录  从现有成品线中选择直用、退针或转接',
  '  retest 工单.json --read 复测.csv    核对逐点读数，拒绝错表或漏测放行',
  '  focus 工程.eprj3 --pin J30.1 --out 新目录   客户端原理图和 PCB 交叉定位',
  '检查选项  --order 2,1,3,4（- 为缺芯）  --fix（仅唯一候选）  --json',
  '退出码  0 通过   1 操作或输入错误   2 冲突   3 待确认'
].join('\n');

async function main() {
  const {values:v,positionals:[cmd,arg,...rest]}=parseArgs({allowPositionals:true,strict:true,options:{
    help:{type:'boolean',short:'h'},version:{type:'boolean'},native:{type:'boolean'},json:{type:'boolean'},
    fix:{type:'boolean'},open:{type:'boolean'},port:{type:'string'},order:{type:'string'},outputs:{type:'string'},direct:{type:'boolean'},retain:{type:'boolean'},
    pin:{type:'string'},solve:{type:'string'},batch:{type:'boolean'},diagnose:{type:'boolean'},
    hidden:{type:'string'},forbid:{type:'string'},project:{type:'string',multiple:true},
    from:{type:'string'},to:{type:'string'},cores:{type:'string'},bundles:{type:'string'},
    scenario:{type:'string'},build:{type:'boolean'},meter:{type:'string'},
    profile:{type:'string'},scan:{type:'boolean'},watch:{type:'string'},disconnect:{type:'string'},stock:{type:'string'},budget:{type:'string'},
    distance:{type:'string'},read:{type:'string'},intact:{type:'boolean'},
    unit:{type:'string'},populated:{type:'boolean'},repin:{type:'boolean'},'anchor-a':{type:'boolean'},
    harness:{type:'string'},use:{type:'string'},trace:{type:'string'},j51:{type:'string'},j52:{type:'string'},draft:{type:'boolean'},
    schematic:{type:'string'},work:{type:'string'},out:{type:'string',short:'o'}
  }});
  if (v.version) {console.log(RELEASE);return;}
  if (!cmd||v.help||cmd==='help') {console.log(usage);return;}
  if (rest.length) throw new Error('存在多余参数');
  const commands={
    connectors:['json'],list:['json'],doctor:['json'],pins:['schematic','work','json'],extract:['schematic','work','out'],
    demo:['json','work','native','fix','order','out'],check:['json','work','fix','order','out'],serve:['port','open','work','project'],
    connect:['json','work','native','from','to','out'],
    system:['json','work','native','fix','solve','batch','diagnose','hidden','forbid','out'],
    rs485:['json','work','native','scenario','meter','profile','read','fix','out'],
    keying:['json','work','native','scenario','profile','fix','out','budget','use','build'],
    power:['json','work','native','profile','scan','watch','disconnect','stock','budget','fix','out'],
    resilience:['json','work','native','from','to','cores','bundles','out'],
    probe:['json','work','native','hidden','forbid','intact','distance','read','out'],
    adapter:['json','work','native','harness','use','out'],
    design:['json','work','native','harness','out','order','outputs','direct','retain','trace','j51','j52','draft'],
    incoming:['json','work','native','harness','out','unit','populated','repin','anchor-a','scenario','read'],
    reuse:['json','work','native','out','stock'],
    repair:['json','work','native','harness','out'],retest:['json','read','out'],
    focus:['pin','out','work','schematic']
  };
  if (!Object.hasOwn(commands,cmd)) throw new Error('未知命令，请运行 --help');
  for (const k of Object.keys(v)) if (!commands[cmd].includes(k)) throw new Error(cmd+' 不支持 --'+k);
  if (['list','doctor','serve'].includes(cmd) && arg) throw new Error('该命令无需文件路径');
  const print=o=>console.log(JSON.stringify(o,null,2));
  if (cmd==='list') {
    const {cases}=library();
    if(v.json) print(cases); else for(const [id,item] of Object.entries(cases)) console.log(id+'  '+item.title);
    return;
  }
  if (cmd==='doctor') {print(await doctor());return;}
  if (cmd==='serve') {
    const {serve}=await import('../src/server.mjs');
    await serve({port:Number(v.port??0),open:v.open,work:v.work,projects:v.project});return;
  }
  if (!arg) throw new Error('缺少示例编号或文件，请运行 --help');
  if(cmd==='connect'){
    const {runConnect}=await import('../src/connect-io.mjs');
    return runConnect(arg,v);
  }
  if(cmd==='rs485'){
    const {runBus}=await import('../src/rs485-io.mjs');
    return runBus(arg,v);
  }
  if(cmd==='keying'){
    const {keyCommand}=await import('../src/keying-io.mjs');
    return keyCommand(arg,v);
  }
  if(cmd==='power'){
    const {runPower}=await import('../src/power-io.mjs');
    return runPower(arg,v);
  }
  if(cmd==='resilience'){
    const {runResilience}=await import('../src/resilience-io.mjs');
    return runResilience(arg,v);
  }
  if(cmd==='connectors'){
    if(!/^([2-9]|1[0-6])$/.test(arg))throw Error('请输入 2 至 16 的整数针数');
    const {connectorOptions,terminal}=await import('../src/connectors.mjs');
    const list=connectorOptions(Number(arg)).map(t=>terminal('J51',Number(arg),t.id));
    if(v.json)print(list);
    else for(const t of list)console.log(t.family+'　'+t.model+' → '+t.mate+'　'+t.pitchMm+' mm　'+t.defense);
    return;
  }
  if(cmd==='design'){
    const {runDesign}=await import('../src/design-io.mjs');
    return runDesign(arg,v);
  }
  if(cmd==='incoming'){
    const {runIncoming}=await import('../src/incoming-io.mjs');
    return runIncoming(arg,{...v,anchorA:v['anchor-a']});
  }
  if(cmd==='reuse'){
    const {runReuse}=await import('../src/cable-stock-io.mjs');
    return runReuse(arg,v);
  }
  if(cmd==='repair'||cmd==='retest'){
    const {runRepair,runRetest}=await import('../src/repair-io.mjs');
    return (cmd==='repair'?runRepair:runRetest)(arg,v);
  }
  if(cmd==='adapter'){
    if(!v.harness)throw Error('请用 --harness 指定需要适配的线束');
    const loaded=await loadSystem(arg,v);
    const adapters=await loadAdapters(v);
    const result=reviewAdapters(loaded.project,v.harness,adapters);
    const report={...result,assemblyProofs:loaded.proofs};
    if(v.use){
      if(!result.accepted.includes(v.use))throw Error('不能采用未通过完整整机复查的转接板');
      const m=insertAdapter(loaded.project,v.harness,adapters.find(a=>a.id===v.use));
      const audit=auditSystem(m.project);
      report.applied={...m};
      if(v.out)await writeSystem(v.out,{...audit,before:auditSystem(loaded.project).current,prior:loaded.project,adapter:report});
    }else if(v.out){
      const dir=resolve(v.out);await mkdir(dirname(dir),{recursive:true});await mkdir(dir);
      await writeFile(resolve(dir,'adapters.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});
    }
    if(v.json)print(report);
    else{
      console.log(adapterSummary(result));
      if(v.use)console.log('应用 '+v.use+' 后整机复查通过，旧线束线芯和锁定状态未变化。');
    }
    process.exitCode=v.use?0:{pass:0,pending:3,conflict:2}[result.base.status];return;
  }
  if(cmd==='probe'){
    const csv=s=>s.split(',').map(x=>x.trim()).filter(Boolean);
    const loaded=await loadSystem(arg,v);
    const plan=fixedPlan(loaded.project,{hidden:v.hidden!==undefined?csv(v.hidden):loaded.baseline?['HUB']:[],
      forbidden:csv(v.forbid??''),distance:Number(v.distance??1),intactOnly:v.intact});
    const observations=v.read?readSheet(await readFile(v.read,'utf8'),plan):undefined;
    const result=observations!==undefined?decodeSchedule(plan,observations):undefined;
    const report={project:loaded.project,plan,observations,result,...(v.native?{proofs:loaded.proofs}:{})};
    if(v.out){
      const dir=resolve(v.out);
      await mkdir(dirname(dir),{recursive:true});await mkdir(dir);
      await writeFile(resolve(dir,'measurements.csv'),sheetCSV(plan),{flag:'wx'});
      await writeFile(resolve(dir,'plan.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});
    }
    if(v.json)print(report);else{
      console.log('固定测点表　原装 '+plan.phaseCounts[0]+' 次，第二轮 '+plan.phaseCounts[1]+' 次，共 '+plan.total+' 次');
      console.log('第二轮拔开 '+(plan.release.join('、')||'无')+'　目标距离 '+plan.distance+'　可区分 '+plan.classes+'/'+plan.hypotheses.length+' 类');
      console.log('穷举核对 '+plan.audit.checked+' 对可区分状态，仍有 '+plan.audit.unresolved+' 对物理歧义。');
      if(result){
        console.log('符合读数的候选 '+result.candidates.length+' 种，缺测 '+result.missing+' 行，允许误记 '+result.errors+' 次。');
        for(const v of (result.candidates.length?result.candidates:result.nearest).slice(0,8))
          console.log((result.candidates.length?'候选 ':'超出预算，仅供复测 ')+v.id+'　复测行号 '+(v.recheck.join(',')||'无'));
      }
    }
    if(result)process.exitCode=result.status==='contradiction'?2:result.status!=='identified'||!result.guaranteed?3:0;
    else process.exitCode=plan.unresolvedPairs>0?3:0;
    return;
  }
  if(cmd==='system'){
    if(v.fix&&!v.solve)throw new Error('--fix 需要指定 --solve 线束编号');
    const loaded=await loadSystem(arg,v);
    const csv=s=>s.split(',').map(x=>x.trim()).filter(Boolean);
    const r=auditSystem(loaded.project,{baseline:loaded.baseline,harness:v.solve,apply:v.fix,batch:v.batch,
      diagnostics:v.diagnose,hidden:v.hidden!==undefined?csv(v.hidden):loaded.baseline?['HUB']:[],forbidden:csv(v.forbid??'')});
    if(v.native)r.nativeProofs=loaded.proofs;
    if(v.out)await writeSystem(v.out,r);
    if(v.json)print(r);else console.log(systemSummary(r));
    process.exitCode={pass:0,pending:3,conflict:2}[r.current.status];return;
  }
  if(cmd==='focus'){
    const m=/^([^.]+)\.(.+)$/.exec(v.pin??'');
    if(!m||!v.out)throw new Error('focus 需要 --pin 位号.针号 和 --out 新目录');
    const r=await readProject(arg,{work:v.work,schematic:v.schematic,views:{ref:m[1],number:m[2],drc:true}});
    const out=resolve(v.out);await mkdir(dirname(out),{recursive:true});await mkdir(out);
    const proof={...r.proof};
    for(const k of ['schematic','pcb']){
      const view=r.views[k];if(!view)continue;
      const [prefix,b64]=view.image.split(',');
      const ext=prefix.split('/')[1].split(';')[0];
      await writeFile(resolve(out,k+'.'+ext),Buffer.from(b64,'base64'),{flag:'wx'});
      proof[k]={point:view.point,check:view.check,...(view.focus?{focus:view.focus}:{})};
    }
    if(r.views.pcbNote)proof.pcbNote=r.views.pcbNote;
    await writeFile(resolve(out,'evidence.json'),JSON.stringify(proof,null,2)+'\n',{flag:'wx'});
    console.log(v.pin+' · '+proof.schematic.point.net+' · 已导出专业版画布、检查状态和校验记录');
    if(!proof.pcb) {console.log(proof.pcbNote);process.exitCode=3;}
    else if(!proof.pcb.point.netMatches||!proof.pcb.check.passed||!proof.schematic.check.passed)process.exitCode=2;
    return;
  }
  if (cmd==='extract'||cmd==='pins') {
    if (cmd==='extract' && (!v.out || !arg.toLowerCase().endsWith('.eprj3'))) throw new Error('extract 需要 .eprj3 输入和 --out 文件名');
    const r=await openInput(arg,v);
    if (cmd==='extract') {
      await mkdir(dirname(resolve(v.out)),{recursive:true});
      await writeFile(v.out,r.text,{flag:'wx'});
      console.log('已导出 '+r.netlist.components.length+' 个器件。原始设计哈希一致。');
    } else if(v.json) print({netlist:r.netlist,source:r.source,proof:r.proof});
    else {
      for(const c of r.netlist.components) console.log(c.ref+'  '+c.pins.map(p=>p.number+'='+(p.net||'未标注')).join('  '));
      for(const w of r.netlist.warnings) console.error('提示  '+w);
    }
    return;
  }
  if(v.order!==undefined && v.fix) throw new Error('--order 与 --fix 不能同时使用');
  const loaded=cmd==='demo'?await example(arg.toUpperCase(),v):await config(arg,v);
  const project=loaded.project;
  let candidate=project;
  if(v.order!==undefined) {
    const mapping=v.order.split(',').map(n=>n.trim()==='-'?null:n.trim());
    if (mapping.some(n=>n==='')) throw new Error('缺芯位置请明确写为 -');
    candidate=normalizeProject({...project,wires:makeWires(project.left,project.right,mapping)});
  } else if(v.fix) {
    const s=suggest(project);
    if (!s && inspect(project).current.status!=='pass') throw new Error('没有唯一且全部通过的候选，请人工确认方向、电压和针号。');
    if(s) candidate={...project,wires:s.wires};
  }
  const result=buildReport(candidate,candidate!==project?project:null);
  if (Object.keys(loaded.proofs).length) result.nativeProofs=loaded.proofs;
  if (v.out) await writeReport(v.out,result);
  if (v.json) print(result); else {
    console.log(summary(result));
    if (result.review) console.log('复查前后解除 '+result.review.changes.resolved.length+' 项冲突');
    if (v.out) console.log('已导出 wiring.csv、report.html、report.json、project.json');
  }
  process.exitCode={pass:0,conflict:2,pending:3}[result.current.status];
}

main().catch(e=>{
  console.error('板间通 · '+(e.code==='EEXIST'?'输出文件已存在，请换一个文件名':e.message));
  process.exitCode=1;
});
