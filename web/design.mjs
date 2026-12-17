import {E,btn,badge,icon,pick,busy} from './ui.mjs';
import {layoutAdapter,pinOrder} from '/src/layout.mjs';
import {auditCopper} from '/src/copper.mjs';
import {checkProcess,routingComparison} from '/src/fabrication.mjs';
import {designScope} from '/src/synthesis.mjs';
import {reviewAdapters} from '/src/adapter.mjs';
import {nativeViews} from './native.mjs';

function copperView(job){
  const {layout:b,layer,net}=job,{width:w,height:h}=b;
  const y=v=>h-v;
  const ink=x=>x===1?'#ff8264':'#5ebfff';
  const selected=net?b.routes[net-1].net:'';
  const fade=t=>selected&&selected!==t.net?'.16':'1';
  const traces=b.tracks.filter(t=>!layer||t.layer===layer).sort((a,b)=>b.layer-a.layer).map(t=>
    `<line x1="${t.x1}" y1="${y(t.y1)}" x2="${t.x2}" y2="${y(t.y2)}" stroke="${ink(t.layer)}" stroke-width="${t.width}" opacity="${fade(t)}"/>`).join('');
  const pad=(p,a)=>`<g opacity="${fade(p)}"><circle cx="${p.x}" cy="${y(p.y)}" r="${p.diameter/2}" fill="${a?'#ecce90':'#cbdce7'}"/><circle cx="${p.x}" cy="${y(p.y)}" r="${p.drill/2}" fill="#102735"/></g>`;
  const pads=b.components.map((c,i)=>c.pads.map(p=>`<g data-act="design-net:${b.routes.find(t=>t.net===p.net).from}" role="button" tabindex="0" aria-label="${c.ref}.${p.number} ${p.net}">${pad(p,true)}<text x="${p.x+(i?79:-79)}" y="${y(p.y)+13}" font-size="38" opacity="${selected&&selected!==p.net?'.6':'1'}">${p.number}</text></g>`).join('')).join('');
  return `<svg viewBox="-15 -15 ${w+30} ${h+30}" class="design-pcb" aria-label="铜层布线预览" role="group">
    <rect width="${w}" height="${h}" fill="#123c43" stroke="#71b8a7" stroke-width="5" rx="3"/>
    <g stroke-linecap="round">${traces}</g>
    <g font-family="Consolas,monospace" text-anchor="middle" fill="#f1f8f7">
    <text x="140" y="138" font-size="48">J51</text><text x="${w-140}" y="138" font-size="48">J52</text>
    <text x="${w/2}" y="126" font-size="42" fill="#98d8c8">${b.order.length}P</text>
    ${b.vias.map(v=>pad(v,false)).join('')}${pads}<text x="140" y="${h-92}" font-size="39">IN</text><text x="${w-140}" y="${h-92}" font-size="39">OUT</text>
    <text x="${w/2}" y="${h-92}" font-size="34">BOARDLINK</text></g></svg>`;
}
function mapRows(job){
  return job.layout.routes.map(t=>`<button type="button" data-act="design-net:${t.from}" class="design-track${job.net===t.from?' selected':''}" aria-pressed="${job.net===t.from}">
    <b>${t.from} <span>→</span> ${t.to}</b><span>${(t.lengthMil*.0254).toFixed(2)} mm</span><span>${t.viaCount?'双层 · '+t.viaCount+' 孔':t.layer===1?'顶层':'底层'}</span></button>`).join('');
}
function ruleNote(m,compare,p){
  const text=compare.baseline.vias?'过孔 '+compare.baseline.vias+' → '+m.vias+'，平面线长减少 '+compare.savedMm+' mm。':'可直接分层，本例无需换层过孔。';
  return `<details class="design-rules mt8"><summary>${E(text)} 查看布线规则</summary>
    <div class="footnote mt8">基准采用同一针序、相同板框和线宽，每条需要绕行的跨层通道使用两个过孔。当前走线仅在同层受阻时换层。${compare.states?'已比较 '+compare.states+' 个通道子集状态。':''}</div>
    <div class="footnote mt8">双层 FR-4 · 1 oz · 锣边 / 最小异网铜间距 ${p.gapMil} mil，最小孔壁间距 ${p.drillGapMil} mil，最小插件焊环 ${p.pthRingMil} mil，铜到板边 ${p.edgeMil} mil。${p.silk?'最小丝印字号 '+p.silk.minFontMil+' mil。':''}</div>
    <div class="footnote mt8">仅按低速直连转接板复核。当前没有连续参考平面，不可据此判断高速、差分、阻抗、温升或载流合格。</div>
  </details>`;
}
function resultView(job){
  const {result:x,mode}=job,r=x.report,m=r.metrics,v=r.status==='verified';
  const label=v?r.after?'原生检查与装配复核通过':'原生检查通过 · 未核对外部装配':'草稿 · 未经专业版复核';
  const story=r.after?'原装 '+r.before.counts.conflict+' 项冲突 → '+r.after.counts.conflict+' 项，待确认 '+r.after.counts.pending+' 项。保留旧线束。':
    v?'按指定针序生成，未声明外部装配。':'已复读文件结构与逐段铜箔，尚未通过客户端检查，不能采用。';
  return `<div class="row between"><div><b>${E(r.code)}　·　${m.nets} 芯自动转接板</b><p class="footnote mt8">${E(story)}</p></div>${badge(v?'pass':'pending',label)}</div>
   <div class="design-ready mt"><div><h3>${E(x.name)}</h3><p class="footnote">解压后保留整个 project 目录，在专业版打开 ${E(r.entry.split('/').at(-1))}。</p></div>
   ${btn('design-save','下载完整工程包','down','primary')}</div>
   <div class="design-brief mt"><div><b>${m.widthMm} × ${m.heightMm} mm</b><small>成板外形</small></div><div><b>${m.segments} 段 · ${m.vias} 过孔</b><small>两层走线</small></div>
   <div><b>${r.written.pins} 个针脚</b><small>文件级复查</small></div><div><b>${r.written.copper.clearanceMil} mil</b><small>最小异网铜间距</small></div></div>
   ${ruleNote(m,r.comparison,r.written.process)}
   ${v?'<h3 class="mt">专业版实际画布</h3>'+nativeViews(job.record):''}
   <p class="footnote mt">${E(designScope)}</p>
   <div class="dialog-actions">${btn('design-edit','返回布线预览','back')}${v&&mode==='system'?btn('design-apply','插入本次装配','check','primary'):''}${v?btn('open-source:'+x.entry.id,'去 EDA 联动页','chip','soft'):''}</div>`;
}
function view(job){
  const {layout:b,request:req,audit,mode}=job,m=b.metrics;
  const desc=mode==='manual'?'按输入针 1 至 N 的顺序，填写它们要接入的输出针号。':req.from+' → '+req.to;
  const manual=mode==='manual'?`<div class="design-manual"><input aria-label="输出针序" id="order-manual" maxlength="70" value="${b.order.join(', ')}">${btn('design-refresh','重新布线','refresh','soft')}</div>`:'';
  const layerButton=(k,v)=>btn('design-layer:'+k,v,'','sm '+(job.layer===k?'soft':''),'aria-pressed="'+(job.layer===k)+'"');
  return `<div class="row between"><div><b>${req?E(req.harness+'　·　'+req.title):'自定义 2 至 16 芯转接板'}</b><p class="footnote mt8">${E(desc)}</p></div>
    <label class="row">铜线宽度 ${pick('design-width',Object.fromEntries(Array.from({length:17},(_,i)=>[i+12,i+12+' mil'])),b.traceWidth,'选择铜线宽度')}</label></div>${manual}
    <div class="design-layout mt"><section class="design-left"><div class="row between"><b>铜层预览</b><div class="row tight">${layerButton(0,'双层')+layerButton(1,'顶层')+layerButton(2,'底层')}</div></div>
    <div class="design-stage">${copperView(job)}</div>
    <div class="design-legend"><span>顶层</span><span>底层</span><span>通孔焊盘</span><small>俯视 · 针 1 朝上</small></div></section>
    <section class="design-right"><div class="design-brief"><div><b>${m.widthMm} × ${m.heightMm}</b><small>板宽 × 板高 / mm</small></div><div><b>${m.lengthMm} mm</b><small>铜线平面总长</small></div>
    <div><b>${m.segments} 段 · ${m.vias} 孔</b><small>自动走线</small></div><div><b>${audit.clearanceMil} mil</b><small>最小异网铜间距</small></div></div>
    <div class="row between mt"><h3>J51 → J52</h3>${btn('design-net:0','显示全部','eye','sm ghost')}</div>
    <div class="design-routes">${mapRows(job)}</div>
    <p class="footnote mt8" id="design-track-note">${job.net?E(b.routes[job.net-1].net)+'　·　已突出显示此网络':'点选针脚或列表可单独查看一条线路。'}</p>
    <div class="message mt8">${icon('shield',15)} 已复核 ${audit.connected} 路实际铜线连通。${req?'原装 '+req.before.counts.conflict+' 项冲突。':'没有关联整机。'}专业版尚未读取。</div></section></div>
    ${ruleNote(m,job.comparison,job.process)}
    <p class="footnote mt">${E(designScope)}</p>
    <div class="dialog-actions">${btn('design-build:draft','只导出草稿','file')+btn('design-build:live','生成工程并用专业版复核','chip','primary')}</div>`;
}
export function designActions(ctx){
  const {s,dialog,task,post,modal,render,toast}=ctx;
  let job,last,token=0;
  const current=j=>j.mode==='manual'||(j.mode==='pair'?s.pair===j.source:s.sys===j.source&&s.cable===j.harness);
  const check=j=>{if(!j||!current(j))throw Error('输入已变化，请重新计算转接关系');};
  function paint(){
    const scroll=modal.scrollTop,list=modal.querySelector('.design-routes')?.scrollTop;
    dialog('自动生成原理图与 PCB',view(job),true);
    modal.scrollTop=scroll;modal.querySelector('.design-routes').scrollTop=list??0;
  }
  function layout(order,width){
    const board=layoutAdapter(order,{traceWidth:width});
    job.audit=auditCopper(board,order);job.layout=board;job.net=0;job.layer=0;job.result=null;
    job.process=checkProcess(board,job.audit);
    job.comparison=routingComparison(board,layoutAdapter(order,{reference:true,traceWidth:width}));paint();
  }
  function manualOrder(){
    const text=modal.querySelector('#order-manual')?.value;
    return text===undefined?job.layout.order:pinOrder(text.trim().split(/\s*[,，]\s*|\s+/));
  }
  function showResult(j){
    if(j.record)ctx.zoom(j.record);
    dialog('转接板工程 · '+j.result.report.code,resultView(j),true);
  }
  async function start(mode){
    if(s.edaBusy)throw Error('请先等当前客户端任务完成');
    const id=++token;
    const source=mode==='system'?s.sys:mode==='pair'?s.pair:null,harness=mode==='system'?s.cable:undefined;
    job=null;dialog('自动生成原理图与 PCB',busy('合并连通网络，核对可行映射与通道歧义…'),true);
    let request;
    try{request=source?await task('design',{system:source,id:harness}):null;}
    catch(e){
      if(id===token&&modal.open)dialog('当前不能自动出板','<p class="message pending">'+E(e.message)+'</p><p class="footnote mt">仅对可以明确证明的一对一无源换序自动生成。'+E(designScope)+'</p><div class="dialog-actions">'+btn('close','返回核对','back')+'</div>');
      return;
    }
    if(id!==token||!modal.open)return;
    job={mode,source,harness,request};check(job);layout(request?.order??[4,8,1,3,6,2,7,5],20);
  }
  async function build(draft){
    const j=job;check(j);if(s.edaBusy)throw Error('已有任务进行中');
    if(j.mode==='manual'&&String(manualOrder())!==String(j.layout.order)){
      layout(manualOrder(),j.layout.traceWidth);throw Error('针序已更新，请核对新的布线预览后再次生成');
    }
    s.edaBusy=true;render();
    dialog(draft?'生成工程草稿':'新建独立工程并复核',busy(draft?'写出原理图及双层 PCB，反读文件验证…':'重新求解 → 写出 .eprj3 → 格式检查 → 专业版双网表与 DRC → 装配复算')+
      '<p class="footnote">只新建工程，不会覆盖原板。完成后可在 EDA 联动页重新打开本次结果。</p>');
    try{
      const x=await post('design',{draft,traceWidth:j.layout.traceWidth,...(j.source?{project:j.source,harness:j.harness}:{order:j.layout.order})});
      check(j);
      if(String(x.report.order)!==String(j.layout.order)||x.report.traceWidth!==j.layout.traceWidth||x.report.status!==(draft?'draft':'verified'))throw Error('服务返回的工程与当前预览不一致');
      const bytes=Uint8Array.from(atob(x.archive),c=>c.charCodeAt(0));
      const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
      if(hash!==x.archiveSha256)throw Error('工程包摘要不一致，请重新生成');
      j.zip=bytes;j.result=x;j.record=null;
      if(!draft){
        const {entry,proof,adapter,views}=x;
        j.record={id:entry.id,adapter,netlist:adapter.schematic,source:{type:'eprj3',sha256:adapter.sha256,projectSha256:adapter.projectSha256},
          views,proof,readAt:new Date().toLocaleTimeString('zh-CN',{hour12:false})};
        s.records[entry.id]=j.record;s.adapterSources[entry.id]=adapter;s.adapterViews[entry.id]=j.record;
        s.doctor={version:proof.version,mode:proof.mode};s.data.local.push(entry);
      }
      last={...j};s.latestDesign=true;
      if(job===j&&modal.open)showResult(j);else toast('生成已完成，在 EDA 联动页打开最近工程包');
    }catch(e){
      dialog('此次未生成通过记录','<p class="message conflict">'+E(e.message)+'</p><p class="footnote mt">保持原装配。核对专业版运行状态、针号和输入声明后重试。</p><div class="dialog-actions">'+btn('design-edit','返回预览','back')+btn('close','关闭')+'</div>');
    }finally{s.edaBusy=false;render();}
  }
  return async(op,v)=>{
    if(op==='design-start')return start(v);
    if(op==='design-last'&&last){job={...last};return showResult(job);}
    if(!job)throw Error('请先生成转接板预览');
    if(op==='design-save'&&job.result){
      const url=URL.createObjectURL(new Blob([job.zip],{type:'application/zip'})),link=document.createElement('a');
      link.href=url;link.download=job.result.name;link.click();setTimeout(()=>URL.revokeObjectURL(url),30000);return;
    }
    check(job);
    if(op==='design-edit')return paint();
    if(op==='design-net'||op==='design-layer'){
      if(job.mode==='manual'&&String(manualOrder())!==String(job.layout.order))throw Error('请先点击重新布线');
      if(op==='design-net')job.net=job.net===Number(v)?0:Number(v);
      else job.layer=Number(v);
      return paint();
    }
    if(op==='design-refresh'||op==='design-width')return layout(manualOrder(),Number(modal.querySelector('[data-control="design-width"]').value));
    if(op==='design-build')return build(v==='draft');
    if(op==='design-apply'){
      const a=job.result?.adapter;
      if(!a||job.mode!=='system'||s.adapterSources[a.id]!==a)throw Error('请重新生成并用专业版复核');
      const review=reviewAdapters(job.source,job.harness,[a],{design:false});
      if(!review.accepted.includes(a.id))throw Error('当前整机不能采用此转接板');
      return ctx.apply({sys:job.source,id:job.harness,records:[a],review});
    }
  };
}
