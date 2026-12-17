import {splitLine} from './schedule.mjs';
import {readingSchema} from './rs485-kit.mjs';
import {check} from './rs485-source.mjs';

// Do not couple the identity of a printed form to a JSON property order,
// the place a file was read, transient editor IDs or later observations.
function stable(v){
  if(v===null||typeof v!=='object')return v;
  if(Array.isArray(v))return v.map(stable);
  return Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])]));
}
const header=['表单摘要','断电、放电并排除其他并联路径后测量','正端','负端','首末检查建议','标准下限_Ω','标准上限_Ω','来源_simulation或bench','读数_Ω或open'];
const cell=x=>{
  const s=String(x??'');
  return '"'+(/^\s*[=+@\-＝＋＠－]/u.test(s)||/^0\d+$/.test(s)?"'":'')+s.replaceAll('"','""')+'"';
};
const csv=rows=>'\uFEFF'+rows.map(row=>row.map(cell).join(',')).join('\r\n')+'\r\n';
const rounded=x=>x.toFixed(8).replace(/\.?0+$/,'');

export function probeRows(b,m){
  const reference=m.patterns.find(p=>p.key===m.target);
  return m.path.map((id,i)=>{
    const station=b.stations.find(s=>s.id===id),port=station.ports[0];
    return {id,positive:port.port+'.'+port.positive,negative:port.port+'.'+port.negative,
      allowed:m.settings.access.includes(id),suggested:m.verifyEnds.stations.includes(id),range:reference.ranges[i]};
  });
}

export async function meterTicket(view){
  const {bus:b,survey:m}=view;
  check(m?.patterns,'当前装配没有可回填的测阻计划');
  const rows=probeRows(b,m).filter(x=>x.allowed);
  const snapshot={format:'boardlink-meter-form/1',stations:b.stations,project:b.project,segments:b.segments,
    terms:b.terms,topology:b.topology,settings:m.settings,power:view.power?.profile??null,rows};
  const bytes=new TextEncoder().encode(JSON.stringify(stable(snapshot)));
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
  return {id:'BLR-'+digest,rows};
}
export function meterTemplate(ticket,entries=null){
  const fields=ticket.rows.map(t=>{
    const v=entries&&Object.hasOwn(entries.readings,t.id)?entries.readings[t.id]:undefined;
    return [ticket.id,t.id,t.positive,t.negative,t.suggested?'是':'否',rounded(t.range.lo),rounded(t.range.hi),
      v===undefined?'':entries.source,v??''];
  });
  return csv([header,...fields]);
}

export function readTicket(ticket,raw){
  check(typeof raw==='string'&&raw.length<=65536,'测阻表须为不超过 64 Ki 字符的 UTF-8 CSV');
  const parse=x=>x.replace(/^\uFEFF/,'').trimEnd().split(/\r?\n/).map(line=>{
    // No multiline fields are emitted. Quoted fields may only contain doubled quotes.
    check(line.length<=4096&&/^(?:"(?:[^"]|"")*"|[^",\r\n]*)(?:,(?:"(?:[^"]|"")*"|[^",\r\n]*))*$/.test(line),
      '测阻 CSV 行过长或引号有误');
    return splitLine(line);
  });
  const rows=parse(raw),wanted=parse(meterTemplate(ticket));
  check(rows.length===wanted.length&&rows[0].length===header.length&&header.every((s,i)=>s===rows[0][i]),
    '请使用完整测阻表，不要改动首行、测点或顺序');
  const readings=[],sources=new Set();
  for(let i=1;i<rows.length;i++){
    const row=rows[i],expected=wanted[i];
    check(row.length===header.length&&row.slice(0,5).every((v,k)=>v===expected[k]),'测阻表与装配、针号或探测顺序不符，第 '+i+' 项');
    for(const k of [5,6])check(/^\d+(?:\.\d+)?$/.test(row[k])&&Math.abs(Number(row[k])-Number(expected[k]))<=1e-8,
      '测阻范围与本次计划不一致，第 '+i+' 项');
    const source=row[7].trim(),v=row[8].trim().toLowerCase();
    if(!v&&!source)continue;
    check(['simulation','bench'].includes(source),'第 '+i+' 项须同时填写来源 simulation 或 bench 及读数');
    check(v==='open'||/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(v)&&Number(v)<=1e8,'第 '+i+' 项需要非负电阻值或 open');
    sources.add(source);readings.push([ticket.rows[i-1].id,v==='open'?v:Number(v)]);
  }
  check(readings.length,'测阻表没有已填写的读数');
  check(sources.size===1,'不能合并模拟与用户自录读数');
  return {schema:readingSchema,source:[...sources][0],readings:Object.fromEntries(readings)};
}
