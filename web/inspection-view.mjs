import {E,icon,btn,pick,badge,section} from './ui.mjs';
import {STATUS} from '/src/engine.mjs';
import {inspectionBarrier} from '/src/bridge.mjs';
import {groupNames,scenarios} from '/src/continuity.mjs';
import {states,observationNote} from '/src/inspection.mjs';

const good=new Set(['ok','spare']);
const statusFor=t=>t==null?'未回放':STATUS[t];
const words={'1':'通','0':'断','?':'未测'};
const numberText=(p,i)=>p.tests[i-1].p+' ↔ '+p.tests[i-1].q;
const viewFile=(key,title)=>btn('iq-file:'+key,title,'down','sm');
const testLink=(p,seq,extra='')=>btn('iq-go:'+seq,'#'+seq+' '+numberText(p,seq)+extra,'','sm ghost iq-jump');
const canDemo=(n,id)=>n>=(({mixed:5,swap:2,bridge:2,contradiction:2})[id]??1);
const modes={focus:'优先测点',all:'全部记录',wrong:'只看不符',open:'只看未测',quick:'快筛范围'};

function matrix(w){
  const {plan:p,record:r,at,bits}=w,q=r.result,selected=p.tests[at-1];
  if(p.points.length>40)return `<div class="message mt">${p.points.length} 个触点已切换为分页测点表。可下载完整仪器矩阵。</div>`;
  const lookup=p.points.map(()=>[]);
  const wrong=new Set(q.wrong),highlight=new Set(q.revisit.map(a=>a.seq));
  for(const t of p.tests)lookup[t.i][t.j]=lookup[t.j][t.i]=t.seq;
  const header=p.points.map(pt=>`<th title="${E(pt.id+' · '+pt.net)}">${E(pt.id)}</th>`).join('');
  const grid=p.points.map((pt,i)=>`<tr><th scope="row" title="${E(pt.net)}">${E(pt.id)}</th>${p.points.map((_,j)=>{
    if(i===j)return '<td class="iq-self">·</td>';
    const seq=lookup[i][j],value=bits[seq-1],level=highlight.has(seq)?'cycle':wrong.has(seq)?'error':value==='1'?'wire':value==='0'?'break':'unknown';
    const hint='#'+seq+' '+numberText(p,seq)+'　'+words[value];
    return `<td><button type="button" class="iq-cell ${level} ${selected?.seq===seq?'chosen':''} ${p.tests[seq-1].connected?'expected':''}" data-act="iq-go:${seq}" aria-label="${E(hint)}" title="${E(hint)}" ${i>j?'tabindex="-1"':''}>${value==='?'?'':value==='1'?'●':'−'}</button></td>`;
  }).join('')}</tr>`).join('');
  return `<section class="panel iq-matrix">${section('实际通断矩阵','点击任一格，定位到对应测点。对称两格共用同一条记录。')}
    <div class="iq-axis"><span>● 导通</span><span>− 断开</span><span>空格未测</span><span class="bad">红色不符</span><span>描边为应通</span></div>
    <div class="iq-scroll"><table><thead><tr><th>孔号</th>${header}</tr></thead><tbody>${grid}</tbody></table></div></section>`;
}

