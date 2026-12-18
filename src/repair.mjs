import {SCHEMA,inspect,normalizeProject,suggest} from './engine.mjs';
import {SYSTEM_SCHEMA,applyPlan,inspectSystem,normalizeSystem,solveHarness} from './system.mjs';
import {splitLine} from './schedule.mjs';
import {escapeHTML as E} from './report.mjs';

const format='boardlink-repin/1';
const notice='仅适用于允许退针的无源一对一线束。先完全断电，将两端从设备上取下，按连接器资料确认观察方向、端子型号和锁止方式。按模壳标记的孔号操作，不按图上左右位置推断。未完成全表复测前，不得把设计通过当成实物通过。';
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const column=v=>{
  const x=String(v??'');
  return '"'+(/^[\s\uFEFF]*[=+@\-＝＋＠－]/u.test(x)||/^0\d+$/.test(x)?"'":'')+x.replaceAll('"','""')+'"';
};
const csv=rows=>'\uFEFF'+rows.map(r=>r.map(column).join(',')).join('\r\n')+'\r\n';
export const recordHash=async data=>{
  const bytes=new TextEncoder().encode(JSON.stringify(data));
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
};
export function sourceView(data,id){
  if(data.schema===SCHEMA){
    if(id&&id!=='AB')throw Error('双板装配只有 AB 一条线束');
    const project=normalizeProject(data),{left,right,wires}=project;
    const current=inspect(project).current;
    return {project,harness:'AB',from:left.name+' / '+left.ref,to:right.name+' / '+right.ref,
      a:left.pins,b:right.pins,wires,status:current.status,conflicts:current.totals.conflict};
  }
  if(data.schema!==SYSTEM_SCHEMA)throw Error('改线工单要求双板或整机配置');
  const project=normalizeSystem(data),h=project.harnesses.find(x=>x.id===id);
  if(!h||h.kind==='mating')throw Error('请选择实际线束');
  const get=key=>{
    const [unit,ref]=key.split('/');
    return project.boards.find(b=>b.id===unit).ports.find(p=>p.ref===ref).pins;
  };
  const result=inspectSystem(project);
  return {project,harness:id,from:h.from,to:h.to,a:get(h.from),b:get(h.to),wires:h.wires,
    status:result.status,conflicts:result.counts.conflict};
}

/** Decompose the permutation into disjoint cycles. Park one terminal and move
 * the predecessor into the vacancy until the parked terminal can be inserted.
 * The trace can be executed with one empty temporary location, even for n-cycles.
 */
