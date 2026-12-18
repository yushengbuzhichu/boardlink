import {checkBits,blankReadings} from './continuity.mjs';
import {sourceText} from './inspection.mjs';

const cell=x=>'"'+String(x).replaceAll('"','""')+'"';
const csv=rows=>'\uFEFF'+rows.map(r=>r.map(cell).join(',')).join('\r\n')+'\r\n';
const same=(a,b)=>a.length===b.length&&a.every((v,i)=>String(v)===String(b[i]));
const kind=(plan,{origin='entered',unit=''}={})=>{
  if(!Object.hasOwn(sourceText,origin)||typeof unit!=='string'||unit.length>64||/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(unit))
    throw Error('请核对样件编号与来源');
  return [plan.reference,unit?'样件 '+unit:'未编号',origin==='demo'?'模拟':'自录'];
};
const fields=['图纸号','样件号','来源','序号','测点一','测点二','预期','读数'];
const fixed=(prefix,t)=>[...prefix,String(t.seq),t.p,t.q,t.connected?'通':'断'];
// Spreadsheet round-trips must keep labels exact. The matrix addresses
// are prefixed A. / B. so leading zeroes and punctuation remain literal.
export function incomingCSV(plan,bits=blankReadings(plan),options){
  checkBits(plan,bits);
  const prefix=kind(plan,options);
  return csv([fields,...plan.tests.map((t,i)=>[...fixed(prefix,t),bits[i]==='?'?'':bits[i]])]);
}
function matrixLabel(plan,options){return ['BL-MATRIX-1',...kind(plan,options)].join(' / ');}
export function matrixCSV(plan,bits=blankReadings(plan),options){
  checkBits(plan,bits);
  const ids=plan.points.map(p=>p.id),rows=ids.map((p,i)=>[p,...ids.map((_,j)=>i===j?'-':'')]);
  for(const {i,j,seq} of plan.tests){
    const v=bits[seq-1];rows[i][1+j]=rows[j][1+i]=v==='?'?'':v;
  }
  return csv([[matrixLabel(plan,options),...ids],...rows]);
}
function parseRow(line){
  const out=[];
  // Whitespace inside quotes is data. Reject dangling and inline quotes.
  const re=/(?:"((?:[^"]|"")*)"|([^",]*))(,|$)/y;
  let i=0;
  do{
    re.lastIndex=i;
    const m=re.exec(line);
    if(!m)throw Error('CSV 引号或分隔符错误');
    out.push(m[1]===undefined?m[2]:m[1].replaceAll('""','"'));
    if(!m[3])break;
    i=re.lastIndex;
  }while(i<=line.length);
  return out;
}
function bit(raw,where){
  const s=raw.trim();
  if(!s||s==='?')return '?';
  if(['1','通','导通'].includes(s))return '1';
  if(['0','断','不通'].includes(s))return '0';
  throw Error(where+' 读数无效，只可使用 1、0、通、断、? 或空白');
}
export function readIncoming(plan,text,options){
  if(typeof text!=='string'||text.length>12*1024*1024)throw Error('验收 CSV 过大或格式不符');
  const lines=text.replace(/^\uFEFF/,'').replace(/(?:\r?\n)+$/,'').split(/\r?\n/);
  if(lines.length!==plan.tests.length+1&&lines.length!==plan.points.length+1)throw Error('表格行数不符，请保留全部测点和原始顺序');
  const header=parseRow(lines[0]),prefix=kind(plan,options);
  if(same(header,fields)){
    if(lines.length!==plan.tests.length+1)throw Error('记录表缺行，请使用本次导出的完整表格');
    return plan.tests.map(t=>{
      const row=parseRow(lines[t.seq]);
      if(row.length!==fields.length||!same(row.slice(0,-1),fixed(prefix,t)))throw Error('第 '+t.seq+' 项图纸号、样件、来源、测点或预期不符');
      return bit(row.at(-1),'第 '+t.seq+' 项');
    }).join('');
  }
  const ids=plan.points.map(x=>x.id);
  if(lines.length!==ids.length+1||!same(header,[matrixLabel(plan,options),...ids]))throw Error('验收表或矩阵表头不符，请核对目标、样件号与模拟标识');
  const grid=lines.slice(1).map((line,i)=>{
    const row=parseRow(line);
    if(row[0]!==ids[i]||row.length!==ids.length+1||row[1+i]!=='-')throw Error('矩阵行号、测点、维度或对角线不符，请检查 '+ids[i]);
    return row.slice(1);
  });
  return plan.tests.map(t=>{
    const where=t.p+' ↔ '+t.q;
    const up=bit(grid[t.i][t.j],where),down=bit(grid[t.j][t.i],where);
    if(up!=='?'&&down!=='?'&&up!==down)throw Error(where+' 正反向读数不一致，请复核两格');
    return up==='?'?down:up;
  }).join('');
}