function groups(w){
  const {plan:p,record:{result:q}}=w;
  if(q.cycles.length){
    const c=q.cycles[0];
    return `<div class="iq-issue"><h3>${icon('warn')} 读数互相矛盾 · ${q.cycles.length} 条</h3>
      <p>同一对孔位，下面的导通路径与断开记录不能同时成立。依次复查读数、夹具和接触稳定性。</p>
      <div class="row tight"><b>通路</b>${c.chain.map(i=>testLink(p,i)).join('')}</div>
      <div class="row tight"><b>记为断</b>${testLink(p,c.open)}</div>
      <p>优先检查共用测点 ${q.revisit.slice(0,3).map(t=>'#'+t.seq+'（'+t.count+' 条）').join('、')}</p></div>`;
  }
  if(!q.complete)return `<div class="message ${q.status}">${E(q.state==='screened'?
    '快筛已覆盖稳定导通模型。仍有 '+q.missing.length+' 对没有直接测量，严格验收保持待测。':
    q.wrong.length?'先核对不符测点，再补测剩余 '+q.missing.length+' 对。只有完整且互相一致的记录才能还原接法。':
    '先测应通的线芯，再测彼此独立的触点组。优先补测能区分不同接法的孔位。')}</div>`;
  const incorrect=q.groups.filter(g=>!good.has(g.kind));
  const show=g=>`<div class="iq-net ${good.has(g.kind)?'':'issue'}"><b>${E(groupNames[g.kind])}</b>
    <div>${g.points.map(id=>`<span>${E(id)}</span>`).join(icon('link',13))}</div></div>`;
  return `<div class="row between mb"><h3>恢复出的连通组</h3><small>${q.groups.length} 组 · ${incorrect.length} 组异常</small></div>
    ${q.openPairs.length?`<div class="iq-open">两端各自孤立　${q.openPairs.map(n=>testLink(p,n)).join('')}</div>`:''}
    <div class="iq-nets">${(incorrect.length?incorrect:q.groups).map(show).join('')}</div>
    ${incorrect.length&&incorrect.length<q.groups.length?`<details class="iq-more"><summary>查看其余 ${q.groups.length-incorrect.length} 组</summary>${q.groups.filter(g=>good.has(g.kind)).map(show).join('')}</details>`:''}
    ${q.changes.length?`<div class="iq-delta"><h3>固定 A 端后的 B 孔差异</h3>${q.changes.map(c=>`<div><b>${E('A.'+c.a+' · 芯 '+c.core)}</b><span>记录 B.${E(c.actual)}</span>${icon('arrow',14)}<strong>图纸 B.${E(c.expected)}${c.locked?' · 已锁定':''}</strong></div>`).join('')}</div>`:''}`;
}
function impact(w){
  const {plan:p,record:{result:q}}=w,m=q.installed;
  const notes=m?.findings.map(f=>`<div class="iq-fault"><b>${E(f.title)}</b>　<code>${E(f.code)}</code>
    ${f.detail!==f.title?'<p>'+E(f.detail)+'</p>':''}
    <div class="iq-path">${f.path.map(name=>'<span>'+E(name)+'</span>').join(icon('arrow',13))}</div>
    ${f.rows.length?'<div class="row tight">'+f.rows.slice(0,6).map(i=>testLink(p,i)).join('')+'</div>':''}</div>`)??[];
  return `<section class="panel iq-impact">${section('如果把这根线接回去','保留板内网络和其他线束，按提供的通断关系重新检查。',badge(m?.status??'pending',statusFor(m?.status)))}
    ${!m?'<p>等待完整、自洽的读数。缺测和矛盾数据不会被当作实物接线。</p>':
      m.status==='pass'?`<div class="message ${q.wrong.length?'pending':'pass'}">${q.wrong.length?'电气规则仍能通过，但孔位与指定图纸不符。共网触点互换等问题可能被装机测试掩盖。':'本轮读数代入后，已声明的装配规则通过。'}</div>`:
      notes.slice(0,3).join('')+(notes.length>3?`<details class="iq-more"><summary>另有 ${notes.length-3} 项</summary>${notes.slice(3).join('')}</details>`:'')}
    </section>`;
}
export function visibleRows(w){
  const {plan:p,record:{result:q}}=w;
  if(w.filter==='wrong')return q.wrong;
  if(w.filter==='open')return q.missing;
  if(w.filter==='quick')return p.screen;
  if(w.filter==='all')return p.tests.map(t=>t.seq);
  return [...new Set([w.at,...q.revisit.map(x=>x.seq),...q.wrong,...q.missing])].filter(Boolean);
}
export const perPage=16;
function testTable(w){
  const {plan:p,bits,at}=w,rows=visibleRows(w),max=Math.max(1,Math.ceil(rows.length/perPage));
  const page=Math.max(0,Math.min(max-1,w.page)),shown=rows.slice(page*perPage,(page+1)*perPage);
  return `<section class="panel iq-list">${section('逐项记录','序号固定，筛选不会改变导出的行序。',pick('iq-filter',modes,w.filter,'筛选读数'))}
    ${!shown.length?'<p>当前筛选没有记录。</p>':`<div class="iq-table"><div class="iq-tr labels"><span>序号</span><span>测点一</span><span>测点二</span><span>应为</span><span>录入</span></div>
      ${shown.map(seq=>{
        const t=p.tests[seq-1],v=bits[seq-1],bad=v!=='?'&&(v==='1')!==t.connected;
        return `<button type="button" data-act="iq-go:${seq}" class="iq-tr ${bad?'wrong':''} ${at===seq?'at':''}">
          <span>#${seq}</span><b>${E(t.p)}</b><b>${E(t.q)}</b><span>${t.connected?'通':'断'}</span><strong>${words[v]}</strong></button>`;
      }).join('')}</div>`}
    <div class="row between mt8"><small>${rows.length} 项　·　${page+1} / ${max} 页</small><div class="row tight">
      ${btn('iq-page:'+Math.max(0,page-1),'上一页','back','sm',page?'':'disabled')+btn('iq-page:'+(page+1),'下一页','arrow','sm',page+1<max?'':'disabled')}</div></div></section>`;
}
function bench(w){
  const {plan:p,bits,at,record:r}=w,q=r.result,t=p.tests[at-1],selected=bits[at-1];
  const point=i=>`<div class="iq-probe"><b>${E(p.points[i].id)}</b><code>${E(p.points[i].net||'未标注')}</code></div>`;
  const disabled=w.wait?'disabled':'';
  return `<section class="panel iq-bench" id="iq-bench">
    <div class="row between"><h2>${r.origin==='demo'?'模拟测点':'录入通断'}</h2>
    ${btn('iq-next','下一建议','arrow','sm',q.next?'':'disabled')}</div>
    <div class="iq-instrument"><div class="row between"><span>测点 #${t.seq} / ${p.tests.length}</span><span>图纸应${t.connected?'通':'断'}　·　${E(words[selected])}</span></div>
      <div class="iq-tips">${point(t.i)}${icon('probe',24)}${point(t.j)}</div>
      <div class="iq-entry">${btn('iq-mark:1','通　1','check','iq-on',disabled)+btn('iq-mark:0','断　0','minus','iq-off',disabled)}
        ${btn('iq-mark:?','未测跳过','clock','',disabled)}</div></div>
    <div class="row between mt8"><label class="checkline"><input data-control="iq-keys" type="checkbox" ${w.keys?'checked':''}>启用 1 / 0 键录入</label>
      ${btn('iq-undo','撤回一笔','back','sm ghost',w.undo.length?'':'disabled')}</div>
    <p class="footnote mt8">全表 ${p.tests.length} 对，快筛先测 ${p.screen.length} 对。${q.consistent?'当前还有 '+q.unknown+' 对无法从已有读数推断。':'请先复查相互矛盾的记录。'}</p>
    <div class="iq-actions">${btn('iq-input','导入记录或矩阵','up','soft')+btn('iq-file:empty','空白 CSV','down')+btn('iq-file:matrix','空白矩阵','down')}</div>
    </section>`;
}
function rounds(w){
  const {plan:p,record:r}=w,t=r.trend;
  return `<section class="panel iq-log">${section('复测记录','同一件样品才可继续下一轮。',btn('iq-round','再测一轮','refresh','sm soft',w.prior.length>=31||!r.result.measured?'disabled':''))}
    ${t.repeat?'<div class="message pending mb">此前出现过异常，本轮首次恢复一致。请检查夹具和接触稳定性，保留本轮再独立复测一次。</div>':''}
    ${t.rounds.map((a,i)=>`<div class="iq-round"><b>第 ${i+1} 轮</b><span>${E(states[a.state])}</span><small>${a.measured} / ${r.result.total}　·　不符 ${a.wrong}</small></div>`).join('')}
    ${t.changed.length?`<details class="iq-more" open><summary>跨轮变化 ${t.changed.length} 对 · 反复变化 ${t.flaps.length} 对</summary>
      <div class="row tight">${t.changed.slice(0,18).map(i=>testLink(p,i,t.flaps.includes(i)?' · 反复':'')).join('')}</div></details>`:''}
    <div class="iq-actions">${viewFile('archive','保存档案')+viewFile('html','打印报告')+viewFile('filled','本轮 CSV')+viewFile('grid','本轮矩阵')}</div>
    <p class="footnote mt8">${E(observationNote)}</p></section>`;
}

