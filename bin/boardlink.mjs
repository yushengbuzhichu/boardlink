#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { RELEASE, buildReport, summary } from '../src/report.mjs';
import { inspect, normalizeProject, suggest, makeWires } from '../src/engine.mjs';
import { config, example, openInput, writeReport } from '../src/io.mjs';
import { doctor } from '../src/eda.mjs';
import { library } from '../src/library.mjs';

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
  '检查选项  --order 2,1,3,4（- 为缺芯）  --fix（仅唯一候选）  --json',
  '退出码  0 通过   1 操作或输入错误   2 冲突   3 待确认'
].join('\n');

async function main() {
  const {values:v,positionals:[cmd,arg,...rest]}=parseArgs({allowPositionals:true,strict:true,options:{
    help:{type:'boolean',short:'h'},version:{type:'boolean'},native:{type:'boolean'},json:{type:'boolean'},
    fix:{type:'boolean'},open:{type:'boolean'},port:{type:'string'},order:{type:'string'},
    schematic:{type:'string'},work:{type:'string'},out:{type:'string',short:'o'}
  }});
  if (v.version) {console.log(RELEASE);return;}
  if (!cmd||v.help||cmd==='help') {console.log(usage);return;}
  if (rest.length) throw new Error('存在多余参数');
  const commands={
    list:['json'],doctor:['json'],pins:['schematic','work','json'],extract:['schematic','work','out'],
    demo:['json','work','native','fix','order','out'],check:['json','work','fix','order','out'],serve:['port','open','work']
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
    await serve({port:Number(v.port??0),open:v.open,work:v.work});return;
  }
  if (!arg) throw new Error('缺少示例编号或文件，请运行 --help');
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