export function moveTrace(rows){
  const inverse=new Map(rows.map(w=>[w.target,w]));
  const occupied=new Map(rows.map(w=>[w.before,w.core]));
  if(inverse.size!==rows.length||occupied.size!==rows.length||new Set(rows.map(w=>w.core)).size!==rows.length||
     rows.some(w=>w.before==null||w.target==null||!occupied.has(w.target)||w.locked&&w.before!==w.target))throw Error('工单只支持保留锁定位的完整孔位排列');
  const cycles=[],done=new Set(),steps=[];
  function push(kind,row,from,to,cycle){
    if(row.locked)throw Error('锁定端子不能移动');
    if(from!==null){
      if(occupied.get(from)!==row.core)throw Error('操作校验失败，源孔位不符');
      occupied.delete(from);
    }
    if(to!==null){
      if(occupied.has(to))throw Error('操作校验失败，目标孔位已占用');
      occupied.set(to,row.core);
    }
    steps.push({number:steps.length+1,cycle,kind,core:row.core,from,to});
  }
  for(const start of rows){
    if(done.has(start.core)||start.before===start.target)continue;
    const group=cycles.length+1,cycle=[start.core];done.add(start.core);
    push('park',start,start.before,null,group);
    let empty=start.before;
    while(empty!==start.target){
      const row=inverse.get(empty);
      if(!row||done.has(row.core))throw Error('目标孔位不是闭合的排列');
      done.add(row.core);cycle.push(row.core);
      push('move',row,row.before,empty,group);empty=row.before;
    }
    push('insert',start,null,empty,group);cycles.push(cycle);
  }
  if(rows.some(w=>occupied.get(w.target)!==w.core))throw Error('工单复演未到达目标线序');
  return {moved:done.size,cycles,steps};
}
export function continuity(rows,spare=[]){
  const points=[...rows.map(w=>({side:'A',pin:w.a,core:w.core})),...rows.map(w=>({side:'B',pin:w.target,core:w.core})),...spare];
  const tests=[];
  // Matched pairs first, then every other pair, including A-A and B-B shorts.
  for(const connected of [true,false])for(let i=0;i<points.length;i++)for(let j=i+1;j<points.length;j++){
    const a=points[i],b=points[j];
    if((a.core!=null&&a.core===b.core)!==connected)continue;
    tests.push({seq:tests.length+1,p:a.side+'.'+a.pin,q:b.side+'.'+b.pin,connected});
  }
  return tests;
}
export function unusedContacts(view,rows){
  const result=[];
  for(const [side,pins,field] of [['A',view.a,'a'],['B',view.b,'target']]){
    const connected=new Set(rows.map(w=>w[field]));
    for(const p of pins)if(!connected.has(p.number))result.push({side,pin:p.number,core:null});
  }
  return result;
}
export async function repinOrder(before,after,harness,source){
  const a=sourceView(before,harness),b=sourceView(after,harness);
  if(b.status!=='pass')throw Error('目标方案尚有冲突或待确认项，不能下发改线工单');
  const target=structuredClone(a.project);
  const wires=target.schema===SCHEMA?target.wires:target.harnesses.find(h=>h.id===harness).wires;
  const joined=w=>w.a!=null&&w.b!=null;
  const full=wires.filter(joined);
  if(!full.length||Math.max(a.a.length,a.b.length)>64||b.wires.length!==wires.length||
      wires.some((w,i)=>joined(w)!==joined(b.wires[i])||!joined(w)&&!same(w,b.wires[i])))
    throw Error('工单限每端 1 至 64 针、原有线芯满接的无源线束。不能增减线芯或占用预留孔。');
  const net=(pins,k)=>{const pin=pins.find(p=>p.number===k);if(!pin)throw Error('原线束引用了不存在的针号');return pin.net;};
  const rows=wires.flatMap((w,i)=>{
    if(!joined(w))return [];
    const old=w.b,to=b.wires[i].b;
    if(w.locked&&to!==old)throw Error('原装锁定端子不得移动');
    w.b=to;
    return {core:w.id,a:w.a,netA:net(a.a,w.a),before:old,netBefore:net(a.b,old),target:to,netTarget:net(a.b,to),
      locked:!!w.locked,changed:old!==to};
  });
  if(!same(target,b.project))throw Error('除所选线束 B 端针序外，板卡、声明、线芯、锁定或来源已改变。请重新求解。');
  const spare=unusedContacts(b,rows);
  const trace=moveTrace(rows);
  if(!trace.moved)throw Error('当前已是目标线序，无需退针');
  let annotation='';
  if(source!==undefined){
    if(!source||!['demo','entered'].includes(source.origin)||!/^[a-f0-9]{64}$/.test(source.readingsHash)||
       !/^IQ-[A-F0-9]{20}$/.test(source.reference)||typeof source.unit!=='string'||source.unit.length>64||
       Object.keys(source).some(k=>!['origin','unit','reference','readingsHash'].includes(k)))throw Error('请核对返工测量来源');
    annotation=(source.origin==='demo'?'【模拟演示，不得用作实物返工凭证】':'【依据用户提供的通断记录】')+
      source.reference+(source.unit?'　样件 '+source.unit:'')+'。';
  }
  const form={format:source?'boardlink-repin/2':format,harness:a.harness,original:a.project,project:b.project,...(source?{source}:{})};
  const sha256=await recordHash(form);
  return {...form,sha256,reference:'BL-'+sha256.slice(0,12).toUpperCase(),title:a.project.title,from:a.from,to:a.to,
    conflictsBefore:a.conflicts,statusBefore:a.status,statusAfter:b.status,rows,...trace,tests:continuity(rows,spare),notice:annotation+notice};
}
export async function repair(data,harness){
  if(data.schema===SCHEMA){
    const p=normalizeProject(data),fix=suggest(p);
    if(!fix)throw Error('没有唯一、完整且需要改动的双板方案。缺少信息或有并列方案时请先确认。');
    return repinOrder(p,{...p,wires:fix.wires},harness);
  }
  const result=solveHarness(data,harness);
  if(!result.plan||result.bestCount!==1)throw Error('当前锁定与声明下没有唯一最少改线方案。请检查原始声明或改用转接板。');
  if(!result.minMoves)throw Error('当前已通过，无需退针');
  return repinOrder(data,applyPlan(data,result),harness);
}
export async function verifyOrder(record){
  if(![format,'boardlink-repin/2'].includes(record?.format))throw Error('请选择板间通改线工单 JSON');
  const actual=await repinOrder(record.original,record.project,record.harness,record.source);
  if(actual.format!==record.format)throw Error('工单与测量来源不一致');
  for(const k of ['sha256','reference','from','to','rows','cycles','steps','moved','tests','notice','title','statusAfter','statusBefore','conflictsBefore']){
    if(!same(record[k],actual[k]))throw Error('工单与原装或修正方案不一致，请重新生成');
  }
  return actual;
}
export function instruction(s){
  const no='线芯 '+s.core;
  return s.kind==='park'?'将'+no+' 从 B.'+s.from+' 退出，标记后暂存':
    s.kind==='move'?'将'+no+' 从 B.'+s.from+' 移至空位 B.'+s.to:
    '将暂存的'+no+' 插入 B.'+s.to+'，复核本组锁止';
}
export function repinCSV(o){
  return csv([['工单','线束','线芯','A 孔','A 网络','B 原孔','原网络','B 目标孔','目标网络','操作','锁定'],
    ...o.rows.map(w=>[o.reference,o.harness,w.core,w.a,w.netA,w.before,w.netBefore,w.target,w.netTarget,w.changed?'移动':'保留',w.locked?'是':'否'])]);
}
export function testCSV(o,readings){
  if(readings!==undefined&&(typeof readings!=='string'||readings.length!==o.tests.length||/[^01?]/.test(readings)))throw Error('复测读数不符合当前工单');
  return csv([['工单','序号','测点一','测点二','预期','实际读数'],...o.tests.map((t,i)=>[o.reference,t.seq,t.p,t.q,t.connected?'通':'断',readings?.[i]??''])]);
}
export function checkReturn(o,text){
  const parse=t=>t.replace(/^\uFEFF/,'').trimEnd().split(/\r?\n/).map(splitLine);
  const rows=parse(text),wanted=parse(testCSV(o));
  if(rows.length!==wanted.length||!same(rows[0],wanted[0]))throw Error('请使用本工单的完整复测 CSV，保留原始表头与所有测点');
  const missing=[],wrong=[],bits=[];
  for(let i=1;i<rows.length;i++){
    const row=rows[i],t=o.tests[i-1];
    if(row.length!==6||!same(row.slice(0,5),wanted[i].slice(0,5)))throw Error('工单号、测点或预期不符，请复核第 '+i+' 行');
    const val=row[5].trim();
    if(!['','?','1','0','通','断','导通','不通'].includes(val))throw Error('第 '+i+' 行只允许通、断、1、0、? 或留空');
    if(!val||val==='?'){missing.push(i);bits.push('?');continue;}
    const connected=['1','通','导通'].includes(val);
    bits.push(connected?'1':'0');
    if(connected!==t.connected)wrong.push({...t,actual:connected,issue:t.connected?'期望导通但未通':'发现非预期导通'});
  }
  return {format:'boardlink-repin-return/1',reference:o.reference,sha256:o.sha256,readings:bits.join(''),
    status:wrong.length?'conflict':missing.length?'pending':'pass',total:o.tests.length,missing,wrong,
    scope:'仅核对提交的断电、两端脱离电路的线束通断读数，无法核实读数来源、压接质量或额定性能。'};
}
export function printOrder(o){
  const row=cells=>'<tr>'+cells.map(c=>'<td>'+E(c)+'</td>').join('')+'</tr>';
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${E(o.reference)} · 改线工单</title><style>body{font:14px/1.6 "Microsoft YaHei",sans-serif;color:#183843;max-width:960px;margin:auto;padding:30px}header{border-top:6px solid #06786c;padding:14px 0;font-weight:700;color:#087366}h1{font-size:25px;margin:0}h2{font-size:18px;margin:20px 0 8px}table{border-collapse:collapse;width:100%}th,td{text-align:left;border-bottom:1px solid #c7d6d8;padding:6px 8px;overflow-wrap:anywhere}th{background:#eff6f6}p,li{margin:6px 0}.alert{padding:10px;background:#fff7df;border-left:3px solid #aa7314}small{color:#4c6470}code{overflow-wrap:anywhere}tr,li{break-inside:avoid}h2{break-after:avoid}@page{size:A4;margin:14mm}@media print{body{padding:0;font-size:11px}th,td{padding:5px}h1{font-size:21px}}</style>
<header>BOARDLINK　/　改线工单　　${E(o.reference)}　·　${E(o.harness)}</header><h1>${E(o.title)}</h1>
<p>A 端不动　${E(o.from)}　　调整 B 端　${E(o.to)}</p><p class="alert">${E(o.notice)}</p>
<h2>01　按芯号交接</h2><p>${o.rows.length} 芯，移动 ${o.moved} 个端子，${o.cycles.length} 组。修正后设计检查通过，实物待测。</p>
<table><tr><th>芯号</th><th>A 孔 / 网络</th><th>B 原孔 / 网络</th><th>B 目标孔 / 网络</th><th>操作</th><th>核对</th></tr>
${o.rows.map(w=>row([w.core,w.a+' / '+w.netA,w.before+' / '+w.netBefore,w.target+' / '+w.netTarget,w.locked?'锁定保留':w.changed?'移动':'保留','□'])).join('')}</table>
<h2>02　顺序操作，每组只暂存一个端子</h2><ol>${o.steps.map(s=>'<li>□　组 '+s.cycle+'　'+E(instruction(s))+'</li>').join('')}</ol>
<h2>03　复测与交接</h2><p>逐芯导通用下表核对。另有 ${o.tests.length-o.rows.length} 对应当不通，请在随附复测表内回填全部 ${o.tests.length} 项。空白表示未测。</p>
<table><tr><th>线芯</th><th>测点一</th><th>测点二</th><th>预期</th><th>实测</th></tr>
${o.tests.filter(t=>t.connected).map((t,i)=>row([o.rows[i].core,t.p,t.q,'通','________'])).join('')}</table>
<p>工位 __________　复核 __________　日期 __________</p><small>原装与修正配置 SHA-256　<code>${E(o.sha256)}</code></small></html>`;
}