export function incomingPage(s){
  const w=s.inspection;
  if(!w)return '<section class="panel"><h1>成品线验收</h1><p>先选择两块板和目标接法，或打开之前保存的验收档案。</p><div class="row mt">'+
    btn('goto:connect','先选两块板','link','primary')+btn('iq-open','打开档案','up')+btn('iq-start:pair','按当前双板验收','wiring')+'</div></section>';
  const {plan:p,record:r}=w,q=r.result,demo=r.origin==='demo',pct=Math.round(q.measured/q.total*100);
  const options=Object.fromEntries(Object.entries(scenarios).filter(([id])=>canDemo(p.rows.length,id)));
  const locked=w.prior.length||q.measured;
  return `<div class="iq"><div class="heading"><div><span class="eyebrow">${E(p.reference)}　/　${E(p.harness)}</span>
    <div class="row"><h1>成品线验收</h1>${badge(demo?'pending':'pass',demo?'模拟演示 · 非实测':'自录模式')}</div>
    <p>${E(p.from)}　→　${E(p.to)}　·　${p.rows.length} 芯</p></div>
    <div class="row tight">${btn('goto:'+w.back,'返回接线','back')+btn('iq-open','打开档案','up')+btn('iq-file:archive','保存记录','down','primary')}</div></div>
    <div class="iq-toolbar"><div class="row tight">
      <label class="iq-unit">样件编号 <input id="iq-unit" maxlength="64" placeholder="如 M-017" value="${E(locked?w.unit:w.inputUnit??w.unit)}" ${locked?'readonly':''}></label>
      ${p.points.some(x=>x.spare)||p.excluded.length?pick('iq-scope',{all:'全部孔位',populated:'仅已接触点'},p.populated?'populated':'all','检测范围'):''}
      ${btn('iq-new','新样件','plus','sm')+ (w.savedInput&&demo?btn('iq-resume','恢复自录','back','sm soft'):'')}</div>
      <div class="row tight"><small>模拟故障</small>${pick('iq-demo',options,w.scenario??(p.rows.length>=5?'mixed':p.rows.length>=2?'swap':'open'),'模拟故障')}
      ${btn('iq-demo','演示','play','sm soft')}</div></div>
    <div class="iq-note">${icon('shield',17)}<span>${E(p.notice)}</span></div>
    <section class="iq-banner ${r.status}" aria-live="polite"><div class="iq-grade"><small>${demo?'模拟数据':'本轮记录'}　·　${E(STATUS[r.status])}</small><h2>${E(states[q.state])}</h2>
      <p>目标设计 ${E(STATUS[p.design])}　 / 　按记录装机 ${E(statusFor(q.installed?.status))}</p></div>
      <div class="iq-counts"><div><small>已录 / 总计</small><b>${q.measured} / ${q.total}</b></div><div><small>不符</small><b>${q.wrong.length}</b></div><div><small>未测</small><b>${q.missing.length}</b></div>
      <div class="iq-progress"><i style="width:${pct}%"></i></div></div></section>
    ${p.design!=='pass'?'<div class="message conflict mb">选中的装配本身未通过。即使线束符合这份图纸，也请先修正设计，不能据此装机或下发返工单。</div>':''}
    ${p.excluded.length?'<div class="message pending mb">未纳入本轮　'+E(p.excluded.join('、'))+'。不能给出全孔一致结论。</div>':''}
    ${w.error?'<div class="message conflict mb" role="alert">'+E(w.error)+'</div>':''}
    <div class="iq-layout"><div class="iq-col"><section class="panel iq-conclusion">${groups(w)}
       ${q.canRepin?`<div class="iq-fix"><p>仅发现孔位排列不同。确认 A 端、B 端和锁止方式后，可生成不改原设计的返工单。</p>${btn('iq-order','生成二次返工单','file','primary')}</div>`:
       q.complete||!q.consistent?`<p class="footnote mt">${E(q.barrier)}</p>`:''}
       ${!inspectionBarrier(r)?`<div class="iq-fix"><p>线束已封胶或不宜退针时，保留两端，按当前记录在出口换序。${demo?'模拟生成的 PCB 将标记演示用途。':''}</p>${btn('design-start:retain','保留成品线 · 生成转接板','layers','soft',s.edaBusy?'disabled':'')}</div>`:
         q.canRepin&&r.trend.changed.length?'<p class="footnote mt8">记录存在跨轮变化，请先核实接触和夹具。暂停按固定错位出板。</p>':''}</section>${impact(w)}${matrix(w)}</div>
    <div class="iq-col">${bench(w)}${rounds(w)}${testTable(w)}</div></div></div>`;
}
