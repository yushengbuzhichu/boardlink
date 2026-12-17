import {E,icon,btn,pick,section,stat,badge} from './ui.mjs';
import {decodeSchedule,readSheet,sheetCSV,filledSheetCSV} from '/src/schedule.mjs';
import {saveFile} from './dialogs.mjs';

export const goals={'1':'无误记 · 区分状态','2':'检出一次误记','3':'纠正一次误记','5':'纠正两次误记'};
export const blank=p=>'?'.repeat(p.total);
function viewStatus(p,r,sim){
  if(r.missing===p.total&&p.total)return '<div class="message mt">尚未填写读数。可手动录入、导入实际记录或使用下方模拟。</div>';
  if(!p.total)return '<div class="message pending mt">当前接触条件下没有可区分的状态。请调整可测板端与插头限制。</div>';
  const names=new Map(p.hypothesesInfo.map(h=>[h.id,h.title]));
  const near=r.candidates.length?r.candidates:r.nearest;
  const text=r.status==='identified'?'唯一符合当前读数':r.status==='contradiction'?'读数超出允许的误记次数':'仍有 '+r.candidates.length+' 种候选';
  const status=r.status==='contradiction'?'conflict':r.status==='identified'&&r.guaranteed?'pass':'pending';
  return `<div class="message mt ${status}"><div class="row between"><b>${sim?'模拟 · ':''}${text}</b><span>${r.missing} 行缺测　·　允许 ${r.errors} 行误记</span></div>
    ${r.status==='contradiction'?'<p>下列近似状态只用于选择复测点，不能当作诊断。</p>':''}
    ${near.slice(0,5).map(v=>'<div class="mt8"><b>'+E(names.get(v.id))+'</b>　·　'+(v.recheck.length?'建议复测第 '+E(v.recheck.slice(0,12).join('、'))+' 行'+(v.recheck.length>12?' 等':''):'与已填读数一致')+'</div>').join('')}
    ${!r.guaranteed?'<p class="footnote mt8">现有缺测或等价类使全局唯一性保证失效。仅列当前观测和误记预算允许的结果。</p>':''}</div>`;
}
export function fixedView(f){
  const {plan:p,observations:o,hypothesis,flipAt,sim}=f;
  const r=decodeSchedule(p,o),n=p.hypotheses.length;
  const ids=Object.fromEntries(p.hypothesesInfo.map(h=>[h.id,h.title]));
  const flagged=new Set((r.candidates.length===1?r.candidates[0].recheck:[]));
  const rows=p.tests.map((t,i)=>`<tr class="${flagged.has(i+1)?'highlight':''}"><td>${t.seq}</td><td>${t.phase?'拆接后':'原装'}</td><td><code>${E(t.a)}</code></td><td><code>${E(t.b)}</code></td><td>${t.repetition}</td>
    <td>${t.bits[0]==='1'?'通':'断'}</td><td>${pick('fixed-val:'+i,{'?':'缺测','1':'通','0':'断'},o[i],'第 '+(i+1)+' 行读数')}</td><td>${flagged.has(i+1)?badge('pending','复测'):''}</td></tr>`).join('');
  return `<div class="row between mb"><div class="row">${pick('distance',goals,p.distance,'固定表目标')}${btn('fixed-csv','空表 CSV','down','sm')+btn('fixed-import','载入读数','up','sm')+btn('fixed-export','导出本次记录','file','sm')}</div>${btn('fixed-clear','重置读数','refresh','sm ghost')}</div>
    <div class="stats">${stat('固定测量',p.total,'次 · '+p.distinct+' 个测点对')}${stat('可区分类',p.classes+' / '+n,'剩 '+p.unresolvedPairs+' 对歧义',p.unresolvedPairs?'pending':'pass')}${stat('最小汉明距离',p.audit.minimumDistance??'—','目标 ≥ '+p.distance)}${stat('核对假设对',p.audit.checked,'对 · '+p.proof.components.length+' 个子问题')}</div>
    <p>原装测 ${p.phaseCounts[0]} 次${p.release.length?'，然后拔开 <b>'+E(p.release.join('、'))+'</b>，再测 '+p.phaseCounts[1]+' 次':''}。允许独立复测同一对触点。只处理完全断电无源夹具的单故障与有限次离散误记。</p>
    <details class="mt8"><summary>最少测量次数是怎么得到的</summary><div class="message">先最少化歧义对，再最少化拔开的插头数量。固定这两项后，对所有并列配置逐组解整数多重覆盖。每对状态都要有至少 ${p.distance} 次不同判读。原始 ${p.proof.pairCount} 对假设中，物理等价的状态保持同组。缩减后有 ${p.proof.essentialRows} 条必要约束，动态规划访问 ${p.proof.states} 个状态。<br>${p.alternatives.map(a=>E(a.release.join(' / ')||'原装')+'　·　'+a.tests+' 次').join('<br>')}</div></details>
    ${viewStatus(p,r,sim)}
    <div class="row mt"><label class="field grow">模拟故障${pick('fixed-hyp',ids,hypothesis,'固定表模拟故障')}</label>
      <label class="field">翻转行号（可填多个）<input id="flipAt" placeholder="例如 17 或 17,31" value="${E(flipAt)}"></label>
      <div class="row tight" style="align-self:end">${btn('fixed-sim','生成模拟读数','play','primary',p.total?'':'disabled')}</div></div>
    <details class="mt"><summary>按表格顺序粘贴 0、1、? 读数</summary><p class="footnote">1 为通，0 为断，? 为缺测。空格和换行忽略。</p>
      <textarea rows="3" id="bits" aria-label="按顺序填写通断">${E(o)}</textarea><div class="row end mt8">${btn('fixed-paste','按读数核对','check','sm')}</div></details>
    <div class="table-wrap stack-table mt" id="sheet-stack" style="max-height:300px"><table><thead><tr><th>行</th><th>阶段</th><th>测点 A</th><th>测点 B</th><th>第几次</th><th>正常预期</th><th>实际读数</th><th>提示</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="footnote mt8">模拟数据只用于验证算法。最低距离 d 在 2 × 误记数 + 缺测数 &lt; d 时可保证码字唯一，仍需满足物理假设。间歇接触、错探同一针和多故障不在此保证内。</p>`;
}
export function simulateFixed(f){
  const p=f.plan,i=p.hypotheses.indexOf(f.hypothesis);
  if(i<0)throw Error('请选择模拟状态');
  const rows=f.flipAt.trim().split(/[,，、\s]+/).filter(Boolean).map(Number);
  if(rows.some(n=>!Number.isInteger(n)||n<1||n>p.total)||new Set(rows).size!==rows.length)throw Error('请填写 1 至 '+p.total+' 之间互不重复的行号');
  const bits=[...p.signatures[i]];for(const n of rows)bits[n-1]=bits[n-1]==='1'?'0':'1';
  f.observations=bits.join('');f.sim=true;
}
export function exportFixed(f,empty=false){
  const id=(empty?'blank':f.sim?'simulated':'recorded')+'-d'+f.plan.distance+'.csv';
  saveFile({id,text:()=>empty?sheetCSV(f.plan):filledSheetCSV(f.plan,f.observations)});
}
